import { and, asc, desc, eq, sql } from 'drizzle-orm'

import { lossThreshold, portfolio, position, snapshot } from '#/db/schema/index.ts'
import type { Db } from '#/db/types.ts'

import { copyScenarios, createStarterScenario } from './scenario.ts'
import { copyPortfolioSettings } from './settings.ts'

type NewPortfolio =
  | { kind: 'account'; name: string; schwabAccountHash: string; cash?: number }
  | { kind: 'simulated'; name: string; cash?: number }

/**
 * Creates a Portfolio with the "Market shock" starter Scenario. Sync calls it
 * for an Account the first time it sees one.
 */
export function createPortfolio(db: Db, userId: string, input: NewPortfolio) {
  return db.transaction((tx) => {
    const created = tx
      .insert(portfolio)
      .values({ userId, ...input })
      .returning()
      .get()
    createStarterScenario(tx, userId, created.id)
    return created
  })
}

/** The user's Portfolios, oldest first. */
export function listPortfolios(db: Db, userId: string) {
  return db
    .select()
    .from(portfolio)
    .where(eq(portfolio.userId, userId))
    .orderBy(asc(portfolio.createdAt), sql`rowid`)
    .all()
}

/**
 * One of the user's Portfolios with its Positions (by Underlying, then
 * instrument), Loss Thresholds (the whole-Portfolio one first) and latest
 * Snapshot. Undefined when the user owns no such Portfolio.
 */
export function getPortfolio(db: Db, userId: string, portfolioId: string) {
  const found = db
    .select()
    .from(portfolio)
    .where(and(eq(portfolio.userId, userId), eq(portfolio.id, portfolioId)))
    .get()
  if (!found) return undefined
  const positions = db
    .select()
    .from(position)
    .where(eq(position.portfolioId, portfolioId))
    .orderBy(asc(position.underlying), asc(position.instrument))
    .all()
  const lossThresholds = db
    .select({
      underlying: lossThreshold.underlying,
      unit: lossThreshold.unit,
      value: lossThreshold.value,
    })
    .from(lossThreshold)
    .where(eq(lossThreshold.portfolioId, portfolioId))
    .orderBy(asc(lossThreshold.underlying))
    .all()
  const latestSnapshot = db
    .select()
    .from(snapshot)
    .where(eq(snapshot.portfolioId, portfolioId))
    .orderBy(desc(snapshot.takenAt))
    .limit(1)
    .get()
  return { ...found, positions, lossThresholds, latestSnapshot }
}

/**
 * Copies one of the user's Portfolios into a new Simulated Portfolio: its
 * Cash, Positions, Loss Thresholds, Scenarios and Portfolio settings. The copy keeps
 * `sourcePortfolioId` and is independent of the source from then on.
 * Throws when the user owns no such Portfolio.
 */
export function copyPortfolio(
  db: Db,
  userId: string,
  sourceId: string,
  { name }: { name: string },
) {
  return db.transaction((tx) => {
    const source = getPortfolio(tx, userId, sourceId)
    if (!source) throw new Error(`No Portfolio ${sourceId}`)
    const copy = tx
      .insert(portfolio)
      .values({
        userId,
        kind: 'simulated',
        name,
        sourcePortfolioId: source.id,
        cash: source.cash,
      })
      .returning()
      .get()
    if (source.positions.length) {
      tx.insert(position)
        .values(
          source.positions.map((p) => ({
            userId,
            portfolioId: copy.id,
            instrument: p.instrument,
            underlying: p.underlying,
            assetType: p.assetType,
            schwabAssetType: p.schwabAssetType,
            quantity: p.quantity,
            multiplier: p.multiplier,
            totalCost: p.totalCost,
            hypothetical: p.hypothetical,
          })),
        )
        .run()
    }
    if (source.lossThresholds.length) {
      tx.insert(lossThreshold)
        .values(source.lossThresholds.map((t) => ({ ...t, userId, portfolioId: copy.id })))
        .run()
    }
    copyScenarios(tx, userId, source.id, copy.id)
    copyPortfolioSettings(tx, userId, source.id, copy.id)
    return copy
  })
}
