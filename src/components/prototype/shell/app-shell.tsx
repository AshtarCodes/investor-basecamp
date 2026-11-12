// PROTOTYPE (throwaway). The app shell: a top bar with a Portfolio dropdown and view tabs, contextual
// links, a holdings rail that stays on every view, and keyboard shortcuts
// (⌘J jump, ⌘/ Portfolios, ⌘. views, L legend, ? shortcuts).

import { useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'

import { InspectorRail, type InspectorSlots } from '#/components/prototype/portfolio/variant-c-inspector.tsx'
import { JumpPalette } from './jump-palette.tsx'
import { contextualSlots, CopyButton, Dropdown, PortfolioList, ShortcutList } from './parts.tsx'
import { VIEWS, type ShellContext } from './model.ts'

function TopBar({ ctx }: { ctx: ShellContext }) {
  return (
  <header className="flex shrink-0 items-center gap-6 border-b bg-background px-4">
    <span className="text-sm font-semibold">Basecamp</span>
    <Dropdown
      triggerClassName="my-1.5 flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm hover:bg-muted"
      trigger={
        <>
          <span className="text-xs text-muted-foreground">
            {ctx.active.view.kind === 'account' ? 'Account' : 'Simulated'}
          </span>
          <span className="font-medium">{ctx.active.view.name}</span>
          <ChevronDown className="size-4" />
        </>
      }
    >
      {(close) => (
        <>
          <PortfolioList
            ctx={ctx}
            onPick={(id) => {
              ctx.go({ p: id })
              close()
            }}
          />
          <div className="mt-2 border-t p-2">
            <CopyButton ctx={ctx} />
          </div>
        </>
      )}
    </Dropdown>
    <nav className="flex self-stretch">
      {VIEWS.map((item) => (
        <button
          key={item.key}
          type="button"
          onClick={() => ctx.go({ view: item.key })}
          className={`border-b-2 px-4 text-sm ${
            ctx.view === item.key
              ? 'border-foreground font-medium'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          {item.label}
        </button>
      ))}
    </nav>
  </header>
  )
}

function cycle<T>(items: readonly T[], index: number, delta: number) {
  return items[(index + delta + items.length) % items.length]
}

export function AppShell({ ctx }: { ctx: ShellContext }) {
  // Keyed by Portfolio so the selected Underlying resets when you switch.
  return <AppShellBody key={ctx.active.id} ctx={ctx} />
}

function AppShellBody({ ctx }: { ctx: ShellContext }) {
  const [selected, setSelected] = useState(ctx.active.view.groups[0]?.symbol ?? '')
  const [palette, setPalette] = useState(false)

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
        const ordered = [
          ...ctx.entries.filter((e) => e.view.kind === 'account'),
          ...ctx.entries.filter((e) => e.view.kind === 'simulated'),
        ]
        const index = ordered.findIndex((e) => e.id === ctx.active.id)
        const next = cycle(ordered, index, event.shiftKey ? -1 : 1)
        if (next) ctx.go({ p: next.id })
        return
      }
      if (event.code === 'Period') {
        event.preventDefault()
        const index = VIEWS.findIndex((v) => v.key === ctx.view)
        const next = cycle(VIEWS, index, 1)
        if (next) ctx.go({ view: next.key })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const slots: InspectorSlots = {
    ...contextualSlots(ctx),
    externalRail: { selected },
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <TopBar ctx={ctx} />
      <div className="flex min-h-0 flex-1">
        <InspectorRail
          portfolio={ctx.active.view}
          actions={ctx.actions}
          selected={selected}
          onSelect={setSelected}
          shortcuts={<ShortcutList />}
        />
        <div className="min-w-0 flex-1">{ctx.renderView(slots)}</div>
      </div>
      <JumpPalette ctx={ctx} open={palette} onClose={() => setPalette(false)} />
    </div>
  )
}
