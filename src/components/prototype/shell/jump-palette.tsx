// PROTOTYPE (throwaway). The ⌘J jump palette: a Portfolio, a view, or a comparison.

import { useState } from 'react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog.tsx'
import { Input } from '#/components/ui/input.tsx'
import { VIEWS, type ShellContext } from './model.ts'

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
