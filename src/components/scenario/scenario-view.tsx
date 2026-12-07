// The Scenario view, Grid + curves (ticket 09), and Compare on the same page: the builder strip,
// the worst Shock against the percent-of-NLV Loss Threshold, then Grid and Risk curves tabs over
// one selected Shock with its contributions. Compare stacks the first Portfolio's grid, the
// second's, and the difference (second minus first), and overlays the second's curves dashed.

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

interface CompareSide {
  name: string
  list: ShockList
}

const portfolioThreshold = (list: ShockList) => list.lossThresholds.find((t) => t.underlying === null)

const gridSide = (s: CompareSide) => ({ name: s.name, shocks: s.list.shocks })

export interface ScenarioViewProps {
  /** This Portfolio's name. */
  name: string
  scenario: ScenarioFields
  /** The Scenario on this Portfolio. */
  list: ShockList
  /**
   * In Compare: both Portfolios in `compareSides` order, the difference (second minus first), and
   * which side this Portfolio is; `list` is that side's.
   */
  compare?: {
    first: CompareSide
    second: CompareSide
    difference: Comparison['difference']
    active: 'first' | 'second'
  }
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
  const threshold = portfolioThreshold(list)
  const axes = {
    spyMoves: list.scenario.spyMoves,
    ivShifts: list.scenario.ivShifts,
    ivShiftMode: list.scenario.ivShiftMode,
    selected,
    onSelect: setChosen,
  }
  const side = { name, shocks: list.shocks }
  const other = compare ? (compare.active === 'first' ? compare.second : compare.first) : undefined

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
        {other?.list.worst ? (
          <span className="ml-3 text-muted-foreground">
            {other.name} worst:{' '}
            <b className={pnlClass(other.list.worst.total)}>{signedWholeUsd(other.list.worst.total)}</b>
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
              {compare ? (
                <>
                  {[compare.first, compare.second].map((s, index) => (
                    <ShockGrid
                      key={index}
                      {...axes}
                      side={gridSide(s)}
                      thresholdDollars={portfolioThreshold(s.list)?.dollars ?? null}
                    />
                  ))}
                  <DifferenceGrid
                    {...axes}
                    first={gridSide(compare.first)}
                    second={gridSide(compare.second)}
                    difference={compare.difference}
                  />
                </>
              ) : (
                <ShockGrid {...axes} side={side} thresholdDollars={threshold?.dollars ?? null} />
              )}
            </>
          ) : (
            <>
              <p className="text-sm">
                {compare ? (
                  <>
                    <b>{compare.first.name}</b> <span className="text-muted-foreground">(solid)</span> vs{' '}
                    <b>{compare.second.name}</b> <span className="text-muted-foreground">(dashed)</span>
                  </>
                ) : (
                  <b>{name}</b>
                )}
                <span className="ml-3 text-xs text-muted-foreground">
                  One line per IV Shift. Click a column to read the Shock.
                </span>
              </p>
              <RiskCurves
                {...axes}
                sides={compare ? [gridSide(compare.first), gridSide(compare.second)] : [side]}
                thresholdDollars={threshold?.dollars ?? null}
              />
            </>
          )}
        </div>
        <Contributions
          side={compare ? compare.second : { name, list }}
          base={compare?.first}
          selected={selected}
        />
      </div>
    </div>
  )
}
