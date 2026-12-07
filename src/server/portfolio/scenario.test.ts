import { expect, test } from 'vitest'

import { createTestDb, seedUser } from '../../../tests/db.ts'
import { resolveBeta } from './beta.ts'
import { createPortfolio } from './portfolio.ts'
import { clearBetaOverride, editScenario, getScenario, listScenarios, setBetaOverride } from './scenario.ts'

function starter() {
  const db = createTestDb()
  const me = seedUser(db, 'me')
  const portfolio = createPortfolio(db, me, { kind: 'simulated', name: 'Miners' })
  const [scenario] = listScenarios(db, me, portfolio.id)
  if (!scenario) throw new Error('no starter Scenario')
  return { db, me, portfolio, scenario }
}

test('editing a Scenario changes only the fields given, and sorts and dedupes the axes', () => {
  const { db, me, scenario } = starter()

  editScenario(db, me, scenario.id, { spyMoves: [5, -30, 0, 5], daysForward: 14 })

  expect(getScenario(db, me, scenario.id)).toEqual(
    expect.objectContaining({
      name: 'Market shock',
      spyMoves: [-30, 0, 5],
      ivShifts: [-10, -5, 0, 5, 10, 20],
      ivShiftMode: 'absolute',
      daysForward: 14,
    }),
  )
})

test('a Scenario holds at most 200 Shocks', () => {
  const { db, me, scenario } = starter()
  const spyMoves = Array.from({ length: 21 }, (_, i) => i - 10)
  const ivShifts = Array.from({ length: 10 }, (_, i) => i)

  // 21 SPY moves by 10 IV Shifts is 210 Shocks.
  expect(() => editScenario(db, me, scenario.id, { spyMoves, ivShifts })).toThrow(/200 Shocks/)
  // 20 by 10 is the maximum.
  editScenario(db, me, scenario.id, { spyMoves: spyMoves.slice(1), ivShifts })
  expect(getScenario(db, me, scenario.id)?.spyMoves).toHaveLength(20)
})

test('a Scenario edit refuses moves SPY cannot make and an impossible horizon', () => {
  const { db, me, scenario } = starter()

  expect(() => editScenario(db, me, scenario.id, { spyMoves: [-100] })).toThrow(/above -100/)
  expect(() => editScenario(db, me, scenario.id, { spyMoves: [] })).toThrow(/at least one/)
  expect(() => editScenario(db, me, scenario.id, { ivShifts: [Number.NaN] })).toThrow(/finite/)
  expect(() => editScenario(db, me, scenario.id, { daysForward: 1.5 })).toThrow(/whole/)
  expect(() => editScenario(db, me, scenario.id, { daysForward: -1 })).toThrow(/whole/)
  expect(() => editScenario(db, me, scenario.id, { name: '  ' })).toThrow(/name/)
})

test("one user cannot edit another user's Scenario or its beta overrides", () => {
  const { db, scenario } = starter()
  const other = seedUser(db, 'other')

  expect(() => editScenario(db, other, scenario.id, { daysForward: 3 })).toThrow(/No Scenario/)
  expect(() => setBetaOverride(db, other, scenario.id, 'IREN', 2)).toThrow(/No Scenario/)
  expect(() => clearBetaOverride(db, other, scenario.id, 'IREN')).toThrow(/No Scenario/)
})

test('a beta override replaces the beta inside its Scenario until it is cleared', () => {
  const { db, me, scenario } = starter()

  setBetaOverride(db, me, scenario.id, 'IREN', 2.5)
  setBetaOverride(db, me, scenario.id, 'IREN', 3.1)
  expect(resolveBeta(db, me, scenario.id, 'IREN')).toEqual({ beta: 3.1, source: 'override' })

  clearBetaOverride(db, me, scenario.id, 'IREN')
  expect(resolveBeta(db, me, scenario.id, 'IREN')).toEqual(
    expect.objectContaining({ beta: 1, source: 'missing' }),
  )
})

test('a beta override must be a finite number', () => {
  const { db, me, scenario } = starter()

  expect(() => setBetaOverride(db, me, scenario.id, 'IREN', Number.POSITIVE_INFINITY)).toThrow(/finite/)
})

test('switching the IV Shift mode with no new IV Shifts starts the default axis for that mode', () => {
  const { db, me, scenario } = starter()

  editScenario(db, me, scenario.id, { ivShiftMode: 'proportional' })
  expect(getScenario(db, me, scenario.id)?.ivShifts).toEqual([-50, -25, 0, 25, 50, 100])

  editScenario(db, me, scenario.id, { ivShiftMode: 'absolute', ivShifts: [0, 15] })
  expect(getScenario(db, me, scenario.id)?.ivShifts).toEqual([0, 15])
})
