# Schwab client, fixtures, and Sync

Status: ready-for-agent
Blocked by: [Pull real Schwab payloads](../../portfolio-risk-wayfinding/issues/05-pull-real-schwab-payloads.md) (the sync facts), [02](02-domain-schema.md)

## What

Spec: [slice 4](../spec.md#4-schwab-client-and-sync), decisions [2, 3 and 4](../spec.md#decisions), [ADR 0004](../../../docs/adr/0004-no-order-placing-code.md), [ADR 0006](../../../docs/adr/0006-three-run-modes.md).

- `src/server/schwab/`: one `SchwabClient` interface, `live` and `fixture` implementations, picked by `SCHWAB_MODE` at startup (default `fixture`). Read-only GETs only: account numbers, accounts with positions, quotes, chains, price history. Live reads the CLI's Keychain item and never refreshes or logs in.
- A committed fixture set derived from `.local/schwab/captures/`, with quantities and prices changed and no real account numbers or hashes, including an expired-token 401.
- Sync: an Account's positions and balances become a Snapshot and Positions, per the facts recorded on the payloads ticket. Unpriceable asset types are kept as unpriced.
- A 401 marks the token expired. There is one Reconnect for all Accounts, telling you to run `pnpm schwab login`.

## Done when

- Vitest covers Sync on the fixtures: short options signed correctly, Total Cost, Cash, NLV, the unpriced list, and a re-Sync that replaces Positions.
- A test proves the fixture client never touches the Keychain, and a grep test that no order endpoint path appears in `src/server/schwab/`.
