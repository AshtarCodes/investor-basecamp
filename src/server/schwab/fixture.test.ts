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
