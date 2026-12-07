import { expect, test } from 'vitest'

import type { PricingEngine } from '#/server/pricing/engine.ts'
import type { DividendsResult } from '#/server/pricing/protocol.gen.ts'
import { PricingError, type WorkerResults } from '#/server/pricing/worker-host.ts'
import { createFixtureSchwabClient } from '#/server/schwab/fixture.ts'

import { marketInputs } from './inputs.ts'

// Expected values are read by hand off the fixture payloads in src/server/schwab/fixtures. The
// worker is replaced by a fake that answers `rate`, `dividends` and `forward` with fixed results
// and records what it was asked; `inputs.engine.test.ts` runs the same mapping on the real worker.

interface Asked {
  type: string
  body: unknown
}

function missing(type: string): never {
  throw new Error(`the fake engine has no ${type} answer`)
}

/** A worker that answers each request type with `answers`, or rejects every one with `fails`. */
function fakeEngine(answers: Partial<WorkerResults> = {}, fails?: PricingError) {
  const asked: Asked[] = []
  const results: WorkerResults = {
    get price() {
      return missing('price')
    },
    get batch() {
      return missing('batch')
    },
    rate: answers.rate ?? { value: 0.0417, from: 'treasury-gov', curveDate: '2026-10-23' },
    dividends: answers.dividends ?? { rule: 'none', dividends: [], rolled_forward: false },
    get forward() {
      return answers.forward ?? missing('forward')
    },
  }
  const engine: PricingEngine = {
    async request(type, body) {
      asked.push({ type, body })
      if (fails) throw fails
      return results[type]
    },
  }
  return { engine, asked }
}

function inputsAt(now: string, engine: PricingEngine, options: string[], equities: string[] = []) {
  const schwab = createFixtureSchwabClient()
  return marketInputs({ schwab, engine }, { options, equities }, new Date(now))
}

test('an equity option maps to an American contract at its Mark, with every input sourced', async () => {
  const { engine, asked } = fakeEngine()
  // The IREN Jan 2027 35 call was quoted at 14:45:52 UTC; four minutes later it is fresh.
  const now = '2026-10-26T14:50:00.000Z'

  const { options } = await inputsAt(now, engine, ['IREN  270115C00035000'])

  expect(options['IREN  270115C00035000']).toEqual({
    ok: true,
    underlying: 'IREN',
    multiplier: 100,
    quoteTime: '2026-10-26T14:45:52.527Z',
    request: {
      contract: { root: 'IREN', expiry: '2027-01-15', strike: 35, right: 'call', exercise: 'american' },
      valuation: now,
      mark: { value: 2.42, from: 'schwab-mark' },
      spot: { value: 25.91, from: 'schwab-option-quote' },
      rate: { value: 0.0417, from: 'treasury-gov' },
      dividends: [],
      continuous_yield: { value: 0, from: 'default' },
    },
    rateCurveDate: '2026-10-23',
    dividends: { treatment: 'none', rule: 'none' },
    warnings: [],
  })
  // The chain's root interestRate is the rate's fallback; IREN pays no dividend.
  expect(asked).toEqual([
    { type: 'rate', body: { valuation: now, expiry: '2027-01-15', fallback_percent: 4.043 } },
    {
      type: 'dividends',
      body: {
        valuation: now,
        expiry: '2027-01-15',
        next_div_ex_date: null,
        div_pay_amount: 0,
        div_freq: 0,
        div_yield: 0,
      },
    },
  ])
})

test('an index option is European on a parity forward from the chain call and put Marks', async () => {
  const { engine, asked } = fakeEngine({ forward: { value: 772.3, from: 'parity-forward' } })
  // The XSP Dec 2026 768 put was quoted at 14:49:09 UTC on 2026-10-26.
  const now = '2026-10-26T14:55:00.000Z'

  const { options } = await inputsAt(now, engine, ['XSP   261218P00768000'])

  expect(options['XSP   261218P00768000']).toEqual({
    ok: true,
    underlying: '$XSP',
    multiplier: 100,
    quoteTime: '2026-10-26T14:49:09.222Z',
    request: {
      contract: { root: 'XSP', expiry: '2026-12-18', strike: 768, right: 'put', exercise: 'european' },
      valuation: now,
      mark: { value: 15.12, from: 'schwab-mark' },
      spot: { value: 768.69, from: 'schwab-option-quote' },
      rate: { value: 0.0417, from: 'treasury-gov' },
      forward: { value: 772.3, from: 'parity-forward from schwab-chain-marks' },
      dividends: [],
      continuous_yield: { value: 0, from: 'default' },
    },
    rateCurveDate: '2026-10-23',
    dividends: { treatment: 'in-parity-forward', rule: null },
    warnings: [],
  })
  // Both Marks come from one chain response (the call is 19.40 there, not the option quote's
  // 19.395), so they are one snapshot. The forward holds the dividends: none are asked for.
  expect(asked).toEqual([
    { type: 'rate', body: { valuation: now, expiry: '2026-12-18', fallback_percent: 4.043 } },
    {
      type: 'forward',
      body: {
        root: 'XSP',
        expiry: '2026-12-18',
        strike: 768,
        valuation: now,
        call_mark: 19.4,
        put_mark: 15.12,
        rate: 0.0417,
      },
    },
  ])
})

test("a quote more than 30 minutes older than the fetch's newest is refused, and only that option", async () => {
  const { engine } = fakeEngine({ forward: { value: 772.3, from: 'parity-forward' } })
  // The IREN Jan 35 call's quote is aged to the previous session, 2026-10-23 at 14:45:52.5 UTC;
  // the XSP 768 put was quoted on 2026-10-26 at 14:49:09.2. The market's "as of" is the newest
  // quote, not the wall clock, so the IREN call is stale against the XSP put however late `now` is.
  const now = '2026-12-07T12:00:00.000Z'
  const fixture = createFixtureSchwabClient()
  const schwab = {
    ...fixture,
    async quotes(symbols: readonly string[], fields?: Parameters<typeof fixture.quotes>[1]) {
      const found = await fixture.quotes(symbols, fields)
      const iren = found['IREN  270115C00035000']?.quote
      if (iren?.quoteTime) iren.quoteTime -= 3 * 24 * 60 * 60_000
      return found
    },
  }

  const fetched = await marketInputs(
    { schwab, engine },
    { options: ['IREN  270115C00035000', 'XSP   261218P00768000'], equities: [] },
    new Date(now),
  )

  expect(fetched.options['IREN  270115C00035000']).toEqual({
    ok: false,
    reason: 'stale-quote',
    message: "the option quote is 4323 minutes older than the newest quote (the market may have been closed)",
  })
  expect(fetched.options['XSP   261218P00768000']).toEqual(expect.objectContaining({ ok: true }))
  expect(fetched.asOf).toBe('2026-10-26T14:49:09.222Z')
  // Valuation stays at the caller's `now`.
  expect(fetched.valuation).toBe(now)
})

test('quotes within 30 minutes of the newest are fresh, however old they are by the clock', async () => {
  const { engine } = fakeEngine()
  // The three IREN options were quoted between 14:45:52.5 and 14:46:04.6 UTC on 2026-10-26, and
  // the SATA put at 14:37:18.5: just under 9 minutes apart.
  const fetched = await inputsAt('2026-12-07T12:00:00.000Z', engine, [
    'IREN  270115C00035000',
    'IREN  280121C00060000',
    'IREN  261120P00021000',
    'SATA  261120P00095000',
  ])

  expect(Object.values(fetched.options).map((o) => o.ok)).toEqual([true, true, true, true])
  expect(fetched.asOf).toBe('2026-10-26T14:46:04.605Z')
})

test('with no option quotes the "as of" is the newest equity quote, and null with none', async () => {
  const { engine } = fakeEngine()

  const equities = await inputsAt('2026-10-26T14:50:00Z', engine, [], ['IREN', 'SPY', '$XSP'])
  const nothing = await inputsAt('2026-10-26T14:50:00Z', engine, [], [])

  // SPY's quote, 14:48:58.653 UTC, is newer than IREN's; $XSP has no quoteTime.
  expect(equities.asOf).toBe('2026-10-26T14:48:58.653Z')
  expect(nothing.asOf).toBeNull()
})

test('an option Schwab has no quote for, or that is not an OCC symbol, is refused', async () => {
  const { engine } = fakeEngine()

  const { options } = await inputsAt('2026-10-26T14:50:00Z', engine, ['IREN  270115C00099000', 'IREN 35C'])

  expect(options['IREN  270115C00099000']).toEqual(
    expect.objectContaining({ ok: false, reason: 'no-quote' }),
  )
  expect(options['IREN 35C']).toEqual(expect.objectContaining({ ok: false, reason: 'not-occ' }))
})

test("a quarterly dividend payer's option gets the projected cash dividends", async () => {
  // SPY pays 1.88883 a quarter, next ex-date 2026-12-18: one ex-date before the Jan 2027 expiry.
  const projected: DividendsResult = {
    rule: 'quarterly-from-next-ex-date',
    dividends: [{ ex_date: '2026-12-18', amount: 1.88883, from: 'schwab:quarterly-from-next-ex-date' }],
    rolled_forward: false,
  }
  const { engine, asked } = fakeEngine({ dividends: projected })
  const now = '2026-10-26T14:55:00.000Z'

  const { options } = await inputsAt(now, engine, ['SPY   270115C00765000'])

  const spy = options['SPY   270115C00765000']
  if (!spy?.ok) throw new Error(`refused: ${JSON.stringify(spy)}`)
  expect(spy.request.contract.exercise).toBe('american')
  expect(spy.request.dividends).toEqual(projected.dividends)
  expect(spy.request.continuous_yield).toEqual({ value: 0, from: 'default' })
  expect(spy.dividends).toEqual({ treatment: 'discrete', rule: 'quarterly-from-next-ex-date' })
  expect(spy.warnings).toEqual([])
  // Schwab's fundamentals go to the worker in Schwab's units: dollars a payment, payments a
  // year, a percent yield, and the ex-date's day.
  expect(asked.find((a) => a.type === 'dividends')?.body).toEqual({
    valuation: now,
    expiry: '2027-01-15',
    next_div_ex_date: '2026-12-18',
    div_pay_amount: 1.88883,
    div_freq: 4,
    div_yield: 0.97729,
  })
})

test('a payer with no quarterly schedule gets a continuous yield from divYield, flagged', async () => {
  const { engine, asked } = fakeEngine({
    dividends: { rule: 'needs-continuous-yield', dividends: [], rolled_forward: false },
  })
  // SATA's put was quoted at 14:37:18 UTC on 2026-10-26. SATA reports divFreq 0 and a 13.24694%
  // yield.
  const now = '2026-10-26T14:50:00.000Z'

  const { options } = await inputsAt(now, engine, ['SATA  261120P00095000'])

  const sata = options['SATA  261120P00095000']
  if (!sata?.ok) throw new Error(`refused: ${JSON.stringify(sata)}`)
  expect(sata.request.dividends).toEqual([])
  expect(sata.request.continuous_yield).toEqual({
    value: expect.closeTo(0.1324694, 12),
    from: 'schwab:divYield',
  })
  expect(sata.dividends).toEqual({ treatment: 'continuous-yield', rule: 'needs-continuous-yield' })
  expect(sata.warnings).toEqual([
    "dividends are a continuous yield from Schwab's divYield, not a dated schedule",
  ])
  expect(asked.find((a) => a.type === 'dividends')?.body).toEqual(
    expect.objectContaining({ div_freq: 0, div_pay_amount: 0.05, div_yield: 13.24694 }),
  )
})

test("with no Treasury curve the rate is the chain's interestRate, flagged", async () => {
  const { engine } = fakeEngine({
    rate: { value: 0.04043, from: 'schwab-chain-fallback', curveDate: null },
  })

  const { options } = await inputsAt('2026-10-26T14:50:00Z', engine, ['IREN  270115C00035000'])

  const iren = options['IREN  270115C00035000']
  if (!iren?.ok) throw new Error(`refused: ${JSON.stringify(iren)}`)
  expect(iren.request.rate).toEqual({ value: 0.04043, from: 'schwab-chain-fallback' })
  expect(iren.rateCurveDate).toBeNull()
  expect(iren.warnings).toEqual(["no Treasury curve: the rate is Schwab's chain interestRate"])
})

test('with no curve and no fallback the options are refused, not the call', async () => {
  const { engine } = fakeEngine(
    {},
    new PricingError('rate_unavailable', 'no Treasury curve and no fallback'),
  )

  const { options } = await inputsAt('2026-10-26T14:50:00Z', engine, ['IREN  270115C00035000'])

  expect(options['IREN  270115C00035000']).toEqual({
    ok: false,
    reason: 'rate-unavailable',
    message: 'no Treasury curve and no fallback',
  })
})

test('equities are priced at their Mark, and an index at its last price', async () => {
  const { engine } = fakeEngine()

  const { equities } = await inputsAt('2026-10-26T14:50:00Z', engine, [], ['SPY', '$XSP', 'NOPE'])

  expect(equities).toEqual({
    SPY: { ok: true, price: { value: 761.11, from: 'schwab-mark' }, quoteTime: '2026-10-26T14:48:58.653Z' },
    $XSP: { ok: true, price: { value: 768.78, from: 'schwab-last-price' }, quoteTime: null },
    NOPE: { ok: false, reason: 'no-quote', message: 'Schwab has no price for "NOPE"' },
  })
})

test('an option quote with a zero quoteTime is refused as of unknown age', async () => {
  const { engine } = fakeEngine()
  const fixture = createFixtureSchwabClient()
  const schwab = {
    ...fixture,
    async quotes(symbols: readonly string[], fields?: Parameters<typeof fixture.quotes>[1]) {
      const found = await fixture.quotes(symbols, fields)
      for (const quote of Object.values(found)) if (quote.quote) quote.quote.quoteTime = 0
      return found
    },
  }

  const { options, asOf } = await marketInputs(
    { schwab, engine },
    { options: ['IREN  270115C00035000'], equities: [] },
    new Date('2026-10-26T14:50:00Z'),
  )

  expect(options['IREN  270115C00035000']).toEqual(expect.objectContaining({ ok: false, reason: 'stale-quote' }))
  expect(asOf).toBeNull()
})
