import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

import { type PortfolioEntry, PortfolioDropdown } from './portfolio-dropdown.tsx'

const account: PortfolioEntry = {
  id: 'acct',
  kind: 'account',
  name: 'Schwab …001',
  sourceName: null,
  lastSyncedAt: '2026-10-26T14:50:00.000Z',
  nlv: 19_466.5,
  worst: -8_123.4,
  breach: true,
  tokenExpired: false,
}
const copy: PortfolioEntry = {
  id: 'sim',
  kind: 'simulated',
  name: 'Risk pass on Schwab …001',
  sourceName: 'Schwab …001',
  lastSyncedAt: null,
  nlv: 19_000,
  worst: -1_250,
  breach: false,
  tokenExpired: false,
}

function open(entries: PortfolioEntry[], activeId = 'acct') {
  const onPick = vi.fn<(id: string) => void>()
  const onCopy = vi.fn<() => void>()
  render(<PortfolioDropdown entries={entries} activeId={activeId} onPick={onPick} onCopy={onCopy} />)
  return { onPick, onCopy, user: userEvent.setup() }
}

test('the trigger names the active Portfolio and its kind', () => {
  open([account, copy], 'sim')

  expect(screen.getByRole('button', { name: /Simulated.*Risk pass on Schwab …001/ })).toBeInTheDocument()
})

test('opened, it lists Accounts and Simulated Portfolios apart, each with NLV and worst Shock P/L', async () => {
  const { user } = open([copy, account])

  await user.click(screen.getByRole('button', { name: /Schwab …001/ }))

  const accounts = screen.getByRole('group', { name: 'Accounts' })
  const simulated = screen.getByRole('group', { name: 'Simulated Portfolios' })
  const accountRow = within(accounts).getByRole('menuitem', { name: /Schwab …001/ })
  expect(accountRow).toHaveTextContent('$19,467')
  expect(accountRow).toHaveTextContent('−$8,123')
  expect(accountRow).toHaveTextContent(/synced/)
  const copyRow = within(simulated).getByRole('menuitem', { name: /Risk pass/ })
  expect(copyRow).toHaveTextContent('from Schwab …001')
  expect(copyRow).toHaveTextContent('−$1,250')
})

test('a breach shows a red dot, and a lapsed Schwab token an amber one', async () => {
  const { user } = open([account, copy, { ...account, id: 'other', name: 'Schwab …002', breach: false, tokenExpired: true }])

  await user.click(screen.getByRole('button', { name: /Schwab …001/ }))

  expect(screen.getByRole('menuitem', { name: /^over its Loss Threshold\s*Schwab …001/ })).toBeInTheDocument()
  expect(screen.getByRole('menuitem', { name: /^Schwab token expired\s*Schwab …002\s*token expired/ })).toBeInTheDocument()
  expect(screen.getByRole('menuitem', { name: /Risk pass/ })).not.toHaveAccessibleName(/Loss Threshold|token/)
})

test('picking a row switches to that Portfolio and closes the menu', async () => {
  const { user, onPick } = open([account, copy])

  await user.click(screen.getByRole('button', { name: /Schwab …001/ }))
  await user.click(screen.getByRole('menuitem', { name: /Risk pass/ }))

  expect(onPick).toHaveBeenCalledWith('sim')
  expect(screen.queryByRole('menu')).toBeNull()
})

test('the menu ends with Copy to a Simulated Portfolio', async () => {
  const { user, onCopy } = open([account, copy])

  await user.click(screen.getByRole('button', { name: /Schwab …001/ }))
  await user.click(screen.getByRole('menuitem', { name: /Copy .* to a Simulated Portfolio/ }))

  expect(onCopy).toHaveBeenCalledOnce()
})
