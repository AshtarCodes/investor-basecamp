// The pricing service on the real `pricing-worker`, so it is tagged `engine` and left out of the
// default run: `pnpm test:engine`. The worker's Treasury cache is seeded with the engine's
// October 2026 curve, so no test reaches Treasury.gov. These are the issue's "Done when" checks.

import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, expect, test } from 'vitest'

import { addHypotheticalTrade, setLossThreshold } from '#/server/portfolio/edits.ts'
import { copyPortfolio, createPortfolio, listPortfolios } from '#/server/portfolio/portfolio.ts'
import { editScenario, listScenarios, setBetaOverride } from '#/server/portfolio/scenario.ts'
import { createWorkerHost } from '#/server/pricing/worker-host.ts'
import { createFixtureSchwabClient } from '#/server/schwab/fixture.ts'
import { syncAccounts } from '#/server/schwab/sync.ts'
import type { SchwabClient } from '#/server/schwab/client.ts'
import type { SchwabQuote } from '#/server/schwab/types.ts'

import { createTestDb, seedUser } from '../../../tests/db.ts'
import { addTradeAtMark, compare, createShockListCache, portfolioValues, shockList } from './service.ts'

const cache = mkdtempSync(join(tmpdir(), 'treasury-'))
copyFileSync('packages/pricing-engine/tests/fixtures/treasury-202610.xml', join(cache, 'treasury-202610.xml'))
// The default pool of 4, as the server runs it.
const engine = createWorkerHost({
  command: 'uv',
  args: ['run', '--project', 'packages/pricing-engine', 'pricing-worker'],
  env: { ...process.env, PRICING_TREASURY_CACHE: cache },
})
afterAll(async () => {
  await engine.stop()
  rmSync(cache, { recursive: true })
})

// Account …001's IREN options were quoted at 14:45 to 14:46 UTC on 2026-10-26.
const NOW = new Date('2026-10-26T14:50:00Z')

async function synced(schwab: SchwabClient = createFixtureSchwabClient()) {
  const db = createTestDb()
  const me = seedUser(db, 'me')
  await syncAccounts(db, me, schwab, NOW)
  const [account] = listPortfolios(db, me)
  const [scenario] = listScenarios(db, me, account.id)
  const deps = { db, schwab, engine, shockListCache: createShockListCache() }
  return { db, me, deps, account: account, scenario: scenario }
}

test('a zero Shock is zero: every Position is worth its market value', { tags: ['engine'] }, async () => {
  const { me, deps, account, scenario } = await synced()

  const list = await shockList(deps, me, account.id, scenario.id, NOW)

  // IREN, SPY and two IREN calls are priced; SWVXX is listed unpriced.
  expect(list.positions).toHaveLength(4)
  expect(list.unpriced.map((p) => p.instrument)).toEqual(['SWVXX'])
  const zero = list.shocks.find((s) => s.spyMove === 0 && s.ivShift === 0)
  expect(Object.keys(zero!.byPosition)).toHaveLength(4)
  for (const pnl of Object.values(zero!.byPosition)) expect(Math.abs(pnl)).toBeLessThan(0.01)
  expect(Math.abs(zero!.total)).toBeLessThan(0.01)
  // And a real Shock is not: SPY down 20% loses money on this long book.
  expect(list.worst!.total).toBeLessThan(-1000)
  expect(list.worst!.spyMove).toBe(-20)
})

test('a move past -99% is clamped and flagged, and priced at -99%', { tags: ['engine'] }, async () => {
  const { db, me, deps, account, scenario } = await synced()
  // Beta 6: SPY -20% is IREN -120%, clamped; SPY -15% is IREN -90%, not.
  setBetaOverride(db, me, scenario.id, 'IREN', 6)

  const list = await shockList(deps, me, account.id, scenario.id, NOW)

  const at = (spyMove: number) => list.shocks.find((s) => s.spyMove === spyMove && s.ivShift === 0)!
  expect(at(-20).clamped).toEqual(['IREN'])
  expect(at(-20).moves.IREN).toBe(-99)
  expect(at(-15).clamped).toEqual([])
  expect(at(-15).moves.IREN).toBeCloseTo(-90, 9)
  expect(list.underlyings.IREN).toEqual(expect.objectContaining({ beta: 6, source: 'override' }))
  // 350 IREN shares at 25.9001 lose 99%.
  const shares = list.positions.find((p) => p.instrument === 'IREN')!
  expect(at(-20).byPosition[shares.id]).toBeCloseTo(-0.99 * 350 * 25.9001, 6)
})

test('a breach matches the Loss Threshold, for the Portfolio and an Underlying', { tags: ['engine'] }, async () => {
  const { db, me, deps, account, scenario } = await synced()
  // 10% of the 19,466.50 NLV is 1,946.65; IREN may lose 2,500.
  setLossThreshold(db, me, account.id, { underlying: null, unit: 'percent', value: 10 })
  setLossThreshold(db, me, account.id, { underlying: 'IREN', unit: 'dollars', value: 2_500 })

  const list = await shockList(deps, me, account.id, scenario.id, NOW)

  expect(list.lossThresholds).toEqual([
    { underlying: null, unit: 'percent', value: 10, dollars: expect.closeTo(1946.65, 9) },
    { underlying: 'IREN', unit: 'dollars', value: 2_500, dollars: 2_500 },
  ])
  for (const shock of list.shocks) {
    expect(shock.breaches.portfolio).toBe(shock.total < -1946.65)
    expect(shock.breaches.underlyings.includes('IREN')).toBe(shock.byUnderlying.IREN < -2_500)
  }
  // The grid has both: Shocks over the threshold and Shocks within it.
  expect(list.shocks.some((s) => s.breaches.portfolio)).toBe(true)
  expect(list.shocks.some((s) => !s.breaches.portfolio)).toBe(true)
})

test("Compare's difference equals the two Shock lists subtracted", { tags: ['engine'] }, async () => {
  const { db, me, deps, account, scenario } = await synced()
  const hedge = copyPortfolio(db, me, account.id, { name: 'Put hedge' })
  await addTradeAtMark(deps, me, hedge.id, { instrument: 'IREN  261120P00021000', quantity: 5 })

  const result = await compare(deps, me, account.id, hedge.id, scenario.id, NOW)

  expect(result.settingsFrom).toBe(account.id)
  expect(result.difference).toHaveLength(66)
  for (const [i, delta] of result.difference.entries()) {
    const first = result.first.shocks[i]
    const second = result.second.shocks[i]
    expect([delta.spyMove, delta.ivShift]).toEqual([first.spyMove, first.ivShift])
    expect(delta.total).toBeCloseTo(second.total - first.total, 9)
    expect(delta.byUnderlying.SPY).toBeCloseTo(second.byUnderlying.SPY - first.byUnderlying.SPY, 9)
  }
  // The puts gain in the crash: the hedge loses less.
  const crash = result.difference.find((d) => d.spyMove === -20 && d.ivShift === 0)!
  expect(crash.total).toBeGreaterThan(0)
})

test('a Hypothetical Trade changes only its Simulated Portfolio', { tags: ['engine'] }, async () => {
  const { db, me, deps, account, scenario } = await synced()
  const hedge = copyPortfolio(db, me, account.id, { name: 'Put hedge' })
  const [hedgeScenario] = listScenarios(db, me, hedge.id)
  const accountBefore = await shockList(deps, me, account.id, scenario.id, NOW)
  const hedgeBefore = await shockList(deps, me, hedge.id, hedgeScenario.id, NOW)
  const valuesBefore = await portfolioValues(deps, me, account.id, NOW)

  await addTradeAtMark(deps, me, hedge.id, { instrument: 'IREN  261120P00021000', quantity: 5 })

  const accountAfter = await shockList(deps, me, account.id, scenario.id, NOW)
  const hedgeAfter = await shockList(deps, me, hedge.id, hedgeScenario.id, NOW)
  expect(accountAfter.shocks.map((s) => s.total)).toEqual(accountBefore.shocks.map((s) => s.total))
  expect(accountAfter.positions).toEqual(accountBefore.positions)
  expect((await portfolioValues(deps, me, account.id, NOW)).underlyings).toEqual(valuesBefore.underlyings)
  expect(hedgeAfter.positions).toHaveLength(hedgeBefore.positions.length + 1)
  const crash = (list: typeof hedgeAfter) => list.shocks.find((s) => s.spyMove === -20 && s.ivShift === 0)!.total
  expect(crash(hedgeAfter)).toBeGreaterThan(crash(hedgeBefore))
})

test("portfolio values carry each option's Mark-implied IV and Greeks", { tags: ['engine'] }, async () => {
  const { me, deps, account } = await synced()

  const values = await portfolioValues(deps, me, account.id, NOW)

  const options = values.underlyings.flatMap((u) => u.positions).filter((p) => p.assetType === 'option')
  expect(options).toHaveLength(2)
  for (const option of options) {
    expect(option.iv).toBeGreaterThan(0.5)
    expect(option.greeks?.delta).toBeGreaterThan(0)
    expect(option.greeks?.vega).toBeGreaterThan(0)
  }
})

// ---------------------------------------------------------------------------------------------
// 50 Positions by 66 Shocks under 1 s (the issue's bar).

/**
 * The fixture client, answering a quote for every IREN and SATA contract in the fixture chains
 * from its chain row, all at one quoteTime so none is stale: 42 IREN and 8 SATA contracts.
 */
async function chainQuotingClient() {
  const fixture = createFixtureSchwabClient()
  const quoteTime = Date.parse('2026-10-26T14:46:00Z')
  const made = new Map<string, SchwabQuote>()
  for (const underlying of ['IREN', 'SATA']) {
    const chain = await fixture.chain({ symbol: underlying })
    for (const map of [chain.callExpDateMap, chain.putExpDateMap]) {
      for (const byStrike of Object.values(map)) {
        for (const [row] of Object.values(byStrike)) {
          if (!row?.mark) continue
          made.set(row.symbol, {
            assetMainType: 'OPTION',
            symbol: row.symbol,
            quote: { mark: row.mark, underlyingPrice: chain.underlyingPrice ?? undefined, quoteTime },
            reference: { exerciseType: 'A', multiplier: 100, underlying },
          })
        }
      }
    }
  }
  const schwab: SchwabClient = {
    ...fixture,
    async quotes(symbols, fields) {
      const found = await fixture.quotes(symbols.filter((s) => !made.has(s)), fields)
      for (const symbol of symbols) {
        const quote = made.get(symbol)
        if (quote) found[symbol] = quote
      }
      return found
    },
  }
  return { schwab, symbols: [...made.keys()] }
}

test('a 50 Position by 66 Shock list returns in under 1 s', { tags: ['engine'] }, async () => {
  const client = await chainQuotingClient()
  expect(client.symbols).toHaveLength(50)
  const db = createTestDb()
  const me = seedUser(db, 'me')
  const book = createPortfolio(db, me, { kind: 'simulated', name: 'Fifty' })
  for (const [i, instrument] of client.symbols.entries()) {
    addHypotheticalTrade(db, me, book.id, {
      instrument,
      underlying: instrument.slice(0, 6).trim(),
      assetType: 'option',
      quantity: i % 3 === 0 ? -2 : 1,
      multiplier: 100,
      totalCost: 100,
    })
  }
  const [scenario] = listScenarios(db, me, book.id)
  const deps = { db, schwab: client.schwab, engine, shockListCache: createShockListCache() }
  // Warm: the worker's pool, the stored betas and the Treasury curve.
  const warm = await shockList(deps, me, book.id, scenario.id, NOW)
  expect(warm.positions).toHaveLength(50)
  expect(warm.unpriced).toEqual([])

  // An edit prices the Shock list again, past the cache.
  editScenario(db, me, scenario.id, { daysForward: 1 })
  const started = performance.now()
  const list = await shockList(deps, me, book.id, scenario.id, NOW)
  const elapsed = performance.now() - started

  console.info(`50 Positions by 66 Shocks: ${elapsed.toFixed(0)} ms`)
  expect(list.shocks).toHaveLength(66)
  expect(Object.keys(list.shocks[0].byPosition)).toHaveLength(50)
  expect(elapsed).toBeLessThan(1000)
})
