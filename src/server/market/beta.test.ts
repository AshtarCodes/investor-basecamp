import { expect, test } from 'vitest'

import * as schema from '#/db/schema/index.ts'
import { createPortfolio } from '#/server/portfolio/portfolio.ts'
import { listScenarios } from '#/server/portfolio/scenario.ts'
import { setSetting } from '#/server/portfolio/settings.ts'
import type { SchwabClient } from '#/server/schwab/client.ts'
import { createFixtureSchwabClient } from '#/server/schwab/fixture.ts'

import { createTestDb, seedUser } from '../../../tests/db.ts'
import { betasForScenario, refreshBetas } from './beta.ts'

const DAY = 86_400_000
const START = Date.parse('2026-01-05T05:00:00Z')

/** Daily (or weekly) candles whose closes compound the given returns from 100. */
function candles(returns: number[], step = DAY) {
  let close = 100
  const out = [{ close, datetime: START }]
  returns.forEach((r, i) => {
    close *= 1 + r
    out.push({ close, datetime: START + (i + 1) * step })
  })
  return out.map((c) => ({ open: c.close, high: c.close, low: c.close, volume: 0, ...c }))
}

function repeat<T>(cycle: T[], times: number) {
  return Array.from({ length: times }, () => cycle).flat()
}

// SPY moves +1%, −1%, +2%, −2%. The stock moves 0.1% + 1.5 × SPY's move + a wobble of ±0.2% that
// is uncorrelated with SPY over each four days (0.01·0.002 − 0.01·0.002 − 0.02·0.002 +
// 0.02·0.002 = 0) and sums to zero, so the least-squares slope is exactly 1.5.
const SPY_CYCLE = [0.01, -0.01, 0.02, -0.02]
const WOBBLE = [0.002, 0.002, -0.002, -0.002]
const STOCK_CYCLE = SPY_CYCLE.map((r, i) => 0.001 + 1.5 * r + WOBBLE[i])

type History = Record<string, Record<string, ReturnType<typeof candles>>>

const unused = () => Promise.reject(new Error('not market history'))

/** A Schwab client that only serves price history, by symbol and frequency, recording reads. */
function historyClient(history: History) {
  const reads: string[] = []
  const client: SchwabClient = {
    mode: 'fixture',
    accountNumbers: unused,
    accounts: unused,
    quotes: unused,
    chain: unused,
    async priceHistory({ symbol, frequencyType = 'daily' }) {
      reads.push(`${symbol} ${frequencyType}`)
      const found = history[symbol]?.[frequencyType] ?? []
      return { symbol, empty: !found.length, candles: found }
    },
  }
  return { client, reads }
}

function setup() {
  const db = createTestDb()
  const me = seedUser(db, 'me')
  return { db, me }
}

function stored(db: ReturnType<typeof createTestDb>) {
  return db
    .select({
      symbol: schema.underlyingBeta.symbol,
      lookback: schema.underlyingBeta.lookback,
      beta: schema.underlyingBeta.beta,
      fallback: schema.underlyingBeta.fallback,
      computedOn: schema.underlyingBeta.computedOn,
    })
    .from(schema.underlyingBeta)
    .all()
}

const NOW = new Date('2026-12-07T15:00:00Z')

test("beta is the least-squares slope of the stock's daily returns on SPY's, stored for the day", async () => {
  const { db, me } = setup()
  const { client } = historyClient({
    SPY: { daily: candles(repeat(SPY_CYCLE, 16)) },
    IREN: { daily: candles(repeat(STOCK_CYCLE, 16)) },
  })

  await refreshBetas(db, me, client, ['IREN'], 'daily-1y', NOW)

  expect(stored(db)).toEqual([
    { symbol: 'IREN', lookback: 'daily-1y', beta: expect.closeTo(1.5, 10), fallback: null, computedOn: '2026-12-07' },
  ])
})

test('beta is recomputed once per New York trading day', async () => {
  const { db, me } = setup()
  const { client, reads } = historyClient({
    SPY: { daily: candles(repeat(SPY_CYCLE, 16)) },
    IREN: { daily: candles(repeat(STOCK_CYCLE, 16)) },
  })

  await refreshBetas(db, me, client, ['IREN'], 'daily-1y', NOW)
  // 23:30 New York is still 2026-12-07 there.
  await refreshBetas(db, me, client, ['IREN'], 'daily-1y', new Date('2026-12-08T04:30:00Z'))
  expect(reads).toEqual(['IREN daily', 'SPY daily'])

  await refreshBetas(db, me, client, ['IREN'], 'daily-1y', new Date('2026-12-08T15:00:00Z'))
  expect(reads.length).toBe(4)
  expect(stored(db)).toEqual([expect.objectContaining({ computedOn: '2026-12-08' })])
})

test('below 60 daily returns beta is 1.0, flagged', async () => {
  const { db, me } = setup()
  const { client } = historyClient({
    SPY: { daily: candles(repeat(SPY_CYCLE, 16)) },
    // 59 returns: one short.
    NEW: { daily: candles(repeat(STOCK_CYCLE, 16).slice(0, 59)) },
  })

  await refreshBetas(db, me, client, ['NEW', 'GONE'], 'daily-1y', NOW)

  expect(stored(db)).toEqual([
    { symbol: 'NEW', lookback: 'daily-1y', beta: 1, fallback: 'one', computedOn: '2026-12-07' },
    { symbol: 'GONE', lookback: 'daily-1y', beta: 1, fallback: 'one', computedOn: '2026-12-07' },
  ])
})

test('a weekly or monthly preset short of history falls back to the daily preset, flagged', async () => {
  const { db, me } = setup()
  const { client } = historyClient({
    SPY: {
      daily: candles(repeat(SPY_CYCLE, 16)),
      weekly: candles(repeat(SPY_CYCLE, 13), 7 * DAY),
    },
    // 51 weekly returns, one short of the 52 the weekly preset needs.
    IREN: {
      daily: candles(repeat(STOCK_CYCLE, 16)),
      weekly: candles(repeat(STOCK_CYCLE, 13).slice(0, 51), 7 * DAY),
    },
  })

  await refreshBetas(db, me, client, ['IREN'], 'weekly-2y', NOW)

  expect(stored(db)).toEqual([
    { symbol: 'IREN', lookback: 'weekly-2y', beta: expect.closeTo(1.5, 10), fallback: 'daily', computedOn: '2026-12-07' },
  ])
})

test('SPX and XSP have a beta of exactly 1.0, with no history read', async () => {
  const { db, me } = setup()
  const { client, reads } = historyClient({})

  await refreshBetas(db, me, client, ['$SPX', '$XSP'], 'daily-1y', NOW)

  expect(reads).toEqual([])
  expect(stored(db)).toEqual([
    { symbol: '$SPX', lookback: 'daily-1y', beta: 1, fallback: null, computedOn: '2026-12-07' },
    { symbol: '$XSP', lookback: 'daily-1y', beta: 1, fallback: null, computedOn: '2026-12-07' },
  ])
})

test('NDX and RUT with no history of their own use QQQ and IWM', async () => {
  const { db, me } = setup()
  const { client } = historyClient({
    SPY: { daily: candles(repeat(SPY_CYCLE, 16)) },
    QQQ: { daily: candles(repeat(STOCK_CYCLE, 16)) },
  })

  await refreshBetas(db, me, client, ['$NDX', '$RUT'], 'daily-1y', NOW)

  expect(stored(db)).toEqual([
    { symbol: '$NDX', lookback: 'daily-1y', beta: expect.closeTo(1.5, 10), fallback: null, computedOn: '2026-12-07' },
    // IWM has no history here either, so RUT falls to 1.0.
    { symbol: '$RUT', lookback: 'daily-1y', beta: 1, fallback: 'one', computedOn: '2026-12-07' },
  ])
})

test('a benchmark that never moved says nothing: beta is 1.0, flagged', async () => {
  const { db, me } = setup()
  const { client } = historyClient({
    SPY: { daily: candles(Array.from({ length: 64 }, () => 0)) },
    IREN: { daily: candles(repeat(STOCK_CYCLE, 16)) },
  })

  await refreshBetas(db, me, client, ['IREN'], 'daily-1y', NOW)

  expect(stored(db)).toEqual([expect.objectContaining({ beta: 1, fallback: 'one' })])
})

test("a stock's returns are matched to SPY's by date, so a missing day does not shift them", async () => {
  const { db, me } = setup()
  const spy = candles(repeat(SPY_CYCLE, 16))
  const stock = candles(repeat(STOCK_CYCLE, 16))
  // Without day 30, the stock's close on day 31 is matched to SPY's on day 31, and the return
  // from day 29 to 31 is compared with SPY's over the same two days.
  const { client } = historyClient({
    SPY: { daily: spy },
    IREN: { daily: stock.filter((_, i) => i !== 30) },
  })

  await refreshBetas(db, me, client, ['IREN'], 'daily-1y', NOW)

  const [row] = stored(db)
  // Not exactly 1.5 (one two-day return replaces two one-day ones), but close; a shift by one day
  // would pair each stock return with the wrong SPY return and give a beta far from it.
  expect(row?.beta).toBeGreaterThan(1.4)
  expect(row?.beta).toBeLessThan(1.6)
})

test("the fixtures' IREN beta matches an independent regression", async () => {
  const { db, me } = setup()

  await refreshBetas(db, me, createFixtureSchwabClient(), ['IREN', 'SATA'], 'daily-1y', NOW)

  // numpy.polyfit(spy_returns, iren_returns, 1)[0] over the 251 daily returns of the fixture's
  // closes, matched by date (worked outside this code).
  expect(stored(db).find((r) => r.symbol === 'IREN')?.beta).toBeCloseTo(IREN_FIXTURE_BETA, 9)
  // SATA has 239 candles: under a year, but well over the 60 returns the daily preset needs.
  expect(stored(db).find((r) => r.symbol === 'SATA')).toEqual(
    expect.objectContaining({ fallback: null }),
  )
})

const IREN_FIXTURE_BETA = 4.0339507606612335

test("a Scenario's betas: the override wins without a read, the rest by each one's lookback", async () => {
  const { db, me } = setup()
  const portfolio = createPortfolio(db, me, { kind: 'simulated', name: 'Hedge' })
  const [scenario] = listScenarios(db, me, portfolio.id)
  if (!scenario) throw new Error('no starter Scenario')
  db.insert(schema.scenarioBetaOverride)
    .values({ userId: me, scenarioId: scenario.id, underlying: 'CIFR', beta: 4 })
    .run()
  setSetting(db, me, 'betaLookback', 'weekly-2y', { scope: 'underlying', underlying: 'SATA' })
  const { client, reads } = historyClient({
    SPY: { daily: candles(repeat(SPY_CYCLE, 16)), weekly: candles(repeat(SPY_CYCLE, 13), 7 * DAY) },
    IREN: { daily: candles(repeat(STOCK_CYCLE, 16)) },
    SATA: { weekly: candles(repeat(STOCK_CYCLE, 13), 7 * DAY) },
  })

  const betas = await betasForScenario(db, me, client, scenario.id, ['IREN', 'SATA', 'CIFR', '$XSP'], NOW)

  expect(betas).toEqual({
    IREN: { beta: expect.closeTo(1.5, 10), source: 'computed', lookback: 'daily-1y', fallback: null },
    SATA: { beta: expect.closeTo(1.5, 10), source: 'computed', lookback: 'weekly-2y', fallback: null },
    CIFR: { beta: 4, source: 'override' },
    $XSP: { beta: 1, source: 'computed', lookback: 'daily-1y', fallback: null },
  })
  expect(reads).not.toContain('CIFR daily')
})
