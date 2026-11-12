# What should the Scenario and Compare views look like?

Type: prototype
Status: claimed
Blocked by: 07, 13

## Question

Build rough UI variations, with fixture data, of:

- the Scenario builder (SPY moves, IV shifts, days forward, per-Underlying overrides)
- the P/L grid with breaching Shocks highlighted, the worst Shock, and contributions by Underlying and Position
- risk curves of P/L against SPY move at several IV shifts
- the Compare view: one Scenario on two Portfolios, both grids, and the difference

React to which variation makes risk easiest to see and act on.

## Comments

**2026-10-19:** v1 of the risk-reduction pass lands here: a Simulated Portfolio beside the Account, same Scenario, both grids and the difference. The percent-of-account Loss Threshold is the line a Shock is judged against. Design the controls and values as one function each. The button and a WebMCP tool (`document.modelContext`) call it, and a headless agent reaches the same function through one MCP endpoint (`tools/list`, `tools/call`) at the Tailscale address. Return the Shock list and let the agent judge it. Tool names are not chosen yet. See `docs/adr/0005-scenario-controls-are-webmcp-tools.md`. The agent loop that drives those tools is v2.

**2026-10-25, prototype ready for reaction (not the answer yet):**

Throwaway route on the real stack: [http://localhost:3000/prototype/scenario](http://localhost:3000/prototype/scenario) (`pnpm prototype:scenario`). Switch variants with the bottom bar, `←`/`→`, or `?variant=A|B|C`. The yellow strip is prototype-only: Account, Simulated Portfolio, or Compare; the percent-of-NLV Loss Threshold; reset. The fixture is the Portfolio prototype's book with a toy Black-Scholes behind it (no dividends, flat rate), so the grid values move believably when you edit the Scenario. It is not the pricing engine. The Simulated Portfolio is the Account plus a 5-contract IREN put hedge. Scenario settings live in one shared state, so editing the grid in one variant carries to the others.

All three show the worst Shock against the Loss Threshold, contributions by Underlying and Position for a selected Shock, a Compare mode, the IV Shift unit (points or percent), days forward, and a per-Underlying beta override. They disagree about the primary affordance:

- **A (Grid first):** builder strip on top (removable chips for SPY moves and IV shifts, points/percent toggle, days stepper, beta overrides). The 11 by 6 grid is the page, shaded by loss against the threshold, breaching cells outlined. Click a cell and the side panel shows contributions by Underlying, expandable to Positions. Compare stacks three grids: Account, Simulated Portfolio, and the difference.
- **B (Risk curves):** P/L against SPY move, one line per IV Shift, the Loss Threshold as a dashed line, the breach zone shaded. Click a column to read that Shock; click a legend entry to hide a line. Builder is below, as from/to/step ranges and a days slider. Compare overlays the Simulated Portfolio as dashed lines and adds a Δ column to the contributions.
- **C (Ranked Shocks):** every Shock sorted worst first, each with a bar against the threshold. Expand a row for contributions by Underlying and Position; beta is overridden there, next to the numbers it changes. Builder is a sentence with typed lists. Compare adds Account, Simulated, and Δ columns, and a sort by biggest improvement.

Screenshots: ![A](09-variant-a-grid.png) ![A, Compare](09-variant-a-compare.png) ![B, Compare](09-variant-b-curves-compare.png) ![C](09-variant-c-ranked.png)

The prototype is uncommitted in the working tree: `src/routes/prototype/scenario.tsx` and `src/components/prototype/scenario/`. It goes on a throwaway branch when a variant (or mix) wins.

Things worth reacting to: whether the curves (B) or the grid (A) is how you want to see risk; whether the ranked list (C) is the better place to decide what to cut, since it is the shape the agent reads (ADR 0005); where beta overrides should live; and whether Compare wants the difference grid, the overlaid curves, or the Δ column.
