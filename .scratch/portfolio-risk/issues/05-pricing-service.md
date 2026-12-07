# Pricing service

Status: ready-for-agent
Blocked by: [04](04-market-inputs-and-beta.md)

## What

Spec: [slice 5](../spec.md#5-pricing-service), [decision 5](../spec.md#decisions). One server function per value or control, each behind the session gate (`src/lib/AGENTS.md`), so the ADR 0005 tools can wrap them later.

- `portfolioValues`: option Positions priced at their Mark through the worker with Greeks, equities at their quote, market value, NLV, Margin Cushion, P/L against Total Cost.
- `shockList`: one `batch` per Scenario. Each Underlying's spot move is its beta (resolved through the cascade) times the SPY move, clamped at -99% and flagged. Per-share prices times quantity and multiplier, measured from current market value; equities linear. Returns the Shock list: total, by Underlying, by Position, flags, breaches against the Loss Threshold, the worst Shock.
- `compare`: one Scenario, with its owner's settings, on two Portfolios, and the difference.
- Mutations: edit a Scenario, set or clear a beta override, set Cash, set a Loss Threshold, copy to a Simulated Portfolio, add or remove a Hypothetical Trade, Sync.
- Shock lists cached per Portfolio, Scenario and market-data timestamp.

## Done when

- Vitest with the real worker on fixtures: a zero Shock is zero, a clamped move is flagged, a breach matches the threshold, Compare's difference equals the two lists subtracted, and a Hypothetical Trade changes only its Simulated Portfolio.
- A 50 Position by 66 Shock list returns in under 1 s on this Mac.
