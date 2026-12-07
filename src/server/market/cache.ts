import type { SchwabClient } from '#/server/schwab/client.ts'
import { getSchwabClient } from '#/server/schwab/mode.ts'
import type { SchwabChain, SchwabPriceHistory, SchwabQuote } from '#/server/schwab/types.ts'

// Market data is cached for one minute (spec decision 5): quotes, chains and price history.
// Account reads pass through, so a Sync always sees Schwab's current Positions.

const MARKET_DATA_TTL_MS = 60_000

interface CacheOptions {
  ttlMs?: number
  /** Epoch milliseconds; a test's clock. */
  now?: () => number
}

/** Answers kept for `ttlMs` by key. A failed answer is dropped, so the next call reads again. */
function answers<T>(ttlMs: number, now: () => number) {
  const entries = new Map<string, { at: number; value: Promise<T> }>()
  return {
    fresh(key: string): Promise<T> | undefined {
      const entry = entries.get(key)
      return entry && now() - entry.at < ttlMs ? entry.value : undefined
    },
    remember(key: string, value: Promise<T>) {
      const entry = { at: now(), value }
      entries.set(key, entry)
      value.catch(() => {
        if (entries.get(key) === entry) entries.delete(key)
      })
    },
    once(key: string, read: () => Promise<T>): Promise<T> {
      const held = this.fresh(key)
      if (held) return held
      const value = read()
      this.remember(key, value)
      return value
    },
  }
}

/**
 * The client with its market-data reads cached. A quote is cached per symbol and set of blocks,
 * so a later call for some of the same symbols reads Schwab only for the rest. A failed read is
 * not cached.
 */
export function withMarketDataCache(
  client: SchwabClient,
  { ttlMs = MARKET_DATA_TTL_MS, now = Date.now }: CacheOptions = {},
): SchwabClient {
  const quotes = answers<SchwabQuote | undefined>(ttlMs, now)
  const chains = answers<SchwabChain>(ttlMs, now)
  const histories = answers<SchwabPriceHistory>(ttlMs, now)

  return {
    ...client,
    async quotes(symbols, fields = ['quote', 'reference']) {
      const blocks = fields.toSorted().join(',')
      const keyOf = (symbol: string) => `${blocks}|${symbol}`
      const missing = [...new Set(symbols)].filter((symbol) => !quotes.fresh(keyOf(symbol)))
      if (missing.length) {
        const read = client.quotes(missing, fields)
        for (const symbol of missing) quotes.remember(keyOf(symbol), read.then((found) => found[symbol]))
      }
      // Every entry is taken before the first await, so none can expire part-way.
      const pending = symbols.map((symbol) => [symbol, quotes.fresh(keyOf(symbol))] as const)
      const found: Record<string, SchwabQuote> = {}
      for (const [symbol, quote] of pending) {
        const answered = await quote
        if (answered) found[symbol] = answered
      }
      return found
    },
    chain: (query) => chains.once(JSON.stringify(query), () => client.chain(query)),
    priceHistory: (query) =>
      histories.once(JSON.stringify(query), () => client.priceHistory(query)),
  }
}

let cached: SchwabClient | undefined

/** The process's Schwab client (`getSchwabClient`) with its market data cached for a minute. */
export function marketDataClient(): SchwabClient {
  cached ??= withMarketDataCache(getSchwabClient())
  return cached
}
