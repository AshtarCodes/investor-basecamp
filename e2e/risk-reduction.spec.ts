import { readFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'

import { OUTBOUND_LOG } from './support/offline.ts'
import { E2E_USER } from './support/user.ts'

// The v1 flow on Schwab fixtures (spec slice 7): sign in, find the Account's worst Shock over its
// Loss Threshold in Scenario, start a risk-reduction pass, add an IREN put by OCC symbol, and see
// that breach clear in Compare's difference grid.

// Signs in from a clean browser, as the account the setup project created.
test.use({ storageState: { cookies: [], origins: [] } })

const ACCOUNT = 'Schwab …001'
const PASS = `Risk-reduction pass on ${ACCOUNT}`
// The Account's Snapshot NLV in the fixtures is 19,466.50. A fresh copy is worth what its Account
// is, but from today's marks rather than Schwab's: 19,466.495, half a cent under, so it rounds down.
const ACCOUNT_NLV = '$19,467'
const COPY_NLV = '$19,466'
const PRICING = { timeout: 30_000 }

test('a breach found in Scenario clears in Compare after a risk-reduction pass adds a put', async ({
  page,
  context,
}) => {
  // The page may reach only this app; the stylesheet's Google Fonts request is refused with the
  // rest. The server's own calls are checked against its log at the end.
  const offMachine: string[] = []
  await context.route(
    (url) => url.hostname !== 'localhost',
    (route) => {
      offMachine.push(route.request().url())
      return route.abort('blockedbyclient')
    },
  )

  await test.step('sign in and land on the Account', async () => {
    await page.goto('/sign-in')
    await page.waitForLoadState('networkidle')
    await page.getByLabel('Email').fill(E2E_USER.email)
    await page.getByLabel('Password').fill(E2E_USER.password)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()

    await expect(page).toHaveURL(/\/p\/[^/]+$/)
    const holdings = page.getByRole('complementary', { name: 'Holdings' })
    await expect(holdings.getByRole('heading', { name: ACCOUNT, exact: true })).toBeVisible()
    await expect(holdings.getByText('Account', { exact: true })).toBeVisible()
  })
  const accountUrl = page.url()

  const views = page.getByRole('navigation', { name: 'Views' })
  const worstShock = page.getByRole('region', { name: 'Worst Shock' })
  let worstLabel = ''

  await test.step('open Scenario and add an IV Shift of −20 pts', async () => {
    await views.getByRole('button', { name: 'Scenario' }).click()
    await expect(views.getByRole('button', { name: 'Scenario' })).toHaveAttribute('aria-current', 'page')

    const add = page.getByLabel('Add IV Shifts')
    await add.fill('-20')
    await add.press('Enter')

    await expect(page.getByRole('button', { name: 'Remove IV Shift −20 pts' })).toBeVisible()
    // The edit is sent after a pause and priced again: its row's Shocks appear once it is.
    await expect(page.getByRole('button', { name: /^SPY −20% · IV −20 pts: / })).toBeVisible(PRICING)
  })

  await test.step('set a Loss Threshold of 10% of NLV and see the worst Shock breach it', async () => {
    const threshold = page.getByLabel('Loss Threshold, percent of Net Liquidation Value')
    await threshold.fill('10')
    await threshold.press('Enter')

    await expect(worstShock.getByText('over threshold')).toBeVisible(PRICING)
    await expect(page.getByText(/^[1-9]\d* of 77 Shocks breach$/)).toBeVisible()
    // `SPY −20% · IV +20 pts`, say: Compare's cell for this Shock is checked at the end.
    worstLabel = (await worstShock.locator('b').first().textContent()) ?? ''
    expect(worstLabel).toMatch(/^SPY [−+]?\d+(\.\d+)?% · IV [−+]?\d+ pts$/)
  })

  await test.step('start a risk-reduction pass from the Account', async () => {
    await views.getByRole('button', { name: 'Portfolio' }).click()
    await expect(page).toHaveURL(accountUrl)
    await expect(page.getByLabel('Net Liquidation Value', { exact: true })).toHaveText(ACCOUNT_NLV)
    await page.getByRole('button', { name: 'Start risk-reduction pass' }).click()

    await expect(page).toHaveURL(/\/p\/[^/]+\/compare\?/)
    await expect(page.getByRole('heading', { name: PASS, exact: true })).toBeVisible()
    // A fresh copy breaches where its Account does: nothing changes, nothing clears.
    const difference = page.getByRole('table', { name: `Difference (${PASS} − ${ACCOUNT})` })
    await expect(difference.getByRole('button', { name: `${worstLabel}: $0`, exact: true })).toBeVisible(PRICING)
    await expect(page.getByText(/ · \d+ cleared/)).toHaveCount(0)
  })

  await test.step('add 10 IREN Jan 2027 25 puts by OCC symbol', async () => {
    await views.getByRole('button', { name: 'Portfolio' }).click()
    // A fresh copy is worth what its Account is.
    const nlv = page.getByLabel('Net Liquidation Value', { exact: true })
    await expect(nlv).toHaveText(COPY_NLV)
    await page.getByRole('button', { name: 'Add Position ⌘K' }).click()
    const dialog = page.getByRole('dialog', { name: 'Add Position' })
    await dialog.getByLabel('Contract or symbol').fill('IREN 270115P00025000')
    await dialog.getByLabel('Quantity').fill('10')
    await dialog.getByRole('button', { name: /^Add IREN 15 Jan 27 25 Put/ }).click()

    await expect(dialog).toBeHidden()
    await expect(page.getByRole('listitem', { name: 'IREN 15 Jan 27 25 Put' })).toBeVisible(PRICING)
    // Bought at its Mark, 4.43: Cash (412.66) pays the 4,430, so NLV holds.
    await expect(page.getByRole('complementary', { name: 'Holdings' }).getByText('−$4,017')).toBeVisible()
    await expect(nlv).toHaveText(COPY_NLV)
  })

  await test.step("see the Account's worst breach clear in Compare's difference grid", async () => {
    await views.getByRole('button', { name: 'Compare' }).click()

    const difference = page.getByRole('table', { name: `Difference (${PASS} − ${ACCOUNT})` })
    await expect(
      difference.getByRole('button', { name: new RegExp(`^${escapeRegExp(worstLabel)}: \\+.*, breach cleared in ${escapeRegExp(PASS)}$`) }),
    ).toBeVisible(PRICING)
    await expect(page.getByText(/ · [1-9]\d* cleared/)).toBeVisible()
  })

  // No call to Schwab from the page, and none off this machine at all from the server.
  expect(offMachine.filter((url) => /(^|\.)schwab(api)?\.com$/.test(new URL(url).hostname))).toEqual([])
  expect(readFileSync(OUTBOUND_LOG, 'utf8')).toBe('')
})

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
