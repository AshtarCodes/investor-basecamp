// What the shell shows of the priced values: a Portfolio dropdown entry per Portfolio, and the
// holdings rail of the open one, its Underlyings read off the worst Shock.

import type { PortfolioEntry } from '#/components/shell/portfolio-dropdown.tsx'
import type { RailPortfolio } from '#/components/shell/holdings-rail.tsx'

interface PortfolioRow {
  id: string
  kind: 'account' | 'simulated'
  name: string
  sourcePortfolioId: string | null
  lastSyncedAt: Date | string | null
}

/** The worst Shock of a Portfolio, as much of it as the shell reads. */
interface WorstShockSummary {
  shock: { total: number; byUnderlying: Record<string, number>; breaches: { portfolio: boolean; underlyings: string[] } }
}

interface Summary {
  nlv: number | null
  worst: WorstShockSummary | null
}

/**
 * One dropdown entry per Portfolio, from its summary at the same index (undefined while it is
 * priced). `tokenExpired` marks every Account: one Schwab token serves them all.
 */
export function portfolioEntries(
  portfolios: readonly PortfolioRow[],
  summaries: readonly (Summary | undefined)[],
  tokenExpired: boolean,
): PortfolioEntry[] {
  const names = new Map(portfolios.map((p) => [p.id, p.name]))
  return portfolios.map((p, i) => {
    const summary = summaries[i]
    return {
      id: p.id,
      kind: p.kind,
      name: p.name,
      sourceName: p.sourcePortfolioId ? (names.get(p.sourcePortfolioId) ?? null) : null,
      lastSyncedAt: p.lastSyncedAt ? new Date(p.lastSyncedAt).toISOString() : null,
      nlv: summary?.nlv ?? null,
      worst: summary?.worst?.shock.total ?? null,
      breach: summary?.worst?.shock.breaches.portfolio ?? false,
      tokenExpired: p.kind === 'account' && tokenExpired,
    }
  })
}

interface RailValues extends Omit<RailPortfolio, 'underlyings'> {
  underlyings: readonly { symbol: string; pnl: number }[]
  lossThresholds: readonly { underlying: string | null }[]
}

/** The holdings rail: each Underlying's P/L, and its P/L and breach in the worst Shock. */
export function railPortfolio(values: RailValues, worst: WorstShockSummary | null): RailPortfolio {
  const shock = worst?.shock
  return {
    kind: values.kind,
    name: values.name,
    nlv: values.nlv,
    cash: values.cash,
    marginCushion: values.marginCushion,
    marginCallLevel: values.marginCallLevel,
    underlyings: values.underlyings.map((u) => ({
      symbol: u.symbol,
      pnl: u.pnl,
      shockPnl: shock ? (shock.byUnderlying[u.symbol] ?? 0) : null,
      breach: shock?.breaches.underlyings.includes(u.symbol) ?? false,
      hasThreshold: values.lossThresholds.some((t) => t.underlying === u.symbol),
    })),
    unpriced: values.unpriced,
  }
}
