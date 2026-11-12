# What should the Portfolio view look like?

Type: prototype
Status: resolved
Blocked by: 13

## Question

Build rough UI variations of the Portfolio page with fixture data and react to them:

- the dense metrics table (instrument, quantity, Total Cost, market value, total P/L, greeks, IV, HV20/HV30, beta), grouped by Underlying with subtotals
- the worst Scenario loss against the Portfolio Loss Threshold, and where Underlying thresholds are set and shown
- freshness and Sync for an Account; edit mode, cash, and adding a Hypothetical Trade for a Simulated Portfolio
- how you add a Position by hand (symbol search plus an option chain picker, or typing a contract)

## Comments

**2026-10-19, prototype ready for reaction (not the answer yet):**

Throwaway route on the real stack: [http://localhost:3000/prototype/portfolio](http://localhost:3000/prototype/portfolio) (`pnpm prototype:portfolio` or the running `pnpm dev`). Switch variants with the bottom bar or `?variant=A|B|C`. The yellow strip is prototype-only: Account vs Simulated Portfolio, expire token, dump state.

- **A (Blotter):** thinkorswim-style dense table. Type an OCC-like contract to add a Position.
- **B (Risk cards):** worst Shock as a hero against the Loss Threshold, then one card per Underlying. Add via an IREN chain picker.
- **C (Inspector):** left rail of Underlyings, detail in the middle, Loss Threshold editor on the right. Add via ⌘K.

Fixture is a Schwab IRA (IREN / CIFR / ASST stock picks, SPY, an SPX put, unpriced SWPPX) and a Simulated Portfolio copy with a Hypothetical Trade. This ticket stays open until a variant (or mix) wins.

**2026-10-19, reaction:** Inspector (C) is the one to keep. Two additions, now on that variant:

- Under Net Liquidation Value: Cash (positive is money on hand, negative is margin owed) and Margin Cushion (percent of room before a margin call; absent when not borrowing). The fixture Account is borrowing, so both show.
- Greeks stay off the Position until its Greeks button is pressed. The button sits on the Position in the detail, because a greek belongs to one contract. The click in the recording was on the IREN row in the picker.

**2026-10-19, second reaction, still open:**

- Clicking Greeks on any Position shows them on every Position, so they can be compared. Clicking again hides them all.
- A Legend button floats at the bottom left and defines the greek symbols, beta, HV, and Margin Cushion.
- Margin Cushion means the percent Net Liquidation Value can fall before a margin call, and the rail shows the dollar level of that call. The 36% is still a fixture, not a Schwab maintenance calculation. The worst Shock is flagged when the shocked Net Liquidation Value is at or under that level.

**2026-10-19, layout:** A negative amount stays on one line with its sign. When the detail pane is narrow, the amount sits above the Greeks button. The detail pane has a minimum width, and the page scrolls sideways instead of crushing that pane. Below a wide window the holdings pane collapses to symbols; a control at its top slides the full pane out over the page.

**2026-10-19, detail:** One Greeks button sits under the Underlying header and reveals every option on the page. Qty, Mark, and Total Cost use a muted label and a darker value; a negative quantity or Total Cost is red. Each Position's P/L also shows the percent since it was opened, next to the dollars.

**2026-10-19, loss threshold:** The $2,000 control is a stub. The budget you set is a percent of the whole account. When a Scenario's Shock crosses it, you can choose to start a risk-reduction pass. In v1 that pass opens a Simulated Portfolio and the Compare view. In v2 it is an agentic guided loop. Nothing trades on its own. Per-Underlying dollar budgets are not the primary control. The controls and values that pass adjusts are one function each, exposed on the page as WebMCP tools and headlessly through one MCP endpoint at the Tailscale address. Tools return rich data and the agent draws conclusions. Tool names are not chosen yet. See `docs/adr/0005-scenario-controls-are-webmcp-tools.md`.

**2026-10-19, shock percent and legend:** Shock P/L shows a percent beside the dollars, the shock divided by that Underlying's market value. The Legend button sits at the bottom of the holdings pane.

**2026-10-19, shock on each Position:** A Shock toggle sits beside Greeks above the contracts. On, each Position's P/L is that header Shock's P/L. Off, it is open P/L. The Underlying Shock P/L stays the subtotal.

## Answer

Settled 2026-10-19. Inspector (variant C) is the Portfolio view.

![Inspector, the Portfolio view](08-portfolio-inspector.png)

![Inspector with the holdings pane collapsed](08-portfolio-inspector-narrow.png)

The throwaway route stays at `/prototype/portfolio?variant=C` until the real page is built. Variants A and B lost.

**Panes**

- Left: the Portfolio. Net Liquidation Value, Cash (positive is money on hand, negative is margin owed), and Margin Cushion. When borrowing, the cushion shows the dollar call level, today's Net Liquidation Value times one minus the percent. A name that is not borrowing has no cushion. Underlyings list open P/L and that name's Shock P/L, with a dot when the name is over its threshold. An asset the app cannot price is listed and labeled unpriced. The Legend sits at the bottom of this pane. Below a wide window the pane collapses to symbols, and a control slides the full pane out over the page.
- Middle: the worst Shock of the Portfolio's Scenarios. The line names the Shock and shows its P/L. It flags the Portfolio when that loss is over the account's Loss Threshold, and when the shocked Net Liquidation Value is at or under the margin-call level. The selected Underlying shows market value, Total P/L (dollars and the percent since open), and Shock P/L (dollars and the percent of that Underlying's market value), plus beta, HV20, and HV30. Each Position shows quantity, mark, and Total Cost: a muted label, a darker value, and red when the quantity or Total Cost is negative. A negative amount stays on one line with its sign. The detail pane has a minimum width and the page scrolls sideways instead of crushing it.
- Right: the selected Underlying's Loss Threshold, shown in dollars, with a way to clear it. The budget you set for the account is a percent of Net Liquidation Value, judged in the header. The prototype's "Set $2,000" button is a stub, not that editor. A per-Underlying dollar budget is optional and is not the primary control.

**Shock on the rows**

The header Shock is the only Shock this page applies. A Shock toggle sits beside Greeks, above the contracts. On, every Position's P/L becomes that Shock's P/L, dollars and the percent of that Position's market value, and those rows add up to the Underlying's Shock P/L. Off, the rows show open P/L. Greeks is one button for every option on the page. Choosing a different Shock, and seeing the grid, is the Scenario view.

**Freshness and editing**

An Account shows when it last synced, and Sync. When the Schwab token has lapsed, it shows data-as-of and Reconnect. A Simulated Portfolio can be edited, including its Cash, and a Position is added with ⌘K from the option chain. A Position added by hand is a Hypothetical Trade. Typing a contract, the blotter's method, lost.

**What a breach starts**

Crossing the account percent opens a Simulated Portfolio and the Compare view in v1. The guided loop is v2. Nothing on this page places an order. The controls are the ones in `docs/adr/0005-scenario-controls-are-webmcp-tools.md`.


## Switching Portfolios and moving between views

Settled 2026-11-11, after the Inspector. Question: how do you switch between Accounts and Simulated Portfolios, and reach the Scenario and Compare views? Three shells around the Inspector were built on `/prototype/shell` (`?variant=A|B|C&p=<portfolio>&view=portfolio|scenario|compare`). The winner is B, a top bar plus contextual links and a rail that stays on every view.

![Shell B: the Portfolio dropdown open over the Inspector](08-shell-top-bar-links.png)

**Top bar**

- **Portfolio dropdown:** two groups, Accounts and Simulated Portfolios. Each row shows Net Liquidation Value and worst Shock P/L, with a red dot when the Portfolio breaches its Loss Threshold and an amber dot when its Schwab token has expired. An Account's row says when it last synced; a Simulated Portfolio's says which Portfolio it was copied from. The dropdown ends with "Copy to a Simulated Portfolio".
- **View tabs:** Portfolio, Scenario, Compare. They follow the Portfolio, so switching Portfolio keeps you on the same view.

**Holdings rail on every view**

The Inspector's left rail (Net Liquidation Value, Cash, Margin Cushion, Underlyings, Legend) is hoisted out of the Portfolio view and shows on all three tabs. The selected Underlying carries across them, and the selection resets when you switch Portfolio. It still collapses to symbols below a wide window; the Legend and a keyboard icon stack at the bottom of the collapsed rail.

**Contextual links**

- The worst-Shock line links to the Scenario view.
- A breach shows "Start risk-reduction pass": it copies the Portfolio into a new Simulated Portfolio and opens the Compare view against its source.
- A Simulated Portfolio shows "Compare with {its source}". The Compare view's second Portfolio defaults to the source, or for an Account to a Simulated Portfolio copied from it, and can be changed.

**Keyboard**

| Keys | Action |
| --- | --- |
| `⌘J` | Jump palette: a Portfolio, a view, or a comparison. No button. |
| `⌘/`, `⇧⌘/` | Next and previous Portfolio, Accounts first and then Simulated Portfolios |
| `⌘.` | Next view, wrapping (Portfolio, Scenario, Compare, back to Portfolio) |
| `⌘K` | Add Position, in a Simulated Portfolio (already decided above) |
| `L` | Legend |
| `?` | The shortcuts list, from a keyboard icon beside the Legend |

`L` and `?` are off while an input has focus; the `⌘` chords work anywhere. `Ctrl` works in place of `⌘`.

**What lost**

- **A, top bar only:** nothing carried context between views, so a breach had no way into the guided flow except the Inspector's own button.
- **A sidebar listing every Portfolio** (tried, then dropped before the final set): it sat beside the Inspector's own rail, two rails wide, and left the detail pane narrow.
- **C, no chrome** (the rail title as the switcher, `⌘J` and in-content links only): the Scenario and Compare views needed their own thin header just to switch and go back, and the switcher disappeared when the rail collapsed.

**Open**

- There is no previous-view shortcut: `⌘,` is "Settings" in Chrome and Safari on macOS, so the view toggle is `⌘.` alone. Untested in a real browser.
- A Schwab token covers every Account at once, so the real app shows one Reconnect, not one per Account as the prototype does.
- On `prototype/portfolio-shell` the Scenario and Compare views are stubs. On `prototype/portfolio-flow` (that branch merged with `prototype/scenario-views`) they are the real prototypes from [09](09-scenario-and-compare-views-prototype.md), and the Inspector's Shock numbers come from the same toy engine, so the worst Shock agrees on every tab. A Hypothetical Trade added in the Inspector is not in that engine's Book, so the Scenario and Compare views don't include it.
- A new Simulated Portfolio from a screenshot ([10](10-screenshot-extraction-prototype.md)) needs an entry point in the dropdown. Not prototyped.
- A combined view across Accounts stays out of v1.

The prototype is on branch `prototype/portfolio-shell`, and the whole flow (shell plus the Scenario and Compare prototypes) on `prototype/portfolio-flow`, both out of `main`. The flow branch carries only the winning shell, so `/prototype/shell` there has no `?variant=`; the losing shells are on `prototype/portfolio-shell`.
