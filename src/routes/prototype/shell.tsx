// PROTOTYPE (throwaway). Three shells around the Inspector, switchable via ?variant=, on /prototype/shell.
// Question: how do you switch between Accounts and Simulated Portfolios, and reach the other views?
// URL: ?variant=A|B|C&p=<portfolio id>&view=portfolio|scenario|compare

import { useMemo, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'

import { Button } from '#/components/ui/button.tsx'
import { PrototypeSwitcher } from '#/components/prototype/switcher.tsx'
import {
  addFromChain,
  addFromOcc,
  isBreach,
  netLiquidationValue,
  type LossThreshold,
  type PortfolioActions,
  type PortfolioView,
} from '#/components/prototype/portfolio/fixture.ts'
import { VariantC } from '#/components/prototype/portfolio/variant-c-inspector.tsx'
import type { InspectorSlots } from '#/components/prototype/portfolio/variant-c-inspector.tsx'
import {
  defaultCompareId,
  initialEntries,
  type Entry,
  type ShellContext,
  type ViewKey,
} from '#/components/prototype/shell/model.ts'
import {
  compute,
  DEFAULT_SCENARIO,
  LOSS_THRESHOLD_PERCENT,
  type Scenario,
} from '#/components/prototype/scenario/model.ts'
import { VariantC as ScenarioRanked } from '#/components/prototype/scenario/variant-c-ranked.tsx'
import { VariantMain as ScenarioGrid } from '#/components/prototype/scenario/variant-main.tsx'
import { bookFor, syncEntry } from '#/components/prototype/shell/scenario-bridge.ts'
import { CompareBar } from '#/components/prototype/shell/parts.tsx'
import { ShellA, shellAName } from '#/components/prototype/shell/shell-a-topbar.tsx'
import { ShellB, shellBName } from '#/components/prototype/shell/shell-b-topbar-links.tsx'
import { ShellC, shellCName } from '#/components/prototype/shell/shell-c-contextual.tsx'

const now = () => new Date().toISOString()

const fresh = (current: PortfolioView): PortfolioView => ({
  ...current,
  lastSyncedAt: now(),
  dataAsOf: now(),
  disconnected: false,
})

const VARIANTS = [
  { key: 'A', name: shellAName },
  { key: 'B', name: shellBName },
  { key: 'C', name: shellCName },
] as const

type VariantKey = (typeof VARIANTS)[number]['key']

export const Route = createFileRoute('/prototype/shell')({
  validateSearch: (
    search: Record<string, unknown>,
  ): { variant: VariantKey; p: string; view: ViewKey; sv: 'grid' | 'ranked' } => ({
    variant: search.variant === 'B' || search.variant === 'C' ? search.variant : 'A',
    p: typeof search.p === 'string' ? search.p : 'ira',
    view: search.view === 'scenario' || search.view === 'compare' ? search.view : 'portfolio',
    sv: search.sv === 'ranked' ? 'ranked' : 'grid',
  }),
  component: ShellPrototypeRoute,
})

function ShellPrototypeRoute() {
  const { variant, p, view, sv } = Route.useSearch()
  const navigate = Route.useNavigate()
  const [rawEntries, setEntries] = useState<Entry[]>(initialEntries)
  const [scenario, setScenario] = useState<Scenario>(DEFAULT_SCENARIO)
  const [thresholdPercent, setThresholdPercent] = useState(LOSS_THRESHOLD_PERCENT)
  // The Inspector's Shock numbers come from the Scenario engine, so every view agrees.
  const entries = useMemo(
    () => rawEntries.map((e) => syncEntry(e, rawEntries, scenario)),
    [rawEntries, scenario],
  )
  const [editing, setEditing] = useState(false)
  const [compareWithId, setCompareWithId] = useState<string | undefined>()
  const active = entries.find((e) => e.id === p) ?? entries[0]
  const compareId = active ? (compareWithId ?? defaultCompareId(entries, active)) : undefined
  const other = entries.find((e) => e.id === compareId) ?? active
  const primaryResult = useMemo(
    () => (active ? compute(bookFor(active, rawEntries), scenario) : undefined),
    [active, rawEntries, scenario],
  )
  const secondaryResult = useMemo(
    () => (other ? compute(bookFor(other, rawEntries), scenario) : undefined),
    [other, rawEntries, scenario],
  )
  if (!active || !primaryResult || !secondaryResult) return null

  function update(id: string, change: (current: PortfolioView) => PortfolioView) {
    setEntries((all) => all.map((e) => (e.id === id ? { ...e, view: change(e.view) } : e)))
  }

  function go(next: { p?: string; view?: ViewKey }) {
    void navigate({ search: (prev) => ({ ...prev, ...next }) })
  }

  function copyInto(name: string, then: Partial<{ view: ViewKey }>) {
    const id = `sim-${Date.now()}`
    const copy = structuredClone(active.view)
    copy.kind = 'simulated'
    copy.name = name
    copy.lastSyncedAt = undefined
    copy.disconnected = false
    setEntries((all) => [...all, { id, source: active.id, view: copy }])
    setCompareWithId(active.id)
    setEditing(false)
    go({ p: id, ...then })
  }

  const actions: PortfolioActions = {
    kind: active.view.kind,
    setKind: () => undefined,
    editing,
    setEditing,
    setCash: (value) => update(active.id, (c) => ({ ...c, cash: value })),
    sync: () => update(active.id, fresh),
    reconnect: () => update(active.id, fresh),
    expireToken: () => update(active.id, (c) => ({ ...c, disconnected: true })),
    addFromOcc: (text, quantity) => update(active.id, (c) => addFromOcc(c, text, quantity)),
    addChainPosition: (input) => update(active.id, (c) => addFromChain(c, input)),
    setUnderlyingThreshold: (symbol, threshold: LossThreshold | undefined) =>
      update(active.id, (c) => ({
        ...c,
        groups: c.groups.map((g) => (g.symbol === symbol ? { ...g, threshold } : g)),
      })),
  }

  const nlv = netLiquidationValue(active.view)
  const breach = isBreach(active.view.worstScenario.pnl, active.view.portfolioThreshold, nlv)

  const ctx: ShellContext = {
    entries,
    active,
    actions,
    view,
    go,
    copyActive: () => copyInto(`Copy of ${active.view.name}`, { view: 'portfolio' }),
    breachAction: breach ? (
      <Button
        size="sm"
        variant="outline"
        className="border-red-300 text-red-700"
        onClick={() => copyInto(`Risk pass on ${active.view.name}`, { view: 'compare' })}
      >
        Start risk-reduction pass
      </Button>
    ) : null,
    compareWithId,
    setCompareWithId,
    renderView: (slots?: InspectorSlots) => {
      if (view === 'scenario' || view === 'compare') {
        const props = {
          scenario,
          setScenario,
          primary: primaryResult,
          secondary: view === 'compare' ? secondaryResult : undefined,
          thresholdPercent,
          setThresholdPercent,
        }
        return (
          <div className="flex h-full min-h-0 flex-col">
            {view === 'compare' ? <CompareBar ctx={ctx} /> : null}
            <div className="min-h-0 flex-1">
              {sv === 'ranked' ? <ScenarioRanked {...props} /> : <ScenarioGrid {...props} />}
            </div>
          </div>
        )
      }
      return (
        <VariantC
          key={active.id}
          portfolio={active.view}
          actions={actions}
          slots={slots ?? { headerActions: ctx.breachAction }}
        />
      )
    },
  }

  return (
    <div className="flex h-dvh flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b-2 border-zinc-900 bg-yellow-300 px-3 py-1 text-xs text-zinc-900">
        <span className="font-mono font-bold">PROTOTYPE · shell</span>
        <span>
          p={active.id} view={view}
        </span>
        {(['grid', 'ranked'] as const).map((key) => (
          <Button
            key={key}
            size="xs"
            variant={sv === key ? 'default' : 'outline'}
            onClick={() => void navigate({ search: (prev) => ({ ...prev, sv: key }) })}
          >
            Scenario: {key === 'grid' ? 'Grid + curves' : 'Ranked'}
          </Button>
        ))}
        <Button
          size="xs"
          variant="outline"
          onClick={() => {
            setScenario(DEFAULT_SCENARIO)
            setEntries(initialEntries())
            setCompareWithId(undefined)
            setEditing(false)
            go({ p: 'ira', view: 'portfolio' })
          }}
        >
          Reset fixture
        </Button>
      </div>
      <div className="min-h-0 flex-1">
        {variant === 'A' ? <ShellA ctx={ctx} /> : null}
        {variant === 'B' ? <ShellB ctx={ctx} /> : null}
        {variant === 'C' ? <ShellC ctx={ctx} /> : null}
      </div>
      <PrototypeSwitcher
        variants={VARIANTS}
        current={variant}
        onChange={(key) => {
          if (key === 'A' || key === 'B' || key === 'C') {
            void navigate({ search: (prev) => ({ ...prev, variant: key }) })
          }
        }}
      />
    </div>
  )
}
