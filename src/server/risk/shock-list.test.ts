import { expect, test } from 'vitest'

import type { PriceRequest } from '#/server/pricing/protocol.gen.ts'

import { assembleShocks, shockBatch, subtractShocks } from './shock-list.ts'

// A small book worked by hand: 100 IREN shares at $20 with beta 2, two long IREN puts at a $1.50
// Mark, and 10 SPY shares at $700 with beta 1.

const PUT_REQUEST: PriceRequest = {
  contract: { root: 'IREN', expiry: '2026-11-20', strike: 21, right: 'put', exercise: 'american' },
  valuation: '2026-10-23T14:10:00.000Z',
  mark: { value: 1.5, from: 'schwab-mark' },
  spot: { value: 20, from: 'schwab-option-quote' },
  rate: { value: 0.04, from: 'treasury-gov' },
}

const POSITIONS = [
  { id: 'shares', instrument: 'IREN', underlying: 'IREN', assetType: 'equity', quantity: 100, multiplier: 1, price: 20 },
  { id: 'put', instrument: 'IREN  261120P00021000', underlying: 'IREN', assetType: 'option', quantity: 2, multiplier: 100, price: 1.5 },
  { id: 'spy', instrument: 'SPY', underlying: 'SPY', assetType: 'equity', quantity: 10, multiplier: 1, price: 700 },
] as const

const SCENARIO = { spyMoves: [-60, 0, 10], ivShifts: [0, 10], ivShiftMode: 'absolute', daysForward: 3 } as const
const BETAS = { IREN: 2, SPY: 1 }

test("each option's Shocks carry its Underlying's Beta-weighted Move, clamped at -99%, as fractions", () => {
  const body = shockBatch([{ instrument: POSITIONS[1].instrument, underlying: 'IREN', request: PUT_REQUEST }], SCENARIO, BETAS)

  expect(body.iv_shift_mode).toBe('absolute')
  // IV Shifts outer, SPY moves inner: -60% SPY is -120% for IREN, clamped to -99%. 10 vol points
  // is 0.10.
  expect(body.contracts).toEqual([
    {
      request: PUT_REQUEST,
      shocks: [
        { spot_move: -0.99, iv_shift: 0, days_forward: 3 },
        { spot_move: 0, iv_shift: 0, days_forward: 3 },
        { spot_move: 0.2, iv_shift: 0, days_forward: 3 },
        { spot_move: -0.99, iv_shift: 0.1, days_forward: 3 },
        { spot_move: 0, iv_shift: 0.1, days_forward: 3 },
        { spot_move: 0.2, iv_shift: 0.1, days_forward: 3 },
      ],
    },
  ])
})

test('Shock P/L is measured from market value: equities linear, options from per-share prices', () => {
  // The put's per-share prices under the six Shocks.
  const prices = [20.7, 1.5, 0.4, 20.8, 2.1, 0.9]
  const shocks = assembleShocks({
    scenario: SCENARIO,
    betas: BETAS,
    positions: POSITIONS,
    contracts: {
      [POSITIONS[1].instrument]: {
        ok: true,
        iv: { value: 0.9, reason: null, residual: null },
        flags: [],
        prices,
        shock_flags: [{ shock: 0, flags: ['expired'] }],
      },
    },
    nlv: 10_000,
    marginCallLevel: null,
    lossThresholds: [],
  })

  const [crash, flat, rally, crashVol, flatVol] = shocks
  // SPY -60%, IV +0: IREN shares 100 × 20 × -0.99 = -1980; puts 2 × 100 × (20.70 - 1.50) = 3840;
  // SPY shares 10 × 700 × -0.60 = -4200.
  expect(crash).toEqual(
    expect.objectContaining({
      spyMove: -60,
      ivShift: 0,
      moves: { IREN: -99, SPY: -60 },
      clamped: ['IREN'],
      expired: ['put'],
      byPosition: { shares: expect.closeTo(-1980, 9), put: expect.closeTo(3840, 9), spy: expect.closeTo(-4200, 9) },
      byUnderlying: { IREN: expect.closeTo(1860, 9), SPY: expect.closeTo(-4200, 9) },
      total: expect.closeTo(-2340, 9),
    }),
  )
  // The zero Shock is zero.
  expect(flat?.total).toBe(0)
  expect(flat?.clamped).toEqual([])
  // SPY +10%: IREN +20% is +400 on the shares, the puts lose 2 × 100 × 1.10 = 220; SPY +700.
  expect(rally?.total).toBeCloseTo(400 - 220 + 700, 9)
  expect(crashVol?.byPosition.put).toBeCloseTo(3860, 9)
  // IV +10 at SPY 0 moves only the option: 2 × 100 × 0.60 = 120.
  expect(flatVol?.total).toBeCloseTo(120, 9)
})

test('a Shock breaches a Loss Threshold when its loss is over it, for the Portfolio and each Underlying', () => {
  const shocks = assembleShocks({
    scenario: { ...SCENARIO, spyMoves: [-10, -5], ivShifts: [0] },
    betas: BETAS,
    positions: [POSITIONS[0], POSITIONS[2]],
    contracts: {},
    nlv: 20_000,
    marginCallLevel: 19_000,
    // 5% of 20,000 is 1,000; IREN may lose 300.
    lossThresholds: [
      { underlying: null, unit: 'percent', value: 5 },
      { underlying: 'IREN', unit: 'dollars', value: 300 },
    ],
  })

  // SPY -10%: IREN -400, SPY -700, total -1100. SPY -5%: IREN -200, SPY -350, total -550.
  expect(shocks.map((s) => s.breaches)).toEqual([
    { portfolio: true, underlyings: ['IREN'] },
    { portfolio: false, underlyings: [] },
  ])
  // The shocked NLV 18,900 is under the 19,000 margin-call level; 19,450 is not.
  expect(shocks.map((s) => s.marginCall)).toEqual([true, false])
})

test('a contract the worker could not price contributes nothing and is reported once', () => {
  const shocks = assembleShocks({
    scenario: { ...SCENARIO, spyMoves: [-10], ivShifts: [0] },
    betas: BETAS,
    positions: [POSITIONS[1]],
    contracts: {
      [POSITIONS[1].instrument]: { ok: false, error: { code: 'model_error', message: 'no root' } },
    },
    nlv: 10_000,
    marginCallLevel: null,
    lossThresholds: [],
  })

  expect(shocks[0]).toEqual(expect.objectContaining({ total: 0, byPosition: {}, byUnderlying: {} }))
})

test("Compare's difference is the second Portfolio's Shock P/L minus the first's, Shock by Shock", () => {
  const first = [
    { spyMove: -10, ivShift: 0, total: -1000, byUnderlying: { IREN: -800, SPY: -200 } },
    { spyMove: 0, ivShift: 0, total: 0, byUnderlying: { IREN: 0, SPY: 0 } },
  ]
  const second = [
    { spyMove: -10, ivShift: 0, total: -400, byUnderlying: { IREN: -500, SPY: -200, $XSP: 300 } },
    { spyMove: 0, ivShift: 0, total: -20, byUnderlying: { IREN: 0, SPY: 0, $XSP: -20 } },
  ]

  expect(subtractShocks(first, second)).toEqual([
    { spyMove: -10, ivShift: 0, total: 600, byUnderlying: { IREN: 300, SPY: 0, $XSP: 300 } },
    { spyMove: 0, ivShift: 0, total: -20, byUnderlying: { IREN: 0, SPY: 0, $XSP: -20 } },
  ])
})
