// PROTOTYPE (throwaway). Shell A: a top bar. A Portfolio dropdown, then view tabs that follow the Portfolio.

import { ChevronDown } from 'lucide-react'

import type { InspectorSlots } from '#/components/prototype/portfolio/variant-c-inspector.tsx'
import { CopyButton, Dropdown, PortfolioList } from './parts.tsx'
import { VIEWS, type ShellContext } from './model.ts'

export const shellAName = 'Top bar'

export function TopBar({ ctx }: { ctx: ShellContext }) {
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

export function ShellA({ ctx, slots }: { ctx: ShellContext; slots?: InspectorSlots }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <TopBar ctx={ctx} />
      <div className="min-h-0 flex-1">{ctx.renderView(slots)}</div>
    </div>
  )
}
