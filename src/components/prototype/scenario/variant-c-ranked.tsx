import { Fragment, useState } from 'react'

import {
  betaFor,
  breaches,
  fmtIv,
  fmtMove,
  fmtUsd,
  parseList,
  pnlText,
  thresholdDollars,
  UNDERLYINGS,
  type Shock,
  type VariantProps,
} from './model.ts'

export const variantCName = 'Ranked Shocks'

type Sort = 'worst' | 'improvement'

const keyOf = (s: Shock) => `${s.spy}|${s.iv}`

export function VariantC(props: VariantProps) {
  const { scenario, setScenario, primary, secondary, thresholdPercent } = props
  const [onlyBreaches, setOnlyBreaches] = useState(false)
  const [sort, setSort] = useState<Sort>('worst')
  const [expanded, setExpanded] = useState<string | null>(`${primary.worst.spy}|${primary.worst.iv}`)
  const [showAll, setShowAll] = useState(false)
  const [spyText, setSpyText] = useState<string | null>(null)
  const [ivText, setIvText] = useState<string | null>(null)
  const limit = thresholdDollars(primary.nlv, thresholdPercent)
  const partner = (s: Shock) => secondary?.shockAt(s.spy, s.iv)

  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a copy; lib is ES2022, so no toSorted
  let rows = [...primary.shocks].sort((a, b) =>
    sort === 'improvement' && secondary
      ? (partner(b)?.total ?? 0) - b.total - ((partner(a)?.total ?? 0) - a.total)
      : a.total - b.total,
  )
  if (onlyBreaches) rows = rows.filter((s) => breaches(s, primary.nlv, thresholdPercent))
  const total = rows.length
  if (!showAll) rows = rows.slice(0, 12)

  const symbols = UNDERLYINGS.map((u) => u.symbol).filter((s) => primary.book.legs.some((l) => l.underlying === s))
  const breachCount = primary.shocks.filter((s) => breaches(s, primary.nlv, thresholdPercent)).length

  return (
    <div className="h-full overflow-auto bg-background p-4 pb-20 text-xs">
      <p className="mb-3 max-w-3xl text-sm leading-relaxed">
        <b>{scenario.name}</b> on {primary.book.name}: SPY moves{' '}
        <input
          aria-label="SPY moves"
          value={spyText ?? scenario.spyMoves.join(', ')}
          onChange={(e) => setSpyText(e.target.value)}
          onBlur={() => {
            if (spyText !== null) {
              const v = parseList(spyText)
              if (v.length) setScenario({ ...scenario, spyMoves: v })
              setSpyText(null)
            }
          }}
          className="w-96 rounded border px-1 py-0.5 font-mono"
        />{' '}
        % with IV shifts{' '}
        <input
          aria-label="IV shifts"
          value={ivText ?? scenario.ivShifts.join(', ')}
          onChange={(e) => setIvText(e.target.value)}
          onBlur={() => {
            if (ivText !== null) {
              const v = parseList(ivText)
              if (v.length) setScenario({ ...scenario, ivShifts: v })
              setIvText(null)
            }
          }}
          className="w-56 rounded border px-1 py-0.5 font-mono"
        />{' '}
        <select
          aria-label="IV shift unit"
          value={scenario.ivMode}
          onChange={(e) => {
            const ivMode = e.target.value === 'absolute' ? 'absolute' : 'proportional'
            setScenario({ ...scenario, ivMode, ivShifts: ivMode === 'absolute' ? [-10, -5, 0, 5, 10, 20] : [-50, -25, 0, 25, 50, 100] })
          }}
          className="rounded border px-1 py-0.5"
        >
          <option value="absolute">points</option>
          <option value="proportional">percent</option>
        </select>{' '}
        at{' '}
        <input
          type="number"
          aria-label="Days forward"
          min={0}
          value={scenario.daysForward}
          onChange={(e) => setScenario({ ...scenario, daysForward: Math.max(0, Number(e.target.value)) })}
          className="w-14 rounded border px-1 py-0.5"
        />{' '}
        days forward. Type a list, then click away.
      </p>

      <div className="mb-2 flex flex-wrap items-center gap-3">
        <span className={breachCount ? 'font-semibold text-red-700' : 'text-emerald-700'}>
          {breachCount} of {primary.shocks.length} Shocks breach {thresholdPercent}% ({fmtUsd(-limit)})
        </span>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={onlyBreaches} onChange={(e) => setOnlyBreaches(e.target.checked)} /> breaches only
        </label>
        {secondary && (
          <span className="flex items-center gap-1">
            sort by
            {(['worst', 'improvement'] as const).map((s) => (
              <button key={s} type="button" onClick={() => setSort(s)} className={`rounded border px-2 py-0.5 ${sort === s ? 'bg-zinc-900 text-white' : ''}`}>
                {s === 'worst' ? 'worst Shock' : 'biggest improvement'}
              </button>
            ))}
          </span>
        )}
      </div>

      <table className="w-full max-w-5xl border-collapse tabular-nums">
        <thead className="text-left text-muted-foreground">
          <tr className="border-b">
            <th className="w-8 py-1">#</th>
            <th>SPY</th>
            <th>IV</th>
            <th className="text-right">{primary.book.name}</th>
            {secondary && <th className="text-right">{secondary.book.name}</th>}
            {secondary && <th className="text-right">Δ</th>}
            <th className="w-56 pl-3">against {thresholdPercent}% threshold</th>
            <th>flags</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s, i) => {
            const k = keyOf(s)
            const open = expanded === k
            const other = partner(s)
            const ratio = Math.min(Math.abs(Math.min(s.total, 0)) / limit, 1.5)
            const over = breaches(s, primary.nlv, thresholdPercent)
            return (
              <Fragment key={k}>
                <tr onClick={() => setExpanded(open ? null : k)} onKeyDown={(e) => e.key === "Enter" && setExpanded(open ? null : k)} tabIndex={0} className={`cursor-pointer border-b hover:bg-muted/50 ${over ? 'bg-red-50' : ''}`}>
                  <td className="py-1 text-muted-foreground">{i + 1}</td>
                  <td>{fmtMove(s.spy)}</td>
                  <td>{fmtIv(s.iv, scenario.ivMode)}</td>
                  <td className={`text-right font-medium ${pnlText(s.total)}`}>{fmtUsd(s.total)}</td>
                  {secondary && <td className={`text-right ${pnlText(other?.total ?? 0)}`}>{fmtUsd(other?.total ?? 0)}</td>}
                  {secondary && <td className={`text-right ${pnlText((other?.total ?? 0) - s.total)}`}>{fmtUsd((other?.total ?? 0) - s.total)}</td>}
                  <td className="pl-3" aria-label="Loss against the threshold">
                    <div className="relative h-3 rounded bg-muted">
                      <div className={`h-3 rounded ${over ? 'bg-red-600' : 'bg-amber-400'}`} style={{ width: `${(ratio / 1.5) * 100}%` }} />
                      <div className="absolute inset-y-0 border-l-2 border-zinc-900" style={{ left: `${(1 / 1.5) * 100}%` }} />
                    </div>
                  </td>
                  <td className="text-amber-700">
                    {s.clamped.length ? 'clamped ' : ''}
                    {s.expired.length ? 'expires ' : ''}
                  </td>
                </tr>
                {open && (
                  <tr className="border-b bg-zinc-50">
                    <td aria-label="Rank" />
                    <td colSpan={secondary ? 7 : 5} className="py-2">
                      <div className="grid max-w-3xl gap-1">
                        {symbols.map((sym) => {
                          const v = s.byUnderlying[sym] ?? 0
                          const w = other?.byUnderlying[sym]
                          return (
                            <div key={sym}>
                              <div className="flex items-center gap-3">
                                <span className="w-12 font-medium">{sym}</span>
                                <label className="flex items-center gap-1 text-muted-foreground">
                                  β
                                  <input
                                    type="number"
                                    step={0.1}
                                    value={betaFor(sym, scenario)}
                                    disabled={sym === 'SPY' || sym === 'SPX'}
                                    onChange={(e) => setScenario({ ...scenario, betaOverrides: { ...scenario.betaOverrides, [sym]: Number(e.target.value) } })}
                                    className={`w-14 rounded border px-1 ${scenario.betaOverrides[sym] !== undefined ? 'border-amber-500 bg-amber-50' : ''}`}
                                  />
                                </label>
                                <span className={`w-24 text-right ${pnlText(v)}`}>{fmtUsd(v)}</span>
                                {w !== undefined && <span className={`w-24 text-right ${pnlText(w)}`}>→ {fmtUsd(w)}</span>}
                              </div>
                              <ul className="ml-16 text-muted-foreground">
                                {primary.book.legs
                                  .filter((l) => l.underlying === sym && (l.right || primary.book.legs.filter((x) => x.underlying === sym).length > 1))
                                  .map((l) => (
                                    <li key={l.id} className="flex gap-3">
                                      <span className="w-52">{l.label}{l.hypothetical ? ' (hyp.)' : ''}</span>
                                      <span className={pnlText(s.byLeg[l.id] ?? 0)}>{fmtUsd(s.byLeg[l.id] ?? 0)}</span>
                                    </li>
                                  ))}
                              </ul>
                            </div>
                          )
                        })}
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
      <button type="button" onClick={() => setShowAll(!showAll)} className="mt-2 underline">
        {showAll ? 'show worst 12' : `show all ${total}`}
      </button>
    </div>
  )
}
