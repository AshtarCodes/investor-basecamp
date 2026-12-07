import { createFileRoute, redirect } from '@tanstack/react-router'

import { NoPortfolios } from '#/components/shell/no-portfolios.tsx'
import { authClient } from '#/lib/auth-client.ts'
import { portfoliosQuery } from '#/lib/risk-queries.ts'
import { getSession } from '#/lib/session.ts'
import { syncFn } from '#/server/risk/functions.ts'

// `/` lands on your first Portfolio. With none yet, it runs the first Sync, so signing in lands on
// an Account; when Schwab needs reconnecting it says so instead.
export const Route = createFileRoute('/')({
  beforeLoad: async () => {
    const session = await getSession()
    if (!session) throw redirect({ to: '/sign-in' })
    return { user: session.user }
  },
  loader: async ({ context: { queryClient } }) => {
    let portfolios = await queryClient.fetchQuery(portfoliosQuery())
    let reconnect: string | null = null
    if (!portfolios.length) {
      const outcome = await syncFn()
      if (outcome.status === 'reconnect') reconnect = outcome.message
      portfolios = await queryClient.fetchQuery({ ...portfoliosQuery(), staleTime: 0 })
    }
    const [first] = portfolios
    if (first) throw redirect({ to: '/p/$portfolioId', params: { portfolioId: first.id } })
    return { reconnect }
  },
  component: HomeRoute,
})

function HomeRoute() {
  const { user } = Route.useRouteContext()
  const { reconnect } = Route.useLoaderData()
  const navigate = Route.useNavigate()
  return (
    <NoPortfolios
      email={user.email}
      reconnect={reconnect}
      onSync={() => navigate({ to: '/', reloadDocument: true })}
      onSignOut={() => void authClient.signOut().then(() => navigate({ to: '/sign-in' }))}
    />
  )
}
