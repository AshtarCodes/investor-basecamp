// Search params of the Scenario and Compare views. A file starting with `-` is not a route.

/** `?scenario=`: which of the Portfolio's Scenarios; its first when absent. */
export function scenarioSearch(search: Record<string, unknown>): { scenario?: string } {
  return typeof search.scenario === 'string' ? { scenario: search.scenario } : {}
}

/** `?with=`: Compare's second Portfolio; a default is picked when absent. */
export function compareSearch(search: Record<string, unknown>): { scenario?: string; with?: string } {
  return { ...scenarioSearch(search), ...(typeof search.with === 'string' ? { with: search.with } : {}) }
}
