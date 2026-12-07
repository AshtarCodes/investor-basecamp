// The Scenario builder strip: removable chips for SPY moves and IV Shifts, the points/percent
// toggle, the days-forward stepper, and one beta input per Underlying (ticket 09: beta lives in
// the builder, amber when overridden, with a reset to the regression). An edit shows at once;
// edits made in quick succession are sent as one after a pause (spec decision 5: priced after
// each edit, debounced), and the Shock list prices again.

import { useEffect, useRef, useState } from 'react'

import { Button } from '#/components/ui/button.tsx'
import { formatIvShift, formatMove, type IvShiftMode, parseList } from '#/lib/format.ts'
import { cn } from '#/lib/utils.ts'


export interface ScenarioFields {
  name: string
  spyMoves: number[]
  ivShifts: number[]
  ivShiftMode: IvShiftMode
  daysForward: number
}

interface BetaUsed {
  beta: number
  /** `override` is the Scenario's own; `missing` is the 1.0 fallback with no regression. */
  source: 'override' | 'computed' | 'missing'
}

type ScenarioChange = Partial<Omit<ScenarioFields, 'name'>>

export interface BuilderProps {
  scenario: ScenarioFields
  /** By Underlying: the beta each Shock used. */
  betas: Readonly<Record<string, BetaUsed>>
  /** The edits made since the last pause, merged into one change. */
  onEdit: (change: ScenarioChange) => void
  /** A number overrides the beta in this Scenario; null resets it to the regression. */
  onBeta: (underlying: string, beta: number | null) => void
}

/** SPY and the S&P indexes move with SPY by definition: their beta is 1.0, not an input. */
function isBenchmark(symbol: string) {
  return symbol.startsWith('$') || ['SPY', 'SPX', 'SPXW', 'XSP'].includes(symbol)
}

const DAYS_STEP = 7

/** How long the builder waits after an edit for another before sending them. */
const EDIT_PAUSE = 400

/**
 * The Scenario as edited so far, and an `edit` that merges a change into the edits waiting to be
 * sent. They go together once no edit has come for `EDIT_PAUSE`, or when the builder unmounts.
 */
function useDebouncedEdits(scenario: ScenarioFields, onEdit: BuilderProps['onEdit']) {
  const [waiting, setWaiting] = useState<ScenarioChange>({})
  const waitingRef = useRef<ScenarioChange>({})
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const onEditRef = useRef(onEdit)
  useEffect(() => {
    onEditRef.current = onEdit
  }, [onEdit])

  const send = () => {
    clearTimeout(timer.current)
    const change = waitingRef.current
    waitingRef.current = {}
    if (Object.keys(change).length === 0) return
    setWaiting({})
    onEditRef.current(change)
  }
  const sendRef = useRef(send)
  useEffect(() => {
    sendRef.current = send
  })
  useEffect(() => () => sendRef.current(), [])

  const edit = (change: ScenarioChange) => {
    waitingRef.current = { ...waitingRef.current, ...change }
    setWaiting(waitingRef.current)
    clearTimeout(timer.current)
    timer.current = setTimeout(send, EDIT_PAUSE)
  }
  return [{ ...scenario, ...waiting }, edit] as const
}

export function ScenarioBuilder({ scenario: saved, betas, onEdit: save, onBeta }: BuilderProps) {
  const [scenario, onEdit] = useDebouncedEdits(saved, save)
  const betaSymbols = Object.keys(betas)
    .filter((s) => !isBenchmark(s))
    .toSorted()
  return (
    <div className="grid items-center gap-x-3 gap-y-2 text-xs md:grid-cols-[auto_1fr]">
      <span className="text-muted-foreground">SPY moves</span>
      <Chips
        label="SPY moves"
        noun="SPY move"
        values={scenario.spyMoves}
        format={formatMove}
        // A price cannot fall 100%.
        accept={(n) => n > -100}
        onChange={(spyMoves) => onEdit({ spyMoves })}
      />
      <span className="text-muted-foreground">IV Shifts</span>
      <div className="flex flex-wrap items-center gap-3">
        <Chips
          label="IV Shifts"
          noun="IV Shift"
          values={scenario.ivShifts}
          format={(n) => formatIvShift(n, scenario.ivShiftMode)}
          onChange={(ivShifts) => onEdit({ ivShifts })}
        />
        <fieldset aria-label="IV Shift unit" className="flex overflow-hidden rounded-md border">
          {(['absolute', 'proportional'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={scenario.ivShiftMode === mode}
              onClick={() => mode !== scenario.ivShiftMode && onEdit({ ivShiftMode: mode })}
              className={cn('px-2 py-0.5', scenario.ivShiftMode === mode && 'bg-zinc-900 text-white')}
            >
              {mode === 'absolute' ? 'points' : 'percent'}
            </button>
          ))}
        </fieldset>
      </div>
      <span className="text-muted-foreground">Days forward</span>
      <div className="flex items-center gap-2">
        <Button
          size="xs"
          variant="outline"
          aria-label={`${DAYS_STEP} days fewer`}
          disabled={scenario.daysForward === 0}
          onClick={() => onEdit({ daysForward: Math.max(0, scenario.daysForward - DAYS_STEP) })}
        >
          −{DAYS_STEP}
        </Button>
        <span className="w-12 text-center tabular-nums" aria-label="Days forward">
          {scenario.daysForward} d
        </span>
        <Button
          size="xs"
          variant="outline"
          aria-label={`${DAYS_STEP} days more`}
          onClick={() => onEdit({ daysForward: scenario.daysForward + DAYS_STEP })}
        >
          +{DAYS_STEP}
        </Button>
        {scenario.daysForward > 0 ? (
          <span className="text-muted-foreground">options expiring inside the horizon settle at intrinsic</span>
        ) : null}
      </div>
      <span className="text-muted-foreground">Beta</span>
      <div className="flex flex-wrap items-center gap-3">
        {betaSymbols.length ? (
          betaSymbols.map((symbol) => (
            <BetaInput key={symbol} symbol={symbol} used={betas[symbol]} onBeta={onBeta} />
          ))
        ) : (
          <span className="text-muted-foreground">no Underlying but SPY and the index</span>
        )}
      </div>
    </div>
  )
}

function BetaInput({
  symbol,
  used,
  onBeta,
}: {
  symbol: string
  used: BetaUsed
  onBeta: BuilderProps['onBeta']
}) {
  const shown = round(used.beta)
  const [draft, setDraft] = useState<string | null>(null)
  const overridden = used.source === 'override'
  const descriptionId = `beta-${symbol}-overridden`
  const commit = () => {
    if (draft === null) return
    const value = Number(draft)
    setDraft(null)
    if (draft.trim() !== '' && Number.isFinite(value) && value !== shown) onBeta(symbol, value)
  }
  return (
    <span
      className="flex items-center gap-1"
      title={
        overridden
          ? 'Overridden in this Scenario'
          : used.source === 'missing'
            ? 'No price history for a regression: 1.0 stands in'
            : '1-year regression against SPY'
      }
    >
      <span>{symbol}</span>
      <span className="text-muted-foreground">β</span>
      <input
        type="number"
        step={0.1}
        aria-label={`${symbol} beta`}
        aria-describedby={overridden ? descriptionId : undefined}
        value={draft ?? shown}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit()
          if (event.key === 'Escape') setDraft(null)
        }}
        className={cn(
          'w-16 rounded border px-1 py-0.5 tabular-nums',
          overridden && 'border-amber-500 bg-amber-50',
          used.source === 'missing' && 'border-dashed',
        )}
      />
      {overridden ? (
        <>
          <span id={descriptionId} className="sr-only">
            overridden
          </span>
          <button
            type="button"
            aria-label={`Reset ${symbol} beta to the 1-year regression`}
            title="Reset to the 1-year regression"
            onClick={() => onBeta(symbol, null)}
            className="text-muted-foreground hover:text-foreground"
          >
            ↺
          </button>
        </>
      ) : null}
    </span>
  )
}

function round(beta: number) {
  return Math.round(beta * 100) / 100
}

function Chips({
  label,
  noun,
  values,
  format,
  accept = () => true,
  onChange,
}: {
  label: string
  noun: string
  values: readonly number[]
  format: (n: number) => string
  accept?: (n: number) => boolean
  onChange: (values: number[]) => void
}) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const added = parseList(draft).filter(accept)
    setDraft('')
    if (!added.length) return
    const next = [...new Set([...values, ...added])].toSorted((a, b) => a - b)
    if (next.length !== values.length) onChange(next)
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      {values.map((v) => (
        <button
          key={v}
          type="button"
          aria-label={`Remove ${noun} ${format(v)}`}
          title="Remove"
          disabled={values.length === 1}
          onClick={() => onChange(values.filter((x) => x !== v))}
          className="rounded-full border bg-muted px-2 py-0.5 text-xs tabular-nums hover:bg-red-100 disabled:hover:bg-muted"
        >
          {format(v)} ×
        </button>
      ))}
      <input
        aria-label={`Add ${label}`}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={add}
        onKeyDown={(event) => {
          if (event.key === 'Enter') add()
        }}
        placeholder="+ add"
        className="w-20 rounded-full border px-2 py-0.5 text-xs"
      />
    </div>
  )
}
