import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

import { type BuilderProps, ScenarioBuilder } from './builder.tsx'

function setup(overrides: Partial<BuilderProps> = {}) {
  const props: BuilderProps = {
    scenario: {
      name: 'Market shock',
      spyMoves: [-20, -10, 0, 10],
      ivShifts: [-5, 0, 5],
      ivShiftMode: 'absolute',
      daysForward: 0,
    },
    betas: {
      IREN: { beta: 2.71, source: 'computed' },
      SATA: { beta: 1.8, source: 'override' },
      SPY: { beta: 1, source: 'computed' },
      $XSP: { beta: 1, source: 'computed' },
    },
    onEdit: vi.fn<BuilderProps['onEdit']>(),
    onBeta: vi.fn<BuilderProps['onBeta']>(),
    ...overrides,
  }
  render(<ScenarioBuilder {...props} />)
  return { props, user: userEvent.setup() }
}

test('the builder has one beta input per Underlying, not SPY or an index', () => {
  setup()

  expect(screen.getByRole('spinbutton', { name: 'IREN beta' })).toHaveValue(2.71)
  expect(screen.getByRole('spinbutton', { name: 'SATA beta' })).toHaveValue(1.8)
  expect(screen.queryByRole('spinbutton', { name: 'SPY beta' })).toBeNull()
  expect(screen.queryByRole('spinbutton', { name: '$XSP beta' })).toBeNull()
})

test('typing a beta overrides it for the Scenario', async () => {
  const { user, props } = setup()

  const iren = screen.getByRole('spinbutton', { name: 'IREN beta' })
  await user.clear(iren)
  await user.type(iren, '4{Enter}')

  expect(props.onBeta).toHaveBeenCalledExactlyOnceWith('IREN', 4)
})

test('an unchanged or empty beta is not sent', async () => {
  const { user, props } = setup()

  const iren = screen.getByRole('spinbutton', { name: 'IREN beta' })
  await user.click(iren)
  await user.tab()
  await user.clear(iren)
  await user.tab()

  expect(props.onBeta).not.toHaveBeenCalled()
  expect(iren).toHaveValue(2.71)
})

test('an overridden beta is marked and resets to the regression', async () => {
  const { user, props } = setup()

  expect(screen.getByRole('spinbutton', { name: 'SATA beta' })).toHaveAccessibleDescription('overridden')
  expect(screen.getByRole('spinbutton', { name: 'IREN beta' })).not.toHaveAccessibleDescription('overridden')
  expect(screen.queryByRole('button', { name: /Reset IREN beta/ })).toBeNull()

  await user.click(screen.getByRole('button', { name: 'Reset SATA beta to the 1-year regression' }))

  expect(props.onBeta).toHaveBeenCalledExactlyOnceWith('SATA', null)
})

test('a removed chip edits the SPY moves', async () => {
  const { user, props } = setup()

  await user.click(screen.getByRole('button', { name: 'Remove SPY move −10%' }))

  expect(props.onEdit).toHaveBeenCalledExactlyOnceWith({ spyMoves: [-20, 0, 10] })
})

test('an IV Shift typed into the chips is added in order', async () => {
  const { user, props } = setup()

  await user.type(screen.getByRole('textbox', { name: 'Add IV Shifts' }), '10, −10{Enter}')

  expect(props.onEdit).toHaveBeenCalledExactlyOnceWith({ ivShifts: [-10, -5, 0, 5, 10] })
})
