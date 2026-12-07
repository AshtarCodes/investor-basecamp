import { expect, test } from 'vitest'

import type { SchwabClient } from '#/server/schwab/client.ts'
import { createFixtureSchwabClient } from '#/server/schwab/fixture.ts'

import { marketDataClient, withMarketDataCache } from './cache.ts'

/** The fixture client, recording each read that reaches it. */
function countingClient() {
  const fixture = createFixtureSchwabClient()
  const reads: string[] = []
  const client: SchwabClient = {
    ...fixture,
    accounts: () => (reads.push('accounts'), fixture.accounts()),
    quotes: (symbols, fields) => (reads.push(`quotes ${symbols.join(',')}`), fixture.quotes(symbols, fields)),
    chain: (query) => (reads.push(`chain ${query.symbol}`), fixture.chain(query)),
    priceHistory: (query) => (reads.push(`history ${query.symbol}`), fixture.priceHistory(query)),
  }
  return { client, reads }
}

function clock(start: number) {
  const time = { now: start }
  return { time, now: () => time.now }
}

test('quotes and chains are read from Schwab at most once a minute', async () => {
  const { client, reads } = countingClient()
  const { time, now } = clock(0)
  const cached = withMarketDataCache(client, { now })

  const first = await cached.quotes(['IREN', 'SPY'], ['quote'])
  await cached.chain({ symbol: 'IREN', fromDate: '2027-01-15', toDate: '2027-01-15' })
  time.now = 59_999
  // A second call within the minute is answered from the cache, even for a subset or another
  // order; only the symbol not yet seen is read.
  expect(await cached.quotes(['SPY', 'IREN'], ['quote'])).toEqual(first)
  await cached.quotes(['IREN', 'SATA'], ['quote'])
  await cached.chain({ symbol: 'IREN', fromDate: '2027-01-15', toDate: '2027-01-15' })
  expect(reads).toEqual(['quotes IREN,SPY', 'chain IREN', 'quotes SATA'])

  time.now = 60_000
  await cached.quotes(['IREN'], ['quote'])
  await cached.chain({ symbol: 'IREN', fromDate: '2027-01-15', toDate: '2027-01-15' })
  expect(reads.slice(3)).toEqual(['quotes IREN', 'chain IREN'])
})

test('a quote is cached per set of blocks, and a symbol Schwab does not know stays unknown', async () => {
  const { client, reads } = countingClient()
  const cached = withMarketDataCache(client, { now: () => 0 })

  await cached.quotes(['SPY', 'NOPE'], ['quote'])
  const withFundamentals = await cached.quotes(['SPY', 'NOPE'], ['quote', 'fundamental'])
  expect(await cached.quotes(['NOPE'], ['quote'])).toEqual({})

  expect(withFundamentals.SPY?.fundamental?.divFreq).toBe(4)
  expect(reads).toEqual(['quotes SPY,NOPE', 'quotes SPY,NOPE'])
})

test('accounts are never cached: a Sync always reads Schwab', async () => {
  const { client, reads } = countingClient()
  const cached = withMarketDataCache(client, { now: () => 0 })

  await cached.accounts()
  await cached.accounts()

  expect(reads).toEqual(['accounts', 'accounts'])
})

test("the process's market-data client is one cached client over the fixtures in tests", () => {
  expect(marketDataClient()).toBe(marketDataClient())
  expect(marketDataClient().mode).toBe('fixture')
})
