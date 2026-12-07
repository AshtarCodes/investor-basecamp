// An option chain as the Add Position picker reads it: one row per contract with its OCC symbol
// and Mark, from Schwab's chain through the Schwab client (spec slice 6).

import type { SchwabClient } from '#/server/schwab/client.ts'

interface ChainContract {
  /** OCC symbol. */
  symbol: string
  right: 'call' | 'put'
  /** `YYYY-MM-DD`. */
  expiry: string
  strike: number
  /** Per share; null when Schwab has none. */
  mark: number | null
}

export interface ChainView {
  /** As asked, upper case: `IREN`, `$XSP`. */
  symbol: string
  underlyingPrice: number | null
  /** By expiry, then calls before puts, then strike. */
  contracts: ChainContract[]
}

/** The chain for one Underlying, every expiry and strike Schwab returns. */
export async function chainContracts(schwab: SchwabClient, symbol: string): Promise<ChainView> {
  const asked = symbol.trim().toUpperCase()
  const chain = await schwab.chain({ symbol: asked })
  const contracts: ChainContract[] = []
  for (const [right, map] of [
    ['call', chain.callExpDateMap],
    ['put', chain.putExpDateMap],
  ] as const) {
    for (const [expiryKey, byStrike] of Object.entries(map ?? {})) {
      for (const rows of Object.values(byStrike)) {
        for (const row of rows) {
          contracts.push({
            symbol: row.symbol,
            right,
            expiry: expiryKey.slice(0, 10),
            strike: row.strikePrice,
            mark: row.mark,
          })
        }
      }
    }
  }
  contracts.sort(
    (a, b) =>
      a.expiry.localeCompare(b.expiry) || (a.right === b.right ? 0 : a.right === 'call' ? -1 : 1) || a.strike - b.strike,
  )
  return { symbol: asked, underlyingPrice: chain.underlyingPrice ?? null, contracts }
}
