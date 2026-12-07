import { and, asc, eq, inArray, sql } from 'drizzle-orm'

import { type IV_SHIFT_MODES, scenario, scenarioBetaOverride } from '#/db/schema/index.ts'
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

/** "At most 200 Shocks per Scenario" ("How should Shocks behave?", Defaults). */
const MAX_SHOCKS = 200

/** The longest horizon the worker accepts, in calendar days. */
const MAX_DAYS_FORWARD = 36_500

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

interface ScenarioEdit {
  name?: string
  /** Percent, as shown: each above -100. */
  spyMoves?: number[]
  /** Vol points or percent of each contract's IV, by `ivShiftMode`. */
  ivShifts?: number[]
  ivShiftMode?: (typeof IV_SHIFT_MODES)[number]
  /** Calendar days, a whole number. */
  daysForward?: number
}

/**
 * Edits one of the user's Scenarios: only the fields given change. Each axis is sorted and
 * deduplicated. Throws when the user owns no such Scenario, a value is out of range, or the grid
 * would hold more than 200 Shocks.
 */
export function editScenario(db: Db, userId: string, scenarioId: string, edit: ScenarioEdit) {
  const found = getScenario(db, userId, scenarioId)
  if (!found) throw new Error(`No Scenario ${scenarioId}`)
  const next = {
    name: edit.name === undefined ? found.name : edit.name.trim(),
    spyMoves: edit.spyMoves === undefined ? found.spyMoves : axis('SPY moves', edit.spyMoves),
    ivShifts:
      edit.ivShifts !== undefined
        ? axis('IV Shifts', edit.ivShifts)
        : // A new mode reads the axis in other units: start that mode's default axis.
          edit.ivShiftMode !== undefined && edit.ivShiftMode !== found.ivShiftMode
          ? DEFAULT_IV_SHIFTS[edit.ivShiftMode]
          : found.ivShifts,
    ivShiftMode: edit.ivShiftMode ?? found.ivShiftMode,
    daysForward: edit.daysForward ?? found.daysForward,
  }
  if (!next.name) throw new Error('A Scenario needs a name')
  if (next.spyMoves.some((move) => move <= -100)) {
    throw new Error('Each SPY move must be above -100%')
  }
  if (!Number.isInteger(next.daysForward) || next.daysForward < 0 || next.daysForward > MAX_DAYS_FORWARD) {
    throw new Error(`Days forward must be a whole number from 0 to ${MAX_DAYS_FORWARD}`)
  }
  const shocks = next.spyMoves.length * next.ivShifts.length
  if (shocks > MAX_SHOCKS) {
    throw new Error(`A Scenario holds at most ${MAX_SHOCKS} Shocks; this grid has ${shocks}`)
  }
  db.update(scenario).set(next).where(eq(scenario.id, scenarioId)).run()
}

function axis(label: string, values: readonly number[]) {
  if (!values.length) throw new Error(`${label} need at least one value`)
  if (values.some((v) => !Number.isFinite(v))) throw new Error(`${label} must be finite numbers`)
  return [...new Set(values)].toSorted((a, b) => a - b)
}

/** Sets one Underlying's beta inside one of the user's Scenarios, replacing any override. */
export function setBetaOverride(
  db: Db,
  userId: string,
  scenarioId: string,
  underlying: string,
  beta: number,
) {
  if (!getScenario(db, userId, scenarioId)) throw new Error(`No Scenario ${scenarioId}`)
  if (!Number.isFinite(beta)) throw new Error('A beta override must be a finite number')
  db.insert(scenarioBetaOverride)
    .values({ userId, scenarioId, underlying, beta })
    .onConflictDoUpdate({
      target: [scenarioBetaOverride.scenarioId, scenarioBetaOverride.underlying],
      set: { beta },
    })
    .run()
}

/** Clears one Underlying's beta override, so its beta is the stored regression again. */
export function clearBetaOverride(db: Db, userId: string, scenarioId: string, underlying: string) {
  if (!getScenario(db, userId, scenarioId)) throw new Error(`No Scenario ${scenarioId}`)
  db.delete(scenarioBetaOverride)
    .where(
      and(eq(scenarioBetaOverride.scenarioId, scenarioId), eq(scenarioBetaOverride.underlying, underlying)),
    )
    .run()
}
