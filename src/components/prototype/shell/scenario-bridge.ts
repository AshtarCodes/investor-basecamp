// PROTOTYPE (throwaway). Joins the shell's Portfolios to the Scenario prototype's toy engine, so the
// worst Shock on the Inspector is the same number the Scenario and Compare views show.

import {
  accountBook,
  compute,
  fmtIv,
  fmtMove,
  simulatedBook,
  type Book,
  type Scenario,
} from '#/components/prototype/scenario/model.ts'
import type { Entry } from './model.ts'

function baseBook(entry: Entry, entries: Entry[]): Book {
  if (entry.id === 'ira') return accountBook()
  if (entry.id === 'ira-hedge') return simulatedBook()
  if (entry.id === 'brokerage') {
    const book = accountBook()
    return {
      ...book,
      cash: 12400,
      unpricedValue: 0,
      legs: book.legs.filter((leg) => leg.underlying === 'SPY' || leg.underlying === 'SPX'),
    }
  }
  if (entry.id === 'ira-trim') {
    const book = accountBook()
    return {
      ...book,
      legs: book.legs.map((leg) => (leg.id === 'iren-shares' ? { ...leg, qty: 100 } : leg)),
    }
  }
  // A copy made in the shell starts as its source's Book. Hypothetical Trades added afterwards
  // exist only in the Inspector, not in this toy Book.
  const source = entries.find((e) => e.id === entry.source)
  return source ? baseBook(source, entries) : accountBook()
}

export function bookFor(entry: Entry, entries: Entry[]): Book {
  return { ...baseBook(entry, entries), name: entry.view.name, kind: entry.view.kind }
}

/** The entry with its Shock numbers replaced by the Scenario engine's. Positions the Book doesn't know keep their own. */
export function syncEntry(entry: Entry, entries: Entry[], scenario: Scenario): Entry {
  const result = compute(bookFor(entry, entries), scenario)
  const { worst } = result
  let extra = 0
  const groups = entry.view.groups.map((group) => {
    const legs = result.book.legs.filter((leg) => leg.underlying === group.symbol)
    const positions = group.positions.map((position, index) => {
      const leg = legs[index]
      const pnl = leg ? worst.byLeg[leg.id] : undefined
      return pnl === undefined ? position : { ...position, shockPnl: pnl }
    })
    const added = group.positions
      .slice(legs.length)
      .reduce((sum, position) => sum + position.shockPnl, 0)
    extra += added
    return {
      ...group,
      positions,
      worstShockPnl: (worst.byUnderlying[group.symbol] ?? 0) + added,
    }
  })
  return {
    ...entry,
    view: {
      ...entry.view,
      groups,
      worstScenario: {
        name: scenario.name,
        shock: `SPY ${fmtMove(worst.spy)} · IV ${fmtIv(worst.iv, scenario.ivMode)} · ${scenario.daysForward}d`,
        pnl: worst.total + extra,
      },
    },
  }
}
