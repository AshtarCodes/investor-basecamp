# What should the Scenario and Compare views look like?

Type: prototype
Status: resolved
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

**2026-12-04, second round (reaction so far, not the answer yet):**

Reaction: **Grid + curves** is the Scenario view (A and B merged as tabs on one page; Ranked is dropped). The shell around it looks right. Still open: where beta overrides live, and how Compare shows the difference. Both are now switches in the yellow strip of `/prototype/shell` on `prototype/portfolio-flow` (`?beta=builder|contributions&cmp=grids|curves|delta`):

- **Beta in the builder:** one input per Underlying in the Scenario builder, amber when overridden, ↺ to reset to the 1-year regression. ![Beta in the builder](09-beta-in-builder.png)
- **Beta in the contributions:** the builder only lists active overrides; each Underlying's row in the contributions (grid side panel and curves table) carries the input, next to the P/L it changes. ![Beta in the contributions](09-beta-in-contributions.png)
- **Compare as a difference grid:** Account, Simulated Portfolio, and difference grids stacked. ![Difference grid](09-compare-difference-grid.png)
- **Compare as overlaid curves:** the Simulated Portfolio's curves dashed over the Account's, a Δ column in the contributions. ![Overlaid curves](09-compare-overlaid-curves.png)
- **Compare as a Δ table:** the Account grid, then every Shock with Account, Simulated, and Δ, sorted by biggest improvement or worst in the Account, headed by "breaches cleared" and "still breach" counts. ![Δ table](09-compare-delta-table.png)

## Answer

Settled 2026-12-04, after two rounds on the prototype inside the Portfolio shell.

**Scenario view: Grid + curves.** One page under the Scenario tab:

- The builder strip on top: removable chips for SPY moves and IV Shifts, a points/percent toggle, a days-forward stepper, and the beta overrides.
- The worst Shock against the percent-of-NLV Loss Threshold, with an "over threshold" or "within threshold" marker.
- Two tabs over the same selected Shock:
  - **Grid:** the IV Shift by SPY move grid, shaded by loss against the threshold, breaching cells outlined. Clicking a cell selects that Shock.
  - **Risk curves:** P/L against SPY move, one line per IV Shift, the Loss Threshold dashed and the breach zone shaded. Clicking a column selects that Shock; a legend entry selects that IV Shift, and its eye hides the line.
- The contributions panel for the selected Shock: by Underlying, expandable to Positions, with the clamped and expired-in-horizon flags.

**Beta overrides live in the builder,** one input per Underlying (not SPY or SPX, which are 1.0), amber when overridden, with a reset to the regression. Kept in v1 deliberately: it is the only lever for bitcoin-driven and idiosyncratic risk on the miners, since SPY is the only benchmark ([07](07-how-should-shocks-behave.md)), and for a regression beta measured in a calmer market or on a rerated company.

**Compare: the difference grid.** Three grids stacked, the first Portfolio, the second, and the difference (second minus first), all clicking through to the same contributions panel, which shows each side and the Δ. The Risk curves tab in Compare keeps the overlaid dashed curves.

**What lost**

- **Ranked Shocks (C)** as the Scenario view. The ranked list is still the shape a tool returns to an agent ([ADR 0005](../../../docs/adr/0005-scenario-controls-are-webmcp-tools.md)); it just isn't the page.
- **Beta beside the contributions:** closer to the numbers it changes, but it hid a Scenario-wide setting inside one selected Shock.
- **Compare as overlaid curves only**, and **as a Δ table** (every Shock with both sides and Δ, with breaches-cleared and still-breach counts). The Δ table's default sort by dollar improvement put calm Shocks first rather than breaches.

**Prototype:** `/prototype/shell` on branch `prototype/portfolio-flow` (commit `e95c8ce`), out of `main`. The losing beta placement and Compare styles are still reachable there with `?beta=contributions` and `?cmp=curves|delta`. The engine behind it is a toy Black-Scholes, not the pricing engine.
