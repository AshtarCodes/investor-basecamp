// PROTOTYPE (throwaway). Shell B: shell A's top bar plus shell C's contextual links, a holdings rail
// that stays on every view, and keyboard shortcuts (⌘J jump, ⌘/ Portfolios, ⌘, ⌘. views, L, ?).

import { useEffect, useState } from 'react'

import { InspectorRail, type InspectorSlots } from '#/components/prototype/portfolio/variant-c-inspector.tsx'
import { contextualSlots, ShortcutList } from './parts.tsx'
import { JumpPalette } from './shell-c-contextual.tsx'
import { TopBar } from './shell-a-topbar.tsx'
import { VIEWS, type ShellContext } from './model.ts'

export const shellBName = 'Top bar + links'

function cycle<T>(items: readonly T[], index: number, delta: number) {
  return items[(index + delta + items.length) % items.length]
}

export function ShellB({ ctx }: { ctx: ShellContext }) {
  // Keyed by Portfolio so the selected Underlying resets when you switch.
  return <ShellBBody key={ctx.active.id} ctx={ctx} />
}

function ShellBBody({ ctx }: { ctx: ShellContext }) {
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
      if (event.code === 'Comma' || event.code === 'Period') {
        event.preventDefault()
        const index = VIEWS.findIndex((v) => v.key === ctx.view)
        const next = cycle(VIEWS, index, event.code === 'Period' ? 1 : -1)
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
