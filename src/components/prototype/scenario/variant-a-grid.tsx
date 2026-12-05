import { useState } from 'react'

import { Button } from '#/components/ui/button.tsx'
import {
  betaFor,
  breaches,
  fmtIv,
  fmtK,
  fmtMove,
  fmtUsd,
  parseList,
  pnlText,
  thresholdDollars,
  UNDERLYINGS,
  type Result,
  type Scenario,
  type Shock,
  type VariantProps,
} from './model.ts'

export const variantAName = 'Grid first'

function cellStyle(shock: Shock | undefined, nlv: number, percent: number) {
  if (!shock) return {}
  const limit = thresholdDollars(nlv, percent)
  const ratio = Math.min(Math.abs(shock.total) / limit, 1.6)
  return shock.total < 0
    ? { background: `rgba(220, 38, 38, ${0.08 + ratio * 0.42})` }
    : { background: `rgba(5, 150, 105, ${0.06 + Math.min(shock.total / limit, 1) * 0.3})` }
}

function Grid({
  result,
  other,
  diff,
  props,
  selected,
  onSelect,
  title,
}: {
  result: Result
  other?: Result
  diff?: boolean
  props: VariantProps
  selected: { spy: number; iv: number }
  onSelect: (s: { spy: number; iv: number }) => void
  title: string
}) {
  const { scenario, thresholdPercent } = props
  const breachCount = result.shocks.filter((s) => breaches(s, result.nlv, thresholdPercent)).length
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
        <span className="font-semibold">{title}</span>
        {!diff && (
          <span className={breachCount ? 'font-medium text-red-700' : 'text-muted-foreground'}>
            {breachCount} of {result.shocks.length} Shocks breach
          </span>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="border-separate border-spacing-0.5 text-xs tabular-nums">
          <thead>
            <tr>
              <th className="px-1 text-left font-normal text-muted-foreground">IV \ SPY</th>
              {scenario.spyMoves.map((m) => (
                <th key={m} className="px-1 font-medium">
                  {fmtMove(m)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {scenario.ivShifts.map((iv) => (
              <tr key={iv}>
                <th className="px-1 text-left font-medium whitespace-nowrap">{fmtIv(iv, scenario.ivMode)}</th>
                {scenario.spyMoves.map((spy) => {
                  const shock = result.shockAt(spy, iv)
                  const otherShock = other?.shockAt(spy, iv)
                  const value = diff && shock && otherShock ? otherShock.total - shock.total : shock?.total ?? 0
                  const breach = !diff && shock ? breaches(shock, result.nlv, thresholdPercent) : false
                  const isSel = selected.spy === spy && selected.iv === iv
                  return (
                    <td key={spy}>
                      <button
                        type="button"
                        onClick={() => onSelect({ spy, iv })}
                        style={diff ? { background: value > 0 ? 'rgba(5,150,105,.2)' : value < 0 ? 'rgba(220,38,38,.2)' : undefined } : cellStyle(shock, result.nlv, thresholdPercent)}
                        className={`h-8 w-14 rounded-sm text-center ${pnlText(value)} ${breach ? 'font-bold outline-2 outline-red-700' : ''} ${isSel ? 'ring-2 ring-zinc-900' : ''}`}
                      >
                        {fmtK(value)}
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

const INDEXES = new Set(['SPY', 'SPX'])

export function BetaInput({ symbol, scenario, setScenario }: { symbol: string; scenario: Scenario; setScenario: (s: Scenario) => void }) {
  if (INDEXES.has(symbol)) return <span className="inline-block w-24" />
  const regression = UNDERLYINGS.find((u) => u.symbol === symbol)?.beta ?? 1
  const overridden = scenario.betaOverrides[symbol] !== undefined
  const set = (value: number | undefined) => {
    const next = { ...scenario.betaOverrides }
    if (value === undefined || value === regression) delete next[symbol]
    else next[symbol] = value
    setScenario({ ...scenario, betaOverrides: next })
  }
  return (
    <span className="flex w-24 items-center gap-0.5" title={`1-year regression against SPY: ${regression}`}>
      <span className="text-muted-foreground">β</span>
      <input
        type="number"
        step={0.1}
        value={betaFor(symbol, scenario)}
        onChange={(e) => set(Number(e.target.value))}
        className={`w-14 rounded border px-1 py-0.5 tabular-nums ${overridden ? 'border-amber-500 bg-amber-50' : ''}`}
      />
      {overridden && (
        <button type="button" title={`Reset to ${regression}`} onClick={() => set(undefined)} className="text-muted-foreground hover:text-foreground">
          ↺
        </button>
      )}
    </span>
  )
}

function DeltaTable({
  props,
  selected,
  onSelect,
}: {
  props: VariantProps
  selected: { spy: number; iv: number }
  onSelect: (s: { spy: number; iv: number }) => void
}) {
  const { primary, secondary, scenario, thresholdPercent } = props
  const [sort, setSort] = useState<'improvement' | 'worst'>('improvement')
  const [all, setAll] = useState(false)
  if (!secondary) return null
  const rows = primary.shocks
    .map((a) => {
      const b = secondary.shockAt(a.spy, a.iv)
      return { a, b, delta: (b?.total ?? 0) - a.total }
    })
    .toSorted((x, y) => (sort === 'improvement' ? y.delta - x.delta : x.a.total - y.a.total))
  const shown = all ? rows : rows.slice(0, 12)
  const fixed = rows.filter((r) => breaches(r.a, primary.nlv, thresholdPercent) && r.b && !breaches(r.b, secondary.nlv, thresholdPercent)).length
  const still = rows.filter((r) => r.b && breaches(r.b, secondary.nlv, thresholdPercent)).length
  return (
    <div className="min-w-0 text-xs">
      <div className="mb-1 flex flex-wrap items-baseline gap-3">
        <span className="font-semibold">
          {primary.book.name} → {secondary.book.name}
        </span>
        <span className="text-emerald-700">{fixed} breaches cleared</span>
        <span className={still ? 'text-red-700' : 'text-muted-foreground'}>{still} still breach</span>
        <span className="ml-auto flex overflow-hidden rounded-md border">
          {(['improvement', 'worst'] as const).map((key) => (
            <button key={key} type="button" onClick={() => setSort(key)} className={`px-2 py-0.5 ${sort === key ? 'bg-zinc-900 text-white' : ''}`}>
              {key === 'improvement' ? 'Biggest improvement' : `Worst in ${primary.book.name}`}
            </button>
          ))}
        </span>
      </div>
      <table className="w-full tabular-nums">
        <thead className="text-muted-foreground">
          <tr className="border-b">
            <th className="py-1 text-left font-normal">Shock</th>
            <th className="text-right font-normal">{primary.book.name}</th>
            <th className="text-right font-normal">{secondary.book.name}</th>
            <th className="text-right font-normal">Δ</th>
          </tr>
        </thead>
        <tbody>
          {shown.map(({ a, b, delta }) => {
            const isSel = selected.spy === a.spy && selected.iv === a.iv
            const aBreach = breaches(a, primary.nlv, thresholdPercent)
            const bBreach = b ? breaches(b, secondary.nlv, thresholdPercent) : false
            return (
              <tr key={`${a.spy}/${a.iv}`} onClick={() => onSelect({ spy: a.spy, iv: a.iv })} className={`cursor-pointer border-b hover:bg-muted/50 ${isSel ? 'bg-zinc-100' : ''}`}>
                <td className="py-1">
                  SPY {fmtMove(a.spy)} · IV {fmtIv(a.iv, scenario.ivMode)}
                </td>
                <td className={`text-right ${pnlText(a.total)} ${aBreach ? 'font-bold' : ''}`}>
                  {fmtUsd(a.total)}
                  {aBreach && <span className="ml-1 rounded bg-red-700 px-1 text-[10px] text-white">over</span>}
                </td>
                <td className={`text-right ${pnlText(b?.total ?? 0)} ${bBreach ? 'font-bold' : ''}`}>
                  {fmtUsd(b?.total ?? 0)}
                  {bBreach && <span className="ml-1 rounded bg-red-700 px-1 text-[10px] text-white">over</span>}
                </td>
                <td className={`text-right font-medium ${pnlText(delta)}`}>{fmtUsd(delta)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {rows.length > 12 && (
        <button type="button" onClick={() => setAll(!all)} className="mt-1 text-muted-foreground underline">
          {all ? 'Show top 12' : `Show all ${rows.length}`}
        </button>
      )}
    </div>
  )
}

function Chips({ values, format, onChange }: { values: number[]; format: (n: number) => string; onChange: (v: number[]) => void }) {
  const [draft, setDraft] = useState('')
  return (
    <div className="flex flex-wrap items-center gap-1">
      {values.map((v) => (
        <button
          key={v}
          type="button"
          title="Remove"
          onClick={() => onChange(values.filter((x) => x !== v))}
          className="rounded-full border bg-muted px-2 py-0.5 text-xs tabular-nums hover:bg-red-100"
        >
          {format(v)} ×
        </button>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            onChange(parseList([...values, draft].join(',')))
            setDraft('')
          }
        }}
        placeholder="+ add"
        className="w-16 rounded-full border px-2 py-0.5 text-xs"
      />
    </div>
  )
}

export function ScenarioBuilderAndWorst(props: VariantProps) {
  const { scenario, setScenario, primary, secondary, thresholdPercent } = props
  const limit = thresholdDollars(primary.nlv, thresholdPercent)
  const worst = primary.worst

  return (
    <>
      <section className="border-b bg-background p-3">
        <div className="mb-2 flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <h1 className="text-sm font-semibold">Scenario “{scenario.name}” · {primary.book.name}</h1>
          <span className="text-xs text-muted-foreground">Settings read from the Portfolio that owns the Scenario{secondary ? ', applied to both sides' : ''}.</span>
        </div>
        <div className="grid gap-2 text-xs md:grid-cols-[auto_1fr]">
          <span className="text-muted-foreground">SPY moves</span>
          <Chips values={scenario.spyMoves} format={fmtMove} onChange={(v) => setScenario({ ...scenario, spyMoves: v })} />
          <span className="text-muted-foreground">IV shifts</span>
          <div className="flex flex-wrap items-center gap-3">
            <Chips values={scenario.ivShifts} format={(n) => fmtIv(n, scenario.ivMode)} onChange={(v) => setScenario({ ...scenario, ivShifts: v })} />
            <span className="flex overflow-hidden rounded-md border">
              {(['absolute', 'proportional'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setScenario({ ...scenario, ivMode: mode, ivShifts: mode === 'absolute' ? [-10, -5, 0, 5, 10, 20] : [-50, -25, 0, 25, 50, 100] })}
                  className={`px-2 py-0.5 ${scenario.ivMode === mode ? 'bg-zinc-900 text-white' : ''}`}
                >
                  {mode === 'absolute' ? 'points' : 'percent'}
                </button>
              ))}
            </span>
          </div>
          <span className="text-muted-foreground">Days forward</span>
          <div className="flex items-center gap-2">
            <Button size="xs" variant="outline" onClick={() => setScenario({ ...scenario, daysForward: Math.max(0, scenario.daysForward - 7) })}>−7</Button>
            <span className="w-12 text-center tabular-nums">{scenario.daysForward} d</span>
            <Button size="xs" variant="outline" onClick={() => setScenario({ ...scenario, daysForward: scenario.daysForward + 7 })}>+7</Button>
            {scenario.daysForward > 0 && <span className="text-muted-foreground">options expiring inside the horizon settle at intrinsic</span>}
          </div>
          <span className="text-muted-foreground">Beta overrides</span>
          {props.betaAt === 'contributions' ? (
            <span className="text-muted-foreground">
              {Object.keys(scenario.betaOverrides).length
                ? Object.entries(scenario.betaOverrides).map(([sym, b]) => (
                    <span key={sym} className="mr-2 rounded border border-amber-500 bg-amber-50 px-1 text-foreground">
                      {sym} β {b}
                    </span>
                  ))
                : 'none'}{' '}
              · edit beside each Underlying in the contributions
            </span>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              {UNDERLYINGS.filter((u) => !INDEXES.has(u.symbol)).map((u) => (
                <label key={u.symbol} className="flex items-center gap-1">
                  {u.symbol}
                  <BetaInput symbol={u.symbol} scenario={scenario} setScenario={setScenario} />
                </label>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="border-b bg-background px-3 py-2 text-sm">
        Worst Shock:{' '}
        <b>
          SPY {fmtMove(worst.spy)} · IV {fmtIv(worst.iv, scenario.ivMode)}
        </b>{' '}
        <span className={`font-semibold ${pnlText(worst.total)}`}>
          {fmtUsd(worst.total)} ({((worst.total / primary.nlv) * 100).toFixed(1)}% of NLV)
        </span>{' '}
        against a Loss Threshold of {thresholdPercent}% = {fmtUsd(limit).replace('+', '')}
        {breaches(worst, primary.nlv, thresholdPercent) ? (
          <span className="ml-2 rounded bg-red-700 px-2 py-0.5 text-xs font-semibold text-white">over threshold</span>
        ) : (
          <span className="ml-2 text-emerald-700">within threshold</span>
        )}
        {secondary && (
          <span className="ml-3 text-muted-foreground">
            {secondary.book.name} worst: <b className={pnlText(secondary.worst.total)}>{fmtUsd(secondary.worst.total)}</b>
          </span>
        )}
      </section>
    </>
  )
}

export function GridContributionsView({
  props,
  selected,
  onSelect,
  open,
  setOpen,
}: {
  props: VariantProps
  selected: { spy: number; iv: number }
  onSelect: (s: { spy: number; iv: number }) => void
  open: string | null
  setOpen: (s: string | null) => void
}) {
  const { scenario, primary, secondary } = props
  const sel = primary.shockAt(selected.spy, selected.iv)
  const selB = secondary?.shockAt(selected.spy, selected.iv)
  const legsOf = (sym: string) => primary.book.legs.filter((l) => l.underlying === sym)
  const symbols = UNDERLYINGS.map((u) => u.symbol).filter((s) => legsOf(s).length)

  return (
      <div className="flex min-h-0 flex-1 flex-wrap gap-4 p-3">
        <div className="flex min-w-0 flex-col gap-4">
          <Grid result={primary} props={props} selected={selected} onSelect={onSelect} title={primary.book.name} />
          {secondary && props.compareStyle === 'delta' && <DeltaTable props={props} selected={selected} onSelect={onSelect} />}
          {secondary && props.compareStyle !== 'delta' && (
            <>
              <Grid result={secondary} props={props} selected={selected} onSelect={onSelect} title={secondary.book.name} />
              <Grid result={primary} other={secondary} diff props={props} selected={selected} onSelect={onSelect} title={`Difference (${secondary.book.name} − ${primary.book.name})`} />
            </>
          )}
        </div>

        <aside className="min-w-72 flex-1 rounded-md border bg-background p-3 text-xs">
          <h2 className="mb-1 text-sm font-semibold">
            SPY {fmtMove(selected.spy)} · IV {fmtIv(selected.iv, scenario.ivMode)}
          </h2>
          {sel && (
            <>
              <p className={`mb-2 text-base font-semibold ${pnlText(sel.total)}`}>
                {fmtUsd(sel.total)}
                {selB && <span className="ml-2 text-xs font-normal text-muted-foreground">→ {fmtUsd(selB.total)} (Δ {fmtUsd(selB.total - sel.total)})</span>}
              </p>
              {sel.clamped.length > 0 && <p className="mb-1 text-amber-700">Beta-weighted Move clamped at −99%: {sel.clamped.join(', ')}</p>}
              {sel.expired.length > 0 && <p className="mb-1 text-amber-700">{sel.expired.length} contract(s) expire within horizon</p>}
              <div className="mb-1 text-muted-foreground">Contribution by Underlying (click to open Positions)</div>
              {symbols
                .toSorted((a, b) => (sel.byUnderlying[a] ?? 0) - (sel.byUnderlying[b] ?? 0))
                .map((sym) => {
                  const v = sel.byUnderlying[sym] ?? 0
                  const w = selB?.byUnderlying[sym]
                  const scale = Math.max(...Object.values(sel.byUnderlying).map(Math.abs), 1)
                  return (
                    <div key={sym} className="mb-1">
                      <div className="flex items-center gap-2">
                      <button type="button" onClick={() => setOpen(open === sym ? null : sym)} className="flex flex-1 items-center gap-2 text-left">
                        <span className="w-10 font-medium">{sym}</span>
                        <span className="relative h-3 flex-1 rounded bg-muted">
                          <span
                            className={`absolute top-0 h-3 rounded ${v < 0 ? 'right-1/2 bg-red-400' : 'left-1/2 bg-emerald-400'}`}
                            style={{ width: `${(Math.abs(v) / scale) * 50}%` }}
                          />
                        </span>
                        <span className={`w-28 text-right tabular-nums ${pnlText(v)}`}>
                          {fmtUsd(v)}
                          {w !== undefined && Math.abs(w - v) > 0.5 ? ` → ${fmtUsd(w)}` : ''}
                        </span>
                      </button>
                      {props.betaAt === 'contributions' && <BetaInput symbol={sym} scenario={scenario} setScenario={props.setScenario} />}
                      </div>
                      {open === sym && (
                        <ul className="mt-1 ml-12 space-y-0.5 text-muted-foreground">
                          {legsOf(sym).map((leg) => {
                            const lv = sel.byLeg[leg.id] ?? 0
                            return (
                              <li key={leg.id} className="flex justify-between gap-2">
                                <span>{leg.label}{leg.hypothetical ? ' (hypothetical)' : ''}</span>
                                <span className={`tabular-nums ${pnlText(lv)}`}>{fmtUsd(lv)}</span>
                              </li>
                            )
                          })}
                        </ul>
                      )}
                    </div>
                  )
                })}
            </>
          )}
        </aside>
      </div>
  )
}

export function VariantA(props: VariantProps) {
  const [selected, setSelected] = useState({ spy: props.primary.worst.spy, iv: props.primary.worst.iv })
  const [open, setOpen] = useState<string | null>('IREN')

  return (
    <div className="flex h-full flex-col overflow-auto bg-zinc-50 pb-20">
      <ScenarioBuilderAndWorst {...props} />
      <GridContributionsView props={props} selected={selected} onSelect={setSelected} open={open} setOpen={setOpen} />
    </div>
  )
}
