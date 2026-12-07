# How should v1 be sliced?

Type: grilling
Status: resolved
Blocked by: 08, 09

## Question

Graduated from the "Slicing v1" fog once the Portfolio, Scenario and Compare views settled: what is the build order and issue boundaries that turn the Portfolio flow prototype into the app, priced by the engine, and what does it remove?

## Answer

Settled 2026-12-07 in conversation, from a plan drafted 2026-12-04. The spec is [`.scratch/portfolio-risk/spec.md`](../../portfolio-risk/spec.md) and its issues are in [`.scratch/portfolio-risk/issues/`](../../portfolio-risk/issues/).

- Order: record the sync facts ([05](05-pull-real-schwab-payloads.md)), then the engine host in the server and the domain schema (independent), the Schwab client and Sync, market inputs and beta, the pricing service, promoting the UI with the prototype removed, and one end-to-end flow.
- The app keeps its own TypeScript copy of the Schwab-payload mapping and shares no code with `tools/schwab`, so the CLI can ship alone. The engine's input builders (rate, dividends, parity forward) become worker requests instead of being copied ([ADR 0007](../../../docs/adr/0007-pricing-engine-is-a-python-worker.md)).
- The app reads the CLI's Keychain token and never refreshes it. Fixtures derived from your captures, with quantities and prices changed, are committed; the captures stay in `.local/`.
- First cut: synced Accounts and Simulated Portfolios with Hypothetical Trades. Fixture and live modes as ADR 0006 sets them.
- After this spec: serving the Tailscale address ([11](11-how-the-laptop-serves-the-basecamp-address.md)), then the WebMCP tools and MCP endpoint (ADR 0005).
- Screenshot import was ruled out of scope (see the map).
