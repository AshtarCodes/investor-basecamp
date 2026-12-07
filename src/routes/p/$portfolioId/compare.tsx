import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { CompareBar } from '#/components/scenario/compare-bar.tsx'
import { ScenarioPicker } from '#/components/scenario/scenario-picker.tsx'
import { ScenarioView } from '#/components/scenario/scenario-view.tsx'
import { usePortfolioEdits, useScenarioEdits } from '#/lib/risk-actions.ts'
import { compareQuery, defaultCompareId, portfoliosQuery, scenariosQuery } from '#/lib/risk-queries.ts'

import { compareSearch } from './-search.ts'

// Compare: this Portfolio's Scenario, with its settings, on this Portfolio and on `?with=`. The
// server is asked for `with` first and this one second, so its difference is this one less the
// other: a hedge that helps shows green.
export const Route = createFileRoute('/p/$portfolioId/compare')({
  validateSearch: compareSearch,
  loaderDeps: ({ search }) => ({ scenario: search.scenario, with: search.with }),
  loader: async ({ context: { queryClient }, params: { portfolioId }, deps }) => {
    const [portfolios, scenarios] = await Promise.all([
      queryClient.ensureQueryData(portfoliosQuery()),
      queryClient.ensureQueryData(scenariosQuery(portfolioId)),
    ])
    const active = portfolios.find((p) => p.id === portfolioId)
    const scenario = scenarios.find((s) => s.id === deps.scenario) ?? scenarios[0]
    if (!active || !scenario) return
    const withId = portfolios.some((p) => p.id === deps.with) ? deps.with! : defaultCompareId(portfolios, active)
    await queryClient.ensureQueryData(compareQuery(withId, portfolioId, scenario.id))
  },
  component: CompareRoute,
})

function CompareRoute() {
  const { portfolioId } = Route.useParams()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data: portfolios } = useSuspenseQuery(portfoliosQuery())
  const { data: scenarios } = useSuspenseQuery(scenariosQuery(portfolioId))
  const active = portfolios.find((p) => p.id === portfolioId)
  const scenario = scenarios.find((s) => s.id === search.scenario) ?? scenarios[0]
  if (!active || !scenario) return <p className="p-6 text-sm text-muted-foreground">This Portfolio has no Scenario.</p>
  const withId = portfolios.some((p) => p.id === search.with) ? search.with! : defaultCompareId(portfolios, active)
  const other = portfolios.find((p) => p.id === withId) ?? active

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
        <CompareOn portfolioId={portfolioId} name={active.name} otherId={other.id} otherName={other.name} scenario={scenario} />
      </div>
    </div>
  )
}

function CompareOn({
  portfolioId,
  name,
  otherId,
  otherName,
  scenario,
}: {
  portfolioId: string
  name: string
  otherId: string
  otherName: string
  scenario: Parameters<typeof ScenarioView>[0]['scenario'] & { id: string }
}) {
  const { data: comparison } = useSuspenseQuery(compareQuery(otherId, portfolioId, scenario.id))
  const scenarioEdits = useScenarioEdits(portfolioId, scenario.id)
  const portfolioEdits = usePortfolioEdits(portfolioId)
  return (
    <ScenarioView
      name={name}
      scenario={scenario}
      list={comparison.second}
      compare={{ name: otherName, list: comparison.first, difference: comparison.difference }}
      onEdit={scenarioEdits.edit}
      onBeta={scenarioEdits.beta}
      onThreshold={portfolioEdits.setPortfolioThreshold}
    />
  )
}
