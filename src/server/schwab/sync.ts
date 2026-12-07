import { and, eq } from 'drizzle-orm'

import { portfolio, position, snapshot } from '#/db/schema/index.ts'
import type { Db } from '#/db/types.ts'
import { createPortfolio } from '#/server/portfolio/portfolio.ts'

import { type SchwabClient, SchwabReconnectError } from './client.ts'
import type { SchwabAccount, SchwabPosition, SchwabQuote } from './types.ts'

// Sync: each Schwab Account's Positions and balances become its Positions, its
// Cash and a new Snapshot, per the facts on the map's "Pull real Schwab
// payloads" ticket.

export type SyncResult =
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
): Promise<SyncResult> {
  let numbers, accounts, quotes
  try {
    ;[numbers, accounts] = await Promise.all([client.accountNumbers(), client.accounts()])
    const optionSymbols = accounts.flatMap((a) =>
      (a.securitiesAccount.positions ?? [])
        .filter((p) => p.instrument.assetType === 'OPTION')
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
  const mapped = accounts.map((account) => {
    const { accountNumber } = account.securitiesAccount
    const hash = hashes.get(accountNumber)
    if (!hash) throw new Error('Schwab returned an Account with no hash in accountNumbers')
    return { hash, defaultName: `Schwab …${accountNumber.slice(-3)}`, ...mapAccount(account, quotes) }
  })

  return db.transaction((tx) => ({
    status: 'synced',
    accounts: mapped.map(({ hash, defaultName, positions, balances }) => {
      let target = tx
        .select({ id: portfolio.id, name: portfolio.name })
        .from(portfolio)
        .where(and(eq(portfolio.userId, userId), eq(portfolio.schwabAccountHash, hash)))
        .get()
      const created = !target
      target ??= createPortfolio(tx, userId, {
        kind: 'account',
        name: defaultName,
        schwabAccountHash: hash,
      })
      const portfolioId = target.id

      tx.delete(position).where(eq(position.portfolioId, portfolioId)).run()
      if (positions.length) {
        tx.insert(position)
          .values(positions.map((p) => ({ ...p, userId, portfolioId })))
          .run()
      }
      tx.update(portfolio)
        .set({ cash: balances.cash, lastSyncedAt: now })
        .where(eq(portfolio.id, portfolioId))
        .run()
      tx.insert(snapshot)
        .values({ userId, portfolioId, takenAt: now, ...balances })
        .run()

      return {
        portfolioId,
        name: target.name,
        created,
        unpriced: positions
          .filter((p) => p.assetType === 'unpriced')
          .map((p) => ({ instrument: p.instrument, schwabAssetType: p.schwabAssetType })),
      }
    }),
  }))
}

function mapAccount(account: SchwabAccount, quotes: Record<string, SchwabQuote>) {
  const { positions = [], currentBalances: current, projectedBalances } = account.securitiesAccount
  return {
    positions: positions.map((p) => mapPosition(p, quotes)),
    balances: {
      netLiquidationValue: current.liquidationValue,
      // Negative while borrowing: cashBalance is 0 and marginBalance is the margin owed.
      cash: roundCents(current.cashBalance + current.marginBalance),
      schwabEquity: current.equity,
      maintenanceRequirement: current.maintenanceRequirement,
      maintenanceCall: current.maintenanceCall,
      isInCall: current.isInCall ?? projectedBalances?.isInCall ?? null,
    },
  }
}

function mapPosition({ instrument, ...p }: SchwabPosition, quotes: Record<string, SchwabQuote>) {
  const { assetType: schwabAssetType, symbol } = instrument
  const isOption = schwabAssetType === 'OPTION'
  const assetType =
    schwabAssetType === 'EQUITY'
      ? 'equity'
      : isOption && instrument.type === 'VANILLA'
        ? 'option'
        : 'unpriced'
  const quantity = p.longQuantity - p.shortQuantity
  const multiplier = isOption
    ? (quotes[symbol]?.reference?.multiplier ?? STANDARD_MULTIPLIER)
    : 1
  return {
    instrument: symbol,
    underlying: isOption ? (instrument.underlyingSymbol ?? symbol) : symbol,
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
