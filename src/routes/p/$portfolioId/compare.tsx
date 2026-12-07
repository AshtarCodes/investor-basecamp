import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { CompareBar } from '#/components/scenario/compare-bar.tsx'
import { NoScenario, ScenarioPicker } from '#/components/scenario/scenario-picker.tsx'
import type { ScenarioFields } from '#/components/scenario/builder.tsx'
import { ScenarioView } from '#/components/scenario/scenario-view.tsx'
import { type CompareSides, compareSides, pickScenario } from '#/lib/compare-sides.ts'
import { usePortfolioEdits, useScenarioEdits } from '#/lib/risk-actions.ts'
import { compareQuery, portfoliosQuery, scenariosQuery } from '#/lib/risk-queries.ts'

import { compareSearch } from './-search.ts'

// Compare: this Portfolio's Scenario, with its settings, on this Portfolio and on `?with=`, in
// `compareSides` order (a source before its copy), and the difference, second minus first.
export const Route = createFileRoute('/p/$portfolioId/compare')({
  validateSearch: compareSearch,
  loaderDeps: ({ search }) => ({ scenario: search.scenario, with: search.with }),
  loader: async ({ context: { queryClient }, params: { portfolioId }, deps }) => {
    const [portfolios, scenarios] = await Promise.all([
      queryClient.ensureQueryData(portfoliosQuery()),
      queryClient.ensureQueryData(scenariosQuery(portfolioId)),
    ])
    const sides = compareSides(portfolios, portfolioId, deps.with)
    const scenario = pickScenario(scenarios, deps.scenario)
    if (sides && scenario) await queryClient.ensureQueryData(compareQuery(sides.first.id, sides.second.id, scenario.id))
  },
  component: CompareRoute,
})

function CompareRoute() {
  const { portfolioId } = Route.useParams()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data: portfolios } = useSuspenseQuery(portfoliosQuery())
  const { data: scenarios } = useSuspenseQuery(scenariosQuery(portfolioId))
  const sides = compareSides(portfolios, portfolioId, search.with)
  const scenario = pickScenario(scenarios, search.scenario)
  if (!sides || !scenario) return <NoScenario />
  const active = sides[sides.active]
  const other = sides.active === 'first' ? sides.second : sides.first

  return (
    <div className="flex h-full min-h-0 flex-col">
      <CompareBar
        name={active.name}
        portfolios={portfolios.filter((p) => p.id !== portfolioId)}
        withId={other.id}
        sourceId={active.sourcePortfolioId}
        onPick={(id) => void navigate({ search: (prev) => ({ ...prev, with: id }) })}
      />
      <ScenarioPicker
        scenarios={scenarios}
        selected={scenario.id}
        onPick={(id) => void navigate({ search: (prev) => ({ ...prev, scenario: id }) })}
      />
      <div className="min-h-0 flex-1">
        <CompareOn sides={sides} scenario={scenario} />
      </div>
    </div>
  )
}

function CompareOn({
  sides,
  scenario,
}: {
  sides: CompareSides<{ id: string; name: string; sourcePortfolioId: string | null }>
  scenario: ScenarioFields & { id: string }
}) {
  const { first, second } = sides
  const { data: comparison } = useSuspenseQuery(compareQuery(first.id, second.id, scenario.id))
  const activeId = sides[sides.active].id
  const scenarioEdits = useScenarioEdits(activeId, scenario.id)
  const portfolioEdits = usePortfolioEdits(activeId)
  return (
    <ScenarioView
      name={sides[sides.active].name}
      scenario={scenario}
      list={comparison[sides.active]}
      compare={{
        first: { name: first.name, list: comparison.first },
        second: { name: second.name, list: comparison.second },
        difference: comparison.difference,
        active: sides.active,
      }}
      onEdit={scenarioEdits.edit}
      onBeta={scenarioEdits.beta}
      onThreshold={portfolioEdits.setPortfolioThreshold}
    />
  )
}
