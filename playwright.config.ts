import { defineConfig, devices } from '@playwright/test'

import { OUTBOUND_LOG, TREASURY_CACHE } from './e2e/support/offline.ts'

const port = 3100
const baseURL = `http://localhost:${port}`
const storageState = 'e2e/.auth/user.json'

// The server runs on Schwab fixtures (ADR 0006) and offline: `no-outbound.ts` refuses and logs
// any fetch off this machine, and the pricing worker reads a Treasury curve seeded from the
// engine's fixtures, for the fixture market's month (October 2026).
const offline = [
  `rm -rf ${TREASURY_CACHE} ${OUTBOUND_LOG}`,
  `mkdir -p ${TREASURY_CACHE}`,
  `cp packages/pricing-engine/tests/fixtures/treasury-202610.xml ${TREASURY_CACHE}/`,
  `touch ${OUTBOUND_LOG}`,
].join(' && ')

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    { name: 'setup', testMatch: /\.setup\.ts$/ },
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], storageState },
      dependencies: ['setup'],
    },
  ],
  webServer: {
    command: [
      'rm -f e2e.db',
      offline,
      'pnpm exec drizzle-kit migrate',
      `node --import ./e2e/support/no-outbound.ts node_modules/vite/bin/vite.js dev --port ${port} --strictPort`,
    ].join(' && '),
    url: baseURL,
    env: {
      DATABASE_URL: 'e2e.db',
      BETTER_AUTH_URL: baseURL,
      BETTER_AUTH_SECRET: 'e2e-only-secret-not-used-anywhere-else',
      SCHWAB_MODE: 'fixture',
      E2E_OUTBOUND_LOG: OUTBOUND_LOG,
      PRICING_TREASURY_CACHE: TREASURY_CACHE,
    },
    reuseExistingServer: false,
  },
})
