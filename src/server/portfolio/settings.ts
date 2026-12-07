import { and, eq, isNull } from 'drizzle-orm'

import { portfolio, setting } from '#/db/schema/index.ts'
import type { Db } from '#/db/types.ts'

// Each setting declares the scopes it allows, its values, and the value that
// applies when no scope sets it ("How should Shocks behave?", Settings).
const SETTINGS = {
  // The beta regression's preset: daily over 1 year, weekly over 2, monthly over 5.
  betaLookback: {
    scopes: ['global', 'portfolio', 'underlying'],
    values: ['daily-1y', 'weekly-2y', 'monthly-5y'],
    default: 'daily-1y',
  },
  // How an IV Shift applies: added vol points, or a percent of the contract's IV.
  ivShiftMode: {
    scopes: ['global', 'portfolio', 'underlying'],
    values: ['absolute', 'proportional'],
    default: 'absolute',
  },
  // What Shock P/L is shown from. Display only: Loss Thresholds always use market value.
  pnlBaseline: {
    scopes: ['global', 'portfolio'],
    values: ['market-value', 'total-cost'],
    default: 'market-value',
  },
} as const

type SettingKey = keyof typeof SETTINGS
type SettingValue<K extends SettingKey> = (typeof SETTINGS)[K]['values'][number]

type SettingTarget =
  | { scope: 'global' }
  | { scope: 'portfolio'; portfolioId: string }
  | { scope: 'underlying'; underlying: string }

/**
 * Sets a setting at one scope, replacing any value already there. Throws when
 * the setting does not allow that scope, or the user owns no such Portfolio.
 */
export function setSetting<K extends SettingKey>(
  db: Db,
  userId: string,
  key: K,
  value: SettingValue<K>,
  target: SettingTarget,
) {
  if (!allowsScope(key, target.scope)) {
    throw new Error(`${key} cannot be set at ${target.scope} scope`)
  }
  if (!isValueOf(key, value)) throw new Error(`Not a value of ${key}`)
  const portfolioId = target.scope === 'portfolio' ? target.portfolioId : null
  const underlying = target.scope === 'underlying' ? target.underlying : null
  db.transaction((tx) => {
    if (portfolioId) {
      const owned = tx
        .select({ id: portfolio.id })
        .from(portfolio)
        .where(and(eq(portfolio.userId, userId), eq(portfolio.id, portfolioId)))
        .get()
      if (!owned) throw new Error(`No Portfolio ${portfolioId}`)
    }
    tx.delete(setting)
      .where(
        and(
          eq(setting.userId, userId),
          eq(setting.key, key),
          eq(setting.scope, target.scope),
          portfolioId ? eq(setting.portfolioId, portfolioId) : isNull(setting.portfolioId),
          underlying ? eq(setting.underlying, underlying) : isNull(setting.underlying),
        ),
      )
      .run()
    tx.insert(setting)
      .values({ userId, key, value, scope: target.scope, portfolioId, underlying })
      .run()
  })
}

/** Copies the Portfolio-scope settings of one of the user's Portfolios onto another. */
export function copyPortfolioSettings(
  db: Db,
  userId: string,
  fromPortfolioId: string,
  toPortfolioId: string,
) {
  const rows = db
    .select({ key: setting.key, value: setting.value })
    .from(setting)
    .where(
      and(
        eq(setting.userId, userId),
        eq(setting.scope, 'portfolio'),
        eq(setting.portfolioId, fromPortfolioId),
      ),
    )
    .all()
  if (!rows.length) return
  db.insert(setting)
    .values(rows.map((r) => ({ ...r, userId, scope: 'portfolio' as const, portfolioId: toPortfolioId })))
    .run()
}

/**
 * The value of a setting for one Underlying in one Portfolio: the most
 * specific scope that sets it wins (Underlying, then Portfolio, then global),
 * else the setting's default. `scope` says which one answered. A Scenario's
 * beta override sits above this cascade; `resolveBeta` applies it.
 */
export function resolveSetting<K extends SettingKey>(
  db: Db,
  userId: string,
  key: K,
  where: { portfolioId?: string; underlying?: string },
): { value: SettingValue<K>; scope: SettingTarget['scope'] | 'default' } {
  const rows = db
    .select()
    .from(setting)
    .where(and(eq(setting.userId, userId), eq(setting.key, key)))
    .all()
  const cascade = [
    rows.find((r) => r.scope === 'underlying' && r.underlying === where.underlying),
    rows.find((r) => r.scope === 'portfolio' && r.portfolioId === where.portfolioId),
    rows.find((r) => r.scope === 'global'),
  ]
  for (const row of cascade) {
    if (row && allowsScope(key, row.scope) && isValueOf(key, row.value)) {
      return { value: row.value, scope: row.scope }
    }
  }
  return { value: SETTINGS[key].default, scope: 'default' }
}

function allowsScope(key: SettingKey, scope: SettingTarget['scope']) {
  const scopes: readonly string[] = SETTINGS[key].scopes
  return scopes.includes(scope)
}

function isValueOf<K extends SettingKey>(key: K, value: string): value is SettingValue<K> {
  const values: readonly string[] = SETTINGS[key].values
  return values.includes(value)
}
