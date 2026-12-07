import { createSchwabClient, type SchwabClient } from './client.ts'
import accountNumbers from './fixtures/account-numbers.json' with { type: 'json' }
import accounts from './fixtures/accounts-positions.json' with { type: 'json' }
import chains from './fixtures/chains.json' with { type: 'json' }
import priceHistory from './fixtures/price-history.json' with { type: 'json' }
import quotes from './fixtures/quotes.json' with { type: 'json' }
import tokenExpired from './fixtures/token-expired.json' with { type: 'json' }
import type { SchwabAccount } from './types.ts'

// The fixture set is derived from real captures (`.local/schwab/captures/`,
// never committed). The book is invented: two margin Accounts with fake
// numbers and hashes, made-up quantities, average prices and cash, and
// balances recomputed so liquidationValue = Σ marketValue + cashBalance +
// marginBalance. Quotes, chains and candles are public market data from the
// captures (2026-10-23 and 24) and the CLI's fixtures, trimmed. There is no
// captured 401; `token-expired.json` follows Schwab's documented error body.
//
// Holdings: IREN, SPY and SATA shares, IREN calls (long and short), a short
// IREN put, a long XSP put, and SWVXX (a MUTUAL_FUND, which v1 cannot price).
// Quotes: IREN, SPY, SATA, $XSP, and every option held plus the XSP 768 call.
// Chains: IREN, SATA, $XSP and SPY. Price history: IREN, SPY (252 daily
// candles) and SATA (239).
//
// The files are served as opaque JSON bodies, as Schwab's are; the client's
// types apply once the client reads them back.

type ExpDateMap = Record<string, Record<string, unknown[]>>
interface FixtureChain {
  callExpDateMap: ExpDateMap
  putExpDateMap: ExpDateMap
}

const knownQuotes = new Map<string, object>(Object.entries(quotes))
const knownChains = new Map<string, FixtureChain>(Object.entries(chains))
const knownHistories = new Map<string, object>(Object.entries(priceHistory))

interface FixtureOptions {
  /** Every request answers Schwab's 401, as an expired token does. */
  tokenExpired?: boolean
  /** Replaces the accounts-with-positions payload, e.g. a later Snapshot. */
  accounts?: SchwabAccount[]
}

/** The fixture `SchwabClient`. It never reads or writes the Keychain. */
export function createFixtureSchwabClient(options: FixtureOptions = {}): SchwabClient {
  return createSchwabClient('fixture', {
    accessToken: async () => 'fixture-access-token',
    fetch: async (url) => (options.tokenExpired ? json(tokenExpired, 401) : route(url, options)),
  })
}

function route(url: URL, options: FixtureOptions): Response {
  const param = (name: string) => url.searchParams.get(name) ?? undefined
  switch (url.pathname) {
    case '/trader/v1/accounts/accountNumbers':
      return json(accountNumbers)
    case '/trader/v1/accounts':
      return json(options.accounts ?? accounts)
    case '/marketdata/v1/quotes': {
      const fields = (param('fields') ?? 'quote,reference').split(',')
      const found: Record<string, object> = {}
      for (const symbol of (param('symbols') ?? '').split(',')) {
        const quote = knownQuotes.get(symbol)
        if (quote) found[symbol] = onlyFields(quote, fields)
      }
      return json(found)
    }
    case '/marketdata/v1/chains': {
      const chain = knownChains.get(param('symbol') ?? '')
      if (!chain) return json({ symbol: param('symbol'), status: 'FAILED' }, 400)
      return json(filterChain(chain, url.searchParams))
    }
    case '/marketdata/v1/pricehistory': {
      const history = knownHistories.get(param('symbol') ?? '')
      return json(history ?? { symbol: param('symbol'), empty: true, candles: [] })
    }
    default:
      return json({ errors: [{ status: '404', title: 'Not Found' }] }, 404)
  }
}

function json(body: unknown, status = 200) {
  return Response.json(body, { status })
}

function onlyFields(quote: object, fields: string[]) {
  const blocks = ['quote', 'fundamental', 'extended', 'reference', 'regular']
  return Object.fromEntries(
    Object.entries(quote).filter(([key]) => !blocks.includes(key) || fields.includes(key)),
  )
}

/** Applies the chain query's contract type, date range and strike, as Schwab does. */
function filterChain(chain: FixtureChain, query: URLSearchParams) {
  const type = query.get('contractType') ?? 'ALL'
  const from = query.get('fromDate')
  const to = query.get('toDate')
  const strike = query.get('strike')
  const keep = (map: ExpDateMap) => {
    const kept: ExpDateMap = {}
    for (const [expiry, byStrike] of Object.entries(map)) {
      const date = expiry.slice(0, 10)
      if ((from && date < from) || (to && date > to)) continue
      const strikes = Object.entries(byStrike).filter(
        ([key]) => strike === null || Number(key) === Number(strike),
      )
      if (strikes.length) kept[expiry] = Object.fromEntries(strikes)
    }
    return kept
  }
  const callExpDateMap = type === 'PUT' ? {} : keep(chain.callExpDateMap)
  const putExpDateMap = type === 'CALL' ? {} : keep(chain.putExpDateMap)
  const numberOfContracts = [callExpDateMap, putExpDateMap]
    .flatMap((map) => Object.values(map).flatMap((byStrike) => Object.values(byStrike)))
    .reduce((n, rows) => n + rows.length, 0)
  return { ...chain, callExpDateMap, putExpDateMap, numberOfContracts }
}
