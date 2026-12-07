import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

import { DifferenceGrid, type GridSide } from './grid.tsx'

// Two SPY moves by two IV Shifts, grid order IV outer, SPY inner, as the Shock list gives them.
const spyMoves = [-20, 0]
const ivShifts = [0, 10]

function side(name: string, totals: number[], breaching: boolean[]): GridSide {
  const shocks = ivShifts.flatMap((ivShift) => spyMoves.map((spyMove) => ({ spyMove, ivShift })))
  return {
    name,
    shocks: shocks.map((shock, i) => ({ ...shock, total: totals[i], breaches: { portfolio: breaching[i] } })),
  }
}

const account = side('Schwab …001', [-9_000, 0, -7_000, 400], [true, false, true, false])
const pass = side('Risk pass', [-4_000, -150, -7_500, 250], [false, false, true, false])
const difference = [
  { spyMove: -20, ivShift: 0, total: 5_000 },
  { spyMove: 0, ivShift: 0, total: -150 },
  { spyMove: -20, ivShift: 10, total: -500 },
  { spyMove: 0, ivShift: 10, total: -150 },
]

function setup() {
  const onSelect = vi.fn<(shock: { spyMove: number; ivShift: number }) => void>()
  render(
    <DifferenceGrid
      first={account}
      second={pass}
      difference={difference}
      spyMoves={spyMoves}
      ivShifts={ivShifts}
      ivShiftMode="absolute"
      selected={{ spyMove: 0, ivShift: 0 }}
      onSelect={onSelect}
    />,
  )
  return { onSelect, user: userEvent.setup() }
}

test('the difference grid is the second Portfolio less the first, Shock by Shock', () => {
  setup()

  const grid = screen.getByRole('table', { name: 'Difference (Risk pass − Schwab …001)' })
  expect(within(grid).getByRole('button', { name: /^SPY −20% · IV 0 pts: \+\$5,000/ })).toHaveTextContent('+5.0k')
  expect(within(grid).getByRole('button', { name: /^SPY 0% · IV \+10 pts: −\$150/ })).toHaveTextContent('−150')
})

test('a Shock that breaches on one side only says which, and the counts head the grid', () => {
  setup()

  expect(screen.getByRole('button', { name: /^SPY −20% · IV 0 pts:.*breach cleared in Risk pass/ })).toBeInTheDocument()
  // Both sides breach at SPY −20%, IV +10: nothing cleared there.
  expect(screen.getByRole('button', { name: /^SPY −20% · IV \+10 pts/ })).not.toHaveAccessibleName(/cleared|new breach/)
  expect(screen.getByText('Breaches: Schwab …001 2 · Risk pass 1 · 1 cleared')).toBeInTheDocument()
})

test('a Shock breaching only in the second Portfolio is a new breach', () => {
  const onSelect = vi.fn<(shock: { spyMove: number; ivShift: number }) => void>()
  render(
    <DifferenceGrid
      first={pass}
      second={account}
      difference={difference.map((d) => ({ ...d, total: -d.total }))}
      spyMoves={spyMoves}
      ivShifts={ivShifts}
      ivShiftMode="absolute"
      selected={{ spyMove: 0, ivShift: 0 }}
      onSelect={onSelect}
    />,
  )

  expect(screen.getByRole('button', { name: /^SPY −20% · IV 0 pts:.*new breach in Schwab …001/ })).toBeInTheDocument()
  expect(screen.getByText('Breaches: Risk pass 1 · Schwab …001 2 · 1 new')).toBeInTheDocument()
})

test('clicking a cell selects that Shock', async () => {
  const { user, onSelect } = setup()

  await user.click(screen.getByRole('button', { name: /^SPY −20% · IV \+10 pts/ }))

  expect(onSelect).toHaveBeenCalledWith({ spyMove: -20, ivShift: 10 })
})
