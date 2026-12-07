import { useIsFetching, useMutationState, useQueries, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Outlet, redirect, useRouterState } from '@tanstack/react-router'
import { useState } from 'react'

import { AppShell, type Go, type ViewKey } from '#/components/shell/app-shell.tsx'
import type { PortfolioEntry } from '#/components/shell/portfolio-dropdown.tsx'
import { Button } from '#/components/ui/button.tsx'
import { authClient } from '#/lib/auth-client.ts'
import { useCopyToSimulated, usePortfolioEdits } from '#/lib/risk-actions.ts'
import { portfolioValuesQuery, portfoliosQuery, worstShockQuery } from '#/lib/risk-queries.ts'
import { getSession } from '#/lib/session.ts'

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
})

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

  const names = new Map(portfolios.map((p) => [p.id, p.name]))
  const entries: PortfolioEntry[] = portfolios.map((p, i) => {
    const summary = summaries[i]?.data
    return {
      id: p.id,
      kind: p.kind,
      name: p.name,
      sourceName: p.sourcePortfolioId ? (names.get(p.sourcePortfolioId) ?? null) : null,
      lastSyncedAt: p.lastSyncedAt ? new Date(p.lastSyncedAt).toISOString() : null,
      nlv: summary?.nlv ?? null,
      worst: summary?.worst?.shock.total ?? null,
      breach: summary?.worst?.shock.breaches.portfolio ?? false,
      tokenExpired: p.kind === 'account' && reconnect !== null,
    }
  })

  const go = (next: Go) => {
    const target = next.portfolioId ?? portfolioId
    const to = next.view ?? view
    const params = { portfolioId: target }
    if (to === 'scenario') void navigate({ to: '/p/$portfolioId/scenario', params })
    else if (to === 'compare') {
      void navigate({ to: '/p/$portfolioId/compare', params, search: { with: next.compareWith } })
    } else void navigate({ to: '/p/$portfolioId', params })
  }

  const shock = active.worst?.shock
  return (
    <ReconnectContext value={{ reconnect, setReconnect }}>
      <AppShell
        key={portfolioId}
        entries={entries}
        activeId={portfolioId}
        view={view}
        email={user.email}
        pricing={pricing}
        rail={{
          kind: values.kind,
          name: values.name,
          nlv: values.nlv,
          cash: values.cash,
          marginCushion: values.marginCushion,
          marginCallLevel: values.marginCallLevel,
          underlyings: values.underlyings.map((u) => ({
            symbol: u.symbol,
            pnl: u.pnl,
            shockPnl: shock ? (shock.byUnderlying[u.symbol] ?? 0) : null,
            breach: shock?.breaches.underlyings.includes(u.symbol) ?? false,
            hasThreshold: values.lossThresholds.some((t) => t.underlying === u.symbol),
          })),
          unpriced: values.unpriced,
        }}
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
          <div role="alert" className="flex items-center gap-3 border-b bg-red-50 px-4 py-2 text-sm text-red-800">
            {errors.at(-1)}
            <Button size="xs" variant="ghost" onClick={() => queryClient.getMutationCache().clear()}>
              Dismiss
            </Button>
          </div>
        ) : null}
        <div className="min-h-0 flex-1">
          <Outlet />
        </div>
      </AppShell>
    </ReconnectContext>
  )
}
