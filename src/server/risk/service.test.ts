import { expect, test } from 'vitest'

import type { PricingEngine } from '#/server/pricing/engine.ts'
import type { BatchResult, PriceResult } from '#/server/pricing/protocol.gen.ts'
import { PricingError, type WorkerResults } from '#/server/pricing/worker-host.ts'
import { copyPortfolio, getPortfolio, listPortfolios } from '#/server/portfolio/portfolio.ts'
import { editScenario, listScenarios } from '#/server/portfolio/scenario.ts'
import { setSetting } from '#/server/portfolio/settings.ts'
import { createFixtureSchwabClient } from '#/server/schwab/fixture.ts'
import { syncAccounts } from '#/server/schwab/sync.ts'

import { createTestDb, seedUser } from '../../../tests/db.ts'
import { addTradeAtMark, compare, createShockListCache, portfolioValues, shockList } from './service.ts'

// The risk service on the fixture Schwab client and an in-memory database, with a fake worker:
// every option prices at its Mark under every Shock, so option Shock P/L is zero and only the
// plumbing around the worker is under test here. `service.engine.test.ts` runs the real worker.
// Expected values are read by hand off `src/server/schwab/fixtures/`.

// The IREN option quotes are from 14:45 to 14:46 UTC on 2026-10-26.
const NOW = new Date('2026-10-26T14:50:00Z')

const GREEKS = { delta: 0.4, gamma: 0.03, theta: -0.03, vega: 0.05, rho: 0.02 }

/** The Mark of a request body, read the way the worker would. */
function markOf(request: unknown): number {
  if (typeof request === 'object' && request !== null && 'mark' in request) {
    const { mark } = request
    if (typeof mark === 'object' && mark !== null && 'value' in mark && typeof mark.value === 'number') {
      return mark.value
    }
  }
  throw new Error('a request with no Mark')
}

/** Each batch contract's request and its number of Shocks. */
function contractsOf(body: unknown): { request: unknown; shocks: number }[] {
  if (typeof body !== 'object' || body === null || !('contracts' in body) || !Array.isArray(body.contracts)) {
    throw new Error('a batch with no contracts')
  }
  return body.contracts.map((c: { request: unknown; shocks: unknown[] }) => ({
    request: c.request,
    shocks: c.shocks.length,
  }))
}

/** A request body's contract strike. */
function strikeOf(request: unknown): number | undefined {
  if (typeof request === 'object' && request !== null && 'contract' in request) {
    const { contract } = request
    if (typeof contract === 'object' && contract !== null && 'strike' in contract && typeof contract.strike === 'number') {
      return contract.strike
    }
  }
  return undefined
}

/** `failStrike`: a contract at this strike is one the worker cannot model. */
function fakeEngine({ failStrike }: { failStrike?: number } = {}) {
  const asked = { price: 0, batch: 0 }
  const engine: PricingEngine = {
    async request(type, body) {
      const results: WorkerResults = {
        rate: { value: 0.0417, from: 'treasury-gov', curveDate: '2026-10-23' },
        dividends: { rule: 'none', dividends: [], rolled_forward: false },
        forward: { value: 772.3, from: 'parity-forward' },
        get price(): PriceResult {
          asked.price++
          if (strikeOf(body) === failStrike) throw new PricingError('model_error', 'no model for this root')
          return {
            price: markOf(body),
            iv: { value: 0.95, reason: null, residual: null },
            greeks: GREEKS,
            flags: [],
            cross_check: null,
            inputs: {
              borrow_rate: { value: 0, from: 'default' },
              continuous_yield: { value: 0, from: 'default' },
              dividends: [],
              forward: null,
              rate: { value: 0.0417, from: 'treasury-gov' },
              spot: { value: 1, from: 'fake' },
              volatility: { value: 0.95, from: 'fake' },
            },
            model: 'american_fd_cash_drop',
            remaining_life_years: 0.25,
            settlement_instant: '2027-01-15T21:00:00Z',
          }
        },
        get batch(): BatchResult {
          asked.batch++
          return {
            contracts: contractsOf(body).map((c) =>
              strikeOf(c.request) === failStrike
                ? { ok: false, error: { code: 'model_error', message: 'no model for this root' } }
                : {
                    ok: true,
                    iv: { value: 0.95, reason: null, residual: null },
                    flags: [],
                    prices: Array.from({ length: c.shocks }, () => markOf(c.request)),
                    shock_flags: [],
                  },
            ),
          }
        },
      }
      return results[type]
    },
  }
  return { engine, asked }
}

async function synced(engineOptions: { failStrike?: number } = {}) {
  const db = createTestDb()
  const me = seedUser(db, 'me')
  const schwab = createFixtureSchwabClient()
  await syncAccounts(db, me, schwab, NOW)
  const [first, second] = listPortfolios(db, me)
  if (!first || !second) throw new Error('Sync made no Accounts')
  const { engine, asked } = fakeEngine(engineOptions)
  const deps = { db, schwab, engine, shockListCache: createShockListCache() }
  return { db, me, deps, asked, first, second }
}

test("an Account's values: Marks and quotes, P/L against Total Cost, NLV from its Snapshot", async () => {
  const { me, deps, first } = await synced()

  const values = await portfolioValues(deps, me, first.id, NOW)

  expect(values).toEqual(
    expect.objectContaining({
      kind: 'account',
      name: 'Schwab …001',
      cash: 412.66,
      nlv: 19_466.5,
      nlvFrom: 'snapshot',
      // Not borrowing: no Margin Cushion.
      marginCushion: null,
      marginCallLevel: null,
      asOf: '2026-10-26T14:45:57.596Z',
      valuation: NOW.toISOString(),
    }),
  )
  const iren = values.underlyings.find((u) => u.symbol === 'IREN')
  expect(iren?.positions.map((p) => [p.instrument, p.price, p.marketValue, p.totalCost])).toEqual([
    ['IREN', 25.9001, expect.closeTo(9065.035, 6), expect.closeTo(10_996.03505, 6)],
    ['IREN  270115C00035000', 2.42, expect.closeTo(1694, 6), expect.closeTo(2770.25, 6)],
    ['IREN  280121C00060000', 4.75, expect.closeTo(-2850, 6), expect.closeTo(-3369, 6)],
  ])
  const call = iren?.positions[1]
  // P/L is market value less Total Cost, and its percent is of the Total Cost's size.
  expect(call?.pnl).toBeCloseTo(1694 - 2770.25, 6)
  expect(call?.pnlPercent).toBeCloseTo((100 * (1694 - 2770.25)) / 2770.25, 6)
  expect(call?.greeks).toEqual(GREEKS)
  expect(call?.iv).toBe(0.95)
  expect(iren?.positions[0]?.greeks).toBeNull()
  expect(iren?.marketValue).toBeCloseTo(9065.035 + 1694 - 2850, 6)
  expect(values.underlyings.map((u) => u.symbol)).toEqual(['IREN', 'SPY'])
  expect(values.unpriced).toEqual([
    expect.objectContaining({ instrument: 'SWVXX', reason: 'unsupported-asset-type' }),
  ])
})

test("a borrowing Account's Margin Cushion and margin-call level come from its Snapshot", async () => {
  const { me, deps, second } = await synced()

  const values = await portfolioValues(deps, me, second.id, NOW)

  // equity 4,518.89, requirement 4,083.79, owed 3,250.40: the fall to the call is 917.22, 6.75%
  // of the 13,590.89 NLV.
  expect(values.cash).toBeCloseTo(-3250.4, 6)
  expect(values.nlv).toBe(13_590.89)
  expect(values.marginCushion).toBeCloseTo(6.748_792_9, 6)
  expect(values.marginCallLevel).toBeCloseTo(12_673.669, 3)
  // Every option quote is from one session: the market's "as of" is the XSP put's, and the IREN
  // put, quoted three minutes earlier, is priced too.
  expect(values.asOf).toBe('2026-10-26T14:49:09.222Z')
  expect(values.unpriced).toEqual([])
  expect(values.underlyings.flatMap((u) => u.positions.map((p) => p.instrument))).toContain(
    'IREN  261120P00021000',
  )
})

test("a Simulated Portfolio's NLV is its Cash, its priced Positions' market value, and its unpriced ones at Total Cost", async () => {
  const { db, me, deps, first } = await synced()
  const copy = copyPortfolio(db, me, first.id, { name: 'Hedge' })
  const [scenario] = listScenarios(db, me, copy.id)

  const values = await portfolioValues(deps, me, copy.id, NOW)
  const list = await shockList(deps, me, copy.id, scenario.id, NOW)

  // 412.66 Cash + IREN 9,065.035 + SPY 9,894.43 + 1,694 − 2,850, and SWVXX at its 1,250.37 Total
  // Cost: a fresh copy is worth what its Account is, 19,466.50, to the cent.
  expect(values.nlv).toBeCloseTo(19_466.495, 6)
  expect(values.nlvFrom).toBe('cash-plus-market-value')
  expect(values.marginCushion).toBeNull()
  expect(values.unpriced).toEqual([
    expect.objectContaining({ instrument: 'SWVXX', totalCost: 1250.37, nlvAtTotalCost: true }),
  ])
  // It still adds no Shock P/L.
  expect(list.nlv).toBe(values.nlv)
  const swvxx = values.unpriced[0]
  expect(list.shocks.every((s) => !(swvxx.id in s.byPosition))).toBe(true)
})

test("an Account's unpriced Positions are in its Snapshot NLV already, not counted again", async () => {
  const { me, deps, first } = await synced()

  const values = await portfolioValues(deps, me, first.id, NOW)

  expect(values.nlv).toBe(19_466.5)
  expect(values.unpriced).toEqual([expect.objectContaining({ instrument: 'SWVXX', nlvAtTotalCost: false })])
})

test("a Hypothetical Trade at its Mark is paid from Cash, so the Simulated Portfolio's NLV holds", async () => {
  const { db, me, deps, first } = await synced()
  const copy = copyPortfolio(db, me, first.id, { name: 'Hedge' })
  const before = await portfolioValues(deps, me, copy.id, NOW)

  const put = await addTradeAtMark(deps, me, copy.id, { instrument: 'IREN  270115P00025000', quantity: 10 })
  const after = await portfolioValues(deps, me, copy.id, NOW)

  expect(after.cash).toBeCloseTo(412.66 - put.totalCost, 6)
  expect(after.nlv).toBeCloseTo(before.nlv, 6)
  expect(after.marketValue).toBeCloseTo(before.marketValue + put.totalCost, 6)
})

test('equities move linearly with their Beta-weighted Move under every Shock', async () => {
  const { db, me, deps, first } = await synced()
  const [scenario] = listScenarios(db, me, first.id)
  if (!scenario) throw new Error('no Scenario')

  const list = await shockList(deps, me, first.id, scenario.id, NOW)

  expect(list.shocks).toHaveLength(66)
  expect(list.scenario).toEqual(expect.objectContaining({ name: 'Market shock', ivShiftMode: 'absolute' }))
  const spyDown20 = list.shocks.find((s) => s.spyMove === -20 && s.ivShift === 0)
  const spyShares = list.positions.find((p) => p.instrument === 'SPY')
  // SPY's beta to itself is 1: 13 shares at 761.11 fall 20%.
  expect(list.underlyings.SPY?.beta).toBeCloseTo(1, 9)
  expect(spyDown20?.byPosition[spyShares!.id]).toBeCloseTo(-0.2 * 13 * 761.11, 6)
  // The fake worker prices every option at its Mark, so options add nothing.
  const iren = list.underlyings.IREN
  expect(spyDown20?.byUnderlying.IREN).toBeCloseTo(9065.035 * (iren.beta * -20) / 100, 6)
  expect(list.worst?.spyMove).toBe(-20)
  expect(list.nlv).toBe(19_466.5)
})

test("a Scenario runs only on its own Portfolio's Shock list, and only for its owner", async () => {
  const { db, me, deps, first, second } = await synced()
  const [scenario] = listScenarios(db, me, first.id)
  const other = seedUser(db, 'other')

  await expect(shockList(deps, me, second.id, scenario.id, NOW)).rejects.toThrow(/not a Scenario of/)
  await expect(shockList(deps, other, first.id, scenario.id, NOW)).rejects.toThrow(/No Portfolio/)
  await expect(portfolioValues(deps, other, first.id, NOW)).rejects.toThrow(/No Portfolio/)
  await expect(compare(deps, other, first.id, second.id, scenario.id, NOW)).rejects.toThrow(/No/)
})

test("Compare runs one of the two Portfolios' Scenarios with its owner's settings on both", async () => {
  const { db, me, deps, first, second } = await synced()
  const copy = copyPortfolio(db, me, first.id, { name: 'Hedge' })
  const [owned] = listScenarios(db, me, first.id)
  const [elsewhere] = listScenarios(db, me, second.id)
  setSetting(db, me, 'pnlBaseline', 'total-cost', { scope: 'portfolio', portfolioId: first.id })

  const result = await compare(deps, me, second.id, first.id, owned.id, NOW)

  expect(result.settingsFrom).toBe(first.id)
  expect(result.first.pnlBaseline).toBe('total-cost')
  expect(result.second.pnlBaseline).toBe('total-cost')
  await expect(compare(deps, me, first.id, copy.id, elsewhere.id, NOW)).rejects.toThrow(
    /not a Scenario of either/,
  )
})

test('a contract the worker cannot model keeps its market value, adds no Shock P/L, and is flagged', async () => {
  // The Jan 2027 35 call is the one the worker cannot model.
  const { db, me, deps, first } = await synced({ failStrike: 35 })
  const copy = copyPortfolio(db, me, first.id, { name: 'Hedge' })
  const [scenario] = listScenarios(db, me, copy.id)

  const values = await portfolioValues(deps, me, copy.id, NOW)
  const list = await shockList(deps, me, copy.id, scenario.id, NOW)

  const call = values.underlyings[0].positions.find((p) => p.instrument === 'IREN  270115C00035000')
  expect(call).toEqual(expect.objectContaining({ marketValue: 1694, greeks: null, flags: ['model-error'] }))
  // It is still in NLV, at its 1,694 market value; SWVXX is in at its 1,250.37 Total Cost.
  expect(values.nlv).toBeCloseTo(412.66 + 9065.035 + 9894.43 + 1694 - 2850 + 1250.37, 6)
  expect(list.nlv).toBe(values.nlv)
  const listed = list.positions.find((p) => p.instrument === 'IREN  270115C00035000')!
  expect(listed.flags).toEqual(['model-error'])
  expect(list.shocks.every((s) => !(listed.id in s.byPosition))).toBe(true)
})

test('a Shock list is priced once per Portfolio, Scenario and market data, until its inputs change', async () => {
  const { db, me, deps, asked, first } = await synced()
  const copy = copyPortfolio(db, me, first.id, { name: 'Hedge' })
  const [scenario] = listScenarios(db, me, copy.id)

  const before = await shockList(deps, me, copy.id, scenario.id, NOW)
  const again = await shockList(deps, me, copy.id, scenario.id, new Date(NOW.getTime() + 30_000))
  expect(asked.batch).toBe(1)
  expect(again).toEqual(before)

  await addTradeAtMark(deps, me, copy.id, { instrument: 'IREN  261120P00021000', quantity: 2 })
  const after = await shockList(deps, me, copy.id, scenario.id, NOW)
  expect(asked.batch).toBe(2)
  expect(after.positions).toHaveLength(before.positions.length + 1)

  // A rename shows, and a new New York day prices again even on the same market data.
  editScenario(db, me, scenario.id, { name: 'Crash' })
  expect((await shockList(deps, me, copy.id, scenario.id, NOW)).scenario.name).toBe('Crash')
  await shockList(deps, me, copy.id, scenario.id, new Date('2026-10-27T14:50:00Z'))
  expect(asked.batch).toBe(4)
})

test("a Hypothetical Trade is added at its Mark, so its P/L starts at zero, and never to an Account", async () => {
  const { db, me, deps, first } = await synced()
  const copy = copyPortfolio(db, me, first.id, { name: 'Hedge' })

  const added = await addTradeAtMark(deps, me, copy.id, { instrument: 'IREN  261120P00021000', quantity: 2 })
  const shares = await addTradeAtMark(deps, me, copy.id, { instrument: 'SATA', quantity: -10, totalCost: -900 })

  // The Nov 21 put's Mark is 1.18: 2 contracts of 100 cost 236.
  expect(added).toEqual(
    expect.objectContaining({
      underlying: 'IREN',
      assetType: 'option',
      multiplier: 100,
      totalCost: expect.closeTo(236, 9),
      hypothetical: true,
    }),
  )
  expect(shares).toEqual(expect.objectContaining({ assetType: 'equity', underlying: 'SATA', totalCost: -900 }))
  await expect(
    addTradeAtMark(deps, me, first.id, { instrument: 'IREN  261120P00021000', quantity: 1 }),
  ).rejects.toThrow(/Simulated Portfolio/)
  await expect(addTradeAtMark(deps, me, copy.id, { instrument: 'NOPE', quantity: 1 })).rejects.toThrow(
    /no quote/,
  )
  expect(getPortfolio(db, me, first.id)?.positions.some((p) => p.hypothetical)).toBe(false)
})
