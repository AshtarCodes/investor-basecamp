// Which two Portfolios Compare shows, and in which order. Ticket 09 stacks the first Portfolio,
// the second, and the difference (second minus first). When one is copied from the other, the
// source is first and the copy second, from either page, so a hedge that helps the copy is green
// whichever Portfolio Compare was opened from. Otherwise `?with=` is the second (spec slice 6).

interface Row {
  id: string
  sourcePortfolioId: string | null
}

export interface CompareSides<P extends Row> {
  first: P
  second: P
  /** The side the page's Portfolio is on: its Scenario, settings and edits. */
  active: 'first' | 'second'
}

/**
 * The second Portfolio Compare opens with: a Simulated Portfolio's source, else the last
 * Simulated Portfolio copied from this one, else any other, else itself.
 */
function defaultWith<P extends Row>(portfolios: readonly P[], active: P) {
  return (
    portfolios.find((p) => p.id === active.sourcePortfolioId) ??
    portfolios.findLast((p) => p.sourcePortfolioId === active.id) ??
    portfolios.find((p) => p.id !== active.id) ??
    active
  )
}

export function compareSides<P extends Row>(
  portfolios: readonly P[],
  activeId: string,
  withId: string | undefined,
): CompareSides<P> | null {
  const active = portfolios.find((p) => p.id === activeId)
  if (!active) return null
  const other = portfolios.find((p) => p.id === withId && p.id !== activeId) ?? defaultWith(portfolios, active)
  return active.sourcePortfolioId === other.id && other.id !== active.id
    ? { first: other, second: active, active: 'second' }
    : { first: active, second: other, active: 'first' }
}

/** The asked-for Scenario, else the Portfolio's first. */
export function pickScenario<S extends { id: string }>(scenarios: readonly S[], scenarioId: string | undefined) {
  return scenarios.find((s) => s.id === scenarioId) ?? scenarios[0]
}
