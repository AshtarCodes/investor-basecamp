// PROTOTYPE (throwaway). Pieces the three shells share: the Portfolio list, a dropdown, and stub views.

import { useState, type ReactNode } from 'react'

import { Button } from '#/components/ui/button.tsx'
import type { InspectorSlots } from '#/components/prototype/portfolio/variant-c-inspector.tsx'
import { pnlClass, usd } from '#/components/prototype/portfolio/fixture.ts'
import {
  clockTime,
  defaultCompareId,
  summarize,
  type Entry,
  type ShellContext,
} from './model.ts'

export function Dropdown({
  trigger,
  triggerClassName,
  panelClassName = 'w-96',
  children,
}: {
  trigger: ReactNode
  triggerClassName?: string
  panelClassName?: string
  children: (close: () => void) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        className={triggerClassName}
        onClick={() => setOpen((value) => !value)}
      >
        {trigger}
      </button>
      {open ? (
        <>
          <button
            type="button"
            aria-label="Close menu"
            className="fixed inset-0 z-40 cursor-default"
            onClick={close}
          />
          <div
            className={`absolute top-full left-0 z-50 mt-1 rounded-md border bg-popover p-1 text-popover-foreground shadow-lg ${panelClassName}`}
          >
            {children(close)}
          </div>
        </>
      ) : null}
    </div>
  )
}

function StatusDot({ entry }: { entry: Entry }) {
  const { breach } = summarize(entry)
  const tone = breach
    ? 'bg-red-500'
    : entry.view.disconnected
      ? 'bg-amber-500'
      : 'bg-transparent'
  return <span className={`mt-1.5 size-2 shrink-0 rounded-full ${tone}`} />
}

export function PortfolioRow({
  entry,
  entries,
  active,
  onPick,
}: {
  entry: Entry
  entries: Entry[]
  active: boolean
  onPick: () => void
}) {
  const { nlv, worst } = summarize(entry)
  const source = entries.find((e) => e.id === entry.source)
  const subtitle =
    entry.view.kind === 'account'
      ? entry.view.disconnected
        ? 'token expired'
        : `synced ${clockTime(entry.view.lastSyncedAt)}`
      : `from ${source?.view.name ?? 'scratch'}`
  return (
    <button
      type="button"
      aria-current={active}
      onClick={onPick}
      className={`flex w-full items-start gap-2 rounded px-2 py-1.5 text-left hover:bg-muted ${active ? 'bg-muted' : ''}`}
    >
      <StatusDot entry={entry} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{entry.view.name}</span>
        <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>
      </span>
      <span className="shrink-0 text-right text-xs tabular-nums">
        <span className="block">{usd(nlv)}</span>
        <span className={`block ${pnlClass(worst)}`}>{usd(worst)}</span>
      </span>
    </button>
  )
}

/** Accounts and Simulated Portfolios as two groups. Reused by every shell. */
export function PortfolioList({
  ctx,
  onPick,
  renderExtra,
}: {
  ctx: ShellContext
  onPick: (id: string) => void
  /** Content under the active row (the sidebar shows its views there). */
  renderExtra?: (entry: Entry) => ReactNode
}) {
  const groups: { label: string; items: Entry[] }[] = [
    { label: 'Accounts', items: ctx.entries.filter((e) => e.view.kind === 'account') },
    { label: 'Simulated Portfolios', items: ctx.entries.filter((e) => e.view.kind === 'simulated') },
  ]
  return (
    <div className="space-y-2">
      {groups.map((group) => (
        <div key={group.label}>
          <p className="px-2 pt-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
            {group.label}
          </p>
          {group.items.map((entry) => (
            <div key={entry.id}>
              <PortfolioRow
                entry={entry}
                entries={ctx.entries}
                active={entry.id === ctx.active.id}
                onPick={() => onPick(entry.id)}
              />
              {entry.id === ctx.active.id ? renderExtra?.(entry) : null}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

export function CopyButton({ ctx, className }: { ctx: ShellContext; className?: string }) {
  return (
    <Button size="xs" variant="outline" className={className} onClick={ctx.copyActive}>
      + Copy {ctx.active.view.kind === 'account' ? 'Account' : 'this'} to a Simulated Portfolio
    </Button>
  )
}

export function ScenarioStub({ ctx, selected }: { ctx: ShellContext; selected?: string }) {
  const { view } = ctx.active
  return (
    <div className="h-full overflow-auto p-6">
      <p className="text-xs text-muted-foreground">
        Scenario view, stub. The real prototype is on branch prototype/scenario-views.
      </p>
      <h2 className="mt-1 text-xl font-semibold">{view.worstScenario.name} on {view.name}</h2>
      <p className="mt-2 text-sm">
        Worst Shock {view.worstScenario.shock}:{' '}
        <span className={pnlClass(view.worstScenario.pnl)}>{usd(view.worstScenario.pnl)}</span>
      </p>
      <table className="mt-4 text-sm tabular-nums">
        <tbody>
          {view.groups.map((group) => (
            <tr key={group.symbol} className={group.symbol === selected ? 'bg-muted' : ''}>
              <td className="pr-6 font-medium">{group.symbol}</td>
              <td className={pnlClass(group.worstShockPnl)}>{usd(group.worstShockPnl)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Button className="mt-4" size="sm" variant="outline" onClick={() => ctx.go({ view: 'compare' })}>
        Compare this Scenario with another Portfolio →
      </Button>
    </div>
  )
}

export function CompareStub({ ctx, selected }: { ctx: ShellContext; selected?: string }) {
  const otherId = ctx.compareWithId ?? defaultCompareId(ctx.entries, ctx.active)
  const other = ctx.entries.find((e) => e.id === otherId) ?? ctx.active
  const a = summarize(ctx.active)
  const b = summarize(other)
  const rows: [string, string, string][] = [
    ['Net Liquidation Value', usd(a.nlv), usd(b.nlv)],
    ['Cash', usd(ctx.active.view.cash), usd(other.view.cash)],
    ['Worst Shock', usd(a.worst), usd(b.worst)],
    ['Over Loss Threshold', a.breach ? 'yes' : 'no', b.breach ? 'yes' : 'no'],
  ]
  const mine = ctx.active.view.groups.find((g) => g.symbol === selected)
  const theirs = other.view.groups.find((g) => g.symbol === selected)
  if (selected) {
    rows.push([
      `${selected} Shock P/L`,
      mine ? usd(mine.worstShockPnl) : '—',
      theirs ? usd(theirs.worstShockPnl) : '—',
    ])
  }
  return (
    <div className="h-full overflow-auto p-6">
      <p className="text-xs text-muted-foreground">
        Compare view, stub. The real prototype is on branch prototype/scenario-views.
      </p>
      <h2 className="mt-1 text-xl font-semibold">Compare</h2>
      <p className="mt-2 text-sm">
        {ctx.active.view.name} against{' '}
        <select
          aria-label="Compare with"
          className="rounded border px-1 py-0.5"
          value={other.id}
          onChange={(event) => ctx.setCompareWithId(event.target.value)}
        >
          {ctx.entries
            .filter((e) => e.id !== ctx.active.id)
            .map((e) => (
              <option key={e.id} value={e.id}>
                {e.view.name}
              </option>
            ))}
        </select>
        {ctx.active.source === other.id ? (
          <span className="ml-2 text-xs text-muted-foreground">its source</span>
        ) : null}
      </p>
      <table className="mt-4 text-sm tabular-nums">
        <thead className="text-left text-muted-foreground">
          <tr>
            <th className="pr-8 font-normal">Measure</th>
            <th className="pr-8 font-normal">{ctx.active.view.name}</th>
            <th className="font-normal">{other.view.name}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, left, right]) => (
            <tr key={label}>
              <td className="pr-8 text-muted-foreground">{label}</td>
              <td className="pr-8">{left}</td>
              <td>{right}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Links placed where the need arises: the worst Shock, a breach, a Simulated Portfolio's source. */
export function contextualSlots(ctx: ShellContext, extra?: ReactNode): InspectorSlots {
  const source = ctx.entries.find((e) => e.id === ctx.active.source)
  return {
    onWorstShock: () => ctx.go({ view: 'scenario' }),
    headerActions: (
      <>
        {ctx.breachAction}
        {source ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              ctx.setCompareWithId(source.id)
              ctx.go({ view: 'compare' })
            }}
          >
            Compare with {source.view.name}
          </Button>
        ) : null}
        {extra}
      </>
    ),
  }
}

const SHORTCUTS: [string, string][] = [
  ['⌘ J', 'Jump to a Portfolio, view, or comparison'],
  ['⌘ /', 'Next Portfolio'],
  ['⇧ ⌘ /', 'Previous Portfolio'],
  ['⌘ .', 'Next view'],
  ['⌘ ,', 'Previous view'],
  ['⌘ K', 'Add Position (Simulated Portfolio)'],
  ['L', 'Legend'],
  ['?', 'This list'],
]

export function ShortcutList() {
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
