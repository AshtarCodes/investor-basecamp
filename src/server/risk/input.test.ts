import { expect, test } from 'vitest'

import { compareInput, editScenarioInput, lossThresholdInput, tradeInput } from './input.ts'

test('a request names its Portfolios and Scenario by id', () => {
  expect(compareInput({ portfolioId: 'a', otherId: 'b', scenarioId: 's' })).toEqual({
    portfolioId: 'a',
    otherId: 'b',
    scenarioId: 's',
  })
  expect(() => compareInput({ portfolioId: 'a', scenarioId: 's' })).toThrow(/otherId/)
  expect(() => compareInput('a')).toThrow(/object/)
})

test('a Scenario edit keeps only the fields it names, each of the right type', () => {
  expect(editScenarioInput({ scenarioId: 's', spyMoves: [-10, 5], ivShiftMode: 'proportional' })).toEqual({
    scenarioId: 's',
    spyMoves: [-10, 5],
    ivShiftMode: 'proportional',
  })
  expect(() => editScenarioInput({ scenarioId: 's', spyMoves: ['-10'] })).toThrow(/spyMoves/)
  expect(() => editScenarioInput({ scenarioId: 's', ivShiftMode: 'points' })).toThrow(/ivShiftMode/)
  expect(() => editScenarioInput({ scenarioId: 's', daysForward: '3' })).toThrow(/daysForward/)
})

test('a Loss Threshold is for the Portfolio (underlying null) or one Underlying', () => {
  expect(lossThresholdInput({ portfolioId: 'p', underlying: null, unit: 'percent', value: 12 })).toEqual({
    portfolioId: 'p',
    underlying: null,
    unit: 'percent',
    value: 12,
  })
  expect(() => lossThresholdInput({ portfolioId: 'p', unit: 'percent', value: 12 })).toThrow(/underlying/)
  expect(() => lossThresholdInput({ portfolioId: 'p', underlying: null, unit: 'pct', value: 12 })).toThrow(/unit/)
})

test('a Hypothetical Trade gives its Total Cost only to override the Mark', () => {
  expect(tradeInput({ portfolioId: 'p', instrument: 'IREN', quantity: 10 })).toEqual({
    portfolioId: 'p',
    instrument: 'IREN',
    quantity: 10,
  })
  expect(tradeInput({ portfolioId: 'p', instrument: 'IREN', quantity: 10, totalCost: 250 })).toEqual(
    expect.objectContaining({ totalCost: 250 }),
  )
  expect(() => tradeInput({ portfolioId: 'p', instrument: 'IREN', quantity: Number.NaN })).toThrow(/quantity/)
})
