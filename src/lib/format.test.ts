import { expect, test } from 'vitest'

import { compactUsd, instrumentLabel, parseList, shockLabel, signedUsd, signedWholeUsd, usd, usdCents } from './format.ts'

test('dollars keep a true minus on the same line', () => {
  expect(usd(15_615.4)).toBe('$15,615')
  expect(usd(-6_200)).toBe('−$6,200')
  expect(usdCents(41.2)).toBe('$41.20')
  expect(signedUsd(1_370)).toBe('+$1,370.00')
  expect(signedUsd(-387)).toBe('−$387.00')
  expect(signedUsd(0)).toBe('$0.00')
})

test('a whole-dollar P/L that rounds to zero has no sign', () => {
  expect(signedWholeUsd(-2_787.4)).toBe('−$2,787')
  expect(signedWholeUsd(-0.4)).toBe('$0')
})

test('grid cells print thousands as k', () => {
  expect(compactUsd(-8_247)).toBe('−8.2k')
  expect(compactUsd(342)).toBe('+342')
  expect(compactUsd(0.3)).toBe('0')
})

test('a Shock is named by its SPY move and IV Shift in the Scenario unit', () => {
  expect(shockLabel({ spyMove: -15, ivShift: 20 }, 'absolute')).toBe('SPY −15% · IV +20 pts')
  expect(shockLabel({ spyMove: 2.5, ivShift: -25 }, 'proportional')).toBe('SPY +2.5% · IV −25%')
})

test('a typed list takes commas, spaces, true minus signs and percent signs', () => {
  expect(parseList('10, −10 -2.5%  10 x')).toEqual([-10, -2.5, 10])
  expect(parseList('')).toEqual([])
})

test('an OCC symbol reads as root, expiry, strike and right', () => {
  expect(instrumentLabel('IREN  270115P00025000')).toBe('IREN 15 Jan 27 25 Put')
  expect(instrumentLabel('IREN  280121C00060000')).toBe('IREN 21 Jan 28 60 Call')
  expect(instrumentLabel('SPY')).toBe('SPY')
})
