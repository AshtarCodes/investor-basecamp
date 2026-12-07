# Engine host in the server

Status: ready-for-agent
Blocked by: none

## What

Spec: [slice 2](../spec.md#2-engine-host-in-the-server), [decision 1](../spec.md#decisions).

- `src/server/pricing/`: spawn `uv run --project packages/pricing-engine pricing-worker` once per server process, wait for the ready line, send one request at a time, match responses by `id`, restart a dead worker and retry a request once (never twice), and stop it on SIGTERM, treating exit -15 as clean. The protocol and failure rules are in `packages/pricing-engine/AGENTS.md` under "The worker".
- TypeScript types generated from `packages/pricing-engine/schema/*.json`, committed, with a Vitest test that fails when they are stale.
- Worker requests `rate`, `dividends` and `forward`, wrapping the engine's existing `TreasuryCurves.rate`, `project_dividends` and `parity_forward`, with their schemas regenerated (`pnpm --filter pricing-engine schema`) and pytest coverage. No Schwab payload parsing in the engine.

## Done when

- Vitest covers the protocol against a fake worker: ready, id matching, an `internal` error retried once, a dead worker restarted, shutdown.
- One tagged Vitest test spawns the real worker and prices a `price` and a `batch` request.
- Engine tests pass for the three new requests, and Knip, Oxlint, tsc, ty and pytest are clean.
