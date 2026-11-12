// PROTOTYPE (throwaway). Shell C: no app chrome. The Inspector's rail title is the Portfolio switcher,
// other views are reached from where the need arises (the worst Shock, a breach, a Simulated Portfolio's
// source), and ⌘J opens a jump palette that can reach everything.

import { useEffect, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

import { Button } from '#/components/ui/button.tsx'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog.tsx'
import { Input } from '#/components/ui/input.tsx'
import type { InspectorSlots } from '#/components/prototype/portfolio/variant-c-inspector.tsx'
import { contextualSlots, CopyButton, Dropdown, PortfolioList } from './parts.tsx'
import { VIEWS, type ShellContext } from './model.ts'

export const shellCName = 'In context + ⌘J'

function Switcher({ ctx, label }: { ctx: ShellContext; label: ReactNode }) {
  return (
    <Dropdown
      triggerClassName="-mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-2 rounded-md px-2 py-1 text-left hover:bg-muted"
      panelClassName="w-80"
      trigger={
        <>
          <span className="min-w-0">
            <span className="block text-xs text-muted-foreground">
              {ctx.active.view.kind === 'account' ? 'Account' : 'Simulated Portfolio'}
            </span>
            <span className="block truncate text-lg font-semibold">{label}</span>
          </span>
          <ChevronDown className="size-4 shrink-0" />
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
  )
}

type Command = { id: string; label: string; run: () => void }

export function JumpPalette({
  ctx,
  open,
  onClose,
}: {
  ctx: ShellContext
  open: boolean
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const commands: Command[] = [
    ...VIEWS.filter((v) => v.key !== ctx.view).map((v) => ({
      id: `view-${v.key}`,
      label: `Go to ${v.label} view`,
      run: () => ctx.go({ view: v.key }),
    })),
    ...ctx.entries
      .filter((e) => e.id !== ctx.active.id)
      .map((e) => ({
        id: `switch-${e.id}`,
        label: `Switch to ${e.view.name}`,
        run: () => ctx.go({ p: e.id }),
      })),
    ...ctx.entries
      .filter((e) => e.id !== ctx.active.id)
      .map((e) => ({
        id: `compare-${e.id}`,
        label: `Compare ${ctx.active.view.name} with ${e.view.name}`,
        run: () => {
          ctx.setCompareWithId(e.id)
          ctx.go({ view: 'compare' })
        },
      })),
    { id: 'copy', label: `Copy ${ctx.active.view.name} to a Simulated Portfolio`, run: ctx.copyActive },
  ]
  const hits = commands.filter((c) => c.label.toLowerCase().includes(query.toLowerCase()))
  const choose = (command: Command | undefined) => {
    if (!command) return
    command.run()
    setQuery('')
    onClose()
  }
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="p-0 sm:max-w-lg">
        <DialogHeader className="px-4 pt-4">
          <DialogTitle>Jump to</DialogTitle>
          <DialogDescription>A Portfolio, a view, or a comparison.</DialogDescription>
        </DialogHeader>
        <Input
          placeholder="Type to filter"
          className="mx-4 w-auto"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') choose(hits[0])
          }}
        />
        <ul className="max-h-72 overflow-auto p-2">
          {hits.map((command, index) => (
            <li key={command.id}>
              <button
                type="button"
                onClick={() => choose(command)}
                className={`w-full rounded px-3 py-1.5 text-left text-sm hover:bg-muted ${index === 0 ? 'bg-muted/60' : ''}`}
              >
                {command.label}
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}

export function ShellC({ ctx }: { ctx: ShellContext }) {
  const [palette, setPalette] = useState(false)

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'j') {
        event.preventDefault()
        setPalette((open) => !open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const slots: InspectorSlots = {
    ...contextualSlots(
      ctx,
      <Button size="sm" variant="ghost" onClick={() => setPalette(true)}>
        Jump ⌘J
      </Button>,
    ),
    railTitle: <Switcher ctx={ctx} label={ctx.active.view.name} />,
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {ctx.view === 'portfolio' ? null : (
        <header className="flex shrink-0 items-center gap-4 border-b bg-background px-4 py-2">
          <div className="w-64">
            <Switcher ctx={ctx} label={ctx.active.view.name} />
          </div>
          <button
            type="button"
            className="text-sm underline"
            onClick={() => ctx.go({ view: 'portfolio' })}
          >
            ← Portfolio
          </button>
          <span className="text-sm text-muted-foreground">/ {ctx.view === 'scenario' ? 'Scenario' : 'Compare'}</span>
          <Button className="ml-auto" size="sm" variant="ghost" onClick={() => setPalette(true)}>
            Jump ⌘J
          </Button>
        </header>
      )}
      <div className="min-h-0 flex-1">{ctx.renderView(slots)}</div>
      <JumpPalette ctx={ctx} open={palette} onClose={() => setPalette(false)} />
    </div>
  )
}
