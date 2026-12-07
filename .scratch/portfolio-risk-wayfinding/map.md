# Portfolio risk app v1

Label: wayfinder:map

## Destination

A v1 spec at `.scratch/portfolio-risk/spec.md` plus numbered implementation issues in `.scratch/portfolio-risk/issues/`, ready for agents, with every decision a builder would otherwise have to guess already made.

## Status board

✅ Done · 🔄 In progress · 🟢 Ready to start · 🙋 Ready, needs you · ⛔ Blocked · ❔ Needs triage · 🚫 Out of scope

Updated 2026-12-07. **Build:** ✅ 7. **Decisions:** ✅ 17 · 🙋 1 · 🟢 2 · ❔ 1 · 🚫 1.

### Build: the v1 spec's issues

In build order. Spec: [`.scratch/portfolio-risk/spec.md`](../portfolio-risk/spec.md).

| | # | Issue | Waiting on |
| :-: | :-: | --- | --- |
| ✅ | 01 | [Engine host in the server](../portfolio-risk/issues/01-engine-host-in-the-server.md) | nothing |
| ✅ | 02 | [Domain schema](../portfolio-risk/issues/02-domain-schema.md) | nothing |
| ✅ | 03 | [Schwab client, fixtures, and Sync](../portfolio-risk/issues/03-schwab-client-and-sync.md) | nothing |
| ✅ | 04 | [Market inputs and beta](../portfolio-risk/issues/04-market-inputs-and-beta.md) | nothing |
| ✅ | 05 | [Pricing service](../portfolio-risk/issues/05-pricing-service.md) | nothing |
| ✅ | 06 | [Promote the UI and remove the prototype](../portfolio-risk/issues/06-promote-the-ui.md) | nothing |
| ✅ | 07 | [End-to-end flow](../portfolio-risk/issues/07-end-to-end-flow.md) | nothing |

### Decided while you were away

Calls the build made where the spec was unclear. Reverse any of them by telling the next session.

**End-to-end flow**
- Fixture Account …001: NLV $19,467. A fresh risk-reduction copy: $19,466 (priced from marks, half a cent under Schwab's snapshot). After adding 10 × IREN 15 Jan 27 25 Put: Cash $412.66 → −$4,017, NLV still $19,466.
- The test proves no Schwab call two ways: the dev server is preloaded with a guard that refuses and logs any `fetch` off this machine (the log must be empty), and the browser aborts any off-localhost request. The Treasury curve comes from the engine's fixtures.
- The spec signs in through the UI as a shared test user (`e2e/support/user.ts`) rather than reusing stored state, since the issue says "sign in".
- The spec asserts fixture-driven literals (77 Shocks, $19,467/$19,466); a fixture change will need them updated.
- Verified on the installed Chromium headless shell 1228 only. After `pnpm exec playwright install chromium`, run `pnpm e2e`.

**Promote the UI and remove the prototype**
- ⚠️ Adding a Hypothetical Trade didn't touch Cash, so buying 10 puts raised the copy's NLV by their premium. Now a trade debits Cash by its Total Cost (a sale credits it), and removing it reverses that. (Orchestrator's call; built in End-to-end flow.)
- ⚠️ A Simulated Portfolio left unpriced Positions (SWVXX) out of NLV, so a fresh copy started ~$1,250 below its Account. Now they count at Total Cost there, flagged. (Orchestrator's call; built in End-to-end flow.)
- `/` with no Portfolio runs the first Sync, so a new user lands on an Account.
- Compare always puts the source first and the copy second; the difference is copy − source whichever page you open it from. The difference grid adds breach counts and "cleared"/"new" markers.
- Scenario builder edits are sent 400 ms after the last change, as one edit, with the grid updated optimistically. Beta, Cash and threshold edits commit on Enter or blur.
- The whole-Portfolio Loss Threshold is a percent of NLV; per-Underlying thresholds are dollars.
- A risk-reduction pass copy is named "Risk-reduction pass on {name}". That phrase isn't in `GLOSSARY.md`.
- Dropped from the Inspector because the server has no data for them: HV20/HV30, company name.
- Fixture market data was shifted to one session on 2026-10-26 (times only, prices untouched), and 20 IREN put quotes were built from chain rows so a put can be added by OCC symbol.
- Playwright's installed Chromium (1228) is older than `@playwright/test` expects (1248). Builders used a temporary config pointing at 1228. Run `pnpm exec playwright install chromium` once to make `pnpm test:e2e` work as-is.

**Pricing service**
- A 50 Position × 66 Shock list takes about 140 ms (target 1 s).
- A Simulated Portfolio's NLV is its Cash plus the market value of its priceable Positions, with no Margin Cushion (it has no Snapshot). An Account's NLV and Cushion come from its latest Snapshot.
- A contract the engine can't model keeps its Mark in NLV, adds nothing to Shock P/L, and is flagged.
- A Scenario has one IV Shift mode, because its column headers carry one unit. The per-Underlying IV Shift mode setting only shapes new Scenarios.
- Cash is editable only on Simulated Portfolios; an Account's Cash comes from Sync.
- Scenario edits: axes are sorted and de-duplicated, SPY moves must be above −100%, at most 200 Shocks.
- Fixture mode values everything at 2026-10-26 15:00 UTC, the capture date, so fixture options haven't expired.
- The Shock list still names the worst Shock, as the issue asks, though ADR 0005 leaves "worst" to the agent.
- Not built: HV20/HV30 in the Inspector (no slice asked for them).
- Fixture quotes come from different capture days, so the stale rule leaves one fixture IREN put unpriced. Promote the UI aligns the fixture quote times to one session.

**Market inputs and beta**
- ⚠️ A quote is stale when it is more than 30 minutes older than the newest quote in the same fetch (the market's "as of"), not the wall clock. Options still value at the real current time. Without this, every option was refused after the close and all weekend. A quote with no timestamp is still refused. (Orchestrator's call; built in Pricing service.)
- A stale or unquoted option refuses only that Position, not the whole Portfolio.
- Dividend payers the engine can't project (odd frequency, no ex-date) are priced on Schwab's dividend yield as a continuous yield, with a warning.
- All three beta lookbacks are built (1y daily, 2y weekly, 5y monthly), using simple returns paired by New York date. NDX and RUT use QQQ and IWM for history.
- Two option-quote fixtures (an SPY call, a SATA put) were built from real captured chain rows, because no dividend-payer option quote was captured. The review flagged this against ADR 0006; kept, and labelled in `fixture.ts`.

**Schwab client, fixtures, and Sync**
- The fixture book is invented: two fake Accounts holding IREN, SPY, SATA and XSP. Only public market data (quotes, chains, price history) comes from your captures. Checked: none of your account numbers, hashes, quantities or cost bases appear.
- ⚠️ The expired-token fixture isn't a real recording, because no 401 was ever captured. It uses Schwab's documented error body. ADR 0006 wants recorded fixtures, so capture a real one sometime.
- `NODE_ENV=production` (i.e. `pnpm start`) always uses live Schwab, per ADR 0006. Dev defaults to fixtures.
- An option's multiplier comes from its quote, falling back to 100. Index options keep Schwab's Underlying symbol (`$XSP`).
- A new Account is named `Schwab …123` (last 3 digits); the full account number is never stored. Rename comes later.
- Accounts Schwab stops returning are left alone, not deleted.
- Margin Cushion is null when Cash isn't negative, and goes negative below the maintenance requirement.

**Engine host in the server**
- The worker kills and restarts a request that hangs past 120 s (and waits 120 s for its ready line). The issue only covered a dead worker.
- The worker runs in its own process group so a kill takes its pool of 4 with it. Side effect: Ctrl-C doesn't reach it directly; it exits when the server does.
- New engine error `rate_unavailable` when there is no Treasury curve and no fallback, so it isn't pointlessly retried.
- Fetched Treasury curves are cached on disk in `.local/pricing-engine`, so a restarted worker starts warm and tests never hit the network.
- The real-worker test is left out of `pnpm test` and pre-push; run it with `pnpm test:engine`.

**Domain schema**
- ⚠️ A Snapshot holds only balances (NLV, Cash, Margin Cushion inputs). Positions are the Portfolio's current set, and Sync replaces them, so holdings history isn't kept. This follows the spec and the Sync issue, but the glossary says a Snapshot is "an Account's complete holdings" and the core domain ticket says Snapshot history is kept. Needs your call.
- "Sync" is used in code but isn't in `GLOSSARY.md`.
- Money and quantities are stored as reals, not integer cents, because per-share average price × quantity can go past cents.
- A Scenario stores its SPY moves and IV Shifts as shown (−7.5 means −7.5%) and has its own IV Shift mode. The `ivShiftMode` setting only shapes a new starter Scenario.
- Copying to a Simulated Portfolio also copies Cash, Loss Thresholds and Portfolio-level settings, so the copy is measured against the same budget in Compare.
- A beta override beats the cascade. Otherwise the cascade picks which lookback's stored beta to use, and no stored beta means 1.0, flagged.
- Positions have an `underlying` column, which the spec didn't list; grouping, per-Underlying thresholds and beta need it.

### Decisions: open

| | # | Ticket | Type | Next |
| :-: | :-: | --- | --- | --- |
| 🙋 | 11 | [How does the laptop serve the basecamp address?](issues/11-how-the-laptop-serves-the-basecamp-address.md) | grilling | A conversation with you. Comes after the v1 build. |
| 🟢 | 21 | [Daily Mark-implied IV snapshot service](issues/21-daily-iv-snapshot-service.md) | task | Ready for an agent. |
| 🟢 | 12 | [Can historical data calibrate and back-test Shocks?](issues/12-can-historical-data-calibrate-shocks.md) | research | Ready for a research agent. |
| ❔ | 20 | [Engine: Greeks at a scenario point](issues/20-engine-greeks-at-a-scenario-point.md) | task | Decide whether it is still wanted. |

### Decisions: done

| | # | Ticket | Type |
| :-: | :-: | --- | --- |
| ✅ | 01 | [Core domain model and v1 scope](issues/01-core-domain-model-and-v1-scope.md) | grilling |
| ✅ | 02 | [Can the Schwab Trader API supply our positions and market data?](issues/02-can-schwab-supply-positions-and-market-data.md) | research |
| ✅ | 03 | [Where does the app run, and how do you reach it?](issues/03-where-does-the-app-run.md) | grilling |
| ✅ | 04 | [Register the Schwab developer app](issues/04-register-the-schwab-developer-app.md) | task |
| ✅ | 05 | [Pull real Schwab payloads for your accounts](issues/05-pull-real-schwab-payloads.md) | task |
| ✅ | 06 | [Which pricing models and inputs should the engine use?](issues/06-pricing-inputs-and-models.md) | research |
| ✅ | 07 | [How should Shocks behave?](issues/07-how-should-shocks-behave.md) | grilling |
| ✅ | 08 | [What should the Portfolio view look like?](issues/08-portfolio-view-prototype.md) | prototype |
| ✅ | 09 | [What should the Scenario and Compare views look like?](issues/09-scenario-and-compare-views-prototype.md) | prototype |
| ✅ | 13 | [Scaffold the app so prototypes run on the real stack](issues/13-scaffold-the-app.md) | task |
| ✅ | 14 | [`schwab option price` CLI](issues/14-schwab-option-price-cli.md) | task |
| ✅ | 15 | [Re-run the ANALYTICAL chain probe during a market-hours weekday](issues/15-rerun-analytical-probe-in-market-hours.md) | task |
| ✅ | 16 | [Pricing engine package](issues/16-pricing-engine-package.md) | task |
| ✅ | 17 | [Engine inputs: Treasury rate and dividend schedule](issues/17-engine-rate-and-dividend-inputs.md) | task |
| ✅ | 18 | [Engine worker (`pricing-worker`)](issues/18-engine-worker.md) | task |
| ✅ | 19 | [Engine worker: fixes from the review](issues/19-engine-worker-review-fixes.md) | task |
| ✅ | 22 | [How should v1 be sliced?](issues/22-how-should-v1-be-sliced.md) | grilling |
| 🚫 | 10 | [How well does vision extraction read your real screenshots?](issues/10-screenshot-extraction-prototype.md) | prototype |

## Notes

- Keep the Status board current: whenever a ticket or build issue is claimed, resolved, unblocked, or ruled out, change its row and the counts in the same edit.
- Domain: a personal options-and-equities risk tool for Schwab accounts. Use the vocabulary in `GLOSSARY.md`; flag any new term instead of drifting to a synonym. Read `docs/adr/` before deciding anything that touches pricing, holdings sources, hosting, Schwab access, or agent control of a Portfolio.
- Crossing the Portfolio Loss Threshold opens a Simulated Portfolio and the Compare view in v1. The guided loop that adjusts that book is v2. Each control is one function, exposed as a WebMCP tool and through one MCP endpoint at the Tailscale address. Tools return rich data, such as the Shock list, and the agent draws conclusions. Tool names are not chosen yet ([ADR 0005](../../docs/adr/0005-scenario-controls-are-webmcp-tools.md)).
- Grilling tickets: call the "grilling" and "domain-modeling" skills. Prototype tickets: the "prototype" skill. Research tickets: the "research" skill, findings on a throwaway `research/<name>` branch (this repo has no remote yet, so branches stay local).
- Stack and checks are in the root `AGENTS.md`. The app isn't scaffolded yet; prototypes may need the scaffold in `docs/agents/setup.md` first.
- This map plans; it doesn't build. The destination spec lives in its own directory so decision tickets and implementation issues never share a frontier.
- The Schwab developer app is ready. "Pull real Schwab payloads for your accounts" is the next Schwab task; the loopback callback is enough for that script.

## Decisions so far

- [Core domain model and v1 scope](issues/01-core-domain-model-and-v1-scope.md): Accounts sync from Schwab, screenshots only create Simulated Portfolios, Scenarios belong to a Portfolio, Loss Thresholds are optional risk budgets per Portfolio and per Underlying.
- [Can the Schwab Trader API supply our positions and market data?](issues/02-can-schwab-supply-positions-and-market-data.md): yes, free, with 1 to 3 day approval, an HTTPS callback fixed at registration, and a mandatory weekly re-login.
- [Which pricing models and inputs should the engine use?](issues/06-pricing-inputs-and-models.md): Leisen-Reimer with discrete dividends for American options, Black-Scholes-Merton for European index options. The engine runs server-side as a Python worker ([ADR 0007](../../docs/adr/0007-pricing-engine-is-a-python-worker.md)), which prefers a cash-drop finite-difference solver over the tree. Treasury.gov curve for the rate, calendar minutes to the settlement instant. Schwab's values differ by design, so the cross-check uses a tolerance.
- [Where does the app run, and how do you reach it?](issues/03-where-does-the-app-run.md): your laptop, reached over Tailscale at `basecamp.<tailnet>.ts.net`, an address that can move to a VPS. How the laptop serves that address was reopened as its own ticket. Secrets in Bitwarden Secrets Manager, no order-placing code, passkeys plus password and TOTP, daily local backups with push-to-R2 and restore commands.
- [How should Shocks behave?](issues/07-how-should-shocks-behave.md): each contract starts from its live mark. IV Shifts are absolute points by default (proportional as a setting), independent of the SPY move. Beta is a 1-year daily regression against SPY, overridable per Scenario. Days forward is one calendar-day value per Scenario. Shock P/L is measured from current market value. Settings cascade from global to Portfolio to Underlying. Default grid is 66 Shocks with a "Market shock" starter Scenario. The default IV range is open to revision by historical-data research.
- [Scaffold the app so prototypes run on the real stack](issues/13-scaffold-the-app.md): TanStack Start app is on `master` at `a9958f3`, TypeScript 7.0.2, Better Auth on SQLite, Oxlint/Vitest/Knip/Playwright wired. shadcn `cn` comes from the `cn` package.
- [What should the Portfolio view look like?](issues/08-portfolio-view-prototype.md): Inspector. Holdings on the left with Cash, Margin Cushion, and the Legend; the worst Shock in the header against the account's percent-of-NLV Loss Threshold; the selected Underlying in the middle, with a Shock toggle beside Greeks that puts that Shock's P/L on every Position. Choosing among Shocks is the Scenario view. Switching Portfolios and moving between views: a top bar with a Portfolio dropdown (Accounts and Simulated Portfolios, each with Net Liquidation Value, worst Shock, and a status dot) and Portfolio, Scenario, and Compare tabs; the holdings rail stays on every view; links appear where the need arises (worst Shock to Scenario, a breach to a risk-reduction pass, a Simulated Portfolio to Compare with its source); `⌘J` jumps, `⌘/` cycles Portfolios, `⌘.` cycles views.
- [Register the Schwab developer app](issues/04-register-the-schwab-developer-app.md): ready on 2026-10-22. Tailnet `ojos-alhena.ts.net`. Callbacks are the basecamp address and `https://127.0.0.1:8182/api/schwab/callback`. Secrets are `SCHWAB_CLIENT_ID` and `SCHWAB_CLIENT_SECRET` in the investor-basecamp Bitwarden project.
- [Pricing engine package](issues/16-pricing-engine-package.md): landed in `4c024dc` as `packages/pricing-engine/` (ty as the type checker). 85 tests pass and the 50 by 100 grid takes 0.12 s in a process pool. Rate and dividend inputs are [17](issues/17-engine-rate-and-dividend-inputs.md) and the worker is [18](issues/18-engine-worker.md).
- [Engine rate and dividend inputs](issues/17-engine-rate-and-dividend-inputs.md): `treasury.py` (Treasury.gov par curve as a continuous rate, Schwab-chain fallback flagged) and `dividends.py` (quarterly projection, `needs-continuous-yield` for SATA). Stale ex-dates roll forward, and Treasury.gov needs a custom User-Agent. The worker is [18](issues/18-engine-worker.md).
- [Engine worker](issues/18-engine-worker.md): `pricing-worker` in `packages/pricing-engine/`, JSON lines over stdin and stdout, one request at a time. A `batch` request owns the Shock semantics (Mark-implied IV solved once per contract, IV Shift sticky-strike with a 1 vol point floor, days forward in calendar days, residual carried when there is no IV) and returns per-share prices. A pool of 4 warm processes (`PRICING_WORKERS` or `--workers` to change it) prices a 50 by 100 grid in 0.21 s; a dead pool is rebuilt and the caller retries once. `uv run` forwards SIGTERM. The server code that spawns it is not written yet.
- [Engine worker review fixes](issues/19-engine-worker-review-fixes.md): the 2026-10-25 review's nine findings. A dead worker no longer leaks its pool, NaN and Infinity are `invalid_request`, a Shock's own flags (such as `dividend_not_in_life`) are reported, and a pool process that dies between requests is replaced without failing the next batch. A SIGTERM during the first ~0.2 s, while QuantLib imports, exits -15 and leaks nothing; the server treats it as a clean stop when it sent the signal.
- [Re-run of the ANALYTICAL probe in market hours](issues/15-rerun-analytical-probe-in-market-hours.md): run Monday 2026-10-26, 09:48 to 09:51 ET (inside the first 15 minutes, by the user's choice), on SPY, SPX and XSP. Both gaps survive live quotes: Schwab's IV sits 1.5 to 2 vol points below the IV of its own mark and jumps between adjacent strikes, and the default theoretical is 0.6 to 0.9 below Black-Scholes at Schwab's displayed inputs. The default theoretical still implies about 0.04%; `ANALYTICAL` honours a passed rate. SPX and XSP theoreticals are European. The cross-check in ticket 14 uses `ANALYTICAL` with our inputs, never the default theoretical.
- [What should the Scenario and Compare views look like?](issues/09-scenario-and-compare-views-prototype.md): Grid + curves. The builder (SPY moves, IV Shifts, days forward, beta overrides) and the worst Shock on top, then Grid and Risk curves tabs over one selected Shock with contributions by Underlying and Position. Beta overrides stay in v1, in the builder. Compare stacks both grids and their difference.
- [How should v1 be sliced?](issues/22-how-should-v1-be-sliced.md): the spec and seven implementation issues in `.scratch/portfolio-risk/`. Engine host and schema first, then Schwab Sync, market inputs, pricing, the UI promoted with the prototype removed, and an end-to-end flow. The app keeps its own Schwab mapping in TypeScript; the engine's input builders become worker requests. Tailscale serving and the MCP tools come after.
- [`schwab option price` CLI](issues/14-schwab-option-price-cli.md): `pnpm schwab option price` reprices one option with our engine from live Schwab quotes (theoretical, expiry and sell modes, the ANALYTICAL cross-check), live-verified on IREN, SPY, XSP and SPXW and merged into `main`. Our Mark-implied IV runs about 2 vol points above Schwab's.
- [Pull real Schwab payloads for your accounts](issues/05-pull-real-schwab-payloads.md): Total Cost is quantity × multiplier × `averagePrice`, signed by `shortQuantity` (both quantities are non-negative). NLV is `liquidationValue`, Cash is `cashBalance + marginBalance`. Only `EQUITY` and `OPTION` are held, all three Accounts report `MARGIN`, and dividend amounts are dollars while yields, vols and the chain rate are percents.

## Not yet specified

- **Market data budget:** refresh cadence for quotes, chains, and price history, cache lifetimes, and staying under about 120 requests per minute with many Underlyings. The payloads are in (05); this waits on the pricing service's real call pattern.
- **Settings inventory:** which settings exist beyond beta lookback, IV shift mode, and the P/L baseline (for example the 15-minute sync age), and which scopes each allows. Comes into view as the prototypes surface what you want to change.

## Out of scope

- Path B for the [`schwab option price` CLI](issues/14-schwab-option-price-cli.md): composing the OCC symbol from root, expiry, strike and right flags. A CLI convenience the v1 app does not need.
- [Screenshot import](issues/10-screenshot-extraction-prototype.md): reading thinkorswim and schwab.com screenshots into a Simulated Portfolio. Dropped on 2026-12-07 because you no longer need it; Simulated Portfolios start empty or as a copy.
- The v2 agentic flow that proposes hold, add, and trim rules from historical data, tuned by a prompt. A separate effort once v1 ships.
- Strategy detection, Monte Carlo and VaR, correlated shocks and volatility skew, a combined view across Accounts, and futures, futures options, and mutual funds. Roadmap items beyond v1.
