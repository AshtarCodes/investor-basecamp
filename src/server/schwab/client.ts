import type {
  QuoteField,
  SchwabAccount,
  SchwabAccountNumber,
  SchwabChain,
  SchwabPriceHistory,
  SchwabQuote,
} from './types.ts'

// The app's one way to Schwab (ADR 0006). Read-only GETs only: this module has
// no request with another method and no path to an order endpoint (ADR 0004).

export type SchwabMode = 'live' | 'fixture'

interface ChainQuery {
  /** `IREN`, or `$XSP` / `$SPX` for an index. */
  symbol: string
  contractType?: 'CALL' | 'PUT' | 'ALL'
  /** `YYYY-MM-DD`, inclusive. */
  fromDate?: string
  toDate?: string
  strike?: number
  strikeCount?: number
}

interface PriceHistoryQuery {
  symbol: string
  periodType?: 'day' | 'month' | 'year' | 'ytd'
  period?: number
  frequencyType?: 'minute' | 'daily' | 'weekly' | 'monthly'
  frequency?: number
  /** Epoch milliseconds. */
  startDate?: number
  endDate?: number
}

export interface SchwabClient {
  readonly mode: SchwabMode
  /** Each Account's number and the hash every later account call takes. */
  accountNumbers(): Promise<SchwabAccountNumber[]>
  /** Every Account with its Positions and balances. */
  accounts(): Promise<SchwabAccount[]>
  /** Quotes keyed by symbol; a symbol Schwab does not know is left out. */
  quotes(symbols: readonly string[], fields?: readonly QuoteField[]): Promise<Record<string, SchwabQuote>>
  chain(query: ChainQuery): Promise<SchwabChain>
  /** Defaults to one year of daily candles. */
  priceHistory(query: PriceHistoryQuery): Promise<SchwabPriceHistory>
}

/** The blocks a quote carries when the caller names none. */
export const DEFAULT_QUOTE_FIELDS: readonly QuoteField[] = ['quote', 'reference']

const RECONNECT_MESSAGE =
  'Schwab needs reconnecting: run `pnpm schwab login`, then Sync again.'

/**
 * Schwab refused the token (a 401), or there is no token to send. The app
 * never refreshes or logs in itself (ADR 0006): one Reconnect, for every
 * Account, tells you to run `pnpm schwab login`.
 */
export class SchwabReconnectError extends Error {
  constructor(readonly reason: 'token-expired' | 'no-token') {
    super(RECONNECT_MESSAGE)
    this.name = 'SchwabReconnectError'
  }
}

/** Any other failed Schwab response. The body is not kept: it may echo account data. */
export class SchwabRequestError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
  ) {
    super(`Schwab answered ${status} to GET ${path}`)
    this.name = 'SchwabRequestError'
  }
}

const SCHWAB_API = 'https://api.schwabapi.com'

export interface SchwabTransport {
  fetch: (url: URL, init: RequestInit) => Promise<Response>
  /** The OAuth access token to send. Throws `SchwabReconnectError` when there is none. */
  accessToken: () => Promise<string>
}

type Params = Record<string, string | number | undefined>

/** A `SchwabClient` over a transport: the real network, or the fixture set. */
export function createSchwabClient(mode: SchwabMode, transport: SchwabTransport): SchwabClient {
  async function get<T>(path: string, params: Params = {}): Promise<T> {
    const url = new URL(path, SCHWAB_API)
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) url.searchParams.set(key, String(value))
    }
    const token = await transport.accessToken()
    const response = await transport.fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    })
    if (response.status === 401) throw new SchwabReconnectError('token-expired')
    if (!response.ok) throw new SchwabRequestError(response.status, path)
    const body: T = await response.json()
    return body
  }

  return {
    mode,
    accountNumbers: () => get('/trader/v1/accounts/accountNumbers'),
    accounts: () => get('/trader/v1/accounts', { fields: 'positions' }),
    async quotes(symbols, fields = DEFAULT_QUOTE_FIELDS) {
      if (!symbols.length) return {}
      const body = await get<Record<string, SchwabQuote>>('/marketdata/v1/quotes', {
        symbols: symbols.join(','),
        fields: fields.join(','),
      })
      // Unknown symbols come back under `errors`, not as quotes.
      const { errors: _errors, ...quotes } = body
      return quotes
    },
    chain: (query) => get('/marketdata/v1/chains', { ...query }),
    priceHistory: (query) =>
      get('/marketdata/v1/pricehistory', {
        periodType: 'year',
        period: 1,
        frequencyType: 'daily',
        frequency: 1,
        ...query,
      }),
  }
}
