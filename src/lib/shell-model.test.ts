import { describe, expect, it } from 'vitest'

import { portfolioEntries, railPortfolio } from './shell-model.ts'

const worstShock = (total: number, byUnderlying: Record<string, number>, breaches: string[], portfolio: boolean) => ({
  shock: { total, byUnderlying, breaches: { portfolio, underlyings: breaches } },
})

describe('portfolioEntries', () => {
  const portfolios = [
    { id: 'a', kind: 'account' as const, name: 'Schwab …001', sourcePortfolioId: null, lastSyncedAt: new Date('2026-10-26T14:00:00Z') },
    { id: 's', kind: 'simulated' as const, name: 'Copy of Schwab …001', sourcePortfolioId: 'a', lastSyncedAt: null },
  ]

  it('gives each Portfolio its NLV, worst Shock, breach and source name', () => {
    const entries = portfolioEntries(portfolios, [{ nlv: 19_467, worst: worstShock(-8_247, {}, [], true) }, undefined], false)

    expect(entries).toEqual([
      {
        id: 'a',
        kind: 'account',
        name: 'Schwab …001',
        sourceName: null,
        lastSyncedAt: '2026-10-26T14:00:00.000Z',
        nlv: 19_467,
        worst: -8_247,
        breach: true,
        tokenExpired: false,
      },
      {
        id: 's',
        kind: 'simulated',
        name: 'Copy of Schwab …001',
        sourceName: 'Schwab …001',
        lastSyncedAt: null,
        nlv: null,
        worst: null,
        breach: false,
        tokenExpired: false,
      },
    ])
  })

  it('marks only Accounts when the Schwab token has lapsed', () => {
    const entries = portfolioEntries(portfolios, [], true)

    expect(entries.map((e) => e.tokenExpired)).toEqual([true, false])
  })
})

describe('railPortfolio', () => {
  const values = {
    kind: 'account' as const,
    name: 'Schwab …001',
    nlv: 19_467,
    cash: 413,
    marginCushion: null,
    marginCallLevel: null,
    underlyings: [
      { symbol: 'IREN', pnl: -2_488.25 },
      { symbol: 'SPY', pnl: 761.17 },
    ],
    unpriced: [{ id: 'p9', instrument: 'SWVXX', message: 'no quote', totalCost: 1_250.37, nlvAtTotalCost: false }],
    lossThresholds: [
      { underlying: null },
      { underlying: 'IREN' },
    ],
  }

  it("reads each Underlying's Shock P/L and breach off the worst Shock", () => {
    const rail = railPortfolio(values, worstShock(-8_247, { IREN: -6_268 }, ['IREN'], true))

    expect(rail.underlyings).toEqual([
      { symbol: 'IREN', pnl: -2_488.25, shockPnl: -6_268, breach: true, hasThreshold: true },
      { symbol: 'SPY', pnl: 761.17, shockPnl: 0, breach: false, hasThreshold: false },
    ])
    expect(rail).toMatchObject({ kind: 'account', name: 'Schwab …001', nlv: 19_467, cash: 413, unpriced: values.unpriced })
  })

  it('has no Shock P/L without a worst Shock', () => {
    expect(railPortfolio(values, null).underlyings.map((u) => u.shockPnl)).toEqual([null, null])
  })
})
