import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useCallback, useState } from 'react'

import { AddPositionDialog } from '#/components/portfolio/add-position.tsx'
import { Inspector } from '#/components/portfolio/inspector.tsx'
import { useShellState } from '#/components/shell/app-shell.tsx'
import { useReconnect } from '#/components/shell/reconnect.ts'
import { useCopyToSimulated, usePortfolioEdits, useSync } from '#/lib/risk-actions.ts'
import { portfolioValuesQuery, portfoliosQuery, worstShockQuery } from '#/lib/risk-queries.ts'
import { chainFn } from '#/server/risk/functions.ts'

// The Portfolio view: the Inspector. Its data is the layout's, already loaded.
export const Route = createFileRoute('/p/$portfolioId/')({ component: PortfolioRoute })

function PortfolioRoute() {
  const { portfolioId } = Route.useParams()
  const navigate = Route.useNavigate()
  const queryClient = useQueryClient()
  const { selected, editing, setEditing } = useShellState()
  const { reconnect, setReconnect } = useReconnect()
  const { data: portfolios } = useSuspenseQuery(portfoliosQuery())
  const { data: values } = useSuspenseQuery(portfolioValuesQuery(portfolioId))
  const { data: worst } = useSuspenseQuery(worstShockQuery(queryClient, portfolioId))
  const edits = usePortfolioEdits(portfolioId)
  const copy = useCopyToSimulated()
  const sync = useSync()
  const [adding, setAdding] = useState(false)
  const openAdd = useCallback(() => setAdding(true), [])
  const source = portfolios.find((p) => p.id === values.sourcePortfolioId)

  return (
    <>
      <Inspector
        values={values}
        worst={worst.worst}
        selected={selected}
        editing={editing}
        onEditing={setEditing}
        reconnect={reconnect}
        syncing={sync.pending}
        sourceName={source?.name ?? null}
        onSync={() => void sync.run().then(setReconnect)}
        onOpenScenario={() => void navigate({ to: '/p/$portfolioId/scenario', params: { portfolioId } })}
        onStartRiskPass={() =>
          void copy(portfolioId, `Risk-reduction pass on ${values.name}`).then((id) =>
            navigate({ to: '/p/$portfolioId/compare', params: { portfolioId: id }, search: { with: portfolioId } }),
          )
        }
        onCompareWithSource={() =>
          void navigate({ to: '/p/$portfolioId/compare', params: { portfolioId }, search: { with: source?.id } })
        }
        onAddPosition={openAdd}
        onPortfolioThreshold={edits.setPortfolioThreshold}
        onUnderlyingThreshold={edits.setUnderlyingThreshold}
        onRemoveTrade={edits.removeTrade}
      />
      {values.kind === 'simulated' ? (
        <AddPositionDialog
          open={adding}
          onClose={() => setAdding(false)}
          onAdd={edits.addTrade}
          fetchChain={(symbol) => chainFn({ data: { symbol } })}
        />
      ) : null}
    </>
  )
}
