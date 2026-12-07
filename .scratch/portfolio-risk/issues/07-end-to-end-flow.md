# End-to-end flow

Status: ready-for-agent
Blocked by: [06](06-promote-the-ui.md)

## What

Spec: [slice 7](../spec.md#7-end-to-end-flow). One Playwright test in fixture mode (`e2e/AGENTS.md`): sign in, land on the Account, open Scenario and edit an IV Shift, see the worst Shock breach, start a risk-reduction pass, add an IREN put by OCC symbol, and see the breach clear in Compare's difference grid.

## Done when

- The test passes with `pnpm e2e` against `pnpm dev` on fixtures, with no network calls to Schwab.
