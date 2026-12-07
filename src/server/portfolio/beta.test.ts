import { expect, test } from 'vitest'

import * as schema from '#/db/schema/index.ts'

import { createTestDb, seedUser } from '../../../tests/db.ts'
import { resolveBeta } from './beta.ts'
import { createPortfolio } from './portfolio.ts'
import { listScenarios } from './scenario.ts'
import { setSetting } from './settings.ts'

function setup() {
  const db = createTestDb()
  const me = seedUser(db, 'me')
  const portfolio = createPortfolio(db, me, { kind: 'simulated', name: 'Hedge' })
  const [scenario] = listScenarios(db, me, portfolio.id)
  // Issue 04 computes and stores betas; seed what it would write.
  db.insert(schema.underlyingBeta)
    .values([
      { userId: me, symbol: 'IREN', lookback: 'daily-1y', beta: 3.42, computedOn: '2026-12-04' },
      { userId: me, symbol: 'IREN', lookback: 'weekly-2y', beta: 2.9, computedOn: '2026-12-04' },
      {
        userId: me,
        symbol: 'IREN',
        lookback: 'monthly-5y',
        beta: 3.42,
        fallback: 'daily',
        computedOn: '2026-12-04',
      },
    ])
    .run()
  return { db, me, portfolio, scenario }
}

test("an Underlying's beta is the stored one for the lookback its settings resolve to", () => {
  const { db, me, portfolio, scenario } = setup()

  expect(resolveBeta(db, me, scenario.id, 'IREN')).toEqual({
    beta: 3.42,
    source: 'computed',
    lookback: 'daily-1y',
    fallback: null,
  })

  setSetting(db, me, 'betaLookback', 'weekly-2y', { scope: 'portfolio', portfolioId: portfolio.id })
  expect(resolveBeta(db, me, scenario.id, 'IREN')).toEqual(
    expect.objectContaining({ beta: 2.9, lookback: 'weekly-2y' }),
  )

  setSetting(db, me, 'betaLookback', 'monthly-5y', { scope: 'underlying', underlying: 'IREN' })
  expect(resolveBeta(db, me, scenario.id, 'IREN')).toEqual({
    beta: 3.42,
    source: 'computed',
    lookback: 'monthly-5y',
    fallback: 'daily',
  })
})

test("a Scenario's beta override wins over every setting", () => {
  const { db, me, portfolio, scenario } = setup()
  setSetting(db, me, 'betaLookback', 'weekly-2y', { scope: 'underlying', underlying: 'IREN' })
  setSetting(db, me, 'betaLookback', 'weekly-2y', { scope: 'portfolio', portfolioId: portfolio.id })
  db.insert(schema.scenarioBetaOverride)
    .values({ userId: me, scenarioId: scenario.id, underlying: 'IREN', beta: 5 })
    .run()

  expect(resolveBeta(db, me, scenario.id, 'IREN')).toEqual({ beta: 5, source: 'override' })
})

test('an Underlying with no stored beta gets 1.0, flagged', () => {
  const { db, me, scenario } = setup()

  expect(resolveBeta(db, me, scenario.id, 'CIFR')).toEqual({
    beta: 1,
    source: 'missing',
    lookback: 'daily-1y',
    fallback: 'one',
  })
})

test("no one resolves a beta through another user's Scenario or stored betas", () => {
  const { db, scenario } = setup()
  const other = seedUser(db, 'other')
  const theirs = createPortfolio(db, other, { kind: 'simulated', name: 'Theirs' })
  const [theirScenario] = listScenarios(db, other, theirs.id)

  expect(() => resolveBeta(db, other, scenario.id, 'IREN')).toThrow(/No Scenario/)
  expect(resolveBeta(db, other, theirScenario.id, 'IREN')).toEqual(
    expect.objectContaining({ beta: 1, source: 'missing' }),
  )
})
