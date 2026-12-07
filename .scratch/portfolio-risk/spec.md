# v1 spec: the Portfolio flow becomes the app, priced by the engine

Agreed 2026-12-07. Each slice is an implementation issue in [`issues/`](issues/). The decision that set this slicing is [How should v1 be sliced?](../portfolio-risk-wayfinding/issues/22-how-should-v1-be-sliced.md) on the wayfinding map.

## End state

Signing in lands on your first Portfolio. The top bar, holdings rail, Portfolio (Inspector), Scenario (Grid + curves) and Compare (difference grid) views are the ones settled in [What should the Portfolio view look like?](../portfolio-risk-wayfinding/issues/08-portfolio-view-prototype.md) and [What should the Scenario and Compare views look like?](../portfolio-risk-wayfinding/issues/09-scenario-and-compare-views-prototype.md). Every number on them comes from stored Positions, Schwab market data, and the pricing engine's worker. No `/prototype` route, fixture book, or toy Black-Scholes remains.

## Where things stand

- **App:** Better Auth sign-in and a home page that only shows who is signed in. No Portfolio tables, no server functions beyond the session, no Schwab client in TypeScript.
- **Engine:** `pricing-worker` is built and measured: JSON lines, `price` (with Greeks on request) and `batch` (Mark-implied IV, IV Shift, days forward, per-share prices), and a pool of 4. No TypeScript code spawns it yet. Its JSON Schemas in `packages/pricing-engine/schema/` are the contract.
- **Schwab:** the Python CLI owns login and the Keychain token. `schwab_inputs.py` already maps quotes, chains and fundamentals into engine inputs (Mark, spot, parity forward, dividends, Treasury rate) and is live-verified. Raw captures of your accounts, positions, quotes, chains and price history exist under `.local/schwab/captures/` (43 files, 2026-10-23 and later), but [Pull real Schwab payloads](../portfolio-risk-wayfinding/issues/05-pull-real-schwab-payloads.md) never recorded the facts the sync mapping needs.
- **Prototype:** on `main` under `src/routes/prototype/` and `src/components/prototype/`, running on fixtures and a toy engine.

## Decisions

1. **The app has its own copy of the Schwab mapping, in TypeScript.** It does not import from `tools/schwab`, so the CLI can ship on its own later. The TypeScript server maps Schwab payloads into the worker's request fields itself, as ADR 0007 already expects of every caller. The engine's own input builders (the Treasury.gov rate, the dividend projection, the parity forward) are not copied: the worker gains a request for each, so they stay single-sourced in the engine. Recorded in [ADR 0007](../../docs/adr/0007-pricing-engine-is-a-python-worker.md).
2. **The app reads the CLI's Keychain token and never refreshes it itself.** It reads the item with `security find-generic-password` on the server. A refresh or login goes through `pnpm schwab`, so only one process writes the token (ADR 0006).
3. **Fixtures.** Your captures stay under `.local/`, out of git. A small fixture set derived from them, with quantities and prices changed, is committed for tests and the e2e flow.
4. **First cut.** Accounts synced from Schwab, plus Simulated Portfolios copied from them with Hypothetical Trades added by OCC symbol or from the chain. Fixture mode and live mode follow ADR 0006: `pnpm dev` uses fixtures unless `SCHWAB_MODE=live`, tests always use fixtures, and `pnpm start` is always live. Screenshot import is out of scope.
5. **When pricing runs.** A Portfolio's base values (Marks, market value, Greeks) are priced on load and on Sync. A Scenario's Shock list is priced on load and after each edit, debounced, with the last result cached per Portfolio, Scenario and market-data timestamp. Market data is cached for one minute. The full request budget waits on the map's "Market data budget" fog patch.
6. **Beta is computed in TypeScript** from daily price history: the 1-year regression against SPY, recomputed once per trading day and stored per Underlying.
7. **WebMCP and the MCP endpoint (ADR 0005) come after this spec,** as does serving the Tailscale address. Every Scenario and Compare control is one server function now, so the tools wrap them later without a rewrite.

## Slices

Issues: [01 Engine host in the server](issues/01-engine-host-in-the-server.md) (slice 2), [02 Domain schema](issues/02-domain-schema.md) (slice 3), [03 Schwab client, fixtures, and Sync](issues/03-schwab-client-and-sync.md) and [04 Market inputs and beta](issues/04-market-inputs-and-beta.md) (slice 4), [05 Pricing service](issues/05-pricing-service.md), [06 Promote the UI and remove the prototype](issues/06-promote-the-ui.md), [07 End-to-end flow](issues/07-end-to-end-flow.md). 01 and 02 can start now; 03 waits on slice 1.

In build order. Each one ships on its own and leaves the app working.

### 1. Record the sync facts from the captures

Not an implementation issue: this is the map's [Pull real Schwab payloads](../portfolio-risk-wayfinding/issues/05-pull-real-schwab-payloads.md) ticket, answered from the captures.


Answer it from the existing captures: short-option sign and `averagePrice` units, balance fields per account type and which is Net Liquidation Value, the option symbol format and index roots, unsupported asset types, and dividend field units. Then close the map's "Sync mapping" fog. Everything from slice 4 onward depends on it.

### 2. Engine host in the server

- `src/server/pricing/`: spawns `uv run --project packages/pricing-engine pricing-worker` once, waits for the ready line, sends one request at a time, matches responses by `id`, restarts a dead worker and retries a request once, and stops it on SIGTERM (exit -15 counts as clean).
- TypeScript types generated from `schema/*.json`, with a test that fails when they are stale, like the engine's own schema test.
- The worker gains `rate`, `dividends` and `forward` requests over the engine's existing `TreasuryCurves`, `project_dividends` and `parity_forward` (decision 1).
- Tests: Vitest against a fake worker for the protocol, plus one tagged test that spawns the real worker.

### 3. Domain schema

Drizzle tables beside `auth.ts`, all owned by a Better Auth user:

- `portfolio`: kind (`account` or `simulated`), name, `source_portfolio_id` for a copy, Schwab account hash for an Account, Cash, last synced time.
- `position`: Portfolio, instrument (OCC symbol or ticker), asset type, quantity, multiplier, Total Cost, `hypothetical`.
- `snapshot`: one per Sync, holding the balances (Net Liquidation Value, Cash, Margin Cushion inputs) and the time.
- `loss_threshold`: a Portfolio or an Underlying, unit (dollars or percent of NLV), value.
- `scenario`: Portfolio, name, SPY moves, IV Shifts, IV Shift mode, days forward. `scenario_beta_override`: Scenario, Underlying, beta.
- `setting`: scope (global, Portfolio or Underlying), key, value, for beta lookback, IV Shift mode and the P/L baseline.
- `underlying_beta`: symbol, beta, lookback, computed date.

The "Market shock" starter Scenario is created on first Sync and copied with a Portfolio.

### 4. Schwab client and Sync

Split into two issues: the client, fixtures and Sync, then market inputs (the TypeScript copy of the payload mapping, and beta).

- `src/server/schwab/`: the `SchwabClient` interface with `live` and `fixture` implementations (ADR 0006). Read-only GETs: account numbers, accounts with positions, quotes, chains, price history. No order endpoints (ADR 0004).
- Sync: Schwab positions and balances become a Snapshot and Positions, using the facts from slice 1. Unpriceable asset types are kept and listed as unpriced.
- Beta: daily price history to a regression per Underlying, stored, with the 1.0 fallback flagged.
- The amber "token expired" state comes from a real 401. "Reconnect" tells you to run `pnpm schwab login`, and there is one Reconnect for all Accounts, not one per Account.

### 5. Pricing service

Server functions, one per value:

- `portfolioValues(portfolioId)`: each option Position priced at its Mark through the worker with Greeks, equities at their quote, then market value, NLV, Margin Cushion, and P/L against Total Cost.
- `shockList(portfolioId, scenarioId)`: one worker `batch` with every option Position as a contract and the Scenario's Shocks. Each Underlying's `spot_move` is its beta (override, then the setting cascade) times the SPY move, clamped at −99% and flagged. Per-share prices are multiplied by quantity and multiplier and measured from current market value. Equities are linear. The result is the Shock list: total, by Underlying, by Position, flags, and breaches against the Loss Threshold. This is also the shape the ADR 0005 tools will return.
- `compare(portfolioId, otherId, scenarioId)`: the same Scenario, with the owner's settings, on both, plus the difference.
- Mutations: edit a Scenario, set a beta override, set Cash, set a Loss Threshold, copy to a Simulated Portfolio, add or remove a Hypothetical Trade, Sync.

### 6. Promote the UI

- Components move from `src/components/prototype/` to `src/components/shell/`, `portfolio/` and `scenario/`, and take server data as props instead of fixtures.
- Routes are paths: `/` redirects to your first Portfolio, then `/p/$portfolioId`, `/p/$portfolioId/scenario`, and `/p/$portfolioId/compare` with `?with=` for the second Portfolio. Each sits behind the session gate in `src/lib/AGENTS.md`. Loaders call the slice 5 functions, and Query owns refetch after mutations.
- Kept as settled: the Portfolio dropdown, view tabs, holdings rail, contextual links, the `⌘J`, `⌘/` and `⌘.` shortcuts, Grid + curves, beta in the builder, and Compare as the difference grid with overlaid curves on its curves tab.
- The Inspector's Add Position by OCC symbol and from the chain use real chains through the Schwab client.

### 7. End-to-end flow

A Playwright test on fixture mode: sign in, see the Account, open Scenario, edit an IV Shift, start a risk-reduction pass, add a put, and see the breach clear in Compare.

## What gets removed

Removed in slice 6, after the real components replace them:

| Path | Why |
| --- | --- |
| `src/routes/prototype/portfolio.tsx`, `scenario.tsx`, `shell.tsx` | Replaced by the `/p/$portfolioId` routes. `routeTree.gen.ts` regenerates. |
| `src/components/prototype/switcher.tsx` | The floating variant bar. |
| `src/components/prototype/portfolio/variant-a-blotter.tsx`, `variant-b-cards.tsx` | The views that lost to the Inspector. |
| `src/components/prototype/portfolio/fixture.ts` | The fixture Account and Simulated Portfolio, `CHAIN`, and the toy `addFromOcc` and `addFromChain`. Its types and formatters (`usd`, `signedUsd`, `pnlClass`, `netLiquidationValue`, `thresholdDollars`, `isBreach`) move to the real modules first. |
| `src/components/prototype/scenario/model.ts` | The toy Black-Scholes (`cdf`, `optionPrice`, `legValue`, `compute`), `accountBook`, `simulatedBook`, and the `UNDERLYINGS` spots and betas. The formatters and `parseList` move. |
| `src/components/prototype/scenario/variant-c-ranked.tsx` | Ranked Shocks lost. |
| In `variant-a-grid.tsx` and `variant-main.tsx` | `DeltaTable`, the `BetaAt` and `CompareStyle` switches, and the contributions-side `BetaInput` branch. |
| `src/components/prototype/shell/scenario-bridge.ts` | Fed the toy engine's numbers into the Inspector. The pricing service replaces it. |
| In `shell/model.ts` and `routes/prototype/shell.tsx` | `initialEntries`, the yellow PROTOTYPE strip, "Reset fixture", and in-memory Portfolio state. |
| In the Inspector | The Account and Simulated kind toggle, and the "expire token" button. |
| `package.json` scripts `prototype:portfolio` and `prototype:scenario` | No prototype routes left to open. |
| `src/components/home.tsx` and its route body | `/` becomes a redirect. Sign-out moves to the top bar. |

Kept: the prototype branches. `prototype/portfolio-shell` holds the shells that lost, and the tickets link to it as the record. `prototype/portfolio-flow` and `prototype/scenario-views` are fully merged into `main` and can be deleted.

## Not in this plan

- Screenshot import: dropped, not deferred. See the map's Out of scope.
- Serving the Tailscale address ([How does the laptop serve the basecamp address?](../portfolio-risk-wayfinding/issues/11-how-the-laptop-serves-the-basecamp-address.md)). The app runs with `pnpm dev` until then.
- IV Shift calibration ([Can historical data calibrate Shocks?](../portfolio-risk-wayfinding/issues/12-can-historical-data-calibrate-shocks.md)). The 07 defaults stand.
- Greeks under a Shock ([Engine Greeks at a scenario point](../portfolio-risk-wayfinding/issues/20-engine-greeks-at-a-scenario-point.md)). The Inspector shows Greeks at the Mark.
- The WebMCP tools and MCP endpoint (decision 7), next after this spec, and the v2 guided loop.
