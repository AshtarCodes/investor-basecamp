import { expect, test } from 'vitest'

import { getPortfolio, listPortfolios } from '#/server/portfolio/portfolio.ts'
import { listScenarios } from '#/server/portfolio/scenario.ts'

import { createTestDb, seedUser } from '../../../tests/db.ts'
import { createFixtureSchwabClient } from './fixture.ts'
import { syncAccounts } from './sync.ts'

// Expected values are worked by hand from the fixture payloads in ./fixtures.

function setup() {
  const db = createTestDb()
  const me = seedUser(db, 'me')
  return { db, me }
}

async function syncedAccount(name: string) {
  const { db, me } = setup()
  const result = await syncAccounts(db, me, createFixtureSchwabClient(), new Date('2026-10-23T20:00:00Z'))
  if (result.status !== 'synced') throw new Error('expected a Sync')
  const synced = result.accounts.find((a) => a.name === name)
  if (!synced) throw new Error(`no Account ${name}`)
  return { db, me, result, account: getPortfolio(db, me, synced.portfolioId)! }
}

function positionOf<P extends { instrument: string }>(account: { positions: P[] }, instrument: string) {
  return account.positions.find((p) => p.instrument === instrument)
}

test('Sync creates one Account per Schwab account, each with the Market shock Scenario', async () => {
  const { db, me } = setup()

  await syncAccounts(db, me, createFixtureSchwabClient())

  const accounts = listPortfolios(db, me)
  expect(accounts.map((a) => [a.kind, a.name])).toEqual([
    ['account', 'Schwab …001'],
    ['account', 'Schwab …002'],
  ])
  for (const account of accounts) {
    expect(listScenarios(db, me, account.id).map((s) => s.name)).toEqual(['Market shock'])
  }
})

test('a short option is a negative quantity with a negative Total Cost', async () => {
  const { account } = await syncedAccount('Schwab …001')

  // shortQuantity 6, averagePrice 5.615 per share: a 3,369 credit.
  expect(positionOf(account, 'IREN  280121C00060000')).toMatchObject({
    assetType: 'option',
    underlying: 'IREN',
    quantity: -6,
    multiplier: 100,
  })
  expect(positionOf(account, 'IREN  280121C00060000')?.totalCost).toBeCloseTo(-3369, 6)
})

test('a long option and an equity carry positive Total Costs', async () => {
  const { account } = await syncedAccount('Schwab …001')

  expect(positionOf(account, 'IREN  270115C00035000')).toMatchObject({
    assetType: 'option',
    quantity: 7,
    multiplier: 100,
  })
  expect(positionOf(account, 'IREN  270115C00035000')?.totalCost).toBeCloseTo(2770.25, 6)
  expect(positionOf(account, 'IREN')).toMatchObject({
    assetType: 'equity',
    schwabAssetType: 'EQUITY',
    underlying: 'IREN',
    quantity: 350,
    multiplier: 1,
  })
  expect(positionOf(account, 'IREN')?.totalCost).toBeCloseTo(10996.03505, 6)
})

test('an index option keeps its index Underlying', async () => {
  const { account } = await syncedAccount('Schwab …002')

  expect(positionOf(account, 'XSP   261218P00768000')).toMatchObject({
    assetType: 'option',
    underlying: '$XSP',
    quantity: 6,
    multiplier: 100,
  })
  expect(positionOf(account, 'XSP   261218P00768000')?.totalCost).toBeCloseTo(8049, 6)
})

test('Cash is cashBalance plus marginBalance, and the Snapshot holds NLV and the Margin Cushion inputs', async () => {
  const { account } = await syncedAccount('Schwab …002')

  expect(account.cash).toBe(-3250.4)
  expect(account.latestSnapshot).toMatchObject({
    netLiquidationValue: 13590.89,
    cash: -3250.4,
    schwabEquity: 4518.89,
    maintenanceRequirement: 4083.79,
    maintenanceCall: 0,
    isInCall: false,
  })
})

test('an asset type v1 cannot price is kept and listed as unpriced', async () => {
  const { account, result } = await syncedAccount('Schwab …001')

  expect(positionOf(account, 'SWVXX')).toMatchObject({
    assetType: 'unpriced',
    schwabAssetType: 'MUTUAL_FUND',
    underlying: 'SWVXX',
    quantity: 1250.37,
  })
  expect(result.status === 'synced' && result.accounts.map((a) => a.unpriced)).toEqual([
    [{ instrument: 'SWVXX', schwabAssetType: 'MUTUAL_FUND' }],
    [],
  ])
})

test('a re-Sync replaces the Positions and adds a Snapshot, keeping the Account and its Scenario', async () => {
  const { db, me, account: before } = await syncedAccount('Schwab …001')
  // Later, the short call is closed and 50 IREN shares are sold.
  const later = await createFixtureSchwabClient().accounts()
  const book = later[0].securitiesAccount
  book.positions = book.positions!.filter((p) => p.instrument.symbol !== 'IREN  280121C00060000')
  book.positions.find((p) => p.instrument.symbol === 'IREN')!.longQuantity = 300

  const again = await syncAccounts(db, me, createFixtureSchwabClient({ accounts: later }), new Date('2026-10-24T14:00:00Z'))

  expect(again.status === 'synced' && again.accounts.map((a) => a.created)).toEqual([false, false])
  const after = getPortfolio(db, me, before.id)!
  expect(after.positions.map((p) => [p.instrument, p.quantity])).toEqual([
    ['IREN', 300],
    ['IREN  270115C00035000', 7],
    ['SPY', 13],
    ['SWVXX', 1250.37],
  ])
  expect(after.lastSyncedAt).toEqual(new Date('2026-10-24T14:00:00Z'))
  expect(after.latestSnapshot?.takenAt).toEqual(new Date('2026-10-24T14:00:00Z'))
  expect(listPortfolios(db, me)).toHaveLength(2)
  expect(listScenarios(db, me, before.id)).toHaveLength(1)
})

test('an expired token asks for one Reconnect and writes nothing', async () => {
  const { db, me } = setup()

  const result = await syncAccounts(db, me, createFixtureSchwabClient({ tokenExpired: true }))

  expect(result).toEqual({
    status: 'reconnect',
    reason: 'token-expired',
    message: expect.stringContaining('pnpm schwab login'),
  })
  expect(listPortfolios(db, me)).toEqual([])
})
