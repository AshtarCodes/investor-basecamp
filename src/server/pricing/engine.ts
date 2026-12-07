// The server process's one pricing worker (ADR 0007): `uv run --project packages/pricing-engine
// pricing-worker`, started on the first request and stopped when the server gets SIGTERM.

import { join } from 'node:path'

import { createWorkerHost } from './worker-host.ts'
import type { WorkerHost } from './worker-host.ts'

// Kept on `globalThis` so a module reload in `vite dev` reuses the worker instead of starting a
// second one.
declare global {
  var investorBasecampPricingEngine: WorkerHost | undefined
}

function start(root: string): WorkerHost {
  const host = createWorkerHost({
    command: 'uv',
    args: ['run', '--project', join(root, 'packages/pricing-engine'), 'pricing-worker'],
    cwd: root,
    // Fetched Treasury.gov months survive a worker restart for a day. The e2e server names its own
    // directory, seeded from the engine's fixtures, so it never reaches Treasury.gov.
    env: {
      ...process.env,
      PRICING_TREASURY_CACHE: process.env.PRICING_TREASURY_CACHE || join(root, '.local/pricing-engine'),
    },
  })
  process.once('SIGTERM', () => {
    void host.stop().finally(() => {
      // This listener replaced Node's default exit on SIGTERM. With no other listener, end the
      // process the way the signal would have.
      if (process.listenerCount('SIGTERM') === 0) process.kill(process.pid, 'SIGTERM')
    })
  })
  return host
}

/** What market-input and pricing code needs of the worker: its `request`. */
export type PricingEngine = Pick<WorkerHost, 'request'>

/** The pricing worker for this server process, run from the repository root (the cwd). */
export function pricingEngine(): WorkerHost {
  globalThis.investorBasecampPricingEngine ??= start(process.cwd())
  return globalThis.investorBasecampPricingEngine
}
