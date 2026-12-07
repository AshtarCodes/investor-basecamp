# App

TanStack Start, file routes, React. The Query client is the one mounted by `src/integrations/tanstack-query/`.

## Routes

Route files live in `src/routes`. A route file is thin: `createFileRoute`, search validation, the loader, and a render that hands props to a component from `src/components`. The router plugin rewrites `routeTree.gen.ts` and the path passed to `createFileRoute` when files move.

A loader loads what the route needs before paint. A server function is the server-only boundary (database, session, other secrets). Query owns the client cache: mutations, refetch, and the dehydrated state from `@tanstack/react-router-ssr-query`. One fetcher serves both the loader and the query for a resource.

## Pricing engine

Server code prices through `pricingEngine()` in `src/server/pricing/engine.ts`: one `pricing-worker` per server process (ADR 0007), started on the first request and stopped on SIGTERM. `request(type, body)` takes a request without its `id` and `type` and resolves with that type's result, or rejects with a `PricingError` carrying the worker's error code. The host retries an `internal` error or a dead worker once; do not retry around it. The protocol types in `protocol.gen.ts` are generated from the engine's schemas: after `pnpm --filter pricing-engine schema`, run `pnpm pricing:types`.

## Market inputs

Schwab payloads become worker requests in `src/server/market/`, the app's own copy of the mapping (spec decision 1): `marketInputs` gives each option Position a ready `PriceRequest` at its Mark, or a refusal for that Position alone (a quote more than 30 minutes older than the fetch's newest quote is refused; that newest quoteTime is `asOf`, the market data's timestamp, while valuation stays at the caller's `now`). `betasForScenario` refreshes stored betas once per New York date. Read Schwab through `marketDataClient()`, which caches market data for a minute.

## Pricing service

`src/server/risk/functions.ts` holds the server functions for every value and edit (spec slice 5), one each, so the ADR 0005 tools can wrap them: each validates its input in `input.ts` and calls a data function in `src/server/portfolio/`, a service function in `service.ts`, or Sync (`syncAccounts`) with the session's user. Keep them thin; the work and its tests live in `service.ts` (the worker and Schwab calls) and `shock-list.ts` (the pure Shock P/L arithmetic). Fixture mode values everything at `FIXTURE_NOW`, the fixture market's own time. `chainFn` reads an Underlying's option chain (`src/server/market/chain.ts`) for Add Position.

## Portfolio routes

`/` redirects to the first Portfolio, running the first Sync when there is none. `/p/$portfolioId` is the Inspector, `/p/$portfolioId/scenario` the Scenario view, and `/p/$portfolioId/compare?with=` Compare; the layout route holds the shell. Query keys and the fetchers both loaders and components use live in `src/lib/risk-queries.ts`, with one invalidation helper per kind of edit. Mutations live in `src/lib/risk-actions.ts` and call those helpers; add a mutation there, not in a route or component. Formatters live in `src/lib/format.ts`. Compare's two sides and their order come from `compareSides` in `src/lib/compare-sides.ts` (a source before its copy, else `?with=` second), and the shell's dropdown entries and rail from `src/lib/shell-model.ts`.

## Session gate

A page or server function that requires a session follows `src/lib/AGENTS.md`.

## Docs

- TanStack: https://tanstack.com/llms.txt
- TanStack Start: https://tanstack.com/start/latest/llms.txt
- TanStack Query: https://tanstack.com/query/latest/llms.txt
