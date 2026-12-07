// The Portfolio view, the Inspector (ticket 08): the worst Shock of the Portfolio's Scenarios
// against its Loss Threshold and margin-call level, freshness and Sync for an Account or editing
// for a Simulated Portfolio, then the selected Underlying's detail and its own Loss Threshold.

import { useEffect, useState } from 'react'

import { Badge } from '#/components/ui/badge.tsx'
import { Button } from '#/components/ui/button.tsx'
import {
  dateTime,
  instrumentLabel,
  type IvShiftMode,
  pnlClass,
  shockLabel,
  signedPercent,
  signedUsd,
  usd,
  usdCents,
} from '#/lib/format.ts'
import type { WorstShock } from '#/lib/risk-queries.ts'
import { cn } from '#/lib/utils.ts'
import type { PortfolioValues } from '#/server/risk/service.ts'

import { PortfolioThreshold, UnderlyingThreshold } from './threshold.tsx'

type UnderlyingValues = PortfolioValues['underlyings'][number]
type PositionValue = UnderlyingValues['positions'][number]

export interface InspectorProps {
  values: PortfolioValues
  /** Null while priced, or with no Scenario. */
  worst: WorstShock | null
  selected: string
  editing: boolean
  onEditing: (editing: boolean) => void
  /** The Schwab token has lapsed: what to do about it. */
  reconnect: string | null
  syncing: boolean
  sourceName: string | null
  onSync: () => void
  onOpenScenario: () => void
  onStartRiskPass: () => void
  onCompareWithSource: () => void
  onAddPosition: () => void
  onPortfolioThreshold: (percent: number | null) => void
  onUnderlyingThreshold: (symbol: string, dollars: number | null) => void
  onRemoveTrade: (positionId: string) => void
}

export function Inspector(props: InspectorProps) {
  const { values, worst, editing } = props
  const [showGreeks, setShowGreeks] = useState(false)
  const [showShock, setShowShock] = useState(false)
  const group = values.underlyings.find((u) => u.symbol === props.selected) ?? values.underlyings[0]
  const portfolioThreshold = values.lossThresholds.find((t) => t.underlying === null)
  const shock = worst?.shock ?? null
  const breach = shock?.breaches.portfolio ?? false
  const simulated = values.kind === 'simulated'
  const { onAddPosition } = props

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (simulated && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        onAddPosition()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [simulated, onAddPosition])

  return (
    <div className="flex h-full min-h-0 overflow-x-auto bg-background">
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b px-6 py-3">
          <div>
            <p className="text-xs text-muted-foreground">
              {shock && worst ? (
                <>
                  Worst Shock · {worst.list.scenario.name} · {shockLabel(shock, worst.list.scenario.ivShiftMode)} ·{' '}
                  {worst.list.scenario.daysForward}d
                </>
              ) : (
                'Worst Shock'
              )}
              <button type="button" className="ml-2 underline hover:text-foreground" onClick={props.onOpenScenario}>
                open in Scenario view →
              </button>
            </p>
            <p
              aria-label="Worst Shock P/L"
              className={cn('text-xl font-semibold whitespace-nowrap', shock && pnlClass(shock.total))}
            >
              {shock ? signedUsd(shock.total) : '—'}
              {breach ? (
                <Badge variant="destructive" className="ml-2 align-middle">
                  over Loss Threshold
                </Badge>
              ) : portfolioThreshold?.dollars != null ? (
                <span className="ml-2 text-sm font-normal text-muted-foreground">
                  of {usd(portfolioThreshold.dollars)} budget
                </span>
              ) : null}
              {shock?.marginCall ? (
                <Badge variant="destructive" className="ml-2 align-middle">
                  margin call · NLV {usd(values.nlv + shock.total)}
                </Badge>
              ) : null}
            </p>
            <p className="mt-1 text-xs">
              <PortfolioThreshold threshold={portfolioThreshold} onSet={props.onPortfolioThreshold} />
            </p>
          </div>
          <div className="flex items-center gap-2">
            {breach ? (
              <Button size="sm" variant="outline" className="border-red-300 text-red-700" onClick={props.onStartRiskPass}>
                Start risk-reduction pass
              </Button>
            ) : null}
            {props.sourceName ? (
              <Button size="sm" variant="outline" onClick={props.onCompareWithSource}>
                Compare with {props.sourceName}
              </Button>
            ) : null}
            {simulated ? (
              <>
                <Button size="sm" variant="outline" onClick={props.onAddPosition}>
                  Add Position ⌘K
                </Button>
                <Button size="sm" variant={editing ? 'default' : 'outline'} onClick={() => props.onEditing(!editing)}>
                  {editing ? 'Done' : 'Edit'}
                </Button>
              </>
            ) : (
              <>
                <span className="text-xs text-muted-foreground" title={props.reconnect ?? undefined}>
                  {props.reconnect
                    ? `token expired · data as of ${dateTime(values.asOf)}`
                    : `synced ${dateTime(values.lastSyncedAt)}`}
                </span>
                <Button size="sm" variant="outline" disabled={props.syncing} onClick={props.onSync}>
                  {props.syncing ? 'Syncing…' : props.reconnect ? 'Reconnect' : 'Sync'}
                </Button>
              </>
            )}
          </div>
          {props.reconnect ? (
            <p role="alert" className="w-full rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {props.reconnect}
            </p>
          ) : null}
        </header>

        {group ? (
          <div className="flex flex-1">
            <UnderlyingDetail
              group={group}
              shock={shock}
              mode={worst?.list.scenario.ivShiftMode ?? 'absolute'}
              beta={worst?.list.underlyings[group.symbol]}
              showGreeks={showGreeks}
              showShock={showShock}
              onToggleGreeks={() => setShowGreeks((open) => !open)}
              onToggleShock={() => setShowShock((open) => !open)}
              editing={simulated && editing}
              onRemoveTrade={props.onRemoveTrade}
            />
            <UnderlyingThreshold
              key={group.symbol}
              symbol={group.symbol}
              threshold={values.lossThresholds.find((t) => t.underlying === group.symbol)}
              onSet={(dollars) => props.onUnderlyingThreshold(group.symbol, dollars)}
            />
          </div>
        ) : (
          <p className="px-6 py-5 text-sm text-muted-foreground">
            {simulated ? 'No priced Positions yet. Add one with ⌘K.' : 'No priced Positions.'}
          </p>
        )}
      </main>
    </div>
  )
}

function UnderlyingDetail({
  group,
  shock,
  mode,
  beta,
  showGreeks,
  showShock,
  onToggleGreeks,
  onToggleShock,
  editing,
  onRemoveTrade,
}: {
  group: UnderlyingValues
  shock: WorstShock['shock'] | null
  mode: IvShiftMode
  beta: { beta: number; source: string } | undefined
  showGreeks: boolean
  showShock: boolean
  onToggleGreeks: () => void
  onToggleShock: () => void
  editing: boolean
  onRemoveTrade: (positionId: string) => void
}) {
  const shockPnl = shock?.byUnderlying[group.symbol] ?? null
  const hasOptions = group.positions.some((p) => p.greeks !== null)
  return (
    <section aria-label={group.symbol} className="@container min-w-104 flex-1 overflow-auto px-6 py-5">
      <div className="mb-4 flex items-baseline justify-between">
        <h2 className="text-2xl font-semibold">{group.symbol}</h2>
        {beta ? (
          <p className="text-sm text-muted-foreground" title="The beta the worst Shock's Scenario uses">
            β {beta.beta.toFixed(2)}
            {beta.source === 'override' ? ' (overridden)' : beta.source === 'missing' ? ' (no regression)' : ''}
          </p>
        ) : null}
      </div>
      <dl className="mb-6 grid grid-cols-3 gap-4 text-sm">
        <div>
          <dt className="text-muted-foreground">Market value</dt>
          <dd className="text-lg whitespace-nowrap tabular-nums">{usd(group.marketValue)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Total P/L</dt>
          <dd className={cn('text-lg whitespace-nowrap tabular-nums', pnlClass(group.pnl))}>
            {signedUsd(group.pnl)}
            <span className="ml-2 text-sm">{signedPercent(group.pnlPercent)}</span>
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Shock P/L</dt>
          <dd className={cn('text-lg whitespace-nowrap tabular-nums', shockPnl !== null && pnlClass(shockPnl))}>
            {shockPnl === null ? '—' : signedUsd(shockPnl)}
            <span className="ml-2 text-sm">{signedPercent(percentOf(shockPnl, group.marketValue))}</span>
          </dd>
        </div>
      </dl>
      <div className="mb-4 flex items-center justify-end gap-2">
        {shock && showShock ? (
          <span className="mr-auto text-xs text-muted-foreground">Rows show {shockLabel(shock, mode)}</span>
        ) : null}
        <Button size="sm" variant={showShock ? 'default' : 'outline'} aria-pressed={showShock} onClick={onToggleShock}>
          Shock
        </Button>
        {hasOptions ? (
          <Button size="sm" variant={showGreeks ? 'default' : 'outline'} aria-pressed={showGreeks} onClick={onToggleGreeks}>
            Greeks
          </Button>
        ) : null}
      </div>
      <ul className="space-y-3">
        {group.positions.map((position) => {
          const pnl = showShock ? (shock?.byPosition[position.id] ?? null) : position.pnl
          const percent = showShock ? percentOf(pnl, position.marketValue) : position.pnlPercent
          return (
            <li key={position.id} aria-label={instrumentLabel(position.instrument)} className="rounded-lg border p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-medium whitespace-nowrap">
                    {instrumentLabel(position.instrument)}
                    {position.hypothetical ? (
                      <Badge className="ml-2" variant="outline">
                        Hypothetical Trade
                      </Badge>
                    ) : null}
                  </p>
                  <p className="mt-1 flex flex-wrap gap-x-3 text-xs">
                    <Field label="Qty" value={String(position.quantity)} negative={position.quantity < 0} />
                    <Field label={position.assetType === 'option' ? 'Mark' : 'Price'} value={usdCents(position.price)} />
                    <Field label="Total Cost" value={usdCents(position.totalCost)} negative={position.totalCost < 0} />
                  </p>
                </div>
                <div className={cn('shrink-0 text-right', pnl !== null && pnlClass(pnl))}>
                  <p className="whitespace-nowrap tabular-nums">{pnl === null ? '—' : signedUsd(pnl)}</p>
                  <p className="text-xs whitespace-nowrap tabular-nums">{signedPercent(percent)}</p>
                  {editing && position.hypothetical ? (
                    <Button
                      size="xs"
                      variant="ghost"
                      className="mt-1 text-red-700"
                      onClick={() => onRemoveTrade(position.id)}
                    >
                      Remove
                    </Button>
                  ) : null}
                </div>
              </div>
              {showGreeks && position.greeks ? <Greeks position={position} /> : null}
              {position.warnings.length ? (
                <p className="mt-2 text-xs text-amber-700">{position.warnings.join('; ')}</p>
              ) : null}
            </li>
          )
        })}
      </ul>
      {shock && (shock.clamped.includes(group.symbol) || shock.expired.length) ? (
        <p className="mt-3 text-xs text-amber-700">
          {shock.clamped.includes(group.symbol) ? 'The Beta-weighted Move is clamped at −99%. ' : ''}
          {shock.expired.some((id) => group.positions.some((p) => p.id === id))
            ? 'A contract expires within the horizon and is valued at intrinsic.'
            : ''}
        </p>
      ) : null}
    </section>
  )
}

function Greeks({ position }: { position: PositionValue }) {
  const g = position.greeks
  if (!g) return null
  return (
    <p className="mt-2 flex flex-wrap gap-x-3 font-mono text-xs">
      <Field label="IV" value={position.iv === null ? '—' : `${(position.iv * 100).toFixed(1)}%`} />
      <Field label="Δ" value={g.delta.toFixed(2)} />
      <Field label="Γ" value={g.gamma.toFixed(3)} />
      <Field label="Θ" value={g.theta.toFixed(2)} />
      <Field label="ν" value={g.vega.toFixed(2)} />
    </p>
  )
}

function Field({ label, value, negative = false }: { label: string; value: string; negative?: boolean }) {
  return (
    <span>
      <span className="text-muted-foreground">{label} </span>
      <span className={cn('font-medium', negative ? 'text-red-700' : 'text-foreground')}>{value}</span>
    </span>
  )
}

function percentOf(pnl: number | null, base: number) {
  if (pnl === null || base === 0) return null
  return (100 * pnl) / Math.abs(base)
}
