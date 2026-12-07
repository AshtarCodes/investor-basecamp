# Pull real Schwab payloads for your accounts

Type: task
Status: resolved
Blocked by: 04

## Question

Run a throwaway script that completes the OAuth flow and saves the raw responses from `/trader/v1/accounts/accountNumbers`, `/trader/v1/accounts?fields=positions`, one `/marketdata/v1/quotes` call for an option you hold, and one `/marketdata/v1/pricehistory` call. Redact account numbers and keep the dumps out of git.

The facts the answer must record, because the sync mapping waits on them:

- How a short option Position reports `averagePrice` and quantity (sign, per share or per contract), so Total Cost comes out signed correctly.
- The balance fields actually present for each of your account types (cash, margin, IRA), and which one is Net Liquidation Value.
- The exact option symbol format, and whether index options (SPX, XSP) come back with a different root or settlement flag.
- Any asset types in your accounts that v1 can't price.
- How Schwab's IV and greeks on the quote compare with what thinkorswim shows for the same contract.
- The units of the quote's dividend fields (`divAmount`, `divPayAmount`, `divYield`, `nextDivExDate`) and of the option chain's `volatility` and `interestRate`, for a dividend-paying stock you hold. "Which pricing models and inputs should the engine use?" couldn't confirm them.
- Any hint of Schwab's rate source and day count. For example: does the chain's `interestRate` vary by expiry, and do days-to-expiry values include the time of day?

The script is throwaway: keep it on a branch, not on master, and link it from the answer.

## Comments

**2026-10-22, plan:** The throwaway branch script is replaced by a dev CLI we keep. Not resolved. Run modes, auth, and which process owns the Schwab login are decided in [Three run modes](../../../docs/adr/0006-three-run-modes.md). In short: the CLI calls `https://127.0.0.1:8182/api/schwab/callback` and is the only Schwab browser login. The app calls `https://basecamp.ojos-alhena.ts.net/api/schwab/callback`. `pnpm dev` and `pnpm dev:auth` are `http://localhost:3000` on loopback. `pnpm dev` is email and password, with Schwab fixtures unless `SCHWAB_MODE=live`. `pnpm dev:auth` is passkeys only and fixtures only. `pnpm start` is the Tailscale instance, passkeys only, live Schwab, and a separate database. The app's Schwab client is a live-or-fixture interface. The fixture side never touches the Keychain. The app reads the CLI's Keychain item or asks the CLI.

The CLI is Python under `tools/schwab/`. Invoked via `pnpm schwab`, which runs the tool with **`uv`** (`uv run` from `tools/schwab/`). Dependencies and the virtualenv are managed by `uv`, not hand-rolled `pip`/`venv`. It owns the login and the Schwab OAuth Keychain item. The TanStack app does not share this code. Bitwarden: [Python SDK README](https://github.com/bitwarden/sdk-sm/blob/main/languages/python/README.md).

Commands:

- `login` listens at the registered loopback callback `https://127.0.0.1:8182/api/schwab/callback` with a mkcert certificate, opens the browser, and stores the access token and the refresh token in the macOS Keychain under `investor-basecamp` / `schwab`. There is no token file. The listener binds to `127.0.0.1` only, checks the OAuth `state` value, accepts one callback, and then shuts down. It never logs the authorization code or the tokens. The mkcert root CA private key stays in mkcert's CAROOT, outside this repository and outside any synced folder.
- `get <path>` performs one GET against `api.schwabapi.com`. The path includes the query string. This is the ad-hoc command, so an equity-only or option-only question never needs `--option`.
- `capture --option <occ> --equity <ticker>` is the fixed pull for this ticket. Both flags are required. It requests account numbers, accounts with positions, the option quote, the equity quote, one year of daily price history for the equity, and the option chain.

Every method other than GET is refused, and any path containing `orders` is refused.

**Secrets:** The Schwab app key and secret are not in `.env.local`. The CLI loads them with the Bitwarden Secrets Manager **Python SDK**, from the `investor-basecamp` project, using the secret names `SCHWAB_CLIENT_ID` and `SCHWAB_CLIENT_SECRET` (see [Register the Schwab developer app](04-register-the-schwab-developer-app.md)). The SDK authenticates with the read-only machine account. The CLI reads the access token from the macOS Keychain item **`bws-access-token`** and the organization id from **`bws-org-id`**, and passes both to the SDK in memory only. No `bws` subprocess and no env fallback for Schwab app credentials or Bitwarden (`bws-access-token`, `bws-org-id`). The CLI does not store or log those values. Schwab OAuth tokens (access and refresh) are a separate Keychain item (`investor-basecamp` / `schwab`), written only by `login` and refresh.

**Grilling 2026-10-23 (settled, implemented in CLI):** Auto-refresh expired Schwab access tokens on `get` and `capture`, writing the new pair to Keychain before the API call. A lock under `.local/schwab/` during refresh (and during `login` token exchange) so two terminals cannot rotate the same refresh token. Fail with a clear message if Keychain or Bitwarden fetch fails; never read Schwab app credentials from the environment.

A **Capture** is one saved response, written under `.local/schwab/captures/`, which is gitignored. The command prints the HTTP status and the path. The body stays in the file. A failed request is saved too. Before writing, a digit account number is replaced with a shape marker such as `REDACTED:8-digits`. Hashes, positions, and balances are kept. The first Capture is checked for an account number that landed in some other field.

An **Observation** is a fact read off one or more Captures. Observations are checked in at `docs/schwab/observations.md`: field paths, types, units, symbol roots, and the Capture filename and date. Quantities, prices, cash, and account hashes are placeholders. The CLI does not write that file. Capture, Observation, and account hash stay out of `GLOSSARY.md`. A Capture is not a Snapshot.

**2026-10-23, implemented:** Python CLI at `tools/schwab/` (`pnpm schwab`). Commands `login`, `get`, `capture`. Bitwarden via `bitwarden-sdk` and Keychain `bws-access-token` / `bws-org-id`. Schwab tokens in Keychain `investor-basecamp` / `schwab`. Captures under `.local/schwab/captures/`.

**2026-10-23, capture run:** Live `capture` for `IREN` / `IREN  261023P00022000` (20261023T140603Z–140605Z). Observations in [docs/schwab/observations.md](../../../docs/schwab/observations.md).

**2026-10-24, ticket follow-ups (API):**

| Follow-up | Result |
| --- | --- |
| Cash / IRA balances | **Only `MARGIN`** on all three linked accounts (re-pull `20261024T002828Z`). NLV = `currentBalances.liquidationValue`. No separate CASH/IRA type to validate yet. |
| Dividend-paying equity | **No div-paying name in holdings** (scan). **SATA** capture (20261023) + **SPY** reference capture (`20261024T002829Z`) document dividend fields. |
| SPX / XSP index options | **Not held.** Chain probes: **`$SPX`** → `SPXW  …` OCC; **`$XSP`** → `XSP   …` (3 spaces), **`exerciseType: E`**. See observations. |
| TOS IV/greeks | **Prices verified:** TOS **EN270115C55** last/bid/ask/OHLC/vol match API (observations). **IV/greeks not in screenshot** — optional TOS Analyze pass if ticket 06 needs numeric parity. |
| Pricing hints | Chain **root** `interestRate` only (~4.03); contract rows **`interestRate` null**; DTE integer from `:suffix` in exp keys. |

**Still human:** Fill TOS row for `IREN  270115C00055000` in observations (or waive). Optionally resolve comment that CLI lives on main vs throwaway branch. Then mark done and unblock [12](12-can-historical-data-calibrate-shocks.md).

**2026-12-07:** The captures this asks for exist: 43 files under `.local/schwab/captures/` from 2026-10-23 on, including account numbers, accounts with positions, quotes, chains and price history. The answer can be written from them. It now also unblocks implementation issue [03 Schwab client, fixtures, and Sync](../../portfolio-risk/issues/03-schwab-client-and-sync.md), which absorbs the old "Sync mapping" fog.

## Answer

Written 2026-12-07 from the captures `pnpm schwab capture` saved on 2026-10-23 and 24 (`.local/schwab/captures/`, gitignored): account numbers, accounts with positions, option and equity quotes, chains, and daily price history, for three Accounts. The throwaway script became the dev CLI (comment above). This repository is public, so the answer gives field names, signs and units only; the numbers in examples are made up.

**Accounts.** `/trader/v1/accounts/accountNumbers` returns `accountNumber` and `hashValue` per Account; every later call takes the hash. `/trader/v1/accounts?fields=positions` returns a list of `{securitiesAccount, aggregatedBalance}`. All three of your Accounts report `type: MARGIN`, so the payload does not tell an IRA from a taxable margin account; the Account's name comes from you, not Schwab.

**Positions.** Only two asset types appear in any capture: `EQUITY` (stocks and ETFs, including an OTC foreign share; `assetSubType` such as `ETF` is on the quote, not the position) and `OPTION` with `type: VANILLA`, calls and puts. No index options, mutual funds, money market, bonds or futures were held, so nothing in these Accounts is unpriceable today. Sync must still keep any other `assetType` as unpriced.

| Field | Meaning |
| --- | --- |
| `longQuantity`, `shortQuantity` | Both non-negative. A short option has `longQuantity: 0` and a positive `shortQuantity`. Quantity is contracts for options, shares for equities. |
| `averagePrice` | Per share, always positive, for long and short alike. It equals `taxLotAverageLongPrice` or `taxLotAverageShortPrice`. `averageLongPrice` and `averageShortPrice` can differ from it (rounded trade prices, or an adjusted basis) and are not what Schwab's open P/L uses. |
| `marketValue` | Signed: negative for a short. Quantity × multiplier × Mark. |
| `longOpenProfitLoss`, `shortOpenProfitLoss` | `marketValue` minus quantity × multiplier × `averagePrice` (long), or the credit minus the cost to close (short). |
| `instrument.symbol` | The 21-character OCC form, root padded to six: `IREN  270115C00025000`. `underlyingSymbol` and `putCall` are given; strike and expiry are only in the symbol and `description`. |

So **Total Cost** = quantity × multiplier × `averagePrice`, positive for a long and negative for a short (2 short calls at 3.00 is −600). Signed quantity = `longQuantity − shortQuantity`. The multiplier is not on the position; it is 100 for every option here and comes from the quote's `reference.multiplier`.

**Balances.** `initialBalances`, `currentBalances` and `projectedBalances` have the same fields on all three Accounts. Use `currentBalances`:

- **Net Liquidation Value** is `liquidationValue`. It equals the sum of the positions' `marketValue` plus `cashBalance` plus `marginBalance`, checked on all three Accounts to the cent.
- **Cash** is `cashBalance + marginBalance`. While borrowing, `cashBalance` is 0 and `marginBalance` is negative (the margin owed), so Cash is negative, as the glossary says.
- **Margin Cushion** inputs: `equity` (NLV less the long option value, since options are not marginable), `maintenanceRequirement`, `maintenanceCall` and `isInCall`. An Account with `marginBalance: 0` is not borrowing and has no Margin Cushion. The exact formula is [03 Schwab client, fixtures, and Sync](../../portfolio-risk/issues/03-schwab-client-and-sync.md)'s to settle.
- Not used: `buyingPower`, `availableFunds`, `sma`, `equityPercentage` (the glossary avoids those terms).

**Quotes and chains.**

- Option quote, keyed by OCC symbol: `quote.mark`, `bidPrice`, `askPrice`, `underlyingPrice`, `volatility` (percent: 15.5 is 15.5%), Greeks per share (`theta` per day, `vega` per vol point), `theoreticalOptionValue`, `quoteTime` in epoch milliseconds. `reference` has `contractType` C or P, `exerciseType` A or E, `settlementType` P or A, `multiplier`, `expirationType`, and `deliverables` such as "100 SPY".
- Equity quote `fundamental`: `divAmount` is the annual dividend in dollars, `divPayAmount` the dollars per payment, `divFreq` payments per year, `divYield` a percent, and `divExDate`, `nextDivExDate`, `divPayDate` ISO timestamps at midnight UTC. On a quarterly payer, `divAmount` = 4 × `divPayAmount`.
- Chain: one `interestRate` per response at the root, a percent, not one per expiry. `volatility` and `dividendYield` are percents. Each expiry key is `YYYY-MM-DD:days`, and each contract's `daysToExpiration` is whole calendar days with no time of day. `expirationDate` is the instant itself, at 21:00 UTC (4:00 pm ET), and `lastTradingDay` is epoch milliseconds.
- Daily price history: `candles` of `open`, `high`, `low`, `close`, `volume`, `datetime` in epoch milliseconds stamped 05:00 UTC (midnight US Central). A year is 252 candles.

**Index options.** None are held, so the positions payload shows nothing about them. The live runs in [14](14-schwab-option-price-cli.md) cover the format: `XSP   261218C00768000` and `SPXW  261218C07700000`, European (`exerciseType: E`), with `settlementType` telling AM from PM settlement.

**Schwab's IV against thinkorswim.** Not checked; it needs you at thinkorswim, and nothing in Sync depends on it. What is known: Schwab's `volatility` sits about 2 vol points below the IV of its own Mark ([15](15-rerun-analytical-probe-in-market-hours.md), [14](14-schwab-option-price-cli.md)), and the engine solves its own IV from the Mark ([ADR 0001](../../../docs/adr/0001-own-pricing-model.md)), so the gap does not reach any value the app shows.

**Rate source and day count.** The chain's single `interestRate` and whole-day `daysToExpiration` suggest a flat rate and a whole-day count; the engine uses the Treasury.gov curve and calendar minutes instead ([06](06-pricing-inputs-and-models.md)).
