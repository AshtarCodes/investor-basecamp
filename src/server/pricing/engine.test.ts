// Spawns the real `pricing-worker` through `uv`, so it is tagged `engine` and left out of the
// default run. Run it with `pnpm test:engine`.

import { afterAll, expect, test } from 'vitest'

import { pricingEngine } from './engine.ts'
import type { PriceRequest } from './protocol.gen.ts'

afterAll(() => pricingEngine().stop())

// An at-the-money European SPY call, 91.25 days before its 16:00 New York Settlement instant.
const CALL: PriceRequest = {
  contract: { root: 'SPY', expiry: '2026-12-18', strike: 100, right: 'call', exercise: 'european' },
  valuation: '2026-09-18T15:00:00Z',
  spot: { value: 100, from: 'test' },
  rate: { value: 0.04, from: 'test' },
}
// Closed-form Black-Scholes-Merton at σ 0.3, the engine's own oracle (`tests/support.py`).
const BSM_PRICE = 6.459483177655791

test('the real worker prices a price and a batch request', { tags: ['engine'] }, async () => {
  const engine = pricingEngine()

  const priced = await engine.request('price', {
    ...CALL,
    volatility: { value: 0.3, from: 'test' },
    greeks: true,
  })
  expect(priced.price).toBeCloseTo(BSM_PRICE, 6)
  expect(priced.model).toBe('black_scholes_merton')
  expect(priced.greeks?.delta).toBeGreaterThan(0.5)

  const batch = await engine.request('batch', {
    iv_shift_mode: 'absolute',
    contracts: [
      {
        request: { ...CALL, mark: { value: BSM_PRICE, from: 'test' } },
        shocks: [
          { spot_move: 0, iv_shift: 0, days_forward: 0 },
          { spot_move: -0.1, iv_shift: 0.05, days_forward: 7 },
        ],
      },
    ],
  })
  const [contract] = batch.contracts
  if (!contract?.ok) throw new Error(`the contract failed: ${JSON.stringify(contract)}`)
  expect(contract.iv.value).toBeCloseTo(0.3, 4)
  expect(contract.prices[0]).toBeCloseTo(BSM_PRICE, 2) // a zero Shock reproduces the Mark
  expect(contract.prices[1]).toBeLessThan(BSM_PRICE)
})
