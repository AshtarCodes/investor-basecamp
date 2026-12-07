import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'

import { server } from '../../../tests/msw.ts'
import { SchwabReconnectError } from './client.ts'
import accountNumbers from './fixtures/account-numbers.json' with { type: 'json' }
import tokenExpired from './fixtures/token-expired.json' with { type: 'json' }
import { createLiveSchwabClient } from './live.ts'

// The token is handed in: these tests never read the real Keychain.
const client = createLiveSchwabClient({ accessToken: async () => 'test-access-token' })

test('the live client sends the access token as a bearer on a GET', async () => {
  server.use(
    http.get('https://api.schwabapi.com/trader/v1/accounts/accountNumbers', ({ request }) =>
      request.headers.get('authorization') === 'Bearer test-access-token'
        ? HttpResponse.json(accountNumbers)
        : HttpResponse.json(tokenExpired, { status: 401 }),
    ),
  )

  await expect(client.accountNumbers()).resolves.toEqual(accountNumbers)
})

test("Schwab's 401 is the token-expired Reconnect", async () => {
  server.use(
    http.get('https://api.schwabapi.com/trader/v1/accounts', () =>
      HttpResponse.json(tokenExpired, { status: 401 }),
    ),
  )

  const error = await client.accounts().catch((e: unknown) => e)

  expect(error).toBeInstanceOf(SchwabReconnectError)
  expect(error).toMatchObject({ reason: 'token-expired', message: expect.stringContaining('pnpm schwab login') })
})

test('the default price history is one year of daily candles', async () => {
  let query: URLSearchParams | undefined
  server.use(
    http.get('https://api.schwabapi.com/marketdata/v1/pricehistory', ({ request }) => {
      query = new URL(request.url).searchParams
      return HttpResponse.json({ symbol: 'SPY', empty: true, candles: [] })
    }),
  )

  await client.priceHistory({ symbol: 'SPY' })

  expect(Object.fromEntries(query!)).toEqual({
    symbol: 'SPY',
    periodType: 'year',
    period: '1',
    frequencyType: 'daily',
    frequency: '1',
  })
})
