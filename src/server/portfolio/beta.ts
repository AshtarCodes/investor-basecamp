import { and, eq } from 'drizzle-orm'

import { underlyingBeta } from '#/db/schema/index.ts'
import type { Db } from '#/db/types.ts'

import { getScenario } from './scenario.ts'
import { resolveSetting } from './settings.ts'

/**
 * The beta an Underlying's Beta-weighted Move uses under one of the user's
 * Scenarios. The Scenario's beta override wins; otherwise the stored beta for
 * the lookback the settings resolve to (Underlying, then the Scenario's
 * Portfolio, then global). With no stored beta it is 1.0, flagged as the
 * `one` fallback. Throws when the user owns no such Scenario.
 */
export function resolveBeta(db: Db, userId: string, scenarioId: string, underlying: string) {
  const found = getScenario(db, userId, scenarioId)
  if (!found) throw new Error(`No Scenario ${scenarioId}`)
  const override = found.betaOverrides.find((o) => o.underlying === underlying)
  if (override) return { beta: override.beta, source: 'override' as const }

  const { value: lookback } = resolveSetting(db, userId, 'betaLookback', {
    portfolioId: found.portfolioId,
    underlying,
  })
  const stored = db
    .select({ beta: underlyingBeta.beta, fallback: underlyingBeta.fallback })
    .from(underlyingBeta)
    .where(
      and(
        eq(underlyingBeta.userId, userId),
        eq(underlyingBeta.symbol, underlying),
        eq(underlyingBeta.lookback, lookback),
      ),
    )
    .get()
  if (stored) return { ...stored, source: 'computed' as const, lookback }
  return { beta: 1, source: 'missing' as const, lookback, fallback: 'one' as const }
}
