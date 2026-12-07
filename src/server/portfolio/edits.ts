import { and, eq, isNull, sql } from 'drizzle-orm'

import { lossThreshold, portfolio, position } from '#/db/schema/index.ts'
import type { Db } from '#/db/types.ts'

// The Portfolio edits a page, and later an ADR 0005 tool, can make: Cash, Loss Thresholds and
// Hypothetical Trades. Each checks that the user owns the Portfolio first.

function ownedPortfolio(db: Db, userId: string, portfolioId: string) {
  const found = db
    .select({ id: portfolio.id, kind: portfolio.kind })
    .from(portfolio)
    .where(and(eq(portfolio.userId, userId), eq(portfolio.id, portfolioId)))
    .get()
  if (!found) throw new Error(`No Portfolio ${portfolioId}`)
  return found
}

function simulatedPortfolio(db: Db, userId: string, portfolioId: string, what: string) {
  const found = ownedPortfolio(db, userId, portfolioId)
  if (found.kind !== 'simulated') {
    throw new Error(`${what} only in a Simulated Portfolio; an Account's holdings come from Schwab`)
  }
  return found
}

/** Sets a Simulated Portfolio's Cash, signed: negative is margin owed. An Account's comes from Sync. */
export function setCash(db: Db, userId: string, portfolioId: string, cash: number) {
  simulatedPortfolio(db, userId, portfolioId, 'Cash is set by hand')
  if (!Number.isFinite(cash)) throw new Error('Cash must be a finite number')
  db.update(portfolio).set({ cash }).where(eq(portfolio.id, portfolioId)).run()
}

interface ThresholdTarget {
  /** One Underlying, or null for the whole Portfolio. */
  underlying: string | null
}

/**
 * Sets a Loss Threshold for one of the user's Portfolios, or one Underlying in it, replacing
 * the one there. `percent` is percent of Net Liquidation Value.
 */
export function setLossThreshold(
  db: Db,
  userId: string,
  portfolioId: string,
  threshold: ThresholdTarget & { unit: 'dollars' | 'percent'; value: number },
) {
  ownedPortfolio(db, userId, portfolioId)
  const { underlying, unit, value } = threshold
  if (!(Number.isFinite(value) && value > 0)) throw new Error('A Loss Threshold is a positive amount')
  db.transaction((tx) => {
    deleteThreshold(tx, portfolioId, underlying)
    tx.insert(lossThreshold).values({ userId, portfolioId, underlying, unit, value }).run()
  })
}

/** Clears the Portfolio's Loss Threshold, or one Underlying's. */
export function clearLossThreshold(db: Db, userId: string, portfolioId: string, { underlying }: ThresholdTarget) {
  ownedPortfolio(db, userId, portfolioId)
  deleteThreshold(db, portfolioId, underlying)
}

function deleteThreshold(db: Db, portfolioId: string, underlying: string | null) {
  db.delete(lossThreshold)
    .where(
      and(
        eq(lossThreshold.portfolioId, portfolioId),
        underlying === null ? isNull(lossThreshold.underlying) : eq(lossThreshold.underlying, underlying),
      ),
    )
    .run()
}

interface NewTrade {
  /** OCC symbol for an option, ticker otherwise. */
  instrument: string
  underlying: string
  assetType: 'equity' | 'option'
  /** Signed: negative when short. */
  quantity: number
  multiplier: number
  /** Signed: positive for a debit paid. */
  totalCost: number
}

/**
 * Adds a Hypothetical Trade to a Simulated Portfolio and pays for it: Cash falls by its signed
 * Total Cost (a sale's credit raises it), so a trade at its Mark leaves NLV where it was. An
 * Account never holds one.
 */
export function addHypotheticalTrade(db: Db, userId: string, portfolioId: string, trade: NewTrade) {
  simulatedPortfolio(db, userId, portfolioId, 'A Hypothetical Trade exists')
  if (!Number.isFinite(trade.quantity) || trade.quantity === 0) {
    throw new Error('A Hypothetical Trade needs a non-zero quantity')
  }
  if (!Number.isFinite(trade.totalCost) || !(Number.isFinite(trade.multiplier) && trade.multiplier > 0)) {
    throw new Error("A Hypothetical Trade's Total Cost and multiplier must be finite")
  }
  return db.transaction((tx) => {
    const added = tx
      .insert(position)
      .values({ ...trade, userId, portfolioId, schwabAssetType: null, hypothetical: true })
      .returning()
      .get()
    moveCash(tx, portfolioId, -trade.totalCost)
    return added
  })
}

/**
 * Removes a Hypothetical Trade from its Simulated Portfolio and refunds its Total Cost to Cash.
 * A synced or copied holding stays.
 */
export function removeHypotheticalTrade(db: Db, userId: string, portfolioId: string, positionId: string) {
  ownedPortfolio(db, userId, portfolioId)
  db.transaction((tx) => {
    const removed = tx
      .delete(position)
      .where(
        and(
          eq(position.portfolioId, portfolioId),
          eq(position.id, positionId),
          eq(position.hypothetical, true),
        ),
      )
      .returning({ totalCost: position.totalCost })
      .get()
    if (!removed) throw new Error(`No Hypothetical Trade ${positionId} in Portfolio ${portfolioId}`)
    moveCash(tx, portfolioId, removed.totalCost)
  })
}

function moveCash(db: Db, portfolioId: string, by: number) {
  db.update(portfolio)
    .set({ cash: sql`${portfolio.cash} + ${by}` })
    .where(eq(portfolio.id, portfolioId))
    .run()
}
