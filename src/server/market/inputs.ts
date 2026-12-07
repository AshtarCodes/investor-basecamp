// Market inputs: the app's own TypeScript copy of the Schwab-payload mapping (spec decision 1,
// ADR 0007 as amended). A quote and a chain become the worker's Mark, spot, contract and exercise
// style; the Underlying's fundamentals become the `dividends` request; an index option's chain
// Marks become the `forward` request; the rate comes from the `rate` request. Every value carries
// its `from`. `tools/schwab/src/schwab_cli/schwab_inputs.py` is the reference; nothing is imported
// from it, and the engine's input builders stay in the engine.

import type { PricingEngine } from '#/server/pricing/engine.ts'
import type {
  CashDividend,
  DividendsResult,
  ForwardMessage,
  PriceRequest,
  RateQuote,
  Sourced,
} from '#/server/pricing/protocol.gen.ts'
import { PricingError } from '#/server/pricing/worker-host.ts'
import { type SchwabClient, SchwabRequestError } from '#/server/schwab/client.ts'
import type { SchwabChain, SchwabFundamental, SchwabQuote } from '#/server/schwab/types.ts'

import { type OccSymbol, parseOcc } from './occ.ts'

/**
 * An option quote more than this older than the newest option quote in the same fetch (the
 * market's "as of") is refused. Measured against the market, not the wall clock, so a closed
 * market's last quotes still price.
 */
const STALE_QUOTE_MS = 30 * 60 * 1000

const EXERCISE = { A: 'american', E: 'european' } as const

/** Why an option Position has no inputs. Each one is about that Position alone. */
type RefusalReason =
  | 'not-occ'
  | 'no-quote'
  | 'stale-quote'
  | 'no-exercise-style'
  | 'no-parity-marks'
  | 'unsupported-root'
  | 'rate-unavailable'

interface Refused {
  ok: false
  reason: RefusalReason
  message: string
}

/** How the contract's dividends are priced, and the `dividends` rule that decided it. */
interface DividendInfo {
  treatment: 'none' | 'discrete' | 'continuous-yield' | 'in-parity-forward'
  rule: DividendsResult['rule'] | null
}

/**
 * One option's inputs. `request` is a ready `PriceRequest` at the Mark: send it as a `price`
 * (adding `greeks`) or as a `batch` contract's `request`, unchanged.
 */
type OptionInputs =
  | {
      ok: true
      /** The Underlying's symbol, `$XSP` style for an index, as Sync stores it. */
      underlying: string
      /** From the quote's reference; null when Schwab gave none. */
      multiplier: number | null
      /** When Schwab quoted the Mark. */
      quoteTime: string
      request: PriceRequest
      /** The Treasury curve's date, or null when the rate is Schwab's chain fallback. */
      rateCurveDate: string | null
      dividends: DividendInfo
      /** Plain-language notes on an input that is a stand-in, for the Position's flags. */
      warnings: string[]
    }
  | Refused

/** An equity's price: its quote's `mark`, or the last price where there is none (an index). */
type EquityQuote =
  | { ok: true; price: Sourced; quoteTime: string | null }
  | { ok: false; reason: 'no-quote'; message: string }

export interface MarketInputs {
  /** The valuation instant every request is priced at: the caller's `now`. */
  valuation: string
  /**
   * The market data's "as of": the newest option quoteTime in the fetch, else the newest equity
   * quoteTime, else null when no quote carried one.
   */
  asOf: string | null
  /** By OCC symbol. */
  options: Record<string, OptionInputs>
  /** By ticker. */
  equities: Record<string, EquityQuote>
}

interface Deps {
  schwab: SchwabClient
  engine: PricingEngine
}

/** What one option quote says about its contract, read before any other request. */
interface OptionFacts {
  occ: OccSymbol
  underlying: string
  exercise: 'american' | 'european'
  mark: number
  spot: number
  quoteTime: string
  multiplier: number | null
}

/**
 * The market inputs for a Portfolio's option and equity Positions at `now`, the valuation
 * instant. Schwab is read once for the option quotes, once for the Underlyings' quotes and
 * fundamentals, and once per chain an option needs. An option that cannot be priced is refused
 * on its own, with the reason; a Schwab reconnect or a dead worker fails the whole call.
 */
export async function marketInputs(
  { schwab, engine }: Deps,
  instruments: { options: readonly string[]; equities: readonly string[] },
  now: Date,
): Promise<MarketInputs> {
  const valuation = now.toISOString()
  const optionSymbols = [...new Set(instruments.options)]
  const optionQuotes = await schwab.quotes(optionSymbols, ['quote', 'reference'])

  const newestOption = newestQuoteTime(optionSymbols.map((s) => optionQuotes[s]))
  const options: Record<string, OptionInputs> = {}
  const facts: OptionFacts[] = []
  for (const symbol of optionSymbols) {
    const read = readOption(symbol, optionQuotes[symbol], newestOption)
    if ('ok' in read) options[symbol] = read
    else facts.push(read)
  }

  const underlyings = [...new Set([...facts.map((f) => f.underlying), ...instruments.equities])]
  const underlyingQuotes = await schwab.quotes(underlyings, ['quote', 'fundamental'])
  const chains = await fetchChains(schwab, facts)

  const requests = memoRequests(engine, valuation)
  for (const fact of facts) {
    options[fact.occ.symbol] = await optionInputs(
      fact,
      chains.get(chainKey(fact, facts)),
      underlyingQuotes[fact.underlying]?.fundamental,
      requests,
      valuation,
    )
  }

  const equities: Record<string, EquityQuote> = {}
  const equityTickers = [...new Set(instruments.equities)]
  for (const ticker of equityTickers) {
    equities[ticker] = equityQuote(ticker, underlyingQuotes[ticker])
  }
  const newest = newestOption ?? newestQuoteTime(equityTickers.map((t) => underlyingQuotes[t]))
  const asOf = newest == null ? null : new Date(newest).toISOString()
  return { valuation, asOf, options, equities }
}

/** The newest `quoteTime` among quotes, epoch milliseconds, or undefined when none has one. */
function newestQuoteTime(quotes: readonly (SchwabQuote | undefined)[]) {
  let newest: number | undefined
  for (const quote of quotes) {
    const time = quote?.quote?.quoteTime
    if (time != null && time > 0 && (newest === undefined || time > newest)) newest = time
  }
  return newest
}

function readOption(
  symbol: string,
  quote: SchwabQuote | undefined,
  newest: number | undefined,
): OptionFacts | Refused {
  const occ = parseOcc(symbol)
  if (!occ) {
    return refuse('not-occ', `not an OCC option symbol (padded root, YYMMDD, C or P, 8-digit strike): ${JSON.stringify(symbol)}`)
  }
  if (!quote) return refuse('no-quote', `Schwab has no quote for ${JSON.stringify(symbol)}: check the OCC symbol`)
  const { mark, underlyingPrice, quoteTime } = quote.quote ?? {}
  if (mark == null || underlyingPrice == null) {
    return refuse('no-quote', `Schwab's quote for ${JSON.stringify(symbol)} has no mark or underlyingPrice`)
  }
  if (quoteTime == null || quoteTime <= 0) {
    return refuse('stale-quote', "Schwab gave no quoteTime, so the quote's age is unknown")
  }
  // `newest` is set: this quote has a quoteTime.
  const age = newest! - quoteTime
  if (age > STALE_QUOTE_MS) {
    const minutes = Math.round(age / 60_000)
    return refuse(
      'stale-quote',
      `the option quote is ${minutes} minutes older than the newest quote (the market may have been closed)`,
    )
  }
  const exerciseType = quote.reference?.exerciseType
  if (!exerciseType) return refuse('no-exercise-style', "Schwab's quote has no exerciseType")
  return {
    occ,
    underlying: quote.reference?.underlying || occ.root,
    exercise: EXERCISE[exerciseType],
    mark,
    spot: underlyingPrice,
    quoteTime: new Date(quoteTime).toISOString(),
    multiplier: quote.reference?.multiplier ?? null,
  }
}

/**
 * The chain an option reads. A European option needs the call and put Marks at its own expiry and
 * strike for the parity forward. An American option needs only the root `interestRate` (one per
 * response, not per expiry), so each Underlying's American options share the first one's chain.
 */
function chainKey(fact: OptionFacts, all: readonly OptionFacts[]): string {
  const source =
    fact.exercise === 'european'
      ? fact
      : all.find((f) => f.underlying === fact.underlying && f.exercise === 'american')!
  return `${source.underlying}|${source.occ.expiry}|${source.occ.strike}`
}

async function fetchChains(schwab: SchwabClient, facts: readonly OptionFacts[]) {
  const chains = new Map<string, SchwabChain | undefined>()
  for (const fact of facts) {
    const key = chainKey(fact, facts)
    if (chains.has(key)) continue
    const { expiry, strike } = fact.occ
    try {
      chains.set(
        key,
        await schwab.chain({ symbol: fact.underlying, fromDate: expiry, toDate: expiry, strike }),
      )
    } catch (error) {
      // The chain is the rate's fallback and an index option's parity Marks; without it the
      // option says what is missing. A reconnect still fails the whole call.
      if (!(error instanceof SchwabRequestError)) throw error
      chains.set(key, undefined)
    }
  }
  return chains
}

/** The worker's `rate` and `dividends` answers, asked once per distinct body. */
function memoRequests(engine: PricingEngine, valuation: string) {
  const rates = new Map<string, Promise<RateQuote>>()
  const dividends = new Map<string, Promise<DividendsResult>>()
  return {
    rate(expiry: string, fallbackPercent: number | null) {
      const key = `${expiry}|${fallbackPercent}`
      let answer = rates.get(key)
      if (!answer) {
        answer = engine.request('rate', { valuation, expiry, fallback_percent: fallbackPercent })
        rates.set(key, answer)
      }
      return answer
    },
    dividends(expiry: string, fundamental: SchwabFundamental | undefined) {
      const body = {
        valuation,
        expiry,
        next_div_ex_date: fundamental?.nextDivExDate?.slice(0, 10) ?? null,
        div_pay_amount: fundamental?.divPayAmount ?? 0,
        div_freq: fundamental?.divFreq ?? 0,
        div_yield: fundamental?.divYield ?? 0,
      }
      const key = JSON.stringify(body)
      let answer = dividends.get(key)
      if (!answer) {
        answer = engine.request('dividends', body)
        dividends.set(key, answer)
      }
      return answer
    },
    forward: (body: Omit<ForwardMessage, 'id' | 'type'>) => engine.request('forward', body),
  }
}

async function optionInputs(
  fact: OptionFacts,
  chain: SchwabChain | undefined,
  fundamental: SchwabFundamental | undefined,
  requests: ReturnType<typeof memoRequests>,
  valuation: string,
): Promise<OptionInputs> {
  const { occ } = fact
  const warnings: string[] = []
  try {
    const quoted = await requests.rate(occ.expiry, chain?.interestRate ?? null)
    const rate: Sourced = { value: quoted.value, from: quoted.from }
    if (quoted.from === 'schwab-chain-fallback') {
      warnings.push("no Treasury curve: the rate is Schwab's chain interestRate")
    }

    let dividends: CashDividend[] = []
    let continuousYield: Sourced = { value: 0, from: 'default' }
    let forward: Sourced | undefined
    let info: DividendInfo
    if (fact.exercise === 'european') {
      // ADR 0001: a European option is priced on the put-call parity forward, which holds the
      // dividends, from the call and put Marks at its strike in one chain response.
      const marks = chainMarks(chain, occ)
      if (marks.call == null || marks.put == null) {
        return refuse(
          'no-parity-marks',
          `a European option is priced on a parity forward, but the chain has no call and put Marks at strike ${occ.strike}`,
        )
      }
      const parity = await requests.forward({
        root: occ.root,
        expiry: occ.expiry,
        strike: occ.strike,
        valuation,
        call_mark: marks.call,
        put_mark: marks.put,
        rate: rate.value,
      })
      forward = { value: parity.value, from: `${parity.from} from schwab-chain-marks` }
      info = { treatment: 'in-parity-forward', rule: null }
    } else {
      if (!fundamental) {
        warnings.push(`Schwab gave no fundamentals for ${fact.underlying}, so it is priced with no dividends`)
      }
      const projection = await requests.dividends(occ.expiry, fundamental)
      const treated = treatDividends(projection, fundamental)
      ;({ dividends, info } = treated)
      continuousYield = treated.continuousYield ?? continuousYield
      warnings.push(...treated.warnings)
    }

    return {
      ok: true,
      underlying: fact.underlying,
      multiplier: fact.multiplier,
      quoteTime: fact.quoteTime,
      request: {
        contract: {
          root: occ.root,
          expiry: occ.expiry,
          strike: occ.strike,
          right: occ.right,
          exercise: fact.exercise,
        },
        valuation,
        mark: { value: fact.mark, from: 'schwab-mark' },
        spot: { value: fact.spot, from: 'schwab-option-quote' },
        rate,
        ...(forward && { forward }),
        dividends,
        continuous_yield: continuousYield,
      },
      rateCurveDate: quoted.curveDate,
      dividends: info,
      warnings,
    }
  } catch (error) {
    if (error instanceof PricingError && error.code === 'rate_unavailable') {
      return refuse('rate-unavailable', error.message)
    }
    if (error instanceof PricingError && error.code === 'model_error') {
      return refuse('unsupported-root', error.message)
    }
    throw error
  }
}

/** The chain's own call and put Marks at the option's expiry and strike. */
function chainMarks(chain: SchwabChain | undefined, occ: OccSymbol) {
  const markIn = (map: SchwabChain['callExpDateMap'] | undefined) => {
    for (const [expiry, byStrike] of Object.entries(map ?? {})) {
      if (expiry.slice(0, 10) !== occ.expiry) continue
      for (const [strike, rows] of Object.entries(byStrike)) {
        if (Math.abs(Number(strike) - occ.strike) < 1e-6 && rows[0]) return rows[0].mark
      }
    }
    return null
  }
  return { call: markIn(chain?.callExpDateMap), put: markIn(chain?.putExpDateMap) }
}

/** Each `dividends` rule becomes a treatment (ticket 14's decisions table, `map_dividends`). */
function treatDividends(
  projection: DividendsResult,
  fundamental: SchwabFundamental | undefined,
): { dividends: CashDividend[]; continuousYield?: Sourced; info: DividendInfo; warnings: string[] } {
  const { rule } = projection
  const yieldPercent = fundamental?.divYield ?? 0
  const continuous = { value: yieldPercent / 100, from: 'schwab:divYield' }
  switch (rule) {
    case 'quarterly-from-next-ex-date':
      return {
        dividends: projection.dividends,
        info: { treatment: 'discrete', rule },
        warnings: projection.rolled_forward
          ? ["Schwab's nextDivExDate is past; the schedule is rolled forward by quarters"]
          : [],
      }
    case 'needs-continuous-yield':
      return {
        dividends: [],
        continuousYield: continuous,
        info: { treatment: 'continuous-yield', rule },
        warnings: ["dividends are a continuous yield from Schwab's divYield, not a dated schedule"],
      }
    case 'unsupported-frequency':
    case 'missing-ex-date':
      return {
        dividends: [],
        continuousYield: continuous,
        info: { treatment: 'continuous-yield', rule },
        warnings: [
          `this Underlying's dividends cannot be projected (rule ${rule}), so they are a continuous yield from Schwab's divYield`,
        ],
      }
    default:
      return {
        dividends: [],
        info: { treatment: 'none', rule },
        warnings: [],
      }
  }
}

function equityQuote(ticker: string, quote: SchwabQuote | undefined): EquityQuote {
  const fields = quote?.quote
  const quoteTime = fields?.quoteTime == null ? null : new Date(fields.quoteTime).toISOString()
  if (fields?.mark != null) return { ok: true, price: { value: fields.mark, from: 'schwab-mark' }, quoteTime }
  if (fields?.lastPrice != null) {
    return { ok: true, price: { value: fields.lastPrice, from: 'schwab-last-price' }, quoteTime }
  }
  return { ok: false, reason: 'no-quote', message: `Schwab has no price for ${JSON.stringify(ticker)}` }
}

function refuse(reason: RefusalReason, message: string): Refused {
  return { ok: false, reason, message }
}
