// The Shock list's arithmetic, kept pure so it is tested without a worker ("How should Shocks
// behave?" on the map). The worker prices each option contract per share under each Shock; this
// module builds that batch and turns its prices into Shock P/L: each Underlying's Beta-weighted
// Move clamped at -99%, quantity times multiplier, measured from current market value, equities
// linear, and the Loss Threshold and margin-call checks.

import type { IV_SHIFT_MODES } from '#/db/schema/index.ts'
import type { BatchMessage, FailedContract, PricedContract, PriceRequest } from '#/server/pricing/protocol.gen.ts'

/** A Beta-weighted Move is never below this, in percent: a price cannot fall below zero. */
const MOVE_FLOOR_PERCENT = -99

interface ScenarioGrid {
  /** Percent: -7.5 is a 7.5% fall in SPY. */
  spyMoves: readonly number[]
  /** Vol points (absolute) or percent of each contract's IV (proportional). */
  ivShifts: readonly number[]
  /**
   * One mode for the whole grid, the Scenario's own: its IV Shift column headers carry one unit.
   * The per-Underlying `ivShiftMode` setting only picks a new Scenario's mode.
   */
  ivShiftMode: (typeof IV_SHIFT_MODES)[number]
  /** Calendar days. */
  daysForward: number
}

/** A Position with its current price per share: its Mark, or an equity's quote. */
export interface PricedPosition {
  id: string
  instrument: string
  underlying: string
  assetType: 'equity' | 'option'
  /** Signed: negative when short. */
  quantity: number
  multiplier: number
  price: number
}

export interface Threshold {
  underlying: string | null
  unit: 'dollars' | 'percent'
  value: number
}

/** One Shock's P/L, in dollars, measured from current market value. */
export interface ShockResult {
  /** SPY's move, percent. */
  spyMove: number
  /** In the Scenario's IV Shift unit. */
  ivShift: number
  total: number
  byUnderlying: Record<string, number>
  /** By Position id. An unpriced Position has no entry. */
  byPosition: Record<string, number>
  /** Each Underlying's applied move, percent, after the clamp. */
  moves: Record<string, number>
  /** Underlyings whose Beta-weighted Move was clamped at -99%. */
  clamped: string[]
  /** Position ids whose contract expires within the horizon: valued at intrinsic. */
  expired: string[]
  /** Position ids whose contract lost a dividend to the horizon (`dividend_not_in_life`). */
  dividendDropped: string[]
  /** Whether the loss is over the Portfolio's Loss Threshold, and which Underlyings' are. */
  breaches: { portfolio: boolean; underlyings: string[] }
  /** The shocked Net Liquidation Value is at or under the margin-call level. */
  marginCall: boolean
}

/** The Scenario's Shocks in grid order: IV Shifts outer, SPY moves inner. */
function grid({ spyMoves, ivShifts }: ScenarioGrid) {
  return ivShifts.flatMap((ivShift) => spyMoves.map((spyMove) => ({ spyMove, ivShift })))
}

/** An Underlying's Beta-weighted Move for a SPY move, both percent, clamped at -99%. */
function betaWeightedMove(beta: number, spyMove: number) {
  const raw = beta * spyMove
  return raw < MOVE_FLOOR_PERCENT
    ? { move: MOVE_FLOOR_PERCENT, clamped: true }
    : { move: raw, clamped: false }
}

/**
 * The worker `batch` body for a Scenario: each option contract with its Underlying's Shocks, in
 * grid order. Moves and IV Shifts go to the worker as fractions.
 */
export function shockBatch(
  contracts: readonly { instrument: string; underlying: string; request: PriceRequest }[],
  scenario: ScenarioGrid,
  betas: Readonly<Record<string, number>>,
): Omit<BatchMessage, 'id' | 'type'> {
  const shocks = grid(scenario)
  return {
    iv_shift_mode: scenario.ivShiftMode,
    contracts: contracts.map(({ underlying, request }) => ({
      request,
      shocks: shocks.map(({ spyMove, ivShift }) => ({
        spot_move: betaWeightedMove(betas[underlying] ?? 1, spyMove).move / 100,
        iv_shift: ivShift / 100,
        days_forward: scenario.daysForward,
      })),
    })),
  }
}

/** A Loss Threshold in dollars: a percent one is a percent of Net Liquidation Value. */
export function thresholdDollars(threshold: Pick<Threshold, 'unit' | 'value'>, nlv: number | null) {
  if (threshold.unit === 'dollars') return threshold.value
  return nlv === null ? null : (nlv * threshold.value) / 100
}

function isBreach(pnl: number, dollars: number | null | undefined) {
  return dollars != null && pnl < 0 && -pnl > dollars
}

/**
 * Each Shock's P/L for a book. `contracts` holds the worker's answer for each option instrument;
 * an option with no answer, or a failed one, contributes nothing (the caller lists it unpriced).
 */
export function assembleShocks({
  scenario,
  betas,
  positions,
  contracts,
  nlv,
  marginCallLevel,
  lossThresholds,
}: {
  scenario: ScenarioGrid
  betas: Readonly<Record<string, number>>
  positions: readonly PricedPosition[]
  contracts: Readonly<Record<string, PricedContract | FailedContract>>
  nlv: number | null
  marginCallLevel: number | null
  lossThresholds: readonly Threshold[]
}): ShockResult[] {
  const portfolioThreshold = lossThresholds.find((t) => t.underlying === null)
  const portfolioDollars = portfolioThreshold && thresholdDollars(portfolioThreshold, nlv)
  const underlyingDollars = new Map(
    lossThresholds.flatMap((t) => (t.underlying === null ? [] : [[t.underlying, thresholdDollars(t, nlv)] as const])),
  )
  const underlyings = [...new Set(positions.map((p) => p.underlying))]

  return grid(scenario).map(({ spyMove, ivShift }, index) => {
    const moves: Record<string, number> = {}
    const clamped: string[] = []
    for (const underlying of underlyings) {
      const weighted = betaWeightedMove(betas[underlying] ?? 1, spyMove)
      moves[underlying] = weighted.move
      if (weighted.clamped) clamped.push(underlying)
    }

    const byPosition: Record<string, number> = {}
    const byUnderlying: Record<string, number> = {}
    const expired: string[] = []
    const dividendDropped: string[] = []
    let total = 0
    for (const position of positions) {
      const size = position.quantity * position.multiplier
      let pnl: number
      if (position.assetType === 'equity') {
        pnl = (size * position.price * moves[position.underlying]) / 100
      } else {
        const priced = contracts[position.instrument]
        if (!priced?.ok) continue
        pnl = size * (priced.prices[index] - position.price)
        const flags = [...priced.flags, ...(priced.shock_flags.find((f) => f.shock === index)?.flags ?? [])]
        if (flags.includes('expired')) expired.push(position.id)
        if (flags.includes('dividend_not_in_life')) dividendDropped.push(position.id)
      }
      byPosition[position.id] = pnl
      byUnderlying[position.underlying] = (byUnderlying[position.underlying] ?? 0) + pnl
      total += pnl
    }

    return {
      spyMove,
      ivShift,
      total,
      byUnderlying,
      byPosition,
      moves,
      clamped,
      expired,
      dividendDropped,
      breaches: {
        portfolio: isBreach(total, portfolioDollars),
        underlyings: Object.keys(byUnderlying).filter((u) => isBreach(byUnderlying[u], underlyingDollars.get(u))),
      },
      marginCall: nlv !== null && marginCallLevel !== null && nlv + total <= marginCallLevel,
    }
  })
}

/** The Shock with the largest loss (the lowest total), or null for an empty grid. */
export function worstShock<T extends { total: number }>(shocks: readonly T[]): T | null {
  let worst: T | null = null
  for (const shock of shocks) if (worst === null || shock.total < worst.total) worst = shock
  return worst
}

type ShockTotals = Pick<ShockResult, 'spyMove' | 'ivShift' | 'total' | 'byUnderlying'>

/** Compare's difference grid: the second book's Shock P/L minus the first's, Shock by Shock. */
export function subtractShocks(first: readonly ShockTotals[], second: readonly ShockTotals[]): ShockTotals[] {
  return second.map((shock, index) => {
    const base = first[index]
    const symbols = new Set([...Object.keys(base.byUnderlying), ...Object.keys(shock.byUnderlying)])
    return {
      spyMove: shock.spyMove,
      ivShift: shock.ivShift,
      total: shock.total - base.total,
      byUnderlying: Object.fromEntries(
        [...symbols].map((s) => [s, (shock.byUnderlying[s] ?? 0) - (base.byUnderlying[s] ?? 0)]),
      ),
    }
  })
}
