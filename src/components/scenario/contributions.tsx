// The contributions panel for the selected Shock: its P/L by Underlying, expandable to Positions,
// with the clamped, expired-in-horizon and margin-call flags. In Compare it reads the second
// Portfolio, with the first beside it and the difference (second minus first).

import { useState } from 'react'

import { instrumentLabel, pnlClass, shockLabel, signedPercent, signedWholeUsd } from '#/lib/format.ts'
import { cn } from '#/lib/utils.ts'
import type { ShockList } from '#/server/risk/service.ts'

interface Side {
  name: string
  list: ShockList
}

export function Contributions({
  side,
  base: other,
  selected,
}: {
  side: Side
  /** In Compare: the first Portfolio, which `side` is measured against. */
  base?: Side | undefined
  selected: { spyMove: number; ivShift: number }
}) {
  const [open, setOpen] = useState<string | null>(null)
  const find = (list: ShockList) =>
    list.shocks.find((s) => s.spyMove === selected.spyMove && s.ivShift === selected.ivShift)
  const shock = find(side.list)
  const otherShock = other ? find(other.list) : undefined
  const mode = side.list.scenario.ivShiftMode
  if (!shock) return null

  const symbols = [...new Set([...Object.keys(shock.byUnderlying), ...Object.keys(otherShock?.byUnderlying ?? {})])]
  const scale = Math.max(1, ...Object.values(shock.byUnderlying).map(Math.abs))
  const expired = side.list.positions.filter((p) => shock.expired.includes(p.id))
  const dropped = side.list.positions.filter((p) => shock.dividendDropped.includes(p.id))

  return (
    <aside
      aria-label="Contributions"
      className="min-w-72 flex-1 self-start rounded-md border bg-background p-3 text-xs"
    >
      <h2 className="mb-1 text-sm font-semibold">{shockLabel(shock, mode)}</h2>
      <p className={cn('text-base font-semibold', pnlClass(shock.total))}>
        {signedWholeUsd(shock.total)}{' '}
        <span className="text-xs font-normal text-muted-foreground">
          {signedPercent(side.list.nlv ? (100 * shock.total) / side.list.nlv : null)} of NLV
          {other ? ` · ${side.name}` : ''}
        </span>
      </p>
      {other && otherShock ? (
        <p className="mb-1 text-muted-foreground">
          {other.name}: <b className={pnlClass(otherShock.total)}>{signedWholeUsd(otherShock.total)}</b> · difference{' '}
          <b className={pnlClass(shock.total - otherShock.total)}>{signedWholeUsd(shock.total - otherShock.total)}</b>
        </p>
      ) : null}
      <div className="mb-2 space-y-0.5">
        {shock.breaches.portfolio ? <p className="text-red-700">Over the Loss Threshold.</p> : null}
        {shock.marginCall ? <p className="text-red-700">Shocked NLV is at or under the margin-call level.</p> : null}
        {shock.breaches.underlyings.length ? (
          <p className="text-red-700">Over its own threshold: {shock.breaches.underlyings.join(', ')}</p>
        ) : null}
        {shock.clamped.length ? (
          <p className="text-amber-700">Beta-weighted Move clamped at −99%: {shock.clamped.join(', ')}</p>
        ) : null}
        {expired.length ? (
          <p className="text-amber-700">
            Expire within the horizon, at intrinsic: {expired.map((p) => instrumentLabel(p.instrument)).join(', ')}
          </p>
        ) : null}
        {dropped.length ? (
          <p className="text-amber-700">
            A dividend falls past expiry: {dropped.map((p) => instrumentLabel(p.instrument)).join(', ')}
          </p>
        ) : null}
        {side.list.unpriced.length ? (
          <p className="text-muted-foreground">
            Left out of Shock P/L, unpriced: {side.list.unpriced.map((p) => instrumentLabel(p.instrument)).join(', ')}
          </p>
        ) : null}
      </div>
      <div className="mb-1 text-muted-foreground">By Underlying (click for its Positions)</div>
      {symbols
        .toSorted((a, b) => (shock.byUnderlying[a] ?? 0) - (shock.byUnderlying[b] ?? 0))
        .map((symbol) => {
          const value = shock.byUnderlying[symbol] ?? 0
          const versus = otherShock?.byUnderlying[symbol]
          return (
            <div key={symbol} className="mb-1">
              <button
                type="button"
                aria-expanded={open === symbol}
                onClick={() => setOpen(open === symbol ? null : symbol)}
                className="flex w-full items-center gap-2 text-left"
              >
                <span className="w-12 truncate font-medium">{symbol}</span>
                <span className="text-muted-foreground tabular-nums">
                  {signedPercent(shock.moves[symbol] ?? null)}
                </span>
                <span className="relative h-3 flex-1 rounded bg-muted">
                  <span
                    className={cn('absolute top-0 h-3 rounded', value < 0 ? 'right-1/2 bg-red-400' : 'left-1/2 bg-emerald-400')}
                    style={{ width: `${(Math.abs(value) / scale) * 50}%` }}
                  />
                </span>
                <span className={cn('w-20 text-right tabular-nums', pnlClass(value))}>{signedWholeUsd(value)}</span>
                {other ? (
                  <span className="w-28 text-right text-muted-foreground tabular-nums">
                    {versus === undefined ? '—' : signedWholeUsd(versus)} · Δ {signedWholeUsd(value - (versus ?? 0))}
                  </span>
                ) : null}
              </button>
              {open === symbol ? (
                <ul className="mt-1 ml-14 space-y-0.5 text-muted-foreground">
                  {side.list.positions
                    .filter((p) => p.underlying === symbol)
                    .map((p) => {
                      const pnl = shock.byPosition[p.id] ?? 0
                      return (
                        <li key={p.id} className="flex justify-between gap-2">
                          <span>
                            {instrumentLabel(p.instrument)}
                            {p.hypothetical ? ' (hypothetical)' : ''}
                          </span>
                          <span className={cn('tabular-nums', pnlClass(pnl))}>{signedWholeUsd(pnl)}</span>
                        </li>
                      )
                    })}
                </ul>
              ) : null}
            </div>
          )
        })}
    </aside>
  )
}
