// Beta to SPY (spec decision 6, "How should Shocks behave?" on the map): a least-squares
// regression of an Underlying's returns on SPY's from Schwab price history, recomputed once per
// New York trading day and stored per Underlying and lookback preset. SPX and XSP are exactly
// 1.0. A preset short of history falls back to the daily preset, then to 1.0, flagged.

import { and, eq } from 'drizzle-orm'

import { type BETA_LOOKBACKS, underlyingBeta } from '#/db/schema/index.ts'
import type { Db } from '#/db/types.ts'
import { resolveBeta } from '#/server/portfolio/beta.ts'
import { getScenario } from '#/server/portfolio/scenario.ts'
import { resolveSetting } from '#/server/portfolio/settings.ts'
import { type SchwabClient, SchwabRequestError } from '#/server/schwab/client.ts'
import type { SchwabPriceHistory } from '#/server/schwab/types.ts'

type Lookback = (typeof BETA_LOOKBACKS)[number]

const BENCHMARK = 'SPY'

/** Each preset's price history, and the fewest returns its regression accepts. */
const PRESETS = {
  'daily-1y': { period: 1, frequencyType: 'daily', minReturns: 60 },
  'weekly-2y': { period: 2, frequencyType: 'weekly', minReturns: 52 },
  'monthly-5y': { period: 5, frequencyType: 'monthly', minReturns: 36 },
} as const

/** Underlyings whose beta is 1.0 by definition: the S&P 500 itself. */
const FIXED_AT_ONE = new Set(['$SPX', '$XSP', 'SPX', 'XSP'])

const NEW_YORK_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' })

/** The New York calendar date of an instant, `YYYY-MM-DD`. */
function newYorkDate(instant: Date | number) {
  return NEW_YORK_DATE.format(instant)
}

/**
 * Computes and stores each Underlying's beta for one lookback preset, unless it was already
 * computed on this New York date. A Schwab reconnect fails the call; an Underlying Schwab has no
 * history for gets 1.0, flagged.
 */
export async function refreshBetas(
  db: Db,
  userId: string,
  client: SchwabClient,
  symbols: readonly string[],
  lookback: Lookback,
  now: Date,
) {
  const today = newYorkDate(now)
  const current = new Set(
    db
      .select({ symbol: underlyingBeta.symbol })
      .from(underlyingBeta)
      .where(
        and(
          eq(underlyingBeta.userId, userId),
          eq(underlyingBeta.lookback, lookback),
          eq(underlyingBeta.computedOn, today),
        ),
      )
      .all()
      .map((row) => row.symbol),
  )
  const histories = new Map<string, Promise<Map<string, number>>>()
  const closes = (symbol: string, preset: Lookback) => {
    const key = `${symbol}|${preset}`
    let found = histories.get(key)
    if (!found) {
      found = closesByDate(client, symbol, preset)
      histories.set(key, found)
    }
    return found
  }

  for (const symbol of new Set(symbols)) {
    if (current.has(symbol)) continue
    const { beta, fallback } = FIXED_AT_ONE.has(symbol)
      ? { beta: 1, fallback: null }
      : await computeBeta(symbol, lookback, closes)
    db.insert(underlyingBeta)
      .values({ userId, symbol, lookback, beta, fallback, computedOn: today })
      .onConflictDoUpdate({
        target: [underlyingBeta.userId, underlyingBeta.symbol, underlyingBeta.lookback],
        set: { beta, fallback, computedOn: today },
      })
      .run()
  }
}

type Closes = (symbol: string, preset: Lookback) => Promise<Map<string, number>>

async function computeBeta(symbol: string, lookback: Lookback, closes: Closes) {
  const presets: Lookback[] = lookback === 'daily-1y' ? ['daily-1y'] : [lookback, 'daily-1y']
  for (const preset of presets) {
    const returns = matchedReturns(await closes(symbol, preset), await closes(BENCHMARK, preset))
    if (returns.length >= PRESETS[preset].minReturns) {
      return { beta: slope(returns), fallback: preset === lookback ? null : ('daily' as const) }
    }
  }
  return { beta: 1, fallback: 'one' as const }
}

/** Closes by New York date, so two symbols' candles pair by day. */
async function closesByDate(client: SchwabClient, symbol: string, preset: Lookback) {
  const { period, frequencyType } = PRESETS[preset]
  let history: SchwabPriceHistory
  try {
    history = await client.priceHistory({ symbol, periodType: 'year', period, frequencyType, frequency: 1 })
  } catch (error) {
    // Schwab refusing one symbol's history is a missing history, not a failed refresh.
    if (error instanceof SchwabRequestError) return new Map<string, number>()
    throw error
  }
  return new Map(history.candles.map((c) => [newYorkDate(c.datetime), c.close]))
}

/** Simple returns between consecutive dates both series have: [asset, benchmark] pairs. */
function matchedReturns(asset: Map<string, number>, benchmark: Map<string, number>) {
  const dates = [...asset.keys()].filter((date) => benchmark.has(date)).toSorted()
  const returns: [number, number][] = []
  for (let i = 1; i < dates.length; i++) {
    const [before, after] = [dates[i - 1], dates[i]]
    returns.push([
      asset.get(after)! / asset.get(before)! - 1,
      benchmark.get(after)! / benchmark.get(before)! - 1,
    ])
  }
  return returns
}

/** The least-squares slope of the asset's returns on the benchmark's: cov(a, b) / var(b). */
function slope(returns: [number, number][]) {
  const n = returns.length
  const meanA = returns.reduce((sum, [a]) => sum + a, 0) / n
  const meanB = returns.reduce((sum, [, b]) => sum + b, 0) / n
  let covariance = 0
  let variance = 0
  for (const [a, b] of returns) {
    covariance += (a - meanA) * (b - meanB)
    variance += (b - meanB) ** 2
  }
  // A benchmark that never moved says nothing about beta.
  return variance === 0 ? 1 : covariance / variance
}

/**
 * Each Underlying's beta under one of the user's Scenarios (`resolveBeta`): the Scenario's
 * override, else the stored beta for the lookback its settings resolve to, refreshed first if it
 * was not computed today. Throws when the user owns no such Scenario.
 */
export async function betasForScenario(
  db: Db,
  userId: string,
  client: SchwabClient,
  scenarioId: string,
  underlyings: readonly string[],
  now: Date,
) {
  const found = getScenario(db, userId, scenarioId)
  if (!found) throw new Error(`No Scenario ${scenarioId}`)
  const overridden = new Set(found.betaOverrides.map((o) => o.underlying))
  const byLookback = new Map<Lookback, string[]>()
  for (const underlying of underlyings) {
    if (overridden.has(underlying)) continue
    const { value } = resolveSetting(db, userId, 'betaLookback', {
      portfolioId: found.portfolioId,
      underlying,
    })
    byLookback.set(value, [...(byLookback.get(value) ?? []), underlying])
  }
  for (const [lookback, symbols] of byLookback) {
    await refreshBetas(db, userId, client, symbols, lookback, now)
  }
  return Object.fromEntries(
    underlyings.map((u) => [u, resolveBeta(db, userId, scenarioId, u)] as const),
  )
}
