// Loss Threshold editors. The budget for the whole Portfolio is a percent of Net Liquidation Value
// (ticket 08), judged in the header of the Portfolio and Scenario views. A dollar budget on one
// Underlying is optional and sits in the Inspector's right pane.

import { useState } from 'react'

import { Button } from '#/components/ui/button.tsx'
import { usd } from '#/lib/format.ts'

export interface ThresholdValue {
  underlying: string | null
  unit: 'dollars' | 'percent'
  value: number
  dollars: number | null
}

function NumberDraft({
  label,
  initial,
  onCommit,
  className,
}: {
  label: string
  initial: number | undefined
  onCommit: (value: number) => void
  className?: string
}) {
  const [draft, setDraft] = useState(initial === undefined ? '' : String(initial))
  const commit = () => {
    const value = Number(draft)
    if (draft.trim() !== '' && Number.isFinite(value) && value > 0 && value !== initial) onCommit(value)
  }
  return (
    <input
      type="number"
      min={0}
      step="any"
      aria-label={label}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit()
      }}
      className={className ?? 'w-14 rounded border px-1 py-0.5 text-right tabular-nums'}
    />
  )
}

/**
 * The Portfolio's Loss Threshold as a percent of NLV, with its dollars. A dollar threshold set
 * elsewhere (an ADR 0005 tool) shows as dollars until it is set here again.
 */
export function PortfolioThreshold({
  threshold,
  onSet,
}: {
  threshold: ThresholdValue | undefined
  onSet: (percent: number | null) => void
}) {
  const percent = threshold?.unit === 'percent' ? threshold.value : undefined
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      Loss Threshold
      <NumberDraft
        key={percent ?? 'none'}
        label="Loss Threshold, percent of Net Liquidation Value"
        initial={percent}
        onCommit={onSet}
      />
      % of NLV
      {threshold?.dollars != null ? <span className="text-muted-foreground">= {usd(threshold.dollars)}</span> : null}
      {threshold ? (
        <Button size="xs" variant="ghost" onClick={() => onSet(null)}>
          Clear
        </Button>
      ) : null}
    </span>
  )
}

/** One Underlying's optional dollar budget. */
export function UnderlyingThreshold({
  symbol,
  threshold,
  onSet,
}: {
  symbol: string
  threshold: ThresholdValue | undefined
  onSet: (dollars: number | null) => void
}) {
  return (
    <aside aria-label={`${symbol} Loss Threshold`} className="w-72 shrink-0 overflow-auto border-l p-5 text-sm">
      <h3 className="font-semibold">Loss Threshold</h3>
      <p className="mt-1 text-muted-foreground">
        An optional budget for {symbol}, not an exit rule. The account's budget is the percent in the header.
      </p>
      {threshold?.dollars != null ? (
        <p className="mt-3 text-lg">
          {usd(threshold.dollars)}
          <Button className="ml-2" size="xs" variant="ghost" onClick={() => onSet(null)}>
            Clear
          </Button>
        </p>
      ) : null}
      <label className="mt-3 flex items-center gap-2">
        <span className="text-muted-foreground">{threshold ? 'Change to $' : 'Set $'}</span>
        <NumberDraft
          key={threshold?.dollars ?? 'none'}
          label={`${symbol} Loss Threshold in dollars`}
          initial={undefined}
          onCommit={onSet}
          className="w-28 rounded border px-2 py-1 text-right tabular-nums"
        />
      </label>
    </aside>
  )
}
