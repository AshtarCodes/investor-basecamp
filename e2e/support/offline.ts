// Where the e2e dev server keeps what proves it stayed offline. `.local/` is out of git.

import { resolve } from 'node:path'

const dir = resolve(import.meta.dirname, '../../.local/e2e')

/** Each `fetch` the server tried to make off this machine, one URL a line (`no-outbound.ts`). */
export const OUTBOUND_LOG = resolve(dir, 'outbound.log')

/** The pricing worker's Treasury cache, seeded from the engine's fixtures before the server starts. */
export const TREASURY_CACHE = resolve(dir, 'treasury')
