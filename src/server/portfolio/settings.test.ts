import { expect, test } from 'vitest'

import { createTestDb, seedUser } from '../../../tests/db.ts'
import { createPortfolio } from './portfolio.ts'
import { resolveSetting, setSetting } from './settings.ts'

test('a setting resolves Underlying, then Portfolio, then global, then its default', () => {
  const db = createTestDb()
  const me = seedUser(db, 'me')
  const account = createPortfolio(db, me, { kind: 'account', name: 'Margin', schwabAccountHash: 'H1' })
  const simulated = createPortfolio(db, me, { kind: 'simulated', name: 'Hedge' })
  const iren = { portfolioId: account.id, underlying: 'IREN' }

  expect(resolveSetting(db, me, 'betaLookback', iren)).toEqual({ value: 'daily-1y', scope: 'default' })

  setSetting(db, me, 'betaLookback', 'monthly-5y', { scope: 'global' })
  expect(resolveSetting(db, me, 'betaLookback', iren)).toEqual({ value: 'monthly-5y', scope: 'global' })

  setSetting(db, me, 'betaLookback', 'weekly-2y', { scope: 'portfolio', portfolioId: account.id })
  expect(resolveSetting(db, me, 'betaLookback', iren)).toEqual({ value: 'weekly-2y', scope: 'portfolio' })
  expect(resolveSetting(db, me, 'betaLookback', { portfolioId: simulated.id, underlying: 'IREN' })).toEqual({
    value: 'monthly-5y',
    scope: 'global',
  })

  setSetting(db, me, 'betaLookback', 'daily-1y', { scope: 'underlying', underlying: 'IREN' })
  expect(resolveSetting(db, me, 'betaLookback', iren)).toEqual({ value: 'daily-1y', scope: 'underlying' })
  // A per-Underlying setting applies to that Underlying in every Portfolio.
  expect(resolveSetting(db, me, 'betaLookback', { portfolioId: simulated.id, underlying: 'IREN' })).toEqual({
    value: 'daily-1y',
    scope: 'underlying',
  })
  expect(resolveSetting(db, me, 'betaLookback', { portfolioId: account.id, underlying: 'CIFR' })).toEqual({
    value: 'weekly-2y',
    scope: 'portfolio',
  })
})

test('setting a value again at the same scope replaces it', () => {
  const db = createTestDb()
  const me = seedUser(db, 'me')

  setSetting(db, me, 'ivShiftMode', 'proportional', { scope: 'global' })
  setSetting(db, me, 'ivShiftMode', 'absolute', { scope: 'global' })

  expect(resolveSetting(db, me, 'ivShiftMode', {})).toEqual({ value: 'absolute', scope: 'global' })
})

test('the P/L baseline is global or per Portfolio, never per Underlying', () => {
  const db = createTestDb()
  const me = seedUser(db, 'me')
  const portfolio = createPortfolio(db, me, { kind: 'simulated', name: 'Hedge' })
  setSetting(db, me, 'pnlBaseline', 'total-cost', { scope: 'portfolio', portfolioId: portfolio.id })

  expect(() =>
    setSetting(db, me, 'pnlBaseline', 'market-value', { scope: 'underlying', underlying: 'IREN' }),
  ).toThrow(/scope/)
  expect(resolveSetting(db, me, 'pnlBaseline', { portfolioId: portfolio.id, underlying: 'IREN' })).toEqual({
    value: 'total-cost',
    scope: 'portfolio',
  })
})

test("one user's settings never reach another's, and no one sets a setting on another's Portfolio", () => {
  const db = createTestDb()
  const me = seedUser(db, 'me')
  const other = seedUser(db, 'other')
  const theirs = createPortfolio(db, other, { kind: 'simulated', name: 'Theirs' })
  setSetting(db, other, 'ivShiftMode', 'proportional', { scope: 'global' })
  setSetting(db, other, 'ivShiftMode', 'proportional', { scope: 'underlying', underlying: 'IREN' })

  expect(resolveSetting(db, me, 'ivShiftMode', { underlying: 'IREN' })).toEqual({
    value: 'absolute',
    scope: 'default',
  })
  expect(() =>
    setSetting(db, me, 'ivShiftMode', 'absolute', { scope: 'portfolio', portfolioId: theirs.id }),
  ).toThrow(/No Portfolio/)
})
