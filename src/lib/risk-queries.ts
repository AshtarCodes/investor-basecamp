// The Query side of the pricing service: one `queryOptions` per value, shared by the route
// loaders (`ensureQueryData`) and the components (`useSuspenseQuery`), and the invalidation each
// edit needs. Keys nest under the Portfolio, so one prefix reaches everything priced from it.

import { type QueryClient, queryOptions } from '@tanstack/react-query'

import {
  compareFn,
  portfolioValuesFn,
  portfoliosFn,
  scenariosFn,
  shockListFn,
} from '#/server/risk/functions.ts'
import type { ShockList } from '#/server/risk/service.ts'

export type PortfolioRow = Awaited<ReturnType<typeof portfoliosFn>>[number]


/**
 * How long a priced value is fresh without an edit: the server's market-data cache. An edit
 * invalidates what it changed at once, so this only spares the refetch after hydration and
 * between views.
 */
const FRESH = 60_000

const keys = {
  portfolios: ['portfolios'] as const,
  portfolio: (p: string) => ['portfolio', p] as const,
  values: (p: string) => ['portfolio', p, 'values'] as const,
  scenarios: (p: string) => ['portfolio', p, 'scenarios'] as const,
  shocks: (p: string) => ['portfolio', p, 'shocks'] as const,
  compare: ['compare'] as const,
}

export const portfoliosQuery = () =>
  queryOptions({ queryKey: keys.portfolios, queryFn: () => portfoliosFn(), staleTime: FRESH })

export const portfolioValuesQuery = (portfolioId: string) =>
  queryOptions({ queryKey: keys.values(portfolioId), queryFn: () => portfolioValuesFn({ data: { portfolioId } }), staleTime: FRESH })

export const scenariosQuery = (portfolioId: string) =>
  queryOptions({ queryKey: keys.scenarios(portfolioId), queryFn: () => scenariosFn({ data: { portfolioId } }), staleTime: FRESH })

export const shockListQuery = (portfolioId: string, scenarioId: string) =>
  queryOptions({
    queryKey: [...keys.shocks(portfolioId), scenarioId],
    queryFn: () => shockListFn({ data: { portfolioId, scenarioId } }),
    staleTime: FRESH,
  })

export const compareQuery = (portfolioId: string, otherId: string, scenarioId: string) =>
  queryOptions({
    queryKey: [...keys.compare, portfolioId, otherId, scenarioId],
    queryFn: () => compareFn({ data: { portfolioId, otherId, scenarioId } }),
    staleTime: FRESH,
  })

/**
 * The second Portfolio Compare opens with: a Simulated Portfolio's source, else a Simulated
 * Portfolio copied from this one, else any other.
 */
export function defaultCompareId(portfolios: readonly PortfolioRow[], active: PortfolioRow) {
  const source = portfolios.find((p) => p.id === active.sourcePortfolioId)
  return (
    source?.id ??
    portfolios.findLast((p) => p.sourcePortfolioId === active.id)?.id ??
    portfolios.find((p) => p.id !== active.id)?.id ??
    active.id
  )
}

/** The Shock with the largest loss across Scenarios, with the Shock list it is from. */
export interface WorstShock {
  list: ShockList
  shock: NonNullable<ShockList['worst']>
}

function worstOf(lists: readonly ShockList[]): WorstShock | null {
  let found: WorstShock | null = null
  for (const list of lists) {
    if (list.worst && (found === null || list.worst.total < found.shock.total)) found = { list, shock: list.worst }
  }
  return found
}

/**
 * A Portfolio's worst Shock over all its Scenarios, for the Inspector, the rail and the
 * Portfolio dropdown. Built from the Scenario and Shock list queries, so it shares their cache.
 */
export const worstShockQuery = (queryClient: QueryClient, portfolioId: string) =>
  queryOptions({
    queryKey: [...keys.shocks(portfolioId), 'worst'],
    queryFn: async () => {
      const scenarios = await queryClient.fetchQuery(scenariosQuery(portfolioId))
      const lists = await Promise.all(
        scenarios.map((s) => queryClient.fetchQuery(shockListQuery(portfolioId, s.id))),
      )
      return { nlv: lists[0]?.nlv ?? null, worst: worstOf(lists) }
    },
    staleTime: FRESH,
  })

function touchesCompare(queryKey: readonly unknown[], match: (ids: unknown[]) => boolean) {
  return queryKey[0] === keys.compare[0] && match(queryKey.slice(1))
}

/** After a Scenario edit or a beta override: its Scenarios, Shock lists, and every Compare running it. */
export function afterScenarioEdit(queryClient: QueryClient, portfolioId: string, scenarioId: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: keys.scenarios(portfolioId) }),
    queryClient.invalidateQueries({ queryKey: keys.shocks(portfolioId) }),
    queryClient.invalidateQueries({ predicate: (q) => touchesCompare(q.queryKey, (ids) => ids[2] === scenarioId) }),
  ])
}

/**
 * After Cash, a Loss Threshold or a Hypothetical Trade: the Portfolio's values and Shock lists,
 * every Compare it is in, and the Portfolio list (Cash is on it).
 */
export function afterPortfolioEdit(queryClient: QueryClient, portfolioId: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: keys.portfolios }),
    queryClient.invalidateQueries({ queryKey: keys.portfolio(portfolioId) }),
    queryClient.invalidateQueries({
      predicate: (q) => touchesCompare(q.queryKey, (ids) => ids[0] === portfolioId || ids[1] === portfolioId),
    }),
  ])
}

/** After a copy: the Portfolio list. */
export function afterCopy(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: keys.portfolios })
}

/** After Sync: everything, since any Account's Positions may have changed. */
export function afterSync(queryClient: QueryClient) {
  return queryClient.invalidateQueries()
}
