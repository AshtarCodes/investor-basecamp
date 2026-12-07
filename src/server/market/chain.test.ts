import { expect, test } from 'vitest'

import { createFixtureSchwabClient } from '#/server/schwab/fixture.ts'

import { chainContracts } from './chain.ts'

// Read by hand off src/server/schwab/fixtures/chains.json.

test("a chain lists every contract with its OCC symbol and Mark, by expiry, right and strike", async () => {
  const chain = await chainContracts(createFixtureSchwabClient(), 'iren')

  expect(chain.symbol).toBe('IREN')
  expect(chain.underlyingPrice).toBe(25.91)
  // 3 expiries: 8 + 7 + 6 strikes, calls and puts.
  expect(chain.contracts).toHaveLength(42)
  expect(chain.contracts[0]).toEqual({
    symbol: 'IREN  261120C00020000',
    right: 'call',
    expiry: '2026-11-20',
    strike: 20,
    mark: expect.any(Number),
  })
  expect(chain.contracts.find((c) => c.symbol === 'IREN  270115P00020000')).toEqual({
    symbol: 'IREN  270115P00020000',
    right: 'put',
    expiry: '2027-01-15',
    strike: 20,
    mark: 2.17,
  })
  const expiries = chain.contracts.map((c) => c.expiry)
  expect(expiries).toEqual(expiries.toSorted())
})
