import { and, asc, eq, inArray, sql } from 'drizzle-orm'

import { scenario, scenarioBetaOverride } from '#/db/schema/index.ts'
import type { Db } from '#/db/types.ts'

import { resolveSetting } from './settings.ts'

// The default grid from "How should Shocks behave?": SPY moves in percent by
// IV Shifts, at days forward 0 (66 Shocks). IV Shifts are vol points in
// absolute mode and percents of each contract's IV in proportional mode.
const DEFAULT_SPY_MOVES = [-20, -15, -10, -7.5, -5, -2.5, 0, 2.5, 5, 10, 15]
const DEFAULT_IV_SHIFTS = {
  absolute: [-10, -5, 0, 5, 10, 20],
  proportional: [-50, -25, 0, 25, 50, 100],
}

/**
 * Creates the "Market shock" starter Scenario on a Portfolio, in the IV Shift
 * mode its settings resolve to.
 */
export function createStarterScenario(db: Db, userId: string, portfolioId: string) {
  const { value: ivShiftMode } = resolveSetting(db, userId, 'ivShiftMode', { portfolioId })
  db.insert(scenario)
    .values({
      userId,
      portfolioId,
      name: 'Market shock',
      spyMoves: DEFAULT_SPY_MOVES,
      ivShifts: DEFAULT_IV_SHIFTS[ivShiftMode],
      ivShiftMode,
      daysForward: 0,
    })
    .run()
}

/** Copies every Scenario of one Portfolio, with its beta overrides, onto another. */
export function copyScenarios(db: Db, userId: string, fromPortfolioId: string, toPortfolioId: string) {
  for (const { betaOverrides, ...source } of listScenarios(db, userId, fromPortfolioId)) {
    const copy = db
      .insert(scenario)
      .values({
        userId,
        portfolioId: toPortfolioId,
        name: source.name,
        spyMoves: source.spyMoves,
        ivShifts: source.ivShifts,
        ivShiftMode: source.ivShiftMode,
        daysForward: source.daysForward,
      })
      .returning({ id: scenario.id })
      .get()
    if (betaOverrides.length) {
      db.insert(scenarioBetaOverride)
        .values(betaOverrides.map((o) => ({ ...o, userId, scenarioId: copy.id })))
        .run()
    }
  }
}

/** A Portfolio's Scenarios, oldest first, each with its beta overrides. */
export function listScenarios(db: Db, userId: string, portfolioId: string) {
  const scenarios = db
    .select()
    .from(scenario)
    .where(and(eq(scenario.userId, userId), eq(scenario.portfolioId, portfolioId)))
    // rowid breaks ties between Scenarios created in the same millisecond.
    .orderBy(asc(scenario.createdAt), sql`rowid`)
    .all()
  return withBetaOverrides(db, scenarios)
}

/** One of the user's Scenarios with its beta overrides, or undefined. */
export function getScenario(db: Db, userId: string, scenarioId: string) {
  const found = db
    .select()
    .from(scenario)
    .where(and(eq(scenario.userId, userId), eq(scenario.id, scenarioId)))
    .all()
  return withBetaOverrides(db, found)[0]
}

function withBetaOverrides(db: Db, scenarios: (typeof scenario.$inferSelect)[]) {
  const overrides = scenarios.length
    ? db
        .select()
        .from(scenarioBetaOverride)
        .where(
          inArray(
            scenarioBetaOverride.scenarioId,
            scenarios.map((s) => s.id),
          ),
        )
        .orderBy(asc(scenarioBetaOverride.underlying))
        .all()
    : []
  return scenarios.map((s) => ({
    ...s,
    betaOverrides: overrides
      .filter((o) => o.scenarioId === s.id)
      .map(({ underlying, beta }) => ({ underlying, beta })),
  }))
}
