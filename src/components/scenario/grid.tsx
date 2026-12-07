// The Shock grids: IV Shifts down, SPY moves across. A Portfolio's grid is shaded by loss against
// its Loss Threshold with breaching cells outlined; Compare's difference grid shows the second
// Portfolio's Shock P/L less the first's and marks each Shock that breaches on one side only.
// Clicking a cell selects that Shock for the contributions panel.

import { compactUsd, formatIvShift, formatMove, pnlClass, signedWholeUsd } from '#/lib/format.ts'
import { cn } from '#/lib/utils.ts'

type IvShiftMode = 'absolute' | 'proportional'

interface ShockKey {
  spyMove: number
  ivShift: number
}

interface GridShock extends ShockKey {
  total: number
  breaches: { portfolio: boolean }
}

export interface GridSide {
  name: string
  /** In grid order: IV Shifts outer, SPY moves inner. */
  shocks: readonly GridShock[]
}

interface Axes {
  spyMoves: readonly number[]
  ivShifts: readonly number[]
  ivShiftMode: IvShiftMode
  selected: ShockKey
  onSelect: (shock: ShockKey) => void
}

const keyOf = (s: ShockKey) => `${s.spyMove}|${s.ivShift}`

function byKey<T extends ShockKey>(shocks: readonly T[]) {
  return new Map(shocks.map((s) => [keyOf(s), s]))
}

function cellName(shock: ShockKey, mode: IvShiftMode, total: number) {
  return `SPY ${formatMove(shock.spyMove)} · IV ${formatIvShift(shock.ivShift, mode)}: ${signedWholeUsd(total)}`
}

function GridTable({
  caption,
  aside,
  spyMoves,
  ivShifts,
  ivShiftMode,
  renderCell,
}: Omit<Axes, 'selected' | 'onSelect'> & {
  caption: string
  aside?: React.ReactNode
  renderCell: (shock: ShockKey) => React.ReactNode
}) {
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-baseline justify-between gap-4 text-xs">
        <span className="font-semibold">{caption}</span>
        {aside}
      </div>
      <div className="overflow-x-auto">
        <table aria-label={caption} className="border-separate border-spacing-0.5 text-xs tabular-nums">
          <thead>
            <tr>
              <th className="px-1 text-left font-normal text-muted-foreground">IV \ SPY</th>
              {spyMoves.map((m) => (
                <th key={m} className="px-1 font-medium">
                  {formatMove(m)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ivShifts.map((ivShift) => (
              <tr key={ivShift}>
                <th className="px-1 text-left font-medium whitespace-nowrap">{formatIvShift(ivShift, ivShiftMode)}</th>
                {spyMoves.map((spyMove) => (
                  <td key={spyMove}>{renderCell({ spyMove, ivShift })}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Cell({
  name,
  total,
  selected,
  onClick,
  style,
  className,
}: {
  name: string
  total: number
  selected: boolean
  onClick: () => void
  style?: React.CSSProperties
  className?: string
}) {
  return (
    <button
      type="button"
      aria-label={name}
      aria-pressed={selected}
      onClick={onClick}
      style={style}
      className={cn('h-8 w-14 rounded-sm text-center', pnlClass(total), selected && 'ring-2 ring-zinc-900', className)}
    >
      {compactUsd(total)}
    </button>
  )
}

/** Shading by loss against `limit` dollars (or the grid's own worst loss with no threshold). */
function shade(total: number, limit: number) {
  if (total < 0) return { background: `rgba(220, 38, 38, ${0.08 + Math.min(-total / limit, 1.6) * 0.42})` }
  if (total > 0) return { background: `rgba(5, 150, 105, ${0.06 + Math.min(total / limit, 1) * 0.3})` }
  return undefined
}

/** One Portfolio's grid, shaded against its Loss Threshold, breaching cells outlined. */
export function ShockGrid({
  side,
  thresholdDollars,
  ...axes
}: Axes & {
  side: GridSide
  /** The Portfolio's Loss Threshold in dollars; null with none set. */
  thresholdDollars: number | null
}) {
  const found = byKey(side.shocks)
  const breaching = side.shocks.filter((s) => s.breaches.portfolio).length
  const limit = thresholdDollars ?? Math.max(1, ...side.shocks.map((s) => Math.abs(s.total)))
  return (
    <GridTable
      {...axes}
      caption={side.name}
      aside={
        thresholdDollars === null ? (
          <span className="text-muted-foreground">no Loss Threshold set</span>
        ) : (
          <span className={breaching ? 'font-medium text-red-700' : 'text-muted-foreground'}>
            {breaching} of {side.shocks.length} Shocks breach
          </span>
        )
      }
      renderCell={(key) => {
        const shock = found.get(keyOf(key))
        if (!shock) return null
        const breach = shock.breaches.portfolio
        return (
          <Cell
            name={`${cellName(shock, axes.ivShiftMode, shock.total)}${breach ? ', over the Loss Threshold' : ''}`}
            total={shock.total}
            selected={keyOf(axes.selected) === keyOf(key)}
            onClick={() => axes.onSelect(key)}
            style={shade(shock.total, limit)}
            className={breach ? 'font-bold outline-2 outline-red-700' : undefined}
          />
        )
      }}
    />
  )
}

/** Compare's difference grid: the second Portfolio's Shock P/L less the first's. */
export function DifferenceGrid({
  first,
  second,
  difference,
  ...axes
}: Axes & {
  first: GridSide
  second: GridSide
  /** `second − first`, in grid order. */
  difference: readonly (ShockKey & { total: number })[]
}) {
  const a = byKey(first.shocks)
  const b = byKey(second.shocks)
  const delta = byKey(difference)
  const count = (side: GridSide) => side.shocks.filter((s) => s.breaches.portfolio).length
  let cleared = 0
  let added = 0
  for (const shock of first.shocks) {
    const other = b.get(keyOf(shock))?.breaches.portfolio ?? false
    if (shock.breaches.portfolio && !other) cleared += 1
    if (!shock.breaches.portfolio && other) added += 1
  }
  const changes = [cleared ? `${cleared} cleared` : null, added ? `${added} new` : null].filter(Boolean)
  return (
    <GridTable
      {...axes}
      caption={`Difference (${second.name} − ${first.name})`}
      aside={
        <span className="text-muted-foreground">
          {[`Breaches: ${first.name} ${count(first)}`, `${second.name} ${count(second)}`, ...changes].join(' · ')}
        </span>
      }
      renderCell={(key) => {
        const value = delta.get(keyOf(key))
        if (!value) return null
        const before = a.get(keyOf(key))?.breaches.portfolio ?? false
        const after = b.get(keyOf(key))?.breaches.portfolio ?? false
        const note =
          before && !after
            ? `, breach cleared in ${second.name}`
            : !before && after
              ? `, new breach in ${second.name}`
              : ''
        return (
          <Cell
            name={`${cellName(key, axes.ivShiftMode, value.total)}${note}`}
            total={value.total}
            selected={keyOf(axes.selected) === keyOf(key)}
            onClick={() => axes.onSelect(key)}
            style={{
              background:
                value.total > 0 ? 'rgba(5,150,105,.2)' : value.total < 0 ? 'rgba(220,38,38,.2)' : undefined,
            }}
            className={cn(
              before && !after && 'outline-2 outline-dashed outline-emerald-600',
              !before && after && 'outline-2 outline-dashed outline-red-700',
            )}
          />
        )
      }}
    />
  )
}
