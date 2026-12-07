# Market inputs and beta

Status: ready-for-agent
Blocked by: [01](01-engine-host-in-the-server.md), [03](03-schwab-client-and-sync.md)

## What

Spec: [decisions 1 and 6](../spec.md#decisions).

- The app's own TypeScript copy of the Schwab-payload mapping (not imported from `tools/schwab`): a quote and chain become the worker's Mark, spot, contract and exercise style; fundamentals become the `dividends` request's arguments; SPX and XSP get a `forward` request from the chain's call and put Marks; the rate comes from the `rate` request. Every value carries its `from` provenance. `tools/schwab/src/schwab_cli/schwab_inputs.py` is the reference to read, including its stale-quote check and errors.
- Beta: the 1-year daily regression against SPY from price history, stored per Underlying once per trading day, SPX and XSP fixed at 1.0, and the fallbacks in [How should Shocks behave?](../../portfolio-risk-wayfinding/issues/07-how-should-shocks-behave.md) flagged.
- Market data cached for one minute.

## Done when

- Vitest on the fixtures: the mapped inputs for an equity option, an index option with a parity forward, and a dividend payer; a stale quote refused; a beta computed against a hand-checked regression and its fallbacks.
