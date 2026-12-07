# Domain schema

Status: ready-for-agent
Blocked by: none

## What

Spec: [slice 3](../spec.md#3-domain-schema). Drizzle tables beside `src/db/schema/auth.ts`, exported from the barrel, each row owned by a Better Auth user: `portfolio`, `position`, `snapshot`, `loss_threshold`, `scenario`, `scenario_beta_override`, `setting`, `underlying_beta`. Use the terms in `GLOSSARY.md`. Follow `src/db/AGENTS.md` for migrations.

Include the data functions the later slices need: create a Portfolio with the "Market shock" starter Scenario (the default grid in [How should Shocks behave?](../../portfolio-risk-wayfinding/issues/07-how-should-shocks-behave.md)), copy a Portfolio into a Simulated Portfolio with its Scenarios and `source_portfolio_id`, and resolve a setting through the cascade (Scenario beta override, then Underlying, then Portfolio, then global).

## Done when

- The migration is generated, read, and applied.
- Service tests on the in-memory database (`tests/AGENTS.md`) cover the starter Scenario, the copy, the setting cascade, and that one user cannot read another's rows.
