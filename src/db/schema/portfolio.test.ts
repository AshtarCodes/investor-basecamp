import { eq } from 'drizzle-orm'
import { expect, test } from 'vitest'

import { createTestDb, seedUser } from '../../../tests/db.ts'
import { user } from './auth.ts'
import { lossThreshold, portfolio, position, scenario, setting } from './portfolio.ts'

function insertPortfolio(db: ReturnType<typeof createTestDb>, userId: string, sourcePortfolioId?: string) {
  return db
    .insert(portfolio)
    .values({ userId, kind: 'simulated', name: 'Hedge', sourcePortfolioId })
    .returning()
    .get()
}

test('deleting a user deletes their Portfolios and the rows under them', () => {
  const db = createTestDb()
  const me = seedUser(db, 'me')
  const { id } = insertPortfolio(db, me)
  db.insert(position)
    .values({
      userId: me,
      portfolioId: id,
      instrument: 'SPY',
      underlying: 'SPY',
      assetType: 'equity',
      quantity: 10,
      totalCost: 6_000,
    })
    .run()
  db.insert(scenario)
    .values({ userId: me, portfolioId: id, name: 'Crash', spyMoves: [-20], ivShifts: [10], ivShiftMode: 'absolute' })
    .run()

  db.delete(user).where(eq(user.id, me)).run()

  expect(db.select().from(portfolio).all()).toEqual([])
  expect(db.select().from(position).all()).toEqual([])
  expect(db.select().from(scenario).all()).toEqual([])
})

test('deleting a source Portfolio keeps its copy and clears the link', () => {
  const db = createTestDb()
  const me = seedUser(db, 'me')
  const source = insertPortfolio(db, me)
  const copy = insertPortfolio(db, me, source.id)

  db.delete(portfolio).where(eq(portfolio.id, source.id)).run()

  expect(db.select().from(portfolio).all()).toEqual([
    expect.objectContaining({ id: copy.id, sourcePortfolioId: null }),
  ])
})

test('only an Account has a Schwab account hash, and an Account always has one', () => {
  const db = createTestDb()
  const me = seedUser(db, 'me')

  expect(() =>
    db.insert(portfolio).values({ userId: me, kind: 'account', name: 'Margin' }).run(),
  ).toThrow(/CHECK constraint/)
  expect(() =>
    db
      .insert(portfolio)
      .values({ userId: me, kind: 'simulated', name: 'Hedge', schwabAccountHash: 'H1' })
      .run(),
  ).toThrow(/CHECK constraint/)
})

test('a Portfolio has at most one Loss Threshold of its own and one per Underlying', () => {
  const db = createTestDb()
  const me = seedUser(db, 'me')
  const { id } = insertPortfolio(db, me)
  db.insert(lossThreshold)
    .values([
      { userId: me, portfolioId: id, unit: 'percent', value: 15 },
      { userId: me, portfolioId: id, underlying: 'IREN', unit: 'dollars', value: 5_000 },
    ])
    .run()

  expect(() =>
    db.insert(lossThreshold).values({ userId: me, portfolioId: id, unit: 'dollars', value: 1 }).run(),
  ).toThrow(/UNIQUE constraint/)
  expect(() =>
    db
      .insert(lossThreshold)
      .values({ userId: me, portfolioId: id, underlying: 'IREN', unit: 'percent', value: 1 })
      .run(),
  ).toThrow(/UNIQUE constraint/)
})

test("a setting's scope matches what it is set on", () => {
  const db = createTestDb()
  const me = seedUser(db, 'me')

  expect(() =>
    db
      .insert(setting)
      .values({ userId: me, scope: 'global', underlying: 'IREN', key: 'ivShiftMode', value: 'absolute' })
      .run(),
  ).toThrow(/CHECK constraint/)
  expect(() =>
    db.insert(setting).values({ userId: me, scope: 'portfolio', key: 'ivShiftMode', value: 'absolute' }).run(),
  ).toThrow(/CHECK constraint/)
})
