// Risk curves: P/L against SPY move, one line per IV Shift, the Loss Threshold dashed and the
// breach zone shaded. In Compare the other Portfolio's curves are dashed over the first's.
// Clicking a column selects that SPY move; a legend entry selects its IV Shift, and its eye hides
// the line.

import { Eye, EyeOff } from 'lucide-react'
import { useState } from 'react'

import { compactUsd, formatIvShift, formatMove, type IvShiftMode, signedWholeUsd } from '#/lib/format.ts'
import { cn } from '#/lib/utils.ts'

const COLORS = ['#7c3aed', '#2563eb', '#0f172a', '#d97706', '#ea580c', '#dc2626', '#0d9488', '#be185d']

interface CurveShock {
  spyMove: number
  ivShift: number
  total: number
}

export interface CurveSide {
  name: string
  shocks: readonly CurveShock[]
}

export function RiskCurves({
  sides,
  spyMoves,
  ivShifts,
  ivShiftMode,
  thresholdDollars,
  selected,
  onSelect,
}: {
  /** The first drawn solid; a second, in Compare, dashed. */
  sides: readonly CurveSide[]
  spyMoves: readonly number[]
  ivShifts: readonly number[]
  ivShiftMode: IvShiftMode
  thresholdDollars: number | null
  selected: { spyMove: number; ivShift: number }
  onSelect: (shock: { spyMove: number; ivShift: number }) => void
}) {
  const [hidden, setHidden] = useState<ReadonlySet<number>>(new Set())
  const W = 760
  const H = 320
  const pad = { l: 56, r: 12, t: 12, b: 28 }
  const limit = thresholdDollars
  const all = sides.flatMap((s) => s.shocks.map((x) => x.total))
  const lo = Math.min(...all, limit === null ? 0 : -limit * 1.1)
  const hi = Math.max(...all, limit === null ? 0 : limit * 0.2)
  const first = spyMoves[0] ?? 0
  const span = (spyMoves.at(-1) ?? 1) - first || 1
  const x = (spy: number) => pad.l + ((spy - first) / span) * (W - pad.l - pad.r)
  const y = (v: number) => pad.t + ((hi - v) / (hi - lo || 1)) * (H - pad.t - pad.b)
  const at = (side: CurveSide, spyMove: number, ivShift: number) =>
    side.shocks.find((s) => s.spyMove === spyMove && s.ivShift === ivShift)?.total ?? 0

  return (
    <div className="min-w-0">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full max-w-4xl rounded-md border bg-background"
      >
        <title>{`Risk curves: P/L against SPY move for ${sides.map((s) => s.name).join(' and ')}`}</title>
        {limit !== null ? (
          <>
            <rect
              x={pad.l}
              y={y(-limit)}
              width={W - pad.l - pad.r}
              height={Math.max(0, H - pad.b - y(-limit))}
              fill="rgba(220,38,38,.07)"
            />
            <line x1={pad.l} x2={W - pad.r} y1={y(-limit)} y2={y(-limit)} stroke="#b91c1c" strokeDasharray="5 4" />
            <text x={W - pad.r - 4} y={y(-limit) - 4} textAnchor="end" fontSize="10" fill="#b91c1c">
              Loss Threshold {signedWholeUsd(-limit)}
            </text>
          </>
        ) : null}
        <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} stroke="#a1a1aa" />
        {spyMoves.map((spy) => (
          <g key={spy}>
            <text x={x(spy)} y={H - 10} fontSize="10" textAnchor="middle" fill="#52525b">
              {formatMove(spy)}
            </text>
            <rect
              x={x(spy) - 12}
              y={pad.t}
              width={24}
              height={H - pad.t - pad.b}
              fill="transparent"
              onClick={() => onSelect({ spyMove: spy, ivShift: selected.ivShift })}
              className="cursor-pointer"
            />
          </g>
        ))}
        {[hi, 0, lo].map((v) => (
          <text key={v} x={pad.l - 6} y={y(v) + 3} fontSize="10" textAnchor="end" fill="#52525b">
            {compactUsd(v)}
          </text>
        ))}
        <line
          x1={x(selected.spyMove)}
          x2={x(selected.spyMove)}
          y1={pad.t}
          y2={H - pad.b}
          stroke="#18181b"
          strokeOpacity=".35"
        />
        {sides.map((side, si) =>
          ivShifts.map((iv, i) =>
            hidden.has(iv) ? null : (
              <polyline
                key={`${si}-${iv}`}
                fill="none"
                stroke={COLORS[i % COLORS.length]}
                strokeWidth={iv === 0 ? 2.5 : 1.5}
                strokeDasharray={si === 1 ? '6 3' : undefined}
                points={spyMoves.map((spy) => `${x(spy)},${y(at(side, spy, iv))}`).join(' ')}
              />
            ),
          ),
        )}
      </svg>
      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        {ivShifts.map((iv, i) => {
          const isHidden = hidden.has(iv)
          const label = `IV ${formatIvShift(iv, ivShiftMode)}`
          return (
            <div
              key={iv}
              className={cn(
                'flex items-stretch overflow-hidden rounded border',
                selected.ivShift === iv && 'ring-1 ring-zinc-900',
                isHidden && 'opacity-60',
              )}
            >
              <button
                type="button"
                aria-pressed={selected.ivShift === iv}
                onClick={() => onSelect({ spyMove: selected.spyMove, ivShift: iv })}
                className="flex items-center gap-1 px-2 py-0.5 hover:bg-muted/60"
              >
                <span className="inline-block h-2 w-4 rounded" style={{ background: COLORS[i % COLORS.length] }} />
                {label}
              </button>
              <button
                type="button"
                aria-label={isHidden ? `Show ${label} on the chart` : `Hide ${label} on the chart`}
                title={isHidden ? 'Show on chart' : 'Hide on chart'}
                onClick={() =>
                  setHidden((h) => {
                    const next = new Set(h)
                    if (next.has(iv)) next.delete(iv)
                    else next.add(iv)
                    return next
                  })
                }
                className="border-l px-1.5 py-0.5 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              >
                {isHidden ? <EyeOff className="size-3.5" aria-hidden /> : <Eye className="size-3.5" aria-hidden />}
              </button>
            </div>
          )
        })}
        <span className="self-center text-muted-foreground">
          select a curve for the contributions; the eye toggles its line
        </span>
      </div>
    </div>
  )
}
