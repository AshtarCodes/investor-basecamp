// How the pages print money, moves and contracts. A negative amount keeps its sign on one line
// with a true minus (−), so it never wraps away from its number.

import { parseOcc } from '#/server/market/occ.ts'

const MINUS = '−'

function signed(n: number, body: string) {
  if (n > 0) return `+${body}`
  if (n < 0) return `${MINUS}${body}`
  return body
}

function dollars(n: number, cents: boolean) {
  const digits = cents ? 2 : 0
  const body = Math.abs(n).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
  return n < 0 ? `${MINUS}${body}` : body
}

/** Whole dollars: `$15,615`, `−$6,200`. */
export function usd(n: number) {
  return dollars(n, false)
}

/** Dollars and cents: `$41.20`. */
export function usdCents(n: number) {
  return dollars(n, true)
}

/** A P/L in dollars and cents with its sign: `+$1,370.00`, `−$387.00`. */
export function signedUsd(n: number) {
  return signed(n, usdCents(Math.abs(n)))
}

/** A P/L in whole dollars with its sign: `+$1,370`, `−$2,787`. */
export function signedWholeUsd(n: number) {
  return signed(Math.round(n), usd(Math.abs(n)))
}

/** A grid cell: whole dollars, thousands as `k`. */
export function compactUsd(n: number) {
  const abs = Math.abs(n)
  const body = abs >= 1000 ? `${(abs / 1000).toFixed(1)}k` : abs.toFixed(0)
  return body === '0' ? '0' : signed(n, body)
}

/** A percent with its sign, one decimal; an em dash for none. */
export function signedPercent(value: number | null) {
  if (value == null) return '—'
  return signed(value, `${Math.abs(value).toFixed(1)}%`)
}

/** The text color of a P/L. */
export function pnlClass(n: number) {
  if (n > 0) return 'text-emerald-700'
  if (n < 0) return 'text-red-700'
  return 'text-muted-foreground'
}

/** A SPY move in percent: `−7.5%`. */
export function formatMove(n: number) {
  return signed(n, `${Math.abs(n)}%`)
}

/** An IV Shift in volatility points (`absolute`) or a percent of the IV (`proportional`). */
export type IvShiftMode = 'absolute' | 'proportional'

/** An IV Shift in its unit: `+5 pts` (absolute) or `+25%` (proportional). */
export function formatIvShift(n: number, mode: IvShiftMode) {
  return signed(n, `${Math.abs(n)}${mode === 'absolute' ? ' pts' : '%'}`)
}

/** A Shock's name: `SPY −15% · IV +20 pts`. */
export function shockLabel(shock: { spyMove: number; ivShift: number }, mode: IvShiftMode) {
  return `SPY ${formatMove(shock.spyMove)} · IV ${formatIvShift(shock.ivShift, mode)}`
}

/** Numbers typed into a list (`-5, −2.5 10%`), sorted and deduplicated. */
export function parseList(text: string) {
  const values = text
    .split(/[,\s]+/)
    .filter(Boolean)
    .map((part) => Number(part.replace(MINUS, '-').replace('%', '')))
    .filter((n) => Number.isFinite(n))
  return [...new Set(values)].toSorted((a, b) => a - b)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** An OCC symbol as people read it, `IREN 15 Jan 27 35 Put`; anything else as it is. */
export function instrumentLabel(instrument: string) {
  const occ = parseOcc(instrument)
  if (!occ) return instrument
  const [year, month, day] = occ.expiry.split('-')
  return `${occ.root} ${Number(day)} ${MONTHS[Number(month) - 1]} ${year.slice(2)} ${occ.strike} ${occ.right === 'call' ? 'Call' : 'Put'}`
}

/** A time of day, `2:49 PM`, in the reader's zone. */
export function clockTime(iso: string | null | undefined) {
  if (!iso) return ''
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

/** A date and time, `Oct 26, 2:49 PM`. */
export function dateTime(iso: string | null | undefined) {
  if (!iso) return ''
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}
