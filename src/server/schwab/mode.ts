import type { SchwabClient, SchwabMode } from './client.ts'
import { createFixtureSchwabClient } from './fixture.ts'
import { createLiveSchwabClient } from './live.ts'

/**
 * ADR 0006: fixtures unless `SCHWAB_MODE=live`, and `pnpm start`
 * (production) always live. Tests leave it unset, so they use fixtures.
 */
export function schwabModeFrom(env: Record<string, string | undefined>): SchwabMode {
  if (env.NODE_ENV === 'production') return 'live'
  const mode = env.SCHWAB_MODE || 'fixture'
  if (mode !== 'live' && mode !== 'fixture') {
    throw new Error(`SCHWAB_MODE must be "live" or "fixture", not "${mode}"`)
  }
  return mode
}

let client: SchwabClient | undefined

/** The process's one `SchwabClient`, picked by `SCHWAB_MODE` on first use. */
export function getSchwabClient(): SchwabClient {
  client ??=
    schwabModeFrom(process.env) === 'live' ? createLiveSchwabClient() : createFixtureSchwabClient()
  return client
}
