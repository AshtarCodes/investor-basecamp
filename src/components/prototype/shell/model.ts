// PROTOTYPE (throwaway). Fixture and shared types for /prototype/shell:
// how you switch Portfolios and move between views around the Inspector.

import type { ReactNode } from 'react'

import {
  accountFixture,
  isBreach,
  netLiquidationValue,
  simulatedFixture,
  type PortfolioActions,
  type PortfolioView,
} from '#/components/prototype/portfolio/fixture.ts'
import type { InspectorSlots } from '#/components/prototype/portfolio/variant-c-inspector.tsx'

export type ViewKey = 'portfolio' | 'scenario' | 'compare'

export const VIEWS: readonly { key: ViewKey; label: string }[] = [
  { key: 'portfolio', label: 'Portfolio' },
  { key: 'scenario', label: 'Scenario' },
  { key: 'compare', label: 'Compare' },
]

export type Entry = {
  id: string
  /** The Portfolio a Simulated Portfolio was copied from. */
  source?: string
  view: PortfolioView
}

export type ShellContext = {
  entries: Entry[]
  active: Entry
  actions: PortfolioActions
  view: ViewKey
  go: (next: { p?: string; view?: ViewKey }) => void
  /** Copy the active Portfolio into a new Simulated Portfolio and open it. */
  copyActive: () => void
  /** What a Loss Threshold breach starts: a Simulated Portfolio plus the Compare view. */
  breachAction: ReactNode
  compareWithId: string | undefined
  setCompareWithId: (id: string) => void
  /** Renders the current view; the Portfolio view is the real Inspector. */
  renderView: (slots?: InspectorSlots) => ReactNode
}

export function initialEntries(): Entry[] {
  const ira = accountFixture()

  const brokerage = accountFixture()
  brokerage.name = 'Schwab Brokerage ···9017'
  brokerage.cash = 12400
  brokerage.marginCushion = undefined
  brokerage.lastSyncedAt = '2026-10-19T14:05:00.000Z'
  brokerage.dataAsOf = '2026-10-19T14:05:00.000Z'
  brokerage.groups = brokerage.groups.filter((g) => g.symbol === 'SPY' || g.symbol === 'SPX')
  brokerage.unpriced = []
  brokerage.worstScenario = {
    name: 'Market shock',
    shock: 'SPY −15% · IV +20 pts · 0d',
    pnl: -1740,
  }

  ira.name = 'Schwab IRA ···4821'

  const hedge = simulatedFixture()
  hedge.name = 'IRA + IREN hedge'

  const trim = accountFixture()
  trim.kind = 'simulated'
  trim.name = 'IRA with IREN trimmed to 100'
  trim.lastSyncedAt = undefined
  const shares = trim.groups[0]?.positions[0]
  if (trim.groups[0] && shares) {
    shares.quantity = 100
    shares.totalCost = 3100
    shares.marketValue = 4120
    trim.groups[0].worstShockPnl = -1380
  }
  trim.worstScenario = {
    name: 'Market shock',
    shock: 'SPY −15% · IV +20 pts · 0d',
    pnl: -6620,
  }

  return [
    { id: 'ira', view: ira },
    { id: 'brokerage', view: brokerage },
    { id: 'ira-hedge', source: 'ira', view: hedge },
    { id: 'ira-trim', source: 'ira', view: trim },
  ]
}

export function summarize(entry: Entry) {
  const nlv = netLiquidationValue(entry.view)
  const worst = entry.view.worstScenario.pnl
  return {
    nlv,
    worst,
    breach: isBreach(worst, entry.view.portfolioThreshold, nlv),
  }
}

export function clockTime(iso: string | undefined) {
  if (!iso) return ''
  return new Date(iso).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function defaultCompareId(entries: Entry[], active: Entry) {
  if (active.source) return active.source
  return (
    entries.find((e) => e.source === active.id)?.id ??
    entries.find((e) => e.id !== active.id)?.id ??
    active.id
  )
}
