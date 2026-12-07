// The pricing service (spec slice 5): a Portfolio's values, a Scenario's Shock list, and Compare,
// each from stored Positions, Schwab market data and the pricing worker. The server functions in
// `functions.ts` are thin wrappers over these, so each is tested here with a database, the
// fixture Schwab client and a worker, real or fake.

import type { IV_SHIFT_MODES, position } from '#/db/schema/index.ts'
import type { Db } from '#/db/types.ts'
import { betasForScenario } from '#/server/market/beta.ts'
import { marketInputs, type MarketInputs } from '#/server/market/inputs.ts'
import { parseOcc } from '#/server/market/occ.ts'
import { addHypotheticalTrade } from '#/server/portfolio/edits.ts'
import { getPortfolio } from '#/server/portfolio/portfolio.ts'
import { getScenario } from '#/server/portfolio/scenario.ts'
import { resolveSetting } from '#/server/portfolio/settings.ts'
import type { PricingEngine } from '#/server/pricing/engine.ts'
import type { Greeks, PriceRequest } from '#/server/pricing/protocol.gen.ts'
import { PricingError } from '#/server/pricing/worker-host.ts'
import type { SchwabClient } from '#/server/schwab/client.ts'
import { marginCushion } from '#/server/schwab/margin-cushion.ts'

import {
  assembleShocks,
  type PricedPosition,
  type ShockResult,
  shockBatch,
  subtractShocks,
  type Threshold,
  thresholdDollars,
  worstShock,
} from './shock-list.ts'

const NEW_YORK_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' })

export interface RiskDeps {
  db: Db
  schwab: SchwabClient
  engine: PricingEngine
  shockListCache: ShockListCache
}

type PositionRow = typeof position.$inferSelect
type Portfolio = NonNullable<ReturnType<typeof getPortfolio>>

/**
 * A Position the service could not price this time, and why. It adds no market value, P/L or
 * Shock P/L; a Simulated Portfolio's NLV counts it at its Total Cost (`nlvAtTotalCost`).
 */
interface UnpricedPosition {
  id: string
  instrument: string
  underlying: string
  /** Schwab's asset type as reported, or null for a hand-added Position. */
  schwabAssetType: string | null
  quantity: number
  totalCost: number
  hypothetical: boolean
  /**
   * `unsupported-asset-type` for an asset v1 cannot price, else `marketInputs`' refusal
   * (`stale-quote`, `no-quote`, ...).
   */
  reason: string
  message: string
  /**
   * True when NLV counts it at its Total Cost: in a Simulated Portfolio, so a fresh copy is worth
   * what its Account is. An Account's Snapshot NLV already holds it at Schwab's value.
   */
  nlvAtTotalCost: boolean
}

/** A Loss Threshold with its dollar amount: a percent one is a percent of NLV. */
interface ThresholdValue extends Threshold {
  /** Null for a percent threshold when there is no NLV. */
  dollars: number | null
}

interface BookPosition extends PricedPosition {
  row: PositionRow
  /** How the price was quoted: `schwab-mark` or `schwab-last-price`. */
  priceFrom: string
  /** The worker request at the Mark, for an option. */
  request?: PriceRequest
  /** Notes on a stand-in input, from `marketInputs`. */
  warnings: string[]
}

/**
 * A Portfolio's Positions at today's market: each priced one at its Mark or quote, the rest
 * listed unpriced; its NLV and margin-call level.
 */
async function bookAt(deps: RiskDeps, portfolio: Portfolio, now: Date) {
  const instruments = (type: 'option' | 'equity') =>
    portfolio.positions.filter((p) => p.assetType === type).map((p) => p.instrument)
  const inputs = await marketInputs(
    deps,
    { options: instruments('option'), equities: instruments('equity') },
    now,
  )

  const snapshot = portfolio.latestSnapshot
  // An Account's NLV is Schwab's, from its latest Snapshot, which already holds what v1 cannot
  // price. A Simulated Portfolio has none, so it is its Cash plus the market value of what can be
  // priced, plus the rest at Total Cost: a fresh copy is then worth what its Account is.
  const fromSnapshot = portfolio.kind === 'account' && snapshot !== undefined

  const priced: BookPosition[] = []
  const unpriced: UnpricedPosition[] = []
  for (const row of portfolio.positions) {
    const read = readPosition(row, inputs)
    if ('reason' in read) unpriced.push(unpricedOf(row, read.reason, read.message, !fromSnapshot))
    else priced.push(read)
  }

  const marketValue = sum(priced.map(marketValueOf))
  const nlv = fromSnapshot
    ? snapshot.netLiquidationValue
    : portfolio.cash + marketValue + sum(unpriced.map((p) => p.totalCost))
  const cushion = fromSnapshot
    ? marginCushion({
        netLiquidationValue: snapshot.netLiquidationValue,
        cash: snapshot.cash,
        schwabEquity: snapshot.schwabEquity,
        maintenanceRequirement: snapshot.maintenanceRequirement,
      })
    : null
  return {
    inputs,
    priced,
    unpriced,
    marketValue,
    nlv,
    nlvFrom: fromSnapshot ? ('snapshot' as const) : ('cash-plus-market-value' as const),
    marginCushion: cushion,
    marginCallLevel: cushion === null ? null : nlv * (1 - cushion / 100),
    lossThresholds: portfolio.lossThresholds.map(
      (t): ThresholdValue => ({ ...t, dollars: thresholdDollars(t, nlv) }),
    ),
  }
}

function readPosition(row: PositionRow, inputs: MarketInputs): BookPosition | { reason: string; message: string } {
  const base = {
    row,
    id: row.id,
    instrument: row.instrument,
    underlying: row.underlying,
    quantity: row.quantity,
    multiplier: row.multiplier,
  }
  if (row.assetType === 'option') {
    const found = inputs.options[row.instrument]
    if (!found?.ok) return found ?? { reason: 'no-quote', message: 'no market inputs' }
    return {
      ...base,
      assetType: 'option',
      price: found.request.mark!.value,
      priceFrom: found.request.mark!.from,
      request: found.request,
      warnings: found.warnings,
    }
  }
  if (row.assetType === 'equity') {
    const found = inputs.equities[row.instrument]
    if (!found?.ok) return found ?? { reason: 'no-quote', message: 'no market inputs' }
    return { ...base, assetType: 'equity', price: found.price.value, priceFrom: found.price.from, warnings: [] }
  }
  return {
    reason: 'unsupported-asset-type',
    message: `v1 cannot price a ${row.schwabAssetType ?? 'Position of this type'}, so it adds no market value, P/L or Shock P/L`,
  }
}

function unpricedOf(row: PositionRow, reason: string, message: string, nlvAtTotalCost: boolean): UnpricedPosition {
  return {
    id: row.id,
    instrument: row.instrument,
    underlying: row.underlying,
    schwabAssetType: row.schwabAssetType,
    quantity: row.quantity,
    totalCost: row.totalCost,
    hypothetical: row.hypothetical,
    reason,
    message,
    nlvAtTotalCost,
  }
}

function marketValueOf(p: PricedPosition) {
  return p.quantity * p.multiplier * p.price
}

function sum(values: readonly number[]) {
  return values.reduce((a, b) => a + b, 0)
}

/** P/L as a percent of the Total Cost's size, or null with no cost to measure from. */
function pnlPercent(pnl: number, totalCost: number) {
  return totalCost === 0 ? null : (100 * pnl) / Math.abs(totalCost)
}

/** The flag on a Position whose contract the worker cannot model: it adds no Shock P/L. */
const MODEL_ERROR = 'model-error'

function ownedPortfolio(deps: RiskDeps, userId: string, portfolioId: string) {
  const found = getPortfolio(deps.db, userId, portfolioId)
  if (!found) throw new Error(`No Portfolio ${portfolioId}`)
  return found
}

// ---------------------------------------------------------------------------------------------
// Portfolio values

interface PositionValue {
  id: string
  instrument: string
  underlying: string
  assetType: 'equity' | 'option'
  quantity: number
  multiplier: number
  totalCost: number
  hypothetical: boolean
  /** Per share: an option's Mark, an equity's quote. */
  price: number
  priceFrom: string
  marketValue: number
  /** Market value less Total Cost. */
  pnl: number
  pnlPercent: number | null
  /** The Mark-implied IV as a decimal; null for an equity or when none solves. */
  iv: number | null
  /** Per share, at the Mark (vega per vol point, theta per day); null for an equity. */
  greeks: Greeks | null
  /** The worker's flags (`no_iv`, `expired`, ...). */
  flags: string[]
  /** Notes on a stand-in input (a fallback rate, a continuous dividend yield). */
  warnings: string[]
}

interface UnderlyingValues {
  symbol: string
  marketValue: number
  totalCost: number
  pnl: number
  pnlPercent: number | null
  positions: PositionValue[]
}

export interface PortfolioValues {
  portfolioId: string
  kind: 'account' | 'simulated'
  name: string
  sourcePortfolioId: string | null
  /** ISO; null for a Simulated Portfolio. */
  lastSyncedAt: string | null
  /** The valuation instant. */
  valuation: string
  /** The market data's "as of": its newest quote. */
  asOf: string | null
  cash: number
  /** Net Liquidation Value. */
  nlv: number
  nlvFrom: 'snapshot' | 'cash-plus-market-value'
  /** Percent NLV can fall before a margin call; null when not borrowing or not an Account. */
  marginCushion: number | null
  /** NLV × (1 − Margin Cushion): the NLV at which the call comes. */
  marginCallLevel: number | null
  /** Of the priced Positions. */
  marketValue: number
  totalCost: number
  pnl: number
  pnlPercent: number | null
  lossThresholds: ThresholdValue[]
  /** By Underlying symbol, each with its Positions by instrument. */
  underlyings: UnderlyingValues[]
  unpriced: UnpricedPosition[]
}

/**
 * A Portfolio's base values (spec slice 5): each option priced at its Mark through the worker
 * with Greeks, equities at their quote, market value, NLV, Margin Cushion, and P/L against Total
 * Cost. Throws when the user owns no such Portfolio.
 */
export async function portfolioValues(
  deps: RiskDeps,
  userId: string,
  portfolioId: string,
  now: Date,
): Promise<PortfolioValues> {
  const portfolio = ownedPortfolio(deps, userId, portfolioId)
  const book = await bookAt(deps, portfolio, now)

  const values: PositionValue[] = []
  // The host queues requests; issuing them together keeps the worker busy back to back.
  const priced = await Promise.all(book.priced.map((p) => priceAtMark(deps.engine, p)))
  for (const [index, p] of book.priced.entries()) {
    const answer = priced[index]
    const marketValue = marketValueOf(p)
    const pnl = marketValue - p.row.totalCost
    values.push({
      id: p.id,
      instrument: p.instrument,
      underlying: p.underlying,
      assetType: p.assetType,
      quantity: p.quantity,
      multiplier: p.multiplier,
      totalCost: p.row.totalCost,
      hypothetical: p.row.hypothetical,
      price: p.price,
      priceFrom: p.priceFrom,
      marketValue,
      pnl,
      pnlPercent: pnlPercent(pnl, p.row.totalCost),
      ...answer,
      warnings: [...p.warnings, ...answer.warnings],
    })
  }

  const underlyings = Map.groupBy(values, (v) => v.underlying)
  const marketValue = sum(values.map((v) => v.marketValue))
  const totalCost = sum(values.map((v) => v.totalCost))
  return {
    portfolioId: portfolio.id,
    kind: portfolio.kind,
    name: portfolio.name,
    sourcePortfolioId: portfolio.sourcePortfolioId,
    lastSyncedAt: portfolio.lastSyncedAt?.toISOString() ?? null,
    valuation: book.inputs.valuation,
    asOf: book.inputs.asOf,
    cash: portfolio.cash,
    nlv: book.nlv,
    nlvFrom: book.nlvFrom,
    marginCushion: book.marginCushion,
    marginCallLevel: book.marginCallLevel,
    marketValue,
    totalCost,
    pnl: marketValue - totalCost,
    pnlPercent: pnlPercent(marketValue - totalCost, totalCost),
    lossThresholds: book.lossThresholds,
    underlyings: [...underlyings].map(([symbol, positions]) => {
      const groupValue = sum(positions.map((p) => p.marketValue))
      const groupCost = sum(positions.map((p) => p.totalCost))
      return {
        symbol,
        marketValue: groupValue,
        totalCost: groupCost,
        pnl: groupValue - groupCost,
        pnlPercent: pnlPercent(groupValue - groupCost, groupCost),
        positions,
      }
    }),
    unpriced: book.unpriced,
  }
}

/**
 * An option's Mark-implied IV and Greeks from the worker; an equity has none. A contract the
 * worker cannot model keeps its Mark and market value, with no Greeks, flagged `model-error`.
 */
async function priceAtMark(
  engine: PricingEngine,
  p: BookPosition,
): Promise<{ iv: number | null; greeks: Greeks | null; flags: string[]; warnings: string[] }> {
  if (!p.request) return { iv: null, greeks: null, flags: [], warnings: [] }
  try {
    const result = await engine.request('price', { ...p.request, greeks: true })
    return { iv: result.iv?.value ?? null, greeks: result.greeks, flags: result.flags, warnings: [] }
  } catch (error) {
    // The contract's own fault (an unsupported root): that Position alone has no Greeks.
    if (error instanceof PricingError && error.code === 'model_error') {
      return { iv: null, greeks: null, flags: [MODEL_ERROR], warnings: [error.message] }
    }
    throw error
  }
}

// ---------------------------------------------------------------------------------------------
// Shock list

type BetaResolution = Awaited<ReturnType<typeof betasForScenario>>[string]

interface ShockListPosition {
  id: string
  instrument: string
  underlying: string
  assetType: 'equity' | 'option'
  quantity: number
  multiplier: number
  totalCost: number
  hypothetical: boolean
  price: number
  marketValue: number
  /** The Mark-implied IV as a decimal; null for an equity or when none solves. */
  iv: number | null
  /** The worker's base flags (`no_iv`, `expired`, ...). */
  flags: string[]
}

export interface ShockList {
  portfolioId: string
  scenarioId: string
  scenario: {
    name: string
    spyMoves: number[]
    ivShifts: number[]
    ivShiftMode: (typeof IV_SHIFT_MODES)[number]
    daysForward: number
    /** The Portfolio that owns the Scenario, whose settings it runs with. */
    portfolioId: string
  }
  valuation: string
  asOf: string | null
  nlv: number
  marginCallLevel: number | null
  /** What the page shows Shock P/L from. Display only: breaches use market value. */
  pnlBaseline: 'market-value' | 'total-cost'
  lossThresholds: ThresholdValue[]
  /** By symbol: the beta used (`source` says override, computed or the 1.0 fallback). */
  underlyings: Record<string, BetaResolution & { marketValue: number }>
  positions: ShockListPosition[]
  unpriced: UnpricedPosition[]
  /** In grid order: IV Shifts outer, SPY moves inner. */
  shocks: ShockResult[]
  /** The Shock with the largest loss; null for an empty grid. */
  worst: ShockResult | null
}

/** The last Shock list per Portfolio and Scenario, kept while its inputs and market data hold. */
export interface ShockListCache {
  get(key: string, fingerprint: string): ShockList | undefined
  set(key: string, fingerprint: string, list: ShockList): void
}

export function createShockListCache(): ShockListCache {
  const entries = new Map<string, { fingerprint: string; list: ShockList }>()
  return {
    get(key, fingerprint) {
      const entry = entries.get(key)
      return entry?.fingerprint === fingerprint ? entry.list : undefined
    },
    set(key, fingerprint, list) {
      entries.set(key, { fingerprint, list })
    },
  }
}

/**
 * A Scenario's Shock list on its own Portfolio (spec slice 5). Throws when the user owns no such
 * Portfolio or Scenario, or the Scenario belongs to another Portfolio (Compare runs one Scenario
 * on two).
 */
export async function shockList(
  deps: RiskDeps,
  userId: string,
  portfolioId: string,
  scenarioId: string,
  now: Date,
): Promise<ShockList> {
  const portfolio = ownedPortfolio(deps, userId, portfolioId)
  const scenario = ownedScenario(deps, userId, scenarioId)
  if (scenario.portfolioId !== portfolio.id) {
    throw new Error(`Scenario ${scenarioId} is not a Scenario of Portfolio ${portfolioId}`)
  }
  return shockListOn(deps, userId, portfolio, scenario, now)
}

function ownedScenario(deps: RiskDeps, userId: string, scenarioId: string) {
  const found = getScenario(deps.db, userId, scenarioId)
  if (!found) throw new Error(`No Scenario ${scenarioId}`)
  return found
}

/** One Scenario, with its owner's settings, on any of the user's Portfolios. */
async function shockListOn(
  deps: RiskDeps,
  userId: string,
  portfolio: Portfolio,
  scenario: NonNullable<ReturnType<typeof getScenario>>,
  now: Date,
): Promise<ShockList> {
  const book = await bookAt(deps, portfolio, now)
  const symbols = [...new Set(book.priced.map((p) => p.underlying))]
  const resolved = await betasForScenario(deps.db, userId, deps.schwab, scenario.id, symbols, now)
  const betas = Object.fromEntries(symbols.map((s) => [s, resolved[s].beta]))
  // Compare runs a Scenario on another Portfolio with its owner's settings (ticket 07).
  const { value: pnlBaseline } = resolveSetting(deps.db, userId, 'pnlBaseline', {
    portfolioId: scenario.portfolioId,
  })
  const grid = {
    spyMoves: scenario.spyMoves,
    ivShifts: scenario.ivShifts,
    ivShiftMode: scenario.ivShiftMode,
    daysForward: scenario.daysForward,
  }

  // Cached per Portfolio, Scenario and market-data timestamp (spec decision 5). The fingerprint
  // also holds every other input, so an edit, a Sync or a new beta prices again.
  const key = `${userId}|${portfolio.id}|${scenario.id}`
  const fingerprint = JSON.stringify({
    asOf: book.inputs.asOf,
    // A day's Remaining life is not the next day's, even on unchanged market data.
    valuationDate: NEW_YORK_DATE.format(now),
    name: scenario.name,
    grid,
    betas,
    pnlBaseline,
    positions: book.priced.map((p) => [p.id, p.instrument, p.quantity, p.multiplier, p.price, p.row.totalCost]),
    unpriced: book.unpriced.map((p) => [p.id, p.reason]),
    nlv: book.nlv,
    marginCallLevel: book.marginCallLevel,
    lossThresholds: book.lossThresholds,
  })
  const cached = deps.shockListCache.get(key, fingerprint)
  if (cached) return cached

  // One contract per distinct option: a Hypothetical Trade on a held contract shares its prices.
  const contracts = [
    ...new Map(
      book.priced.flatMap((p) =>
        p.request ? [[p.instrument, { instrument: p.instrument, underlying: p.underlying, request: p.request }] as const] : [],
      ),
    ).values(),
  ]
  const batch = contracts.length
    ? await deps.engine.request('batch', shockBatch(contracts, grid, betas))
    : { contracts: [] }
  const byInstrument = Object.fromEntries(contracts.map((c, i) => [c.instrument, batch.contracts[i]]))

  const positions: ShockListPosition[] = []
  for (const p of book.priced) {
    const answer = byInstrument[p.instrument]
    positions.push({
      id: p.id,
      instrument: p.instrument,
      underlying: p.underlying,
      assetType: p.assetType,
      quantity: p.quantity,
      multiplier: p.multiplier,
      totalCost: p.row.totalCost,
      hypothetical: p.row.hypothetical,
      price: p.price,
      marketValue: marketValueOf(p),
      iv: answer?.ok ? answer.iv.value : null,
      // A contract the worker cannot model keeps its market value but adds no Shock P/L.
      flags: answer === undefined ? [] : answer.ok ? answer.flags : [MODEL_ERROR],
    })
  }

  const shocks = assembleShocks({
    scenario: grid,
    betas,
    positions: book.priced,
    contracts: byInstrument,
    nlv: book.nlv,
    marginCallLevel: book.marginCallLevel,
    lossThresholds: book.lossThresholds,
  })
  const list: ShockList = {
    portfolioId: portfolio.id,
    scenarioId: scenario.id,
    scenario: { name: scenario.name, ...grid, portfolioId: scenario.portfolioId },
    valuation: book.inputs.valuation,
    asOf: book.inputs.asOf,
    nlv: book.nlv,
    marginCallLevel: book.marginCallLevel,
    pnlBaseline,
    lossThresholds: book.lossThresholds,
    underlyings: Object.fromEntries(
      symbols.map((s) => [
        s,
        { ...resolved[s], marketValue: sum(positions.filter((p) => p.underlying === s).map((p) => p.marketValue)) },
      ]),
    ),
    positions,
    unpriced: book.unpriced,
    shocks,
    worst: worstShock(shocks),
  }
  deps.shockListCache.set(key, fingerprint, list)
  return list
}

// ---------------------------------------------------------------------------------------------
// Compare

export interface Comparison {
  scenarioId: string
  /** The Portfolio that owns the Scenario: its settings run on both sides. */
  settingsFrom: string
  first: ShockList
  second: ShockList
  /** The second Portfolio's Shock P/L minus the first's, in the same grid order. */
  difference: Pick<ShockResult, 'spyMove' | 'ivShift' | 'total' | 'byUnderlying'>[]
}

/**
 * One Scenario of either Portfolio, with its owner's settings, on both, and the difference
 * (second minus first). Each side is judged against its own Loss Thresholds and NLV.
 */
export async function compare(
  deps: RiskDeps,
  userId: string,
  portfolioId: string,
  otherId: string,
  scenarioId: string,
  now: Date,
): Promise<Comparison> {
  const portfolio = ownedPortfolio(deps, userId, portfolioId)
  const other = ownedPortfolio(deps, userId, otherId)
  const scenario = ownedScenario(deps, userId, scenarioId)
  if (scenario.portfolioId !== portfolio.id && scenario.portfolioId !== other.id) {
    throw new Error(`Scenario ${scenarioId} is not a Scenario of either Portfolio`)
  }
  const first = await shockListOn(deps, userId, portfolio, scenario, now)
  const second = await shockListOn(deps, userId, other, scenario, now)
  return {
    scenarioId,
    settingsFrom: scenario.portfolioId,
    first,
    second,
    difference: subtractShocks(first.shocks, second.shocks),
  }
}

// ---------------------------------------------------------------------------------------------
// Hypothetical Trades

/**
 * Adds a Hypothetical Trade by OCC symbol or ticker to a Simulated Portfolio. Its Underlying and
 * multiplier come from Schwab's quote, and its Total Cost defaults to the Mark times quantity
 * times multiplier, so its P/L starts at zero (ticket 01).
 */
export async function addTradeAtMark(
  deps: RiskDeps,
  userId: string,
  portfolioId: string,
  trade: { instrument: string; quantity: number; totalCost?: number },
) {
  ownedPortfolio(deps, userId, portfolioId)
  const instrument = trade.instrument.trim().toUpperCase()
  const occ = parseOcc(instrument)
  const quotes = await deps.schwab.quotes([instrument], occ ? ['quote', 'reference'] : ['quote'])
  const quote = quotes[instrument]
  const price = quote?.quote?.mark || quote?.quote?.lastPrice
  if (!quote || price == null) throw new Error(`Schwab has no quote for ${JSON.stringify(instrument)}`)
  const multiplier = occ ? (quote.reference?.multiplier ?? 100) : 1
  return addHypotheticalTrade(deps.db, userId, portfolioId, {
    instrument,
    underlying: occ ? quote.reference?.underlying || occ.root : instrument,
    assetType: occ ? 'option' : 'equity',
    quantity: trade.quantity,
    multiplier,
    totalCost: trade.totalCost ?? price * trade.quantity * multiplier,
  })
}
