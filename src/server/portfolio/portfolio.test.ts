import { expect, test } from 'vitest'

import * as schema from '#/db/schema/index.ts'

import { createTestDb, seedUser } from '../../../tests/db.ts'
import { copyPortfolio, createPortfolio, getPortfolio, listPortfolios } from './portfolio.ts'
import { listScenarios } from './scenario.ts'
import { resolveSetting, setSetting } from './settings.ts'

test('with a proportional IV Shift mode, the starter Scenario uses the proportional axis', () => {
  const db = createTestDb()
  const me = seedUser(db, 'me')
  setSetting(db, me, 'ivShiftMode', 'proportional', { scope: 'global' })

  const portfolio = createPortfolio(db, me, { kind: 'simulated', name: 'Miners' })

  expect(listScenarios(db, me, portfolio.id)).toEqual([
    expect.objectContaining({
      name: 'Market shock',
      ivShifts: [-50, -25, 0, 25, 50, 100],
      ivShiftMode: 'proportional',
    }),
  ])
})

test("a copy carries its source's Portfolio settings", () => {
  const db = createTestDb()
  const me = seedUser(db, 'me')
  const source = createPortfolio(db, me, { kind: 'simulated', name: 'Source' })
  setSetting(db, me, 'pnlBaseline', 'total-cost', { scope: 'portfolio', portfolioId: source.id })

  const copy = copyPortfolio(db, me, source.id, { name: 'Copy' })

  expect(resolveSetting(db, me, 'pnlBaseline', { portfolioId: copy.id })).toEqual({
    value: 'total-cost',
    scope: 'portfolio',
  })
})

test("one user cannot read or copy another user's Portfolios and Scenarios", () => {
  const db = createTestDb()
  const me = seedUser(db, 'me')
  const other = seedUser(db, 'other')
  const mine = createPortfolio(db, me, { kind: 'simulated', name: 'Mine' })
  const theirs = createPortfolio(db, other, { kind: 'simulated', name: 'Theirs' })

  expect(listPortfolios(db, me).map((p) => p.name)).toEqual(['Mine'])
  expect(getPortfolio(db, me, theirs.id)).toBeUndefined()
  expect(listScenarios(db, me, theirs.id)).toEqual([])
  expect(() => copyPortfolio(db, me, theirs.id, { name: 'Stolen' })).toThrow(/No Portfolio/)
  expect(listPortfolios(db, me).map((p) => p.name)).toEqual(['Mine'])
  expect(getPortfolio(db, other, mine.id)).toBeUndefined()
})

test('a new Portfolio starts with the "Market shock" Scenario on the default grid', () => {
  const db = createTestDb()
  const me = seedUser(db, 'me')

  const portfolio = createPortfolio(db, me, { kind: 'simulated', name: 'Hedge ideas' })

  expect(listScenarios(db, me, portfolio.id)).toEqual([
    expect.objectContaining({
      name: 'Market shock',
      spyMoves: [-20, -15, -10, -7.5, -5, -2.5, 0, 2.5, 5, 10, 15],
      ivShifts: [-10, -5, 0, 5, 10, 20],
      ivShiftMode: 'absolute',
      daysForward: 0,
      betaOverrides: [],
    }),
  ])
})

test('copying a Portfolio makes a Simulated Portfolio with its Positions, Cash, Loss Thresholds and Scenarios', () => {
  const db = createTestDb()
  const me = seedUser(db, 'me')
  const account = createPortfolio(db, me, {
    kind: 'account',
    name: 'Schwab margin',
    schwabAccountHash: 'HASH1',
    cash: -12_500,
  })
  // No write functions for these exist yet (issues 03 and 05), so seed rows.
  db.insert(schema.position)
    .values([
      {
        userId: me,
        portfolioId: account.id,
        instrument: 'IREN',
        underlying: 'IREN',
        assetType: 'equity',
        quantity: 300,
        totalCost: 9_000,
      },
      {
        userId: me,
        portfolioId: account.id,
        instrument: 'IREN  270115C00055000',
        underlying: 'IREN',
        assetType: 'option',
        quantity: -2,
        multiplier: 100,
        totalCost: -600,
      },
    ])
    .run()
  db.insert(schema.lossThreshold)
    .values([
      { userId: me, portfolioId: account.id, unit: 'percent', value: 15 },
      { userId: me, portfolioId: account.id, underlying: 'IREN', unit: 'dollars', value: 5_000 },
    ])
    .run()
  const [starter] = listScenarios(db, me, account.id)
  db.insert(schema.scenarioBetaOverride)
    .values({ userId: me, scenarioId: starter.id, underlying: 'IREN', beta: 2.5 })
    .run()

  const copy = copyPortfolio(db, me, account.id, { name: 'Put hedge' })

  const copied = getPortfolio(db, me, copy.id)
  expect(copied).toEqual(
    expect.objectContaining({
      kind: 'simulated',
      name: 'Put hedge',
      sourcePortfolioId: account.id,
      schwabAccountHash: null,
      cash: -12_500,
      lastSyncedAt: null,
      positions: [
        expect.objectContaining({
          instrument: 'IREN',
          underlying: 'IREN',
          assetType: 'equity',
          quantity: 300,
          multiplier: 1,
          totalCost: 9_000,
          hypothetical: false,
        }),
        expect.objectContaining({
          instrument: 'IREN  270115C00055000',
          underlying: 'IREN',
          assetType: 'option',
          quantity: -2,
          multiplier: 100,
          totalCost: -600,
          hypothetical: false,
        }),
      ],
      lossThresholds: [
        { underlying: null, unit: 'percent', value: 15 },
        { underlying: 'IREN', unit: 'dollars', value: 5_000 },
      ],
    }),
  )
  const sourceIds = getPortfolio(db, me, account.id)?.positions.map((p) => p.id)
  expect(copied?.positions.map((p) => p.id)).not.toContain(sourceIds?.[0])

  const copiedScenarios = listScenarios(db, me, copy.id)
  expect(copiedScenarios).toEqual([
    expect.objectContaining({
      name: 'Market shock',
      spyMoves: starter.spyMoves,
      ivShifts: starter.ivShifts,
      ivShiftMode: starter.ivShiftMode,
      daysForward: starter.daysForward,
      betaOverrides: [{ underlying: 'IREN', beta: 2.5 }],
    }),
  ])
  expect(copiedScenarios[0].id).not.toBe(starter.id)
})
