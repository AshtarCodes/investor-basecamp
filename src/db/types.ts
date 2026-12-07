import type { RunResult } from 'better-sqlite3'
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core'

import type * as schema from './schema/index.ts'

/**
 * The app's Drizzle client, a test's in-memory one (`tests/db.ts`), or a
 * transaction on either, so one write can call another inside its transaction.
 */
export type Db = BaseSQLiteDatabase<'sync', RunResult, typeof schema>
