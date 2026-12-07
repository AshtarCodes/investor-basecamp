import { expect, test as setup } from '@playwright/test'

import { E2E_USER } from './support/user.ts'

setup('create an account through the sign-in page', async ({ page }) => {
  await page.goto('/sign-in')
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: /create one/i }).click()
  await page.getByLabel('Email').fill(E2E_USER.email)
  await page.getByLabel('Password').fill(E2E_USER.password)
  await page.getByRole('button', { name: 'Create account' }).click()

  await expect(page).toHaveURL(/\/p\/[^/]+$/)
  await expect(page.getByText(E2E_USER.email)).toBeVisible()
  await page.context().storageState({ path: 'e2e/.auth/user.json' })
})
