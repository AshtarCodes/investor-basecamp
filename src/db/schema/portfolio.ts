import { sql } from 'drizzle-orm'
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'

import { user } from './auth.ts'

// Application tables. Every row carries the Better Auth user who owns it, so a
// query scoped by user id never needs a join to prove ownership.

const id = () =>
  text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID())

const userId = () =>
  text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' })

// The Portfolio a child row belongs to; deleting the Portfolio deletes it.
const portfolioId = () =>
  text('portfolio_id')
    .notNull()
    .references((): AnySQLiteColumn => portfolio.id, { onDelete: 'cascade' })

const createdAt = () =>
  integer('created_at', { mode: 'timestamp_ms' })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull()

export const IV_SHIFT_MODES = ['absolute', 'proportional'] as const
export const BETA_LOOKBACKS = ['daily-1y', 'weekly-2y', 'monthly-5y'] as const
export const SETTING_SCOPES = ['global', 'portfolio', 'underlying'] as const

export const portfolio = sqliteTable(
  'portfolio',
  {
    id: id(),
    userId: userId(),
    kind: text('kind', { enum: ['account', 'simulated'] }).notNull(),
    name: text('name').notNull(),
    // The Portfolio a Simulated Portfolio was copied from. The copy is
    // independent, so deleting the source only clears the link.
    sourcePortfolioId: text('source_portfolio_id').references(
      (): AnySQLiteColumn => portfolio.id,
      { onDelete: 'set null' },
    ),
    // Schwab's hashValue for an Account; null for a Simulated Portfolio.
    schwabAccountHash: text('schwab_account_hash'),
    // Current Cash, signed: negative is margin owed. Sync writes it for an
    // Account from the latest Snapshot; the user edits it on a Simulated one.
    cash: real('cash').notNull().default(0),
    lastSyncedAt: integer('last_synced_at', { mode: 'timestamp_ms' }),
    createdAt: createdAt(),
  },
  (table) => [
    index('portfolio_userId_idx').on(table.userId),
    uniqueIndex('portfolio_user_account_hash_unique').on(
      table.userId,
      table.schwabAccountHash,
    ),
    check(
      'portfolio_account_hash_only_on_accounts',
      sql`(${table.kind} = 'account') = (${table.schwabAccountHash} is not null)`,
    ),
  ],
)

export const position = sqliteTable(
  'position',
  {
    id: id(),
    userId: userId(),
    portfolioId: portfolioId(),
    // OCC symbol for an option (`IREN  270115C00025000`), ticker otherwise.
    instrument: text('instrument').notNull(),
    // The Underlying's symbol. An equity Position's Underlying is itself.
    underlying: text('underlying').notNull(),
    // `unpriced` keeps an asset type v1 cannot price on the Portfolio.
    assetType: text('asset_type', {
      enum: ['equity', 'option', 'unpriced'],
    }).notNull(),
    // Schwab's assetType as reported (`EQUITY`, `MUTUAL_FUND`, ...), so an
    // unpriced Position can say what it is. Null for a hand-added Position.
    schwabAssetType: text('schwab_asset_type'),
    // Signed: negative when short. Contracts for options, shares otherwise.
    quantity: real('quantity').notNull(),
    multiplier: real('multiplier').notNull().default(1),
    // Signed: positive for a debit paid, negative for a credit received.
    totalCost: real('total_cost').notNull(),
    // A Hypothetical Trade; only a Simulated Portfolio holds one.
    hypothetical: integer('hypothetical', { mode: 'boolean' })
      .notNull()
      .default(false),
    createdAt: createdAt(),
  },
  (table) => [
    index('position_userId_idx').on(table.userId),
    index('position_portfolioId_idx').on(table.portfolioId),
  ],
)

// One per Sync of an Account: its balances at that moment.
export const snapshot = sqliteTable(
  'snapshot',
  {
    id: id(),
    userId: userId(),
    portfolioId: portfolioId(),
    takenAt: integer('taken_at', { mode: 'timestamp_ms' }).notNull(),
    netLiquidationValue: real('net_liquidation_value').notNull(),
    cash: real('cash').notNull(),
    // Margin Cushion inputs, as Schwab's currentBalances reports them:
    // `equity` (Net Liquidation Value less long option value),
    // `maintenanceRequirement`, `maintenanceCall` and `isInCall`.
    schwabEquity: real('schwab_equity'),
    maintenanceRequirement: real('maintenance_requirement'),
    maintenanceCall: real('maintenance_call'),
    isInCall: integer('is_in_call', { mode: 'boolean' }),
  },
  (table) => [
    index('snapshot_userId_idx').on(table.userId),
    index('snapshot_portfolio_takenAt_idx').on(table.portfolioId, table.takenAt),
  ],
)

// A Loss Threshold for a whole Portfolio (underlying null) or for one
// Underlying inside it.
export const lossThreshold = sqliteTable(
  'loss_threshold',
  {
    id: id(),
    userId: userId(),
    portfolioId: portfolioId(),
    underlying: text('underlying'),
    // `percent` is percent of Net Liquidation Value.
    unit: text('unit', { enum: ['dollars', 'percent'] }).notNull(),
    value: real('value').notNull(),
  },
  (table) => [
    index('loss_threshold_userId_idx').on(table.userId),
    // One per Underlying, and one for the whole Portfolio.
    uniqueIndex('loss_threshold_portfolio_underlying_unique').on(
      table.portfolioId,
      table.underlying,
    ),
    uniqueIndex('loss_threshold_portfolio_whole_unique')
      .on(table.portfolioId)
      .where(sql`${table.underlying} is null`),
  ],
)

export const scenario = sqliteTable(
  'scenario',
  {
    id: id(),
    userId: userId(),
    portfolioId: portfolioId(),
    name: text('name').notNull(),
    // Percent, as shown: -7.5 is a 7.5% fall in SPY.
    spyMoves: text('spy_moves', { mode: 'json' }).$type<number[]>().notNull(),
    // Vol points or percent of each contract's IV, by ivShiftMode.
    ivShifts: text('iv_shifts', { mode: 'json' }).$type<number[]>().notNull(),
    ivShiftMode: text('iv_shift_mode', { enum: IV_SHIFT_MODES }).notNull(),
    daysForward: integer('days_forward').notNull().default(0),
    createdAt: createdAt(),
  },
  (table) => [
    index('scenario_userId_idx').on(table.userId),
    index('scenario_portfolioId_idx').on(table.portfolioId),
  ],
)

export const scenarioBetaOverride = sqliteTable(
  'scenario_beta_override',
  {
    id: id(),
    userId: userId(),
    scenarioId: text('scenario_id')
      .notNull()
      .references(() => scenario.id, { onDelete: 'cascade' }),
    underlying: text('underlying').notNull(),
    beta: real('beta').notNull(),
  },
  (table) => [
    index('scenario_beta_override_userId_idx').on(table.userId),
    uniqueIndex('scenario_beta_override_scenario_underlying_unique').on(
      table.scenarioId,
      table.underlying,
    ),
  ],
)

// A setting at one scope. Which keys allow which scopes, and their values, are
// declared in `src/server/portfolio/settings.ts`.
export const setting = sqliteTable(
  'setting',
  {
    id: id(),
    userId: userId(),
    scope: text('scope', { enum: SETTING_SCOPES }).notNull(),
    portfolioId: text('portfolio_id').references(() => portfolio.id, {
      onDelete: 'cascade',
    }),
    underlying: text('underlying'),
    key: text('key').notNull(),
    value: text('value').notNull(),
  },
  (table) => [
    // One value per key at each scope.
    uniqueIndex('setting_global_unique')
      .on(table.userId, table.key)
      .where(sql`${table.scope} = 'global'`),
    uniqueIndex('setting_portfolio_unique')
      .on(table.portfolioId, table.key)
      .where(sql`${table.scope} = 'portfolio'`),
    uniqueIndex('setting_underlying_unique')
      .on(table.userId, table.underlying, table.key)
      .where(sql`${table.scope} = 'underlying'`),
    check(
      'setting_scope_matches_target',
      sql`(${table.scope} = 'global' and ${table.portfolioId} is null and ${table.underlying} is null)
        or (${table.scope} = 'portfolio' and ${table.portfolioId} is not null and ${table.underlying} is null)
        or (${table.scope} = 'underlying' and ${table.portfolioId} is null and ${table.underlying} is not null)`,
    ),
  ],
)

// An Underlying's beta to SPY for one lookback preset, recomputed once per
// trading day. `fallback` says the preset lacked history: `daily` means the
// daily preset was used instead, `one` means beta is the 1.0 default.
export const underlyingBeta = sqliteTable(
  'underlying_beta',
  {
    id: id(),
    userId: userId(),
    symbol: text('symbol').notNull(),
    lookback: text('lookback', { enum: BETA_LOOKBACKS }).notNull(),
    beta: real('beta').notNull(),
    fallback: text('fallback', { enum: ['daily', 'one'] }),
    // The trading day it was computed for, `YYYY-MM-DD`.
    computedOn: text('computed_on').notNull(),
  },
  (table) => [
    uniqueIndex('underlying_beta_user_symbol_lookback_unique').on(
      table.userId,
      table.symbol,
      table.lookback,
    ),
  ],
)
