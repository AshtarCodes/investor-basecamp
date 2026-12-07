// The top bar's Portfolio dropdown: Accounts and Simulated Portfolios in two groups, each row with
// Net Liquidation Value and worst Shock P/L, a red dot on a breach and an amber one when the
// Schwab token has lapsed. It ends with "Copy to a Simulated Portfolio".

import { ChevronDown } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '#/components/ui/button.tsx'
import { clockTime, pnlClass, signedWholeUsd, usd } from '#/lib/format.ts'
import { cn } from '#/lib/utils.ts'

export interface PortfolioEntry {
  id: string
  kind: 'account' | 'simulated'
  name: string
  /** The name of the Portfolio a Simulated Portfolio was copied from. */
  sourceName: string | null
  lastSyncedAt: string | null
  /** Null while it is being priced. */
  nlv: number | null
  /** The worst Shock P/L over its Scenarios; null while priced or with no Scenario. */
  worst: number | null
  breach: boolean
  tokenExpired: boolean
}

export function PortfolioDropdown({
  entries,
  activeId,
  onPick,
  onCopy,
}: {
  entries: readonly PortfolioEntry[]
  activeId: string
  onPick: (id: string) => void
  onCopy: () => void
}) {
  const [open, setOpen] = useState(false)
  const active = entries.find((e) => e.id === activeId)
  const close = () => setOpen(false)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (open && event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const groups = [
    { label: 'Accounts', items: entries.filter((e) => e.kind === 'account') },
    { label: 'Simulated Portfolios', items: entries.filter((e) => e.kind === 'simulated') },
  ]
  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        className="my-1.5 flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm hover:bg-muted"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="text-xs text-muted-foreground">{active?.kind === 'account' ? 'Account' : 'Simulated'}</span>
        <span className="font-medium">{active?.name}</span>
        <ChevronDown className="size-4" aria-hidden />
      </button>
      {open ? (
        <>
          <button
            type="button"
            aria-label="Close menu"
            tabIndex={-1}
            className="fixed inset-0 z-40 cursor-default"
            onClick={close}
          />
          <div
            role="menu"
            aria-label="Portfolios"
            className="absolute top-full left-0 z-50 mt-1 w-96 rounded-md border bg-popover p-1 text-popover-foreground shadow-lg"
          >
            <div className="space-y-2">
              {groups.map((group) =>
                group.items.length ? (
                  <Group key={group.label} label={group.label}>
                    {group.items.map((entry) => (
                      <PortfolioRow
                        key={entry.id}
                        entry={entry}
                        active={entry.id === activeId}
                        onPick={() => {
                          onPick(entry.id)
                          close()
                        }}
                      />
                    ))}
                  </Group>
                ) : null,
              )}
            </div>
            <div className="mt-2 border-t p-2">
              <Button
                role="menuitem"
                size="xs"
                variant="outline"
                onClick={() => {
                  onCopy()
                  close()
                }}
              >
                + Copy {active?.kind === 'account' ? 'Account' : 'this'} to a Simulated Portfolio
              </Button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="px-2 pt-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
        {label}
      </legend>
      {children}
    </fieldset>
  )
}

function PortfolioRow({ entry, active, onPick }: { entry: PortfolioEntry; active: boolean; onPick: () => void }) {
  const subtitle =
    entry.kind === 'account'
      ? entry.tokenExpired
        ? 'token expired'
        : entry.lastSyncedAt
          ? `synced ${clockTime(entry.lastSyncedAt)}`
          : 'not synced'
      : `from ${entry.sourceName ?? 'scratch'}`
  return (
    <button
      type="button"
      role="menuitem"
      aria-current={active}
      onClick={onPick}
      className={cn('flex w-full items-start gap-2 rounded px-2 py-1.5 text-left hover:bg-muted', active && 'bg-muted')}
    >
      <StatusDot entry={entry} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{entry.name}</span>
        <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>
      </span>
      <span className="shrink-0 text-right text-xs tabular-nums">
        <span className="block">{entry.nlv === null ? '…' : usd(entry.nlv)}</span>
        <span className={cn('block', entry.worst !== null && pnlClass(entry.worst))}>
          {entry.worst === null ? '…' : signedWholeUsd(entry.worst)}
        </span>
      </span>
    </button>
  )
}

function StatusDot({ entry }: { entry: PortfolioEntry }) {
  const status = entry.breach
    ? { text: 'over its Loss Threshold', color: 'bg-red-500' }
    : entry.tokenExpired
      ? { text: 'Schwab token expired', color: 'bg-amber-500' }
      : null
  return (
    <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', status?.color)}>
      {status ? <span className="sr-only">{status.text}</span> : null}
    </span>
  )
}
