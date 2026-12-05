import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'

import {
  betaFor,
  fmtIv,
  fmtK,
  fmtMove,
  fmtUsd,
  pnlText,
  thresholdDollars,
  UNDERLYINGS,
  type Result,
  type Scenario,
  type VariantProps,
} from './model.ts'
import { BetaInput } from './variant-a-grid.tsx'

const COLORS = ['#7c3aed', '#2563eb', '#0f172a', '#d97706', '#ea580c', '#dc2626']

function Chart({
  results,
  scenario,
  limit,
  selectedSpy,
  onSelect,
  hidden,
}: {
  results: Result[]
  scenario: Scenario
  limit: number
  selectedSpy: number
  onSelect: (spy: number) => void
  hidden: Set<number>
}) {
  const W = 760
  const H = 320
  const pad = { l: 56, r: 12, t: 12, b: 28 }
  const xs = scenario.spyMoves
  const all = results.flatMap((r) => r.shocks.map((s) => s.total))
  const lo = Math.min(...all, -limit * 1.1)
  const hi = Math.max(...all, limit * 0.2)
  const x = (spy: number) => pad.l + ((spy - (xs[0] ?? 0)) / ((xs.at(-1) ?? 1) - (xs[0] ?? 0) || 1)) * (W - pad.l - pad.r)
  const y = (v: number) => pad.t + ((hi - v) / (hi - lo || 1)) * (H - pad.t - pad.b)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-4xl rounded-md border bg-background">
      <rect x={pad.l} y={y(-limit)} width={W - pad.l - pad.r} height={Math.max(0, H - pad.b - y(-limit))} fill="rgba(220,38,38,.07)" />
      <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} stroke="#a1a1aa" />
      <line x1={pad.l} x2={W - pad.r} y1={y(-limit)} y2={y(-limit)} stroke="#b91c1c" strokeDasharray="5 4" />
      <text x={W - pad.r - 4} y={y(-limit) - 4} textAnchor="end" fontSize="10" fill="#b91c1c">
        Loss Threshold {fmtUsd(-limit)}
      </text>
      {xs.map((spy) => (
        <g key={spy}>
          <text x={x(spy)} y={H - 10} fontSize="10" textAnchor="middle" fill="#52525b">
            {fmtMove(spy)}
          </text>
          <rect x={x(spy) - 12} y={pad.t} width={24} height={H - pad.t - pad.b} fill="transparent" onClick={() => onSelect(spy)} className="cursor-pointer" />
        </g>
      ))}
      {[hi, 0, lo].map((v) => (
        <text key={v} x={pad.l - 6} y={y(v) + 3} fontSize="10" textAnchor="end" fill="#52525b">
          {fmtK(v)}
        </text>
      ))}
      <line x1={x(selectedSpy)} x2={x(selectedSpy)} y1={pad.t} y2={H - pad.b} stroke="#18181b" strokeOpacity=".35" />
      {results.map((result, ri) =>
        scenario.ivShifts.map((iv, i) =>
          hidden.has(iv) ? null : (
            <polyline
              key={`${ri}-${iv}`}
              fill="none"
              stroke={COLORS[i % COLORS.length]}
              strokeWidth={iv === 0 ? 2.5 : 1.5}
              strokeDasharray={ri === 1 ? '6 3' : undefined}
              points={xs.map((spy) => `${x(spy)},${y(result.shockAt(spy, iv)?.total ?? 0)}`).join(' ')}
            />
          ),
        ),
      )}
    </svg>
  )
}

export function CurvesContributionsView({
  props,
  selected,
  onSelect,
}: {
  props: VariantProps
  selected: { spy: number; iv: number }
  onSelect: (s: { spy: number; iv: number }) => void
}) {
  const { scenario, primary, secondary, thresholdPercent } = props
  const [hidden, setHidden] = useState<Set<number>>(new Set())
  const limit = thresholdDollars(primary.nlv, thresholdPercent)
  const sel = primary.shockAt(selected.spy, selected.iv)
  const selB = secondary?.shockAt(selected.spy, selected.iv)
  const symbols = UNDERLYINGS.map((u) => u.symbol).filter((s) => primary.book.legs.some((l) => l.underlying === s))

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 p-3 text-xs lg:flex-row lg:items-start">
      <div className="min-w-0 w-full lg:min-w-0 lg:flex-1">
        <div className="mb-2 text-sm">
          <b>{primary.book.name}</b>
          {secondary && (
            <>
              {' '}
              <span className="text-muted-foreground">(solid)</span> vs <b>{secondary.book.name}</b> <span className="text-muted-foreground">(dashed)</span>
            </>
          )}
          <span className="ml-3 text-muted-foreground">One line per IV Shift. Click a column to read the Shock.</span>
        </div>
          <Chart
            results={secondary ? [primary, secondary] : [primary]}
            scenario={scenario}
            limit={limit}
            selectedSpy={selected.spy}
            onSelect={(spy) => onSelect({ spy, iv: selected.iv })}
            hidden={hidden}
          />
          <div className="mt-2 flex flex-wrap gap-2">
            {scenario.ivShifts.map((iv, i) => {
              const isHidden = hidden.has(iv)
              const isSelected = selected.iv === iv
              return (
                <div
                  key={iv}
                  className={`flex items-stretch overflow-hidden rounded border ${isSelected ? 'ring-1 ring-zinc-900' : ''} ${isHidden ? 'opacity-60' : ''}`}
                >
                  <button
                    type="button"
                    onClick={() => onSelect({ spy: selected.spy, iv })}
                    className="flex items-center gap-1 px-2 py-0.5 hover:bg-muted/60"
                  >
                    <span className="inline-block h-2 w-4 rounded" style={{ background: COLORS[i % COLORS.length] }} />
                    IV {fmtIv(iv, scenario.ivMode)}
                  </button>
                  <button
                    type="button"
                    aria-label={isHidden ? `Show IV ${fmtIv(iv, scenario.ivMode)} on chart` : `Hide IV ${fmtIv(iv, scenario.ivMode)} on chart`}
                    title={isHidden ? 'Show on chart' : 'Hide on chart'}
                    onClick={() => {
                      setHidden((h) => {
                        const n = new Set(h)
                        if (n.has(iv)) n.delete(iv)
                        else n.add(iv)
                        return n
                      })
                    }}
                    className="border-l px-1.5 py-0.5 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  >
                    {isHidden ? <EyeOff className="size-3.5" aria-hidden /> : <Eye className="size-3.5" aria-hidden />}
                  </button>
                </div>
              )
            })}
            <span className="self-center text-muted-foreground">select a curve for the table; eye toggles the line on the chart</span>
          </div>
        </div>

      <aside className="w-full shrink-0 rounded-md border bg-background p-3 lg:min-w-72 lg:max-w-md lg:flex-1">
          <h2 className="mb-1 text-sm font-semibold">
            SPY {fmtMove(selected.spy)} · IV {fmtIv(selected.iv, scenario.ivMode)}
          </h2>
          {sel && (
            <>
              <p className={`mb-2 text-base font-semibold ${pnlText(sel.total)}`}>
                {fmtUsd(sel.total)} <span className="text-xs font-normal text-muted-foreground">{((sel.total / primary.nlv) * 100).toFixed(1)}% of NLV</span>
              </p>
              <div className="mb-2 flex h-5 w-full overflow-hidden rounded">
                {symbols.map((sym, i) => {
                  const v = sel.byUnderlying[sym] ?? 0
                  const total = Object.values(sel.byUnderlying).reduce((a, b) => a + Math.abs(b), 0) || 1
                  return (
                    <div key={sym} title={`${sym} ${fmtUsd(v)}`} style={{ width: `${(Math.abs(v) / total) * 100}%`, background: v < 0 ? `hsl(0 70% ${35 + i * 8}%)` : `hsl(150 55% ${35 + i * 8}%)` }} className="text-center text-[10px] leading-5 text-white">
                      {Math.abs(v) / total > 0.12 ? sym : ''}
                    </div>
                  )
                })}
              </div>
              <table className="w-full tabular-nums">
                <tbody>
                  {symbols.map((sym) => {
                    const v = sel.byUnderlying[sym] ?? 0
                    const w = selB?.byUnderlying[sym]
                    return (
                      <tr key={sym}>
                        <td className="py-0.5 font-medium">{sym}</td>
                        <td className="text-muted-foreground">
                          {props.betaAt === 'contributions' ? <BetaInput symbol={sym} scenario={scenario} setScenario={props.setScenario} /> : `β ${betaFor(sym, scenario)}`}
                        </td>
                        <td className={`text-right ${pnlText(v)}`}>{fmtUsd(v)}</td>
                        {w !== undefined && <td className={`text-right ${pnlText(w - v)}`}>Δ {fmtUsd(w - v)}</td>}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {selB && (
                <p className="mt-2 border-t pt-2">
                  {secondary?.book.name}: <b className={pnlText(selB.total)}>{fmtUsd(selB.total)}</b> · difference <b className={pnlText(selB.total - sel.total)}>{fmtUsd(selB.total - sel.total)}</b>
                </p>
              )}
            </>
          )}
        </aside>
    </div>
  )
}

export function VariantB(props: VariantProps) {
  const [selected, setSelected] = useState({ spy: props.primary.worst.spy, iv: props.primary.worst.iv })

  return (
    <div className="flex h-full flex-col overflow-auto bg-zinc-50 pb-20">
      <CurvesContributionsView props={props} selected={selected} onSelect={setSelected} />
    </div>
  )
}
