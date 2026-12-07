import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { ScenarioView } from '#/components/scenario/scenario-view.tsx'
import { ScenarioPicker } from '#/components/scenario/scenario-picker.tsx'
import { usePortfolioEdits, useScenarioEdits } from '#/lib/risk-actions.ts'
import { portfolioValuesQuery, scenariosQuery, shockListQuery } from '#/lib/risk-queries.ts'

import { scenarioSearch } from './-search.ts'

// The Scenario view: one of the Portfolio's Scenarios (`?scenario=`, else its first) on it.
export const Route = createFileRoute('/p/$portfolioId/scenario')({
  validateSearch: scenarioSearch,
  loaderDeps: ({ search }) => ({ scenario: search.scenario }),
  loader: async ({ context: { queryClient }, params: { portfolioId }, deps }) => {
    const scenarios = await queryClient.ensureQueryData(scenariosQuery(portfolioId))
    const scenario = scenarios.find((s) => s.id === deps.scenario) ?? scenarios[0]
    if (scenario) await queryClient.ensureQueryData(shockListQuery(portfolioId, scenario.id))
  },
  component: ScenarioRoute,
})

function ScenarioRoute() {
  const { portfolioId } = Route.useParams()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data: scenarios } = useSuspenseQuery(scenariosQuery(portfolioId))
  const scenario = scenarios.find((s) => s.id === search.scenario) ?? scenarios[0]
  if (!scenario) return <p className="p-6 text-sm text-muted-foreground">This Portfolio has no Scenario.</p>
  return (
    <>
      <ScenarioPicker
        scenarios={scenarios}
        selected={scenario.id}
        onPick={(id) => void navigate({ search: { scenario: id } })}
      />
      <ScenarioOn portfolioId={portfolioId} scenario={scenario} />
    </>
  )
}

function ScenarioOn({
  portfolioId,
  scenario,
}: {
  portfolioId: string
  scenario: Parameters<typeof ScenarioView>[0]['scenario'] & { id: string }
}) {
  const { data: values } = useSuspenseQuery(portfolioValuesQuery(portfolioId))
  const { data: list } = useSuspenseQuery(shockListQuery(portfolioId, scenario.id))
  const scenarioEdits = useScenarioEdits(portfolioId, scenario.id)
  const portfolioEdits = usePortfolioEdits(portfolioId)
  return (
    <ScenarioView
      name={values.name}
      scenario={scenario}
      list={list}
      onEdit={scenarioEdits.edit}
      onBeta={scenarioEdits.beta}
      onThreshold={portfolioEdits.setPortfolioThreshold}
    />
  )
}
