import { expect, test } from '@playwright/test'

test('a signed-in session survives a reload', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/p\/[^/]+$/)
  await expect(page.getByText('e2e@example.com')).toBeVisible()
  const portfolio = page.url()

  await page.reload()

  await expect(page).toHaveURL(portfolio)
  await expect(page.getByText('e2e@example.com')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
})
