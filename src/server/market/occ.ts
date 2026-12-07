// The 21-character OCC option symbol, as Schwab prints it: the root padded to six characters,
// YYMMDD, C or P, then the strike in thousandths over eight digits (`IREN  270115C00035000`).
// The app's own copy of `tools/schwab`'s `occ.py` (spec decision 1).

const OCC = /^(?<root>[A-Z]{1,5}[0-9]?) *(?<ymd>\d{6})(?<right>[CP])(?<strike>\d{8})$/
const OCC_LENGTH = 21

export interface OccSymbol {
  symbol: string
  /** The root, its padding stripped: `IREN`, `XSP`, `SPXW`. */
  root: string
  /** `YYYY-MM-DD`. */
  expiry: string
  strike: number
  right: 'call' | 'put'
}

/** The OCC symbol's parts, or undefined when it is not one. */
export function parseOcc(symbol: string): OccSymbol | undefined {
  const match = symbol.length === OCC_LENGTH ? OCC.exec(symbol) : null
  if (!match?.groups) return undefined
  const { root, ymd, right, strike } = match.groups
  const expiry = `20${ymd.slice(0, 2)}-${ymd.slice(2, 4)}-${ymd.slice(4)}`
  // An impossible date (2027-02-30) does not survive a round trip through Date.
  if (Number.isNaN(Date.parse(expiry)) || new Date(expiry).toISOString().slice(0, 10) !== expiry) {
    return undefined
  }
  return {
    symbol,
    root,
    expiry,
    strike: Number(strike) / 1000,
    right: right === 'C' ? 'call' : 'put',
  }
}
