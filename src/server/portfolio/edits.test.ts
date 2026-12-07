import { expect, test } from 'vitest'

import { createTestDb, seedUser } from '../../../tests/db.ts'
import {
  addHypotheticalTrade,
  clearLossThreshold,
  removeHypotheticalTrade,
  setCash,
  setLossThreshold,
} from './edits.ts'
import { copyPortfolio, createPortfolio, getPortfolio } from './portfolio.ts'

function book() {
  const db = createTestDb()
  const me = seedUser(db, 'me')
  const account = createPortfolio(db, me, {
    kind: 'account',
    name: 'Schwab …001',
    schwabAccountHash: 'HASH1',
    cash: 412.66,
  })
  const simulated = createPortfolio(db, me, { kind: 'simulated', name: 'Hedge', cash: 1_000 })
  return { db, me, account, simulated }
}

const PUT = {
  instrument: 'IREN  261120P00021000',
  underlying: 'IREN',
  assetType: 'option',
  quantity: 2,
  multiplier: 100,
  totalCost: 236,
} as const

test("a Simulated Portfolio's Cash is set by hand; an Account's comes only from Sync", () => {
  const { db, me, account, simulated } = book()

  setCash(db, me, simulated.id, -2_500)

  expect(getPortfolio(db, me, simulated.id)?.cash).toBe(-2_500)
  expect(() => setCash(db, me, account.id, 0)).toThrow(/Account/)
  expect(() => setCash(db, me, simulated.id, Number.NaN)).toThrow(/finite/)
  expect(getPortfolio(db, me, account.id)?.cash).toBe(412.66)
})

test('a Loss Threshold is set for the Portfolio or one Underlying, replaced, and cleared', () => {
  const { db, me, account } = book()

  setLossThreshold(db, me, account.id, { underlying: null, unit: 'percent', value: 12 })
  setLossThreshold(db, me, account.id, { underlying: 'IREN', unit: 'dollars', value: 3_000 })
  setLossThreshold(db, me, account.id, { underlying: null, unit: 'percent', value: 10 })

  expect(getPortfolio(db, me, account.id)?.lossThresholds).toEqual([
    { underlying: null, unit: 'percent', value: 10 },
    { underlying: 'IREN', unit: 'dollars', value: 3_000 },
  ])

  clearLossThreshold(db, me, account.id, { underlying: 'IREN' })
  expect(getPortfolio(db, me, account.id)?.lossThresholds).toEqual([
    { underlying: null, unit: 'percent', value: 10 },
  ])
})

test('a Loss Threshold is a positive amount', () => {
  const { db, me, account } = book()

  expect(() =>
    setLossThreshold(db, me, account.id, { underlying: null, unit: 'dollars', value: 0 }),
  ).toThrow(/positive/)
  expect(() =>
    setLossThreshold(db, me, account.id, { underlying: null, unit: 'percent', value: Number.NaN }),
  ).toThrow(/positive/)
})

test('a Hypothetical Trade is added to and removed from a Simulated Portfolio only', () => {
  const { db, me, account, simulated } = book()

  const added = addHypotheticalTrade(db, me, simulated.id, PUT)

  expect(getPortfolio(db, me, simulated.id)?.positions).toEqual([
    expect.objectContaining({ ...PUT, id: added.id, hypothetical: true }),
  ])
  expect(() => addHypotheticalTrade(db, me, account.id, PUT)).toThrow(/Simulated Portfolio/)
  expect(getPortfolio(db, me, account.id)?.positions).toEqual([])

  removeHypotheticalTrade(db, me, simulated.id, added.id)
  expect(getPortfolio(db, me, simulated.id)?.positions).toEqual([])
})

test("a Hypothetical Trade is paid from the Simulated Portfolio's Cash, and removing it refunds the Cash", () => {
  const { db, me, simulated } = book()

  // 1,000 Cash: buying the 236 put pays 236; selling a call for a 150 credit receives 150.
  const put = addHypotheticalTrade(db, me, simulated.id, PUT)
  expect(getPortfolio(db, me, simulated.id)?.cash).toBeCloseTo(764, 9)
  const call = addHypotheticalTrade(db, me, simulated.id, {
    ...PUT,
    instrument: 'IREN  270115C00035000',
    quantity: -1,
    totalCost: -150,
  })
  expect(getPortfolio(db, me, simulated.id)?.cash).toBeCloseTo(914, 9)

  removeHypotheticalTrade(db, me, simulated.id, put.id)
  expect(getPortfolio(db, me, simulated.id)?.cash).toBeCloseTo(1_150, 9)
  removeHypotheticalTrade(db, me, simulated.id, call.id)
  expect(getPortfolio(db, me, simulated.id)?.cash).toBeCloseTo(1_000, 9)
})

test("a refused Hypothetical Trade leaves the Cash as it was", () => {
  const { db, me, simulated } = book()

  expect(() => addHypotheticalTrade(db, me, simulated.id, { ...PUT, quantity: 0 })).toThrow(/quantity/)
  expect(() => removeHypotheticalTrade(db, me, simulated.id, 'nope')).toThrow(/No Hypothetical Trade/)

  expect(getPortfolio(db, me, simulated.id)?.cash).toBe(1_000)
})

test("a Position is removed as a Hypothetical Trade only from its own Portfolio", () => {
  const { db, me, simulated } = book()
  addHypotheticalTrade(db, me, simulated.id, PUT)
  const copy = copyPortfolio(db, me, simulated.id, { name: 'Copy' })
  const [copied] = getPortfolio(db, me, copy.id)?.positions ?? []
  if (!copied) throw new Error('nothing copied')

  // A Hypothetical Trade stays one in a copy; another Portfolio's id is refused.
  expect(copied.hypothetical).toBe(true)
  expect(() => removeHypotheticalTrade(db, me, simulated.id, copied.id)).toThrow(/No Hypothetical Trade/)
  expect(getPortfolio(db, me, copy.id)?.positions).toHaveLength(1)
})

test('a Hypothetical Trade has a non-zero finite quantity and a finite Total Cost', () => {
  const { db, me, simulated } = book()

  expect(() => addHypotheticalTrade(db, me, simulated.id, { ...PUT, quantity: 0 })).toThrow(/quantity/)
  expect(() =>
    addHypotheticalTrade(db, me, simulated.id, { ...PUT, totalCost: Number.POSITIVE_INFINITY }),
  ).toThrow(/finite/)
})

test("one user cannot edit another user's Portfolio", () => {
  const { db, simulated } = book()
  const other = seedUser(db, 'other')

  expect(() => setCash(db, other, simulated.id, 1)).toThrow(/No Portfolio/)
  expect(() =>
    setLossThreshold(db, other, simulated.id, { underlying: null, unit: 'percent', value: 5 }),
  ).toThrow(/No Portfolio/)
  expect(() => clearLossThreshold(db, other, simulated.id, { underlying: null })).toThrow(/No Portfolio/)
  expect(() => addHypotheticalTrade(db, other, simulated.id, PUT)).toThrow(/No Portfolio/)
  expect(() => removeHypotheticalTrade(db, other, simulated.id, 'x')).toThrow(/No Portfolio/)
})
