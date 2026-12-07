import { expect, test } from 'vitest'

import { createFixtureSchwabClient } from './fixture.ts'

const client = createFixtureSchwabClient()

test('a one-strike, one-expiry chain query gets that call and put, as Schwab answers it', async () => {
  const chain = await client.chain({
    symbol: '$XSP',
    fromDate: '2026-12-18',
    toDate: '2026-12-18',
    strike: 768,
  })

  expect(chain.interestRate).toBe(4.043)
  expect(chain.callExpDateMap['2026-12-18:53']?.['768.0']?.[0]?.symbol).toBe('XSP   261218C00768000')
  expect(chain.putExpDateMap['2026-12-18:53']?.['768.0']?.[0]?.symbol).toBe('XSP   261218P00768000')
  expect(chain.numberOfContracts).toBe(2)
})

test('quotes leave out unknown symbols and the blocks not asked for', async () => {
  const quotes = await client.quotes(['SPY', 'NOPE'], ['quote', 'fundamental'])

  expect(Object.keys(quotes)).toEqual(['SPY'])
  expect(quotes.SPY?.fundamental?.divFreq).toBe(4)
  expect(quotes.SPY?.reference).toBeUndefined()
})

test('weekly and monthly price history are the daily candles rolled up, as Schwab answers them', async () => {
  const weekly = await client.priceHistory({ symbol: 'IREN', periodType: 'year', period: 2, frequencyType: 'weekly' })
  const monthly = await client.priceHistory({ symbol: 'IREN', periodType: 'year', period: 5, frequencyType: 'monthly' })

  // The first daily candles are Wed 2025-10-22 (close 51.83), Thu 23 (55.86) and Fri 24 (62.90);
  // the last is Thu 2026-10-22. That is 53 weeks, Monday to Friday, and 13 months.
  expect(weekly.candles).toHaveLength(53)
  expect(weekly.candles[0]).toEqual(expect.objectContaining({ open: 53.65, close: 62.9 }))
  expect(monthly.candles).toHaveLength(13)
})
