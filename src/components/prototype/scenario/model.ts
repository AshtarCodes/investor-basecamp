// PROTOTYPE (throwaway). A toy Black-Scholes engine and fixture so the Scenario and Compare
// variants show believable numbers. Not the pricing engine: no dividends, flat 4% rate, and
// the base value is the model's own, so a zero Shock is exactly zero.

export type PortfolioKind = 'account' | 'simulated'
export type IvMode = 'absolute' | 'proportional'

export type Leg = {
  id: string
  underlying: string
  label: string
  qty: number
  mult: number
  right?: 'C' | 'P'
  strike?: number
  days?: number // calendar days of remaining life today
  iv?: number // decimal
  hypothetical?: boolean
}

export type Underlying = { symbol: string; spot: number; beta: number }

export type Book = {
  kind: PortfolioKind
  name: string
  cash: number
  legs: Leg[]
  unpricedValue: number
}

export type Scenario = {
  name: string
  spyMoves: number[] // percent
  ivShifts: number[] // points or percent, by ivMode
  ivMode: IvMode
  daysForward: number
  betaOverrides: Record<string, number>
}

export type Shock = {
  spy: number
  iv: number
  total: number
  byUnderlying: Record<string, number>
  byLeg: Record<string, number>
  clamped: string[]
  expired: string[]
}

export type Result = {
  book: Book
  nlv: number
  shocks: Shock[]
  worst: Shock
  shockAt: (spy: number, iv: number) => Shock | undefined
}

export const UNDERLYINGS: Underlying[] = [
  { symbol: 'IREN', spot: 41.2, beta: 3.42 },
  { symbol: 'CIFR', spot: 8.14, beta: 2.88 },
  { symbol: 'ASST', spot: 1.18, beta: 1.95 },
  { symbol: 'SPY', spot: 690, beta: 1 },
  { symbol: 'SPX', spot: 6900, beta: 1 },
]

export const DEFAULT_SCENARIO: Scenario = {
  name: 'Market shock',
  spyMoves: [-20, -15, -10, -7.5, -5, -2.5, 0, 2.5, 5, 10, 15],
  ivShifts: [-10, -5, 0, 5, 10, 20],
  ivMode: 'absolute',
  daysForward: 0,
  betaOverrides: {},
}

export const PROPORTIONAL_IV_SHIFTS = [-50, -25, 0, 25, 50, 100]

export const LOSS_THRESHOLD_PERCENT = 12

export function accountBook(): Book {
  return {
    kind: 'account',
    name: 'Schwab IRA',
    cash: -6200,
    unpricedValue: 4132.8,
    legs: [
      { id: 'iren-shares', underlying: 'IREN', label: 'IREN shares', qty: 200, mult: 1 },
      { id: 'iren-sc', underlying: 'IREN', label: 'IREN 15 Jan 27 40 Call', qty: -2, mult: 100, right: 'C', strike: 40, days: 88, iv: 1.02 },
      { id: 'iren-lp', underlying: 'IREN', label: 'IREN 15 Jan 27 35 Put', qty: 2, mult: 100, right: 'P', strike: 35, days: 88, iv: 0.98 },
      { id: 'cifr-shares', underlying: 'CIFR', label: 'CIFR shares', qty: 500, mult: 1 },
      { id: 'asst-shares', underlying: 'ASST', label: 'ASST shares', qty: 1000, mult: 1 },
      { id: 'spy-shares', underlying: 'SPY', label: 'SPY shares', qty: 5, mult: 1 },
      { id: 'spx-put', underlying: 'SPX', label: 'SPX 15 Jan 27 5600 Put', qty: 1, mult: 100, right: 'P', strike: 5600, days: 88, iv: 0.164 },
    ],
  }
}

export function simulatedBook(): Book {
  const book = accountBook()
  return {
    ...book,
    kind: 'simulated',
    name: 'IRA + IREN hedge',
    legs: [
      ...book.legs,
      { id: 'iren-hedge', underlying: 'IREN', label: 'IREN 19 Feb 27 30 Put', qty: 5, mult: 100, right: 'P', strike: 30, days: 123, iv: 1.1, hypothetical: true },
    ],
  }
}

function cdf(x: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x))
  const d = 0.3989423 * Math.exp((-x * x) / 2)
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))))
  return x > 0 ? 1 - p : p
}

function optionPrice(right: 'C' | 'P', s: number, k: number, t: number, sigma: number) {
  const r = 0.04
  if (t <= 0) return right === 'C' ? Math.max(s - k, 0) : Math.max(k - s, 0)
  const d1 = (Math.log(s / k) + (r + (sigma * sigma) / 2) * t) / (sigma * Math.sqrt(t))
  const d2 = d1 - sigma * Math.sqrt(t)
  return right === 'C'
    ? s * cdf(d1) - k * Math.exp(-r * t) * cdf(d2)
    : k * Math.exp(-r * t) * cdf(-d2) - s * cdf(-d1)
}

function legValue(leg: Leg, spot: number, ivShift: number, scenario: Scenario, shocked: boolean) {
  if (!leg.right || !leg.strike || !leg.days || !leg.iv) return spot * leg.qty * leg.mult
  const days = shocked ? leg.days - scenario.daysForward : leg.days
  const sigma = shocked
    ? Math.max(
        0.01,
        scenario.ivMode === 'absolute' ? leg.iv + ivShift / 100 : leg.iv * (1 + ivShift / 100),
      )
    : leg.iv
  return optionPrice(leg.right, spot, leg.strike, days / 365, sigma) * leg.qty * leg.mult
}

export function betaFor(symbol: string, scenario: Scenario) {
  return scenario.betaOverrides[symbol] ?? UNDERLYINGS.find((u) => u.symbol === symbol)?.beta ?? 1
}

export function compute(book: Book, scenario: Scenario): Result {
  const spots = new Map(UNDERLYINGS.map((u) => [u.symbol, u.spot]))
  const base = new Map(book.legs.map((leg) => [leg.id, legValue(leg, spots.get(leg.underlying) ?? 0, 0, scenario, false)]))
  const nlv = book.cash + book.unpricedValue + [...base.values()].reduce((a, b) => a + b, 0)

  const shocks: Shock[] = []
  for (const iv of scenario.ivShifts) {
    for (const spy of scenario.spyMoves) {
      const shock: Shock = { spy, iv, total: 0, byUnderlying: {}, byLeg: {}, clamped: [], expired: [] }
      for (const leg of book.legs) {
        const raw = betaFor(leg.underlying, scenario) * spy
        const move = Math.max(raw, -99)
        if (move !== raw && !shock.clamped.includes(leg.underlying)) shock.clamped.push(leg.underlying)
        if (leg.days && leg.days - scenario.daysForward <= 0) shock.expired.push(leg.id)
        const spot = (spots.get(leg.underlying) ?? 0) * (1 + move / 100)
        // whole dollars, so server and client renders agree to the last digit
        const pnl = Math.round(legValue(leg, spot, iv, scenario, true) - (base.get(leg.id) ?? 0))
        shock.byLeg[leg.id] = pnl
        shock.byUnderlying[leg.underlying] = (shock.byUnderlying[leg.underlying] ?? 0) + pnl
        shock.total += pnl
      }
      shocks.push(shock)
    }
  }
  const worst = shocks.reduce((a, b) => (b.total < a.total ? b : a), shocks[0])
  return {
    book,
    nlv,
    shocks,
    worst,
    shockAt: (spy, iv) => shocks.find((s) => s.spy === spy && s.iv === iv),
  }
}

export function thresholdDollars(nlv: number, percent: number) {
  return (nlv * percent) / 100
}

export function breaches(shock: Shock, nlv: number, percent: number) {
  return shock.total < 0 && -shock.total > thresholdDollars(nlv, percent)
}

export function fmtUsd(n: number) {
  const abs = Math.abs(n).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
  return n < 0 ? `−${abs}` : n > 0 ? `+${abs}` : abs
}

export function fmtK(n: number) {
  const abs = Math.abs(n)
  const text = abs >= 1000 ? `${(abs / 1000).toFixed(1)}k` : abs.toFixed(0)
  return n < 0 ? `−${text}` : n > 0 ? `+${text}` : '0'
}

export function fmtMove(n: number) {
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}%`
}

export function fmtIv(n: number, mode: IvMode) {
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}${mode === 'absolute' ? ' pts' : '%'}`
}

export function pnlText(n: number) {
  return n > 0 ? 'text-emerald-700' : n < 0 ? 'text-red-700' : 'text-muted-foreground'
}

export function parseList(text: string) {
  const values = text
    .split(/[,\s]+/)
    .map((part) => Number(part.replace('−', '-').replace('%', '')))
    .filter((n) => Number.isFinite(n) && n > -100)
  return [...new Set(values)].toSorted((a, b) => a - b)
}

export type VariantProps = {
  scenario: Scenario
  setScenario: (next: Scenario) => void
  primary: Result
  secondary?: Result // present in Compare
  thresholdPercent: number
  setThresholdPercent: (n: number) => void
  betaAt?: BetaAt
  compareStyle?: CompareStyle
}

// PROTOTYPE switches: where the beta override lives, and how Compare shows the difference.
export type BetaAt = 'builder' | 'contributions'
export type CompareStyle = 'grids' | 'curves' | 'delta'
