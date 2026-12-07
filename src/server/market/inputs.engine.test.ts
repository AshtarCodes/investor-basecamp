// The market-input mapping on the real `pricing-worker`, so it is tagged `engine` and left out of
// the default run: `pnpm test:engine`. The worker's Treasury cache is seeded with the engine's
// October 2026 curve, so no test reaches Treasury.gov.

import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, expect, test } from 'vitest'

import { createWorkerHost } from '#/server/pricing/worker-host.ts'
import { createFixtureSchwabClient } from '#/server/schwab/fixture.ts'

import { marketInputs } from './inputs.ts'

const cache = mkdtempSync(join(tmpdir(), 'treasury-'))
copyFileSync(
  'packages/pricing-engine/tests/fixtures/treasury-202610.xml',
  join(cache, 'treasury-202610.xml'),
)
const engine = createWorkerHost({
  command: 'uv',
  args: ['run', '--project', 'packages/pricing-engine', 'pricing-worker', '--workers', '1'],
  env: { ...process.env, PRICING_TREASURY_CACHE: cache },
})
afterAll(async () => {
  await engine.stop()
  rmSync(cache, { recursive: true })
})

// The XSP and SPY quotes and chains are from 2026-10-26, a few minutes before this.
const NOW = new Date('2026-10-26T14:55:00Z')

test('the mapped inputs price at their Marks on the real worker', { tags: ['engine'] }, async () => {
  const xsp = 'XSP   261218P00768000'
  const spy = 'SPY   270115C00765000'
  const { options } = await marketInputs(
    { schwab: createFixtureSchwabClient(), engine },
    { options: [xsp, spy], equities: [] },
    NOW,
  )
  const index = options[xsp]
  const payer = options[spy]
  if (!index?.ok || !payer?.ok) throw new Error(`refused: ${JSON.stringify(options)}`)

  expect(index.request.rate.from).toBe('treasury-gov')
  expect(index.rateCurveDate).toMatch(/^2026-10-/)
  // Parity: F = K + (C − P)·e^(rT) = 768 + (19.40 − 15.12)·e^(rT). With r near 4.2% over the
  // 0.1459 years to 16:00 New York on 2026-12-18, e^(rT) is about 1.0061, so F is about 772.31.
  expect(index.request.forward).toEqual({
    value: expect.closeTo(772.31, 1),
    from: 'parity-forward from schwab-chain-marks',
  })
  // SPY's next ex-date, 2026-12-18, is the only quarter before the 2027-01-15 expiry.
  expect(payer.request.dividends).toEqual([
    { ex_date: '2026-12-18', amount: 1.88883, from: 'schwab:quarterly-from-next-ex-date' },
  ])

  // The requests are ready to send: each reproduces its Mark.
  const priced = await engine.request('price', { ...index.request, greeks: true })
  expect(priced.price).toBeCloseTo(15.12, 2)
  expect(priced.greeks?.delta).toBeLessThan(0)
  const batch = await engine.request('batch', {
    iv_shift_mode: 'absolute',
    contracts: [{ request: payer.request, shocks: [{ spot_move: 0, iv_shift: 0, days_forward: 0 }] }],
  })
  const [contract] = batch.contracts
  if (!contract?.ok) throw new Error(`the contract failed: ${JSON.stringify(contract)}`)
  expect(contract.prices[0]).toBeCloseTo(25.17, 1)
})
