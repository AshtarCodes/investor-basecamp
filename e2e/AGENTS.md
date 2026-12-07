# Browser flows

Playwright covers a journey a user can take: navigation, forms, and a session that survives a reload. `playwright.config.ts` at the repo root points its `testDir` here and its `baseURL` at the app dev server.

A signed-in spec starts from storage state produced by the sign-in UI against the app's test database. The setup project signs in once and writes that state; later specs reuse the file. A spec that covers sign-in itself starts with an empty state instead (`test.use({ storageState: { cookies: [], origins: [] } })`) and signs in as `E2E_USER` (`support/user.ts`), the user the setup project creates.

The server runs on Schwab fixtures and offline. `support/no-outbound.ts` is preloaded into it, refuses every `fetch` off this machine, and appends its URL to `OUTBOUND_LOG` (`support/offline.ts`); the pricing worker reads a Treasury cache seeded from the engine's fixtures. A spec proves the server made no outside call by reading that log, and blocks the page's own with `context.route`.

One behavior, one spec. Assert what the user sees after the action. Vitest layers for the pieces of the flow stay in `tests/AGENTS.md`.

## Docs

Playwright: https://playwright.dev/docs/intro
