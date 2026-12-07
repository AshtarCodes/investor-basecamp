import type { Db } from '#/db/types.ts'
import { recordAccountSync } from '#/server/portfolio/portfolio.ts'

import { type SchwabClient, SchwabReconnectError } from './client.ts'
import type { SchwabAccount, SchwabPosition, SchwabQuote } from './types.ts'

// Sync: each Schwab Account's Positions and balances become its Positions, its
// Cash and a new Snapshot, per the facts on the map's "Pull real Schwab
// payloads" ticket.

export type SyncOutcome =
  | { status: 'synced'; accounts: SyncedAccount[] }
  | { status: 'reconnect'; reason: SchwabReconnectError['reason']; message: string }

interface SyncedAccount {
  portfolioId: string
  name: string
  /** True the first time Sync saw this Account. */
  created: boolean
  /** The Positions v1 cannot price, kept on the Account. */
  unpriced: { instrument: string; schwabAssetType: string }[]
}

// An option's multiplier is not on the position. When the quote is missing,
// the standard equity option's 100 stands in.
const STANDARD_MULTIPLIER = 100

/**
 * Syncs every Schwab Account the user's token can see. All of Schwab's
 * responses are read first, then every write happens in one transaction. A 401
 * writes nothing and returns the one Reconnect.
 */
export async function syncAccounts(
  db: Db,
  userId: string,
  client: SchwabClient,
  now = new Date(),
): Promise<SyncOutcome> {
  let numbers, accounts, quotes
  try {
    ;[numbers, accounts] = await Promise.all([client.accountNumbers(), client.accounts()])
    const optionSymbols = accounts.flatMap((a) =>
      (a.securitiesAccount.positions ?? [])
        .filter((p) => isOption(p))
        .map((p) => p.instrument.symbol),
    )
    quotes = await client.quotes([...new Set(optionSymbols)], ['reference'])
  } catch (error) {
    if (error instanceof SchwabReconnectError) {
      return { status: 'reconnect', reason: error.reason, message: error.message }
    }
    throw error
  }

  const hashes = new Map(numbers.map((n) => [n.accountNumber, n.hashValue]))
  const toRecord = accounts.map((account) => {
    const { accountNumber } = account.securitiesAccount
    const schwabAccountHash = hashes.get(accountNumber)
    if (!schwabAccountHash) throw new Error('Schwab returned an Account with no hash in accountNumbers')
    // Only a first Sync uses this name. Schwab has no name for an Account, so
    // it is the last three digits, as Schwab shows them.
    const name = `Schwab …${accountNumber.slice(-3)}`
    return { schwabAccountHash, name, ...toPositionsAndBalances(account, quotes) }
  })

  return db.transaction((tx) => ({
    status: 'synced',
    accounts: toRecord.map((account) => ({
      ...recordAccountSync(tx, userId, account, now),
      unpriced: account.positions
        .filter((p) => p.assetType === 'unpriced')
        .map((p) => ({ instrument: p.instrument, schwabAssetType: p.schwabAssetType })),
    })),
  }))
}

function isOption(p: SchwabPosition) {
  return p.instrument.assetType === 'OPTION'
}

function toPositionsAndBalances(account: SchwabAccount, quotes: Record<string, SchwabQuote>) {
  const { positions = [], currentBalances: current, projectedBalances } = account.securitiesAccount
  return {
    positions: positions.map((p) => toPosition(p, quotes)),
    balances: {
      netLiquidationValue: current.liquidationValue,
      // Negative while borrowing: cashBalance is 0 and marginBalance is the margin owed.
      cash: roundCents(current.cashBalance + current.marginBalance),
      schwabEquity: current.equity,
      maintenanceRequirement: current.maintenanceRequirement,
      maintenanceCall: current.maintenanceCall,
      // The captures carry isInCall on initial and projected balances, not current.
      isInCall: current.isInCall ?? projectedBalances?.isInCall ?? null,
    },
  }
}

function toPosition(p: SchwabPosition, quotes: Record<string, SchwabQuote>) {
  const { assetType: schwabAssetType, symbol, type, underlyingSymbol } = p.instrument
  const option = isOption(p)
  const assetType =
    schwabAssetType === 'EQUITY' ? 'equity' : option && type === 'VANILLA' ? 'option' : 'unpriced'
  const quantity = p.longQuantity - p.shortQuantity
  const multiplier = option ? (quotes[symbol]?.reference?.multiplier ?? STANDARD_MULTIPLIER) : 1
  return {
    instrument: symbol,
    underlying: option ? (underlyingSymbol ?? symbol) : symbol,
    assetType,
    schwabAssetType,
    quantity,
    multiplier,
    // averagePrice is per share and positive, so a short comes out a credit.
    totalCost: quantity * multiplier * p.averagePrice,
  } as const
}

function roundCents(dollars: number) {
  return Math.round(dollars * 100) / 100
}
