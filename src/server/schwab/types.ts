// Schwab Trader API payloads, typed from the fields seen in real captures
// (`.local/schwab/captures/`, facts in the map's "Pull real Schwab payloads").
// Every field the app does not depend on is optional; Schwab sends more.

/** `/trader/v1/accounts/accountNumbers`: every later account call takes the hash. */
export interface SchwabAccountNumber {
  accountNumber: string
  hashValue: string
}

interface SchwabInstrument {
  /** `EQUITY`, `OPTION`, `MUTUAL_FUND`, `CASH_EQUIVALENT`, `FIXED_INCOME`, ... */
  assetType: string
  /** Ticker, or the 21-character OCC symbol for an option (`IREN  270115C00025000`). */
  symbol: string
  cusip?: string
  description?: string
  /** For an option: `VANILLA`, `BINARY`, `BARRIER`. */
  type?: string
  putCall?: 'CALL' | 'PUT'
  /** For an option: its Underlying, `$XSP` style for an index. */
  underlyingSymbol?: string
  netChange?: number
}

export interface SchwabPosition {
  /** Non-negative. Contracts for options, shares otherwise. */
  longQuantity: number
  /** Non-negative: a short Position has `longQuantity` 0 and this positive. */
  shortQuantity: number
  /** Per share, always positive, long and short alike. */
  averagePrice: number
  /** Signed: negative for a short. */
  marketValue: number
  maintenanceRequirement?: number
  instrument: SchwabInstrument
  settledLongQuantity?: number
  settledShortQuantity?: number
  averageLongPrice?: number
  averageShortPrice?: number
  taxLotAverageLongPrice?: number
  taxLotAverageShortPrice?: number
  longOpenProfitLoss?: number
  shortOpenProfitLoss?: number
  currentDayProfitLoss?: number
  currentDayProfitLossPercentage?: number
  currentDayCost?: number
}

interface SchwabBalances {
  /** Net Liquidation Value: Σ marketValue + cashBalance + marginBalance. */
  liquidationValue: number
  cashBalance: number
  /** Negative while borrowing: the margin owed. */
  marginBalance: number
  /** Net Liquidation Value less long option value (options are not marginable). */
  equity: number
  maintenanceRequirement: number
  maintenanceCall: number
  /** Reported on `initialBalances` and `projectedBalances`; not always on `currentBalances`. */
  isInCall?: boolean
  longOptionMarketValue?: number
  shortOptionMarketValue?: number
  longMarketValue?: number
  longMarginValue?: number
  mutualFundValue?: number
}

interface SchwabSecuritiesAccount {
  /** `MARGIN` on every captured Account; it does not tell an IRA from a taxable one. */
  type: string
  accountNumber: string
  positions?: SchwabPosition[]
  initialBalances?: Partial<SchwabBalances> & { accountValue?: number }
  currentBalances: SchwabBalances
  projectedBalances?: { isInCall?: boolean; maintenanceCall?: number }
}

/** One entry of `/trader/v1/accounts?fields=positions`. */
export interface SchwabAccount {
  securitiesAccount: SchwabSecuritiesAccount
  aggregatedBalance?: { liquidationValue?: number; currentLiquidationValue?: number }
}

/** The `quote` block of `/marketdata/v1/quotes`. Option Greeks are per share. */
interface SchwabQuoteFields {
  mark?: number
  bidPrice?: number
  askPrice?: number
  lastPrice?: number
  closePrice?: number
  netChange?: number
  /** Epoch milliseconds. */
  quoteTime?: number
  tradeTime?: number
  /** Options only. */
  underlyingPrice?: number
  /** Options only: percent, 15.5 is 15.5%. */
  volatility?: number
  delta?: number
  gamma?: number
  /** Per day. */
  theta?: number
  /** Per vol point. */
  vega?: number
  rho?: number
  theoreticalOptionValue?: number
  openInterest?: number
  totalVolume?: number
}

/** The `reference` block. The contract fields are set on an option quote. */
interface SchwabQuoteReference {
  description?: string
  cusip?: string
  contractType?: 'C' | 'P'
  /** `A` American, `E` European. */
  exerciseType?: 'A' | 'E'
  /** `P` PM-settled, `A` AM-settled. */
  settlementType?: 'P' | 'A'
  multiplier?: number
  strikePrice?: number
  /** The Underlying's symbol, `$XSP` style for an index. */
  underlying?: string
  underlyingAssetType?: string
  /** `100 SPY`, `100 $XSP(Cash)`. */
  deliverables?: string
  expirationType?: string
  expirationYear?: number
  expirationMonth?: number
  expirationDay?: number
  daysToExpiration?: number
  /** Epoch milliseconds. */
  lastTradingDay?: number
}

/** The `fundamental` block of an equity or index quote. */
export interface SchwabFundamental {
  /** Annual dividend, dollars. */
  divAmount?: number
  /** Dollars per payment. */
  divPayAmount?: number
  /** Payments per year. */
  divFreq?: number
  /** Percent. */
  divYield?: number
  /** ISO timestamps at midnight UTC. */
  divExDate?: string
  nextDivExDate?: string
  divPayDate?: string
  nextDivPayDate?: string
}

export interface SchwabQuote {
  /** `EQUITY`, `OPTION`, `INDEX`, ... */
  assetMainType: string
  assetSubType?: string
  symbol: string
  quote?: SchwabQuoteFields
  reference?: SchwabQuoteReference
  fundamental?: SchwabFundamental
}

export type QuoteField = 'quote' | 'fundamental' | 'extended' | 'reference' | 'regular'

/** One contract row of a chain. Percents and per-share values as on a quote. */
interface SchwabChainContract {
  putCall: 'CALL' | 'PUT'
  /** OCC symbol. */
  symbol: string
  description?: string
  bid: number | null
  ask: number | null
  last: number | null
  mark: number | null
  closePrice?: number | null
  quoteTimeInLong?: number
  tradeTimeInLong?: number
  volatility?: number | null
  delta?: number | null
  gamma?: number | null
  theta?: number | null
  vega?: number | null
  rho?: number | null
  theoreticalOptionValue?: number | null
  openInterest?: number
  totalVolume?: number
  strikePrice: number
  /** The instant, at 21:00 UTC for a PM-settled contract. */
  expirationDate: string
  /** Whole calendar days. */
  daysToExpiration: number
  expirationType?: string
  lastTradingDay?: number
  multiplier: number
  settlementType?: 'P' | 'A'
  exerciseType?: 'A' | 'E'
  deliverableNote?: string
  optionRoot?: string
  inTheMoney?: boolean
  nonStandard?: boolean
  mini?: boolean
}

/** Keyed by `YYYY-MM-DD:days`, then by strike (`"25.0"`). */
type SchwabExpDateMap = Record<string, Record<string, SchwabChainContract[]>>

/** `/marketdata/v1/chains`. */
export interface SchwabChain {
  symbol: string
  status: string
  isIndex?: boolean
  assetMainType?: string
  underlyingPrice?: number | null
  /** One rate per response, a percent. */
  interestRate?: number | null
  volatility?: number | null
  dividendYield?: number | null
  numberOfContracts?: number
  underlying?: {
    symbol: string
    mark?: number
    bid?: number
    ask?: number
    last?: number
    quoteTime?: number
  } | null
  callExpDateMap: SchwabExpDateMap
  putExpDateMap: SchwabExpDateMap
}

interface SchwabCandle {
  open: number
  high: number
  low: number
  close: number
  volume: number
  /** Epoch milliseconds, stamped 05:00 UTC for a daily candle. */
  datetime: number
}

/** `/marketdata/v1/pricehistory`. A year of daily candles is about 252. */
export interface SchwabPriceHistory {
  symbol: string
  empty: boolean
  candles: SchwabCandle[]
}
