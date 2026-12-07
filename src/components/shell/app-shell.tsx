// The app shell around every view (ticket 08, shell B): a top bar with the Portfolio dropdown,
// the view tabs and sign-out; the holdings rail; and the keyboard shortcuts (⌘J jump, ⌘/ and
// ⇧⌘/ Portfolios, ⌘. views, L legend, ? shortcuts). It owns the selected Underlying, which
// carries across the views, and the edit mode; key it by Portfolio so both reset on a switch.

import { createContext, type ReactNode, use, useEffect, useState } from 'react'

import { Button } from '#/components/ui/button.tsx'
import { cn } from '#/lib/utils.ts'

import { HoldingsRail, type RailPortfolio } from './holdings-rail.tsx'
import { type JumpCommand, JumpPalette } from './jump-palette.tsx'
import { type PortfolioEntry, PortfolioDropdown } from './portfolio-dropdown.tsx'

export type ViewKey = 'portfolio' | 'scenario' | 'compare'

const VIEWS: readonly { key: ViewKey; label: string }[] = [
  { key: 'portfolio', label: 'Portfolio' },
  { key: 'scenario', label: 'Scenario' },
  { key: 'compare', label: 'Compare' },
]

export interface Go {
  portfolioId?: string
  view?: ViewKey
  /** For the Compare view: the second Portfolio. */
  compareWith?: string
}

interface ShellState {
  selected: string
  setSelected: (symbol: string) => void
  editing: boolean
  setEditing: (editing: boolean) => void
}

const ShellContext = createContext<ShellState | null>(null)

/** The selected Underlying and edit mode, from the shell around the view. */
export function useShellState() {
  const state = use(ShellContext)
  if (!state) throw new Error('useShellState needs the AppShell around it')
  return state
}

const SHORTCUTS: [string, string][] = [
  ['⌘ J', 'Jump to a Portfolio, view, or comparison'],
  ['⌘ /', 'Next Portfolio'],
  ['⇧ ⌘ /', 'Previous Portfolio'],
  ['⌘ .', 'Next view'],
  ['⌘ K', 'Add Position (Simulated Portfolio)'],
  ['L', 'Legend'],
  ['?', 'This list'],
]

function ShortcutList() {
  return (
    <>
      <p className="mb-2 text-sm font-semibold">Keyboard shortcuts</p>
      <dl className="space-y-1.5">
        {SHORTCUTS.map(([keys, meaning]) => (
          <div key={keys} className="flex items-baseline justify-between gap-3">
            <dd className="text-xs text-muted-foreground">{meaning}</dd>
            <dt className="shrink-0 rounded border bg-muted px-1.5 py-0.5 font-mono text-xs">{keys}</dt>
          </div>
        ))}
      </dl>
    </>
  )
}

function cycle<T>(items: readonly T[], index: number, delta: number) {
  return items[(index + delta + items.length) % items.length]
}

export function AppShell({
  entries,
  activeId,
  view,
  email,
  pricing,
  rail,
  onCash,
  go,
  onCopy,
  onSignOut,
  children,
}: {
  entries: readonly PortfolioEntry[]
  activeId: string
  view: ViewKey
  email: string
  /** A value is being priced: shown in the top bar. */
  pricing: boolean
  rail: RailPortfolio
  onCash: (cash: number) => void
  go: (next: Go) => void
  onCopy: () => void
  onSignOut: () => void
  children: ReactNode
}) {
  const [selected, setSelected] = useState(rail.underlyings[0]?.symbol ?? '')
  const [editing, setEditing] = useState(false)
  const [palette, setPalette] = useState(false)
  const active = entries.find((e) => e.id === activeId)

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey)) return
      if (event.key.toLowerCase() === 'j') {
        event.preventDefault()
        setPalette((open) => !open)
        return
      }
      if (event.key === '/' || event.key === '?') {
        event.preventDefault()
        const ordered = [...entries.filter((e) => e.kind === 'account'), ...entries.filter((e) => e.kind === 'simulated')]
        const index = ordered.findIndex((e) => e.id === activeId)
        const next = cycle(ordered, index, event.shiftKey ? -1 : 1)
        if (next && next.id !== activeId) go({ portfolioId: next.id })
        return
      }
      if (event.code === 'Period') {
        event.preventDefault()
        const next = cycle(VIEWS, VIEWS.findIndex((v) => v.key === view), 1)
        if (next) go({ view: next.key })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const others = entries.filter((e) => e.id !== activeId)
  const commands: JumpCommand[] = [
    ...VIEWS.filter((v) => v.key !== view).map((v) => ({
      id: `view-${v.key}`,
      label: `Go to ${v.label} view`,
      run: () => go({ view: v.key }),
    })),
    ...others.map((e) => ({ id: `switch-${e.id}`, label: `Switch to ${e.name}`, run: () => go({ portfolioId: e.id }) })),
    ...others.map((e) => ({
      id: `compare-${e.id}`,
      label: `Compare ${active?.name ?? ''} with ${e.name}`,
      run: () => go({ view: 'compare', compareWith: e.id }),
    })),
    { id: 'copy', label: `Copy ${active?.name ?? ''} to a Simulated Portfolio`, run: onCopy },
  ]

  return (
    <ShellContext value={{ selected, setSelected, editing, setEditing }}>
      <div className="flex h-dvh flex-col">
        <header className="flex shrink-0 items-center gap-6 border-b bg-background px-4">
          <span className="text-sm font-semibold">Basecamp</span>
          <PortfolioDropdown
            entries={entries}
            activeId={activeId}
            onPick={(portfolioId) => go({ portfolioId })}
            onCopy={onCopy}
          />
          <nav aria-label="Views" className="flex self-stretch">
            {VIEWS.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-current={view === item.key ? 'page' : undefined}
                onClick={() => go({ view: item.key })}
                className={cn(
                  'border-b-2 px-4 text-sm',
                  view === item.key
                    ? 'border-foreground font-medium'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {item.label}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-xs">
            {pricing ? (
              <output className="text-muted-foreground">
                Pricing…
              </output>
            ) : null}
            <span className="text-muted-foreground">{email}</span>
            <Button size="xs" variant="outline" onClick={onSignOut}>
              Sign out
            </Button>
          </div>
        </header>
        <div className="flex min-h-0 flex-1">
          <HoldingsRail
            portfolio={rail}
            selected={selected}
            onSelect={setSelected}
            editingCash={rail.kind === 'simulated' && editing}
            onCash={onCash}
            shortcuts={<ShortcutList />}
          />
          <div className="flex min-w-0 flex-1 flex-col">{children}</div>
        </div>
        <JumpPalette commands={commands} open={palette} onClose={() => setPalette(false)} />
      </div>
    </ShellContext>
  )
}
