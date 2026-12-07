// The page's edits: each calls one server function (spec slice 5) and invalidates what it
// changed, per `risk-queries.ts`. A failure stays in the mutation cache, where the shell shows it.

import { useMutation, useQueryClient } from '@tanstack/react-query'

import type { IvShiftMode } from '#/lib/format.ts'

import {
  addHypotheticalTradeFn,
  clearBetaOverrideFn,
  clearLossThresholdFn,
  copyToSimulatedFn,
  editScenarioFn,
  removeHypotheticalTradeFn,
  setBetaOverrideFn,
  setCashFn,
  setLossThresholdFn,
  syncFn,
} from '#/server/risk/functions.ts'

import { afterCopy, afterPortfolioEdit, afterScenarioEdit, afterSync, scenariosQuery } from './risk-queries.ts'

type ScenarioChange = Partial<{
  spyMoves: number[]
  ivShifts: number[]
  ivShiftMode: IvShiftMode
  daysForward: number
}>

/** Edits to one Scenario: its grid and its beta overrides. */
export function useScenarioEdits(portfolioId: string, scenarioId: string) {
  const queryClient = useQueryClient()
  const after = () => afterScenarioEdit(queryClient, portfolioId, scenarioId)
  const edit = useMutation({
    mutationFn: (change: ScenarioChange) => editScenarioFn({ data: { scenarioId, ...change } }),
    // The builder already shows the edit; keep the cached Scenario on it until the refetch.
    onMutate: async (change) => {
      const { queryKey } = scenariosQuery(portfolioId)
      await queryClient.cancelQueries({ queryKey })
      queryClient.setQueryData(queryKey, (scenarios) =>
        scenarios?.map((s) => (s.id === scenarioId ? { ...s, ...change } : s)),
      )
    },
    onSettled: after,
  })
  const beta = useMutation({
    mutationFn: ({ underlying, beta: value }: { underlying: string; beta: number | null }) =>
      value === null
        ? clearBetaOverrideFn({ data: { scenarioId, underlying } })
        : setBetaOverrideFn({ data: { scenarioId, underlying, beta: value } }),
    onSettled: after,
  })
  return {
    edit: (change: ScenarioChange) => edit.mutate(change),
    beta: (underlying: string, value: number | null) => beta.mutate({ underlying, beta: value }),
  }
}

/** Edits to one Portfolio: Cash, Loss Thresholds and Hypothetical Trades. */
export function usePortfolioEdits(portfolioId: string) {
  const queryClient = useQueryClient()
  const after = () => afterPortfolioEdit(queryClient, portfolioId)
  const cash = useMutation({
    mutationFn: (value: number) => setCashFn({ data: { portfolioId, cash: value } }),
    onSettled: after,
  })
  const threshold = useMutation({
    mutationFn: (change: { underlying: string | null; unit: 'dollars' | 'percent'; value: number | null }) =>
      change.value === null
        ? clearLossThresholdFn({ data: { portfolioId, underlying: change.underlying } })
        : setLossThresholdFn({
            data: { portfolioId, underlying: change.underlying, unit: change.unit, value: change.value },
          }),
    onSettled: after,
  })
  const add = useMutation({
    mutationFn: (trade: { instrument: string; quantity: number }) =>
      addHypotheticalTradeFn({ data: { portfolioId, ...trade } }),
    onSuccess: after,
    // The dialog shows why it failed; the shell need not.
    meta: { quiet: true },
  })
  const remove = useMutation({
    mutationFn: (positionId: string) => removeHypotheticalTradeFn({ data: { portfolioId, positionId } }),
    onSettled: after,
  })
  return {
    setCash: (value: number) => cash.mutate(value),
    setPortfolioThreshold: (percent: number | null) =>
      threshold.mutate({ underlying: null, unit: 'percent', value: percent }),
    setUnderlyingThreshold: (underlying: string, dollars: number | null) =>
      threshold.mutate({ underlying, unit: 'dollars', value: dollars }),
    addTrade: (trade: { instrument: string; quantity: number }) => add.mutateAsync(trade),
    removeTrade: (positionId: string) => remove.mutate(positionId),
  }
}

/** Copies a Portfolio into a new Simulated Portfolio; resolves with the copy's id. */
export function useCopyToSimulated() {
  const queryClient = useQueryClient()
  const copy = useMutation({
    mutationFn: (input: { portfolioId: string; name: string }) => copyToSimulatedFn({ data: input }),
    onSuccess: () => afterCopy(queryClient),
  })
  return async (portfolioId: string, name: string) => (await copy.mutateAsync({ portfolioId, name })).id
}

/** Syncs every Account; resolves with the Reconnect message when the Schwab token has lapsed. */
export function useSync() {
  const queryClient = useQueryClient()
  const sync = useMutation({
    mutationFn: () => syncFn(),
    onSuccess: (outcome) => (outcome.status === 'synced' ? afterSync(queryClient) : undefined),
  })
  return {
    pending: sync.isPending,
    run: async () => {
      const outcome = await sync.mutateAsync()
      return outcome.status === 'reconnect' ? outcome.message : null
    },
  }
}
