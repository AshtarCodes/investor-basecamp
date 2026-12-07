import { useIsFetching, useMutationState, useQueries, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import {
  createFileRoute,
  type ErrorComponentProps,
  Outlet,
  redirect,
  useRouter,
  useRouterState,
} from '@tanstack/react-router'
import { useState } from 'react'

import { ErrorBanner, LoadError } from '#/components/shell/alerts.tsx'
import { AppShell, type Go, type ViewKey } from '#/components/shell/app-shell.tsx'
import { authClient } from '#/lib/auth-client.ts'
import { useCopyToSimulated, usePortfolioEdits, useSync } from '#/lib/risk-actions.ts'
import { portfolioValuesQuery, portfoliosQuery, worstShockQuery } from '#/lib/risk-queries.ts'
import { getSession } from '#/lib/session.ts'
import { portfolioEntries, railPortfolio } from '#/lib/shell-model.ts'

import { ReconnectContext } from '#/components/shell/reconnect.ts'

// One Portfolio, behind the session gate: the shell (top bar, holdings rail, shortcuts) around
// its Portfolio, Scenario and Compare views.
export const Route = createFileRoute('/p/$portfolioId')({
  beforeLoad: async () => {
    const session = await getSession()
    if (!session) throw redirect({ to: '/sign-in' })
    return { user: session.user }
  },
  loader: async ({ context: { queryClient }, params: { portfolioId } }) => {
    const portfolios = await queryClient.ensureQueryData(portfoliosQuery())
    if (!portfolios.some((p) => p.id === portfolioId)) throw redirect({ to: '/' })
    await Promise.all([
      queryClient.ensureQueryData(portfolioValuesQuery(portfolioId)),
      queryClient.ensureQueryData(worstShockQuery(queryClient, portfolioId)),
    ])
  },
  component: PortfolioLayout,
  errorComponent: PortfolioLoadError,
})

/** A Portfolio that failed to price, such as on a lapsed Schwab token: Sync, or try again. */
function PortfolioLoadError({ error, reset }: ErrorComponentProps) {
  const router = useRouter()
  const sync = useSync()
  const [message, setMessage] = useState(error instanceof Error ? error.message : String(error))
  const retry = () => {
    reset()
    void router.invalidate()
  }
  return (
    <LoadError
      message={message}
      syncing={sync.pending}
      onSync={() =>
        void sync.run().then(
          (reconnect) => (reconnect ? setMessage(reconnect) : retry()),
          (failed: unknown) => setMessage(failed instanceof Error ? failed.message : String(failed)),
        )
      }
      onRetry={retry}
    />
  )
}

function currentView(pathname: string): ViewKey {
  if (pathname.endsWith('/scenario')) return 'scenario'
  if (pathname.endsWith('/compare')) return 'compare'
  return 'portfolio'
}

function PortfolioLayout() {
  const { portfolioId } = Route.useParams()
  const { user } = Route.useRouteContext()
  const navigate = Route.useNavigate()
  const queryClient = useQueryClient()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const view = currentView(pathname)
  const [reconnect, setReconnect] = useState<string | null>(null)

  const { data: portfolios } = useSuspenseQuery(portfoliosQuery())
  const { data: values } = useSuspenseQuery(portfolioValuesQuery(portfolioId))
  const { data: active } = useSuspenseQuery(worstShockQuery(queryClient, portfolioId))
  const summaries = useQueries({
    queries: portfolios.map((p) => worstShockQuery(queryClient, p.id)),
  })
  const pricing = useIsFetching() > 0
  const edits = usePortfolioEdits(portfolioId)
  const copy = useCopyToSimulated()
  const errors = useMutationState({
    filters: { status: 'error', predicate: (m) => !m.meta?.quiet },
    select: (m) => (m.state.error instanceof Error ? m.state.error.message : String(m.state.error)),
  })

  const entries = portfolioEntries(
    portfolios,
    summaries.map((s) => s.data),
    reconnect !== null,
  )

  const go = (next: Go) => {
    const target = next.portfolioId ?? portfolioId
    const to = next.view ?? view
    const params = { portfolioId: target }
    if (to === 'scenario') void navigate({ to: '/p/$portfolioId/scenario', params })
    else if (to === 'compare') {
      void navigate({ to: '/p/$portfolioId/compare', params, search: { with: next.compareWith } })
    } else void navigate({ to: '/p/$portfolioId', params })
  }

  return (
    <ReconnectContext value={{ reconnect, setReconnect }}>
      <AppShell
        key={portfolioId}
        entries={entries}
        activeId={portfolioId}
        view={view}
        email={user.email}
        pricing={pricing}
        rail={railPortfolio(values, active.worst)}
        onCash={edits.setCash}
        go={go}
        onCopy={() =>
          void copy(portfolioId, `Copy of ${values.name}`).then((id) =>
            navigate({ to: '/p/$portfolioId', params: { portfolioId: id } }),
          )
        }
        onSignOut={() => void authClient.signOut().then(() => navigate({ to: '/sign-in' }))}
      >
        {errors.length ? (
          <ErrorBanner message={errors.at(-1)!} onDismiss={() => queryClient.getMutationCache().clear()} />
        ) : null}
        <div className="min-h-0 flex-1">
          <Outlet />
        </div>
      </AppShell>
    </ReconnectContext>
  )
}
