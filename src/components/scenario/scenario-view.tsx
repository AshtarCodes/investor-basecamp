// The Scenario view, Grid + curves (ticket 09), and Compare on the same page: the builder strip,
// the worst Shock against the percent-of-NLV Loss Threshold, then Grid and Risk curves tabs over
// one selected Shock with its contributions. Compare stacks this Portfolio's grid, the other's,
// and the difference (this one less the other), and overlays the other's curves dashed.

import { useState } from 'react'

import { PortfolioThreshold } from '#/components/portfolio/threshold.tsx'
import { Button } from '#/components/ui/button.tsx'
import { dateTime, pnlClass, shockLabel, signedPercent, signedWholeUsd } from '#/lib/format.ts'
import { cn } from '#/lib/utils.ts'
import type { Comparison, ShockList } from '#/server/risk/service.ts'

import { type BuilderProps, ScenarioBuilder, type ScenarioFields } from './builder.tsx'
import { Contributions } from './contributions.tsx'
import { RiskCurves } from './curves.tsx'
import { DifferenceGrid, ShockGrid } from './grid.tsx'

type Tab = 'grid' | 'curves'

export interface ScenarioViewProps {
  /** This Portfolio's name. */
  name: string
  scenario: ScenarioFields
  /** The Scenario on this Portfolio. */
  list: ShockList
  /** In Compare: the other Portfolio, and this one's Shock P/L less the other's. */
  compare?: { name: string; list: ShockList; difference: Comparison['difference'] }
  onEdit: BuilderProps['onEdit']
  onBeta: BuilderProps['onBeta']
  onThreshold: (percent: number | null) => void
}

export function ScenarioView({ name, scenario, list, compare, onEdit, onBeta, onThreshold }: ScenarioViewProps) {
  const [tab, setTab] = useState<Tab>('grid')
  const [chosen, setChosen] = useState<{ spyMove: number; ivShift: number } | null>(null)
  const worst = list.worst
  // The chosen Shock, while the grid still has it; else the worst.
  const selected =
    chosen && list.shocks.some((s) => s.spyMove === chosen.spyMove && s.ivShift === chosen.ivShift)
      ? chosen
      : worst
        ? { spyMove: worst.spyMove, ivShift: worst.ivShift }
        : { spyMove: 0, ivShift: 0 }
  const threshold = list.lossThresholds.find((t) => t.underlying === null)
  const axes = {
    spyMoves: list.scenario.spyMoves,
    ivShifts: list.scenario.ivShifts,
    ivShiftMode: list.scenario.ivShiftMode,
    selected,
    onSelect: setChosen,
  }
  const side = { name, shocks: list.shocks }

  return (
    <div className="flex h-full flex-col overflow-auto bg-zinc-50 pb-20">
      <section aria-label="Scenario builder" className="border-b bg-background p-3">
        <div className="mb-2 flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <h1 className="text-sm font-semibold">
            Scenario “{scenario.name}” · {name}
          </h1>
          <span className="text-xs text-muted-foreground">
            Settings read from the Portfolio that owns the Scenario{compare ? ', applied to both sides' : ''}. Market
            data as of {dateTime(list.asOf)}.
          </span>
        </div>
        <ScenarioBuilder
          scenario={scenario}
          betas={list.underlyings}
          onEdit={onEdit}
          onBeta={onBeta}
        />
      </section>

      <section aria-label="Worst Shock" className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b bg-background px-3 py-2 text-sm">
        {worst ? (
          <>
            Worst Shock: <b>{shockLabel(worst, list.scenario.ivShiftMode)}</b>
            <span className={cn('font-semibold', pnlClass(worst.total))}>
              {signedWholeUsd(worst.total)} ({signedPercent(list.nlv ? (100 * worst.total) / list.nlv : null)} of NLV)
            </span>
            against a
          </>
        ) : (
          'No Shocks.'
        )}
        <PortfolioThreshold threshold={threshold} onSet={onThreshold} />
        {worst && threshold ? (
          worst.breaches.portfolio ? (
            <span className="rounded bg-red-700 px-2 py-0.5 text-xs font-semibold text-white">over threshold</span>
          ) : (
            <span className="text-emerald-700">within threshold</span>
          )
        ) : null}
        {worst?.marginCall ? (
          <span className="rounded bg-red-700 px-2 py-0.5 text-xs font-semibold text-white">margin call</span>
        ) : null}
        {compare?.list.worst ? (
          <span className="ml-3 text-muted-foreground">
            {compare.name} worst:{' '}
            <b className={pnlClass(compare.list.worst.total)}>{signedWholeUsd(compare.list.worst.total)}</b>
          </span>
        ) : null}
      </section>

      <div className="flex gap-1 border-b bg-background px-3 py-2" role="tablist" aria-label="Scenario display">
        {(['grid', 'curves'] as const).map((key) => (
          <Button
            key={key}
            role="tab"
            aria-selected={tab === key}
            size="sm"
            variant={tab === key ? 'default' : 'outline'}
            onClick={() => setTab(key)}
          >
            {key === 'grid' ? 'Grid' : 'Risk curves'}
          </Button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1 flex-wrap items-start gap-4 p-3">
        <div className="flex min-w-0 flex-col gap-4">
          {tab === 'grid' ? (
            <>
              <ShockGrid {...axes} side={side} thresholdDollars={threshold?.dollars ?? null} />
              {compare ? (
                <>
                  <ShockGrid
                    {...axes}
                    side={{ name: compare.name, shocks: compare.list.shocks }}
                    thresholdDollars={compare.list.lossThresholds.find((t) => t.underlying === null)?.dollars ?? null}
                  />
                  <DifferenceGrid
                    {...axes}
                    first={{ name: compare.name, shocks: compare.list.shocks }}
                    second={side}
                    difference={compare.difference}
                  />
                </>
              ) : null}
            </>
          ) : (
            <>
              <p className="text-sm">
                <b>{name}</b>
                {compare ? (
                  <>
                    {' '}
                    <span className="text-muted-foreground">(solid)</span> vs <b>{compare.name}</b>{' '}
                    <span className="text-muted-foreground">(dashed)</span>
                  </>
                ) : null}
                <span className="ml-3 text-xs text-muted-foreground">
                  One line per IV Shift. Click a column to read the Shock.
                </span>
              </p>
              <RiskCurves
                {...axes}
                sides={compare ? [side, { name: compare.name, shocks: compare.list.shocks }] : [side]}
                thresholdDollars={threshold?.dollars ?? null}
              />
            </>
          )}
        </div>
        <Contributions
          side={{ name, list }}
          other={compare ? { name: compare.name, list: compare.list } : undefined}
          selected={selected}
        />
      </div>
    </div>
  )
}
