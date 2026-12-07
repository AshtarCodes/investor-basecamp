// The holdings rail, on every view: the Portfolio's Net Liquidation Value, Cash and Margin
// Cushion, its Underlyings with open P/L and worst-Shock P/L (a dot when over a threshold), the
// assets it cannot price, and the Legend. Below a wide window it collapses to symbols, and a
// control slides the full rail out over the page.

import { BookOpen, Keyboard, PanelLeft } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'

import { Button } from '#/components/ui/button.tsx'
import { Input } from '#/components/ui/input.tsx'
import { Separator } from '#/components/ui/separator.tsx'
import { instrumentLabel, pnlClass, signedUsd, usd } from '#/lib/format.ts'
import { cn } from '#/lib/utils.ts'

interface RailUnderlying {
  symbol: string
  pnl: number
  /** The worst Shock's P/L on this Underlying; null while priced. */
  shockPnl: number | null
  breach: boolean
  hasThreshold: boolean
}

export interface RailPortfolio {
  kind: 'account' | 'simulated'
  name: string
  nlv: number
  cash: number
  /** Percent; null when not borrowing. */
  marginCushion: number | null
  marginCallLevel: number | null
  underlyings: RailUnderlying[]
  /** `nlvAtTotalCost`: a Simulated Portfolio's NLV counts it at its Total Cost. */
  unpriced: { id: string; instrument: string; message: string; totalCost: number; nlvAtTotalCost: boolean }[]
}

interface RailProps {
  portfolio: RailPortfolio
  selected: string
  onSelect: (symbol: string) => void
  /** A Simulated Portfolio in edit mode: Cash becomes an input. */
  editingCash: boolean
  onCash: (cash: number) => void
  /** The keyboard shortcuts list, beside the Legend, with the plain L and ? keys. */
  shortcuts: ReactNode
}

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
  )
}

export function HoldingsRail({ portfolio, selected, onSelect, editingCash, onCash, shortcuts }: RailProps) {
  const [legendOpen, setLegendOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [railOpen, setRailOpen] = useState(false)

  const toggleLegend = () => {
    setShortcutsOpen(false)
    setLegendOpen((open) => !open)
  }
  const toggleShortcuts = () => {
    setLegendOpen(false)
    setShortcutsOpen((open) => !open)
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setLegendOpen(false)
        setShortcutsOpen(false)
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return
      if (event.key === '?') {
        setLegendOpen(false)
        setShortcutsOpen((open) => !open)
      } else if (event.key === 'l' || event.key === 'L') {
        setShortcutsOpen(false)
        setLegendOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const full = (onPick: (symbol: string) => void) => (
    <FullRail
      portfolio={portfolio}
      selected={selected}
      onSelect={onPick}
      editingCash={editingCash}
      onCash={onCash}
      legendOpen={legendOpen}
      onToggleLegend={toggleLegend}
      shortcuts={shortcuts}
      shortcutsOpen={shortcutsOpen}
      onToggleShortcuts={toggleShortcuts}
    />
  )

  return (
    <>
      <aside
        aria-label="Holdings"
        className="flex h-full min-h-0 w-14 shrink-0 flex-col items-center gap-1 border-r py-2 lg:hidden"
      >
        <Button size="icon-sm" variant="outline" aria-label="Open holdings" onClick={() => setRailOpen(true)}>
          <PanelLeft />
        </Button>
        {portfolio.underlyings.map((item) => (
          <button
            key={item.symbol}
            type="button"
            aria-label={item.symbol}
            onClick={() => onSelect(item.symbol)}
            className={cn(
              'relative w-12 truncate rounded-md px-1 py-2 text-xs font-semibold',
              item.symbol === selected ? 'bg-muted' : 'hover:bg-muted/50',
            )}
          >
            {item.symbol}
            <span
              className={cn('absolute top-1 right-1 size-1.5 rounded-full', item.breach ? 'bg-red-500' : 'bg-transparent')}
            />
          </button>
        ))}
        <div className="mt-auto flex w-full flex-col items-center gap-1 px-1">
          <div className="relative">
            {shortcutsOpen && !railOpen ? (
              <div className="absolute bottom-0 left-full z-30 ml-3 w-72 rounded-xl border bg-background p-4 shadow-lg">
                {shortcuts}
              </div>
            ) : null}
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="Keyboard shortcuts"
              aria-expanded={shortcutsOpen}
              onClick={toggleShortcuts}
            >
              <Keyboard />
            </Button>
          </div>
          <LegendButton
            compact
            className="w-full"
            open={legendOpen && !railOpen}
            popupClassName="bottom-0 left-full ml-3 max-h-[70vh] w-72 overflow-auto"
            onToggle={toggleLegend}
          />
        </div>
      </aside>
      <aside aria-label="Holdings" className="hidden h-full min-h-0 w-72 shrink-0 flex-col border-r lg:flex">
        {full(onSelect)}
      </aside>
      {railOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-black/40"
            aria-label="Close holdings"
            onClick={() => setRailOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 flex w-72 animate-in flex-col bg-background shadow-xl slide-in-from-left">
            {full((symbol) => {
              onSelect(symbol)
              setRailOpen(false)
            })}
          </aside>
        </div>
      ) : null}
    </>
  )
}

function FullRail({
  portfolio,
  selected,
  onSelect,
  editingCash,
  onCash,
  legendOpen,
  onToggleLegend,
  shortcuts,
  shortcutsOpen,
  onToggleShortcuts,
}: Omit<RailProps, 'shortcuts'> & {
  shortcuts: ReactNode
  shortcutsOpen: boolean
  onToggleShortcuts: () => void
  legendOpen: boolean
  onToggleLegend: () => void
}) {
  const callLevel = portfolio.marginCushion !== null ? portfolio.marginCallLevel : null
  return (
    <>
      <div className="p-4">
        <p className="text-xs text-muted-foreground">
          {portfolio.kind === 'account' ? 'Account' : 'Simulated Portfolio'}
        </p>
        <h1 className="text-lg font-semibold">{portfolio.name}</h1>
        <dl className="mt-3 space-y-3">
          <div>
            <dd className="text-2xl tabular-nums" aria-label="Net Liquidation Value">
              {usd(portfolio.nlv)}
            </dd>
            <dt className="text-xs text-muted-foreground">Net Liquidation Value</dt>
          </div>
          <div>
            {editingCash ? (
              <Input
                // A Hypothetical Trade moves Cash: show the new amount when it changes.
                key={portfolio.cash}
                className="h-8"
                type="number"
                defaultValue={portfolio.cash}
                aria-label="Cash"
                onBlur={(event) => {
                  const value = Number(event.target.value)
                  if (event.target.value.trim() !== '' && Number.isFinite(value) && value !== portfolio.cash) onCash(value)
                }}
              />
            ) : (
              <dd className={cn('text-lg tabular-nums', portfolio.cash < 0 && 'text-red-700')}>{usd(portfolio.cash)}</dd>
            )}
            <dt className="text-xs text-muted-foreground">Cash{portfolio.cash < 0 ? ' · margin owed' : ''}</dt>
          </div>
          <div>
            <dd className="text-lg tabular-nums">
              {portfolio.marginCushion !== null ? `${portfolio.marginCushion.toFixed(1)}%` : '—'}
            </dd>
            <dt className="text-xs text-muted-foreground">
              {callLevel !== null ? `Margin Cushion · call at ${usd(callLevel)}` : 'Margin Cushion · not borrowing'}
            </dt>
          </div>
        </dl>
      </div>
      <Separator />
      <nav aria-label="Underlyings" className="min-h-0 flex-1 overflow-auto p-2">
        {portfolio.underlyings.map((item) => (
          <button
            key={item.symbol}
            type="button"
            aria-label={`${item.symbol}, P/L ${signedUsd(item.pnl)}`}
            aria-current={item.symbol === selected}
            onClick={() => onSelect(item.symbol)}
            className={cn(
              'mb-1 w-full rounded-md px-3 py-2 text-left text-sm',
              item.symbol === selected ? 'bg-muted' : 'hover:bg-muted/50',
            )}
          >
            <span className="flex items-center justify-between">
              <span className="font-medium">{item.symbol}</span>
              <span className={cn('whitespace-nowrap', pnlClass(item.pnl))}>{signedUsd(item.pnl)}</span>
            </span>
            <span className="mt-0.5 flex items-center justify-between text-xs text-muted-foreground">
              <span>Shock {item.shockPnl === null ? '…' : signedUsd(item.shockPnl)}</span>
              <span
                className={cn(
                  'size-2 rounded-full',
                  item.breach ? 'bg-red-500' : item.hasThreshold ? 'bg-emerald-500' : 'bg-zinc-300',
                )}
              />
            </span>
          </button>
        ))}
        {portfolio.unpriced.map((position) => (
          <div key={position.id} title={position.message} className="px-3 py-2 text-xs text-muted-foreground">
            {instrumentLabel(position.instrument)} · unpriced
            {position.nlvAtTotalCost ? ` · in NLV at cost ${usd(position.totalCost)}` : ''}
          </div>
        ))}
      </nav>
      <div className="relative flex items-center gap-2 border-t p-3">
        {shortcutsOpen ? (
          <div className="absolute bottom-full left-3 z-30 mb-2 w-64 rounded-xl border bg-background p-4 shadow-lg">
            {shortcuts}
          </div>
        ) : null}
        <LegendButton
          className="min-w-0 flex-1"
          open={legendOpen}
          popupClassName="bottom-full left-0 mb-2 w-64"
          onToggle={onToggleLegend}
        />
        <Button
          size="icon-sm"
          variant="outline"
          aria-label="Keyboard shortcuts"
          aria-expanded={shortcutsOpen}
          onClick={onToggleShortcuts}
        >
          <Keyboard />
        </Button>
      </div>
    </>
  )
}

const LEGEND = [
  ['Δ Delta', 'How much the Position changes when the Underlying moves $1.'],
  ['Γ Gamma', 'How fast delta itself changes as the Underlying moves.'],
  ['Θ Theta', 'How much value a day takes off, with price and IV unchanged.'],
  ['ν Vega', 'How much the Position changes when IV moves 1 point.'],
  ['IV', "The volatility implied by the contract's current Mark."],
  ['β Beta', 'How many percent this Underlying moves when SPY moves 1%.'],
  [
    'Margin Cushion',
    'The percent Net Liquidation Value can fall before a margin call. The call level under it is that value.',
  ],
] as const

function LegendButton({
  open,
  onToggle,
  popupClassName,
  className,
  compact = false,
}: {
  open: boolean
  onToggle: () => void
  popupClassName: string
  className?: string
  compact?: boolean
}) {
  return (
    <div className={cn('relative', className)}>
      {open ? (
        <div className={cn('absolute z-30 rounded-xl border bg-background p-4 shadow-lg', popupClassName)}>
          <p className="mb-2 text-sm font-semibold">Legend</p>
          <dl className="space-y-2">
            {LEGEND.map(([term, meaning]) => (
              <div key={term}>
                <dt className="text-sm font-medium">{term}</dt>
                <dd className="text-xs text-muted-foreground">{meaning}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
      <Button
        aria-label="Legend"
        className={compact ? undefined : 'w-full'}
        size={compact ? 'icon-sm' : 'sm'}
        variant="default"
        onClick={onToggle}
        aria-expanded={open}
      >
        {compact ? <BookOpen /> : 'Legend'}
      </Button>
    </div>
  )
}
