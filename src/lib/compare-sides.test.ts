import { describe, expect, it } from 'vitest'

import { compareSides, pickScenario } from './compare-sides.ts'

const account = { id: 'acct', name: 'Schwab …001', sourcePortfolioId: null }
const other = { id: 'acct2', name: 'Schwab …002', sourcePortfolioId: null }
const copy = { id: 'copy', name: 'Risk-reduction pass on Schwab …001', sourcePortfolioId: 'acct' }
const later = { id: 'copy2', name: 'Copy of Schwab …001', sourcePortfolioId: 'acct' }
const portfolios = [account, other, copy, later]

describe('compareSides', () => {
  it('puts the source first and its copy second, from either Portfolio', () => {
    const fromCopy = compareSides(portfolios, 'copy', 'acct')
    const fromAccount = compareSides(portfolios, 'acct', 'copy')

    expect(fromCopy).toMatchObject({ first: account, second: copy, active: 'second' })
    expect(fromAccount).toMatchObject({ first: account, second: copy, active: 'first' })
  })

  it('makes `with` the second Portfolio when neither is copied from the other', () => {
    expect(compareSides(portfolios, 'acct', 'acct2')).toMatchObject({ first: account, second: other, active: 'first' })
    expect(compareSides(portfolios, 'copy', 'acct2')).toMatchObject({ first: copy, second: other, active: 'first' })
  })

  it("defaults `with` to a Simulated Portfolio's source", () => {
    expect(compareSides(portfolios, 'copy', undefined)).toMatchObject({ first: account, second: copy })
  })

  it("defaults an Account's `with` to the last Simulated Portfolio copied from it", () => {
    expect(compareSides(portfolios, 'acct', undefined)).toMatchObject({ first: account, second: later })
  })

  it('defaults to any other Portfolio when none is related, and ignores an unknown `with`', () => {
    expect(compareSides(portfolios, 'acct2', 'gone')).toMatchObject({ first: other, second: account })
  })

  it('has nothing to compare for an unknown Portfolio', () => {
    expect(compareSides(portfolios, 'gone', 'acct')).toBeNull()
  })
})

describe('pickScenario', () => {
  const scenarios = [{ id: 's1' }, { id: 's2' }]

  it('picks the asked-for Scenario, else the first', () => {
    expect(pickScenario(scenarios, 's2')).toEqual({ id: 's2' })
    expect(pickScenario(scenarios, 'gone')).toEqual({ id: 's1' })
    expect(pickScenario(scenarios, undefined)).toEqual({ id: 's1' })
    expect(pickScenario([], 's1')).toBeUndefined()
  })
})
