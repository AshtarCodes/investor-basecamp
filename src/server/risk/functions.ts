// The pricing service's server functions (spec slice 5): one per value or control, each behind the
// session gate, so the page calls them now and the ADR 0005 tools wrap them later. Each is thin:
// it validates its input (`input.ts`) and calls a data or service function with the session's
// user. Values are GETs; edits are POSTs.

import { createServerFn } from '@tanstack/react-start'

import { db } from '#/db/index.ts'
import { requireSession } from '#/lib/session.ts'
import { marketDataClient } from '#/server/market/cache.ts'
import { chainContracts } from '#/server/market/chain.ts'
import * as edits from '#/server/portfolio/edits.ts'
import { copyPortfolio, listPortfolios } from '#/server/portfolio/portfolio.ts'
import * as scenarios from '#/server/portfolio/scenario.ts'
import { pricingEngine } from '#/server/pricing/engine.ts'
import { FIXTURE_NOW } from '#/server/schwab/fixture.ts'
import { syncAccounts } from '#/server/schwab/sync.ts'

import * as input from './input.ts'
import * as risk from './service.ts'

const shockListCache = risk.createShockListCache()

function deps(): risk.RiskDeps {
  return { db, schwab: marketDataClient(), engine: pricingEngine(), shockListCache }
}

/** The valuation instant: the wall clock, or the fixture market's own "now" in fixture mode. */
function now() {
  return marketDataClient().mode === 'fixture' ? FIXTURE_NOW : new Date()
}

// ---------------------------------------------------------------------------------------------
// Values

/** The user's Portfolios, oldest first: Accounts and Simulated Portfolios. */
export const portfoliosFn = createServerFn({ method: 'GET' })
  .middleware([requireSession])
  .handler(({ context }) => listPortfolios(db, context.userId))

/** A Portfolio's Scenarios, oldest first, each with its beta overrides. */
export const scenariosFn = createServerFn({ method: 'GET' })
  .middleware([requireSession])
  .validator(input.portfolioInput)
  .handler(({ data, context }) => scenarios.listScenarios(db, context.userId, data.portfolioId))

/** `PortfolioValues`: Marks, Greeks, market value, NLV, Margin Cushion and P/L. */
export const portfolioValuesFn = createServerFn({ method: 'GET' })
  .middleware([requireSession])
  .validator(input.portfolioInput)
  .handler(({ data, context }) => risk.portfolioValues(deps(), context.userId, data.portfolioId, now()))

/** `ShockList`: a Scenario on its own Portfolio. */
export const shockListFn = createServerFn({ method: 'GET' })
  .middleware([requireSession])
  .validator(input.scenarioInput)
  .handler(({ data, context }) =>
    risk.shockList(deps(), context.userId, data.portfolioId, data.scenarioId, now()),
  )

/** `Comparison`: one Scenario, with its owner's settings, on two Portfolios, and the difference. */
export const compareFn = createServerFn({ method: 'GET' })
  .middleware([requireSession])
  .validator(input.compareInput)
  .handler(({ data, context }) =>
    risk.compare(deps(), context.userId, data.portfolioId, data.otherId, data.scenarioId, now()),
  )

/** `ChainView`: an Underlying's option chain with each contract's Mark, for Add Position. */
export const chainFn = createServerFn({ method: 'GET' })
  .middleware([requireSession])
  .validator(input.symbolInput)
  .handler(({ data }) => chainContracts(marketDataClient(), data.symbol))

// ---------------------------------------------------------------------------------------------
// Edits

/** Edits a Scenario's name, SPY moves, IV Shifts, IV Shift mode or days forward. */
export const editScenarioFn = createServerFn({ method: 'POST' })
  .middleware([requireSession])
  .validator(input.editScenarioInput)
  .handler(({ data: { scenarioId, ...change }, context }) => {
    scenarios.editScenario(db, context.userId, scenarioId, change)
  })

/** Sets one Underlying's beta inside a Scenario. */
export const setBetaOverrideFn = createServerFn({ method: 'POST' })
  .middleware([requireSession])
  .validator(input.betaOverrideInput)
  .handler(({ data, context }) => {
    scenarios.setBetaOverride(db, context.userId, data.scenarioId, data.underlying, data.beta)
  })

/** Clears one Underlying's beta override, back to the regression. */
export const clearBetaOverrideFn = createServerFn({ method: 'POST' })
  .middleware([requireSession])
  .validator(input.underlyingInput)
  .handler(({ data, context }) => {
    scenarios.clearBetaOverride(db, context.userId, data.scenarioId, data.underlying)
  })

/** Sets a Simulated Portfolio's Cash. */
export const setCashFn = createServerFn({ method: 'POST' })
  .middleware([requireSession])
  .validator(input.cashInput)
  .handler(({ data, context }) => {
    edits.setCash(db, context.userId, data.portfolioId, data.cash)
  })

/** Sets the Portfolio's Loss Threshold (`underlying: null`) or one Underlying's. */
export const setLossThresholdFn = createServerFn({ method: 'POST' })
  .middleware([requireSession])
  .validator(input.lossThresholdInput)
  .handler(({ data: { portfolioId, ...threshold }, context }) => {
    edits.setLossThreshold(db, context.userId, portfolioId, threshold)
  })

/** Clears the Portfolio's Loss Threshold (`underlying: null`) or one Underlying's. */
export const clearLossThresholdFn = createServerFn({ method: 'POST' })
  .middleware([requireSession])
  .validator(input.clearLossThresholdInput)
  .handler(({ data, context }) => {
    edits.clearLossThreshold(db, context.userId, data.portfolioId, data)
  })

/** Copies a Portfolio into a new Simulated Portfolio, and returns it. */
export const copyToSimulatedFn = createServerFn({ method: 'POST' })
  .middleware([requireSession])
  .validator(input.copyInput)
  .handler(({ data, context }) => copyPortfolio(db, context.userId, data.portfolioId, { name: data.name }))

/** Adds a Hypothetical Trade by OCC symbol or ticker, at its Mark unless a Total Cost is given. */
export const addHypotheticalTradeFn = createServerFn({ method: 'POST' })
  .middleware([requireSession])
  .validator(input.tradeInput)
  .handler(({ data: { portfolioId, ...trade }, context }) =>
    risk.addTradeAtMark(deps(), context.userId, portfolioId, trade),
  )

/** Removes a Hypothetical Trade from its Simulated Portfolio. */
export const removeHypotheticalTradeFn = createServerFn({ method: 'POST' })
  .middleware([requireSession])
  .validator(input.removeTradeInput)
  .handler(({ data, context }) => {
    edits.removeHypotheticalTrade(db, context.userId, data.portfolioId, data.positionId)
  })

/** Syncs every Schwab Account: `SyncOutcome`, `reconnect` when the token has lapsed. */
export const syncFn = createServerFn({ method: 'POST' })
  .middleware([requireSession])
  .handler(({ context }) => syncAccounts(db, context.userId, marketDataClient()))
