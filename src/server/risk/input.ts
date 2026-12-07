import { IV_SHIFT_MODES } from '#/db/schema/index.ts'

// The server functions' input validators. A server function's input crosses the network, so each
// field is checked for its type here; the ranges and ownership are the data functions' to check.

type Fields = Record<string, unknown>

function isFields(input: unknown): input is Fields {
  return typeof input === 'object' && input !== null && !Array.isArray(input)
}

function fields(input: unknown): Fields {
  if (!isFields(input)) throw new TypeError('The input must be an object')
  return input
}

function text(input: Fields, key: string): string {
  const value = input[key]
  if (typeof value !== 'string' || !value) throw new TypeError(`${key} must be a non-empty string`)
  return value
}

function number(input: Fields, key: string): number {
  const value = input[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError(`${key} must be a finite number`)
  return value
}

function numbers(input: Fields, key: string): number[] {
  const value: unknown = input[key]
  const list: number[] = []
  if (Array.isArray(value)) {
    for (const item of value as unknown[]) if (typeof item === 'number' && Number.isFinite(item)) list.push(item)
  }
  if (!Array.isArray(value) || list.length !== value.length) {
    throw new TypeError(`${key} must be a list of finite numbers`)
  }
  return list
}

function oneOf<const T extends string>(input: Fields, key: string, values: readonly T[]): T {
  const value = input[key]
  const found = values.find((v) => v === value)
  if (found === undefined) throw new TypeError(`${key} must be one of ${values.join(', ')}`)
  return found
}

/** A string, or null for "the whole Portfolio". The key must be present. */
function underlyingOrNull(input: Fields): string | null {
  if (!('underlying' in input)) throw new TypeError('underlying must be a symbol, or null for the Portfolio')
  return input.underlying === null ? null : text(input, 'underlying')
}


export const portfolioInput = (input: unknown) => ({ portfolioId: text(fields(input), 'portfolioId') })

export const scenarioInput = (input: unknown) => {
  const f = fields(input)
  return { portfolioId: text(f, 'portfolioId'), scenarioId: text(f, 'scenarioId') }
}

export const compareInput = (input: unknown) => {
  const f = fields(input)
  return { portfolioId: text(f, 'portfolioId'), otherId: text(f, 'otherId'), scenarioId: text(f, 'scenarioId') }
}

export const editScenarioInput = (input: unknown) => {
  const f = fields(input)
  // Only the fields present: an absent one is left as it is.
  return {
    scenarioId: text(f, 'scenarioId'),
    ...(f.name !== undefined && { name: text(f, 'name') }),
    ...(f.spyMoves !== undefined && { spyMoves: numbers(f, 'spyMoves') }),
    ...(f.ivShifts !== undefined && { ivShifts: numbers(f, 'ivShifts') }),
    ...(f.ivShiftMode !== undefined && { ivShiftMode: oneOf(f, 'ivShiftMode', IV_SHIFT_MODES) }),
    ...(f.daysForward !== undefined && { daysForward: number(f, 'daysForward') }),
  }
}

export const betaOverrideInput = (input: unknown) => {
  const f = fields(input)
  return { scenarioId: text(f, 'scenarioId'), underlying: text(f, 'underlying'), beta: number(f, 'beta') }
}

export const underlyingInput = (input: unknown) => {
  const f = fields(input)
  return { scenarioId: text(f, 'scenarioId'), underlying: text(f, 'underlying') }
}

export const cashInput = (input: unknown) => {
  const f = fields(input)
  return { portfolioId: text(f, 'portfolioId'), cash: number(f, 'cash') }
}

export const lossThresholdInput = (input: unknown) => {
  const f = fields(input)
  return {
    portfolioId: text(f, 'portfolioId'),
    underlying: underlyingOrNull(f),
    unit: oneOf(f, 'unit', ['dollars', 'percent']),
    value: number(f, 'value'),
  }
}

export const clearLossThresholdInput = (input: unknown) => {
  const f = fields(input)
  return { portfolioId: text(f, 'portfolioId'), underlying: underlyingOrNull(f) }
}

export const copyInput = (input: unknown) => {
  const f = fields(input)
  return { portfolioId: text(f, 'portfolioId'), name: text(f, 'name') }
}

export const tradeInput = (input: unknown) => {
  const f = fields(input)
  return {
    portfolioId: text(f, 'portfolioId'),
    instrument: text(f, 'instrument'),
    quantity: number(f, 'quantity'),
    ...(f.totalCost !== undefined && { totalCost: number(f, 'totalCost') }),
  }
}

export const symbolInput = (input: unknown) => ({ symbol: text(fields(input), 'symbol') })

export const removeTradeInput = (input: unknown) => {
  const f = fields(input)
  return { portfolioId: text(f, 'portfolioId'), positionId: text(f, 'positionId') }
}
