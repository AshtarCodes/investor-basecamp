// Generated from packages/pricing-engine/schema/worker-*.schema.json by `pnpm pricing:types`.
// Do not edit.

export type WorkerRequest =
  PriceMessage | BatchMessage | RateMessage | DividendsMessage | ForwardMessage
export type WorkerResponse = Ready | Success | Failure
/**
 * A base request with a Mark, and the Shocks to price it under.
 */
export interface BatchContract {
  request: PriceRequest
  shocks: Shock[]
}
/**
 * Price one contract at a valuation moment, or solve its Mark-implied IV and price at that.
 *
 * Give `volatility` to price at a known σ, or `mark` to solve the Mark-implied IV.
 */
export interface PriceRequest {
  borrow_rate?: Sourced
  continuous_yield?: Sourced
  contract: Contract
  cross_check?: boolean
  dividends?: CashDividend[]
  forward?: Sourced | null
  greeks?: boolean
  hard_to_borrow?: boolean
  mark?: Sourced | null
  numerics?: Numerics
  rate: Sourced
  spot: Sourced
  valuation: string
  volatility?: Sourced | null
}
/**
 * A number and where it came from. Every input to a price names its source.
 */
export interface Sourced {
  from: string
  value: number
}
export interface Contract {
  exercise: 'american' | 'european'
  expiry: string
  right: 'call' | 'put'
  root: string
  strike: number
}
/**
 * A cash dividend per share. It drops the spot at 09:30 America/New_York on `ex_date`.
 */
export interface CashDividend {
  amount: number
  ex_date: string
  from: string
}
/**
 * Numerical settings. The defaults suit a single price; use 50 by 100 for a Shock grid.
 */
export interface Numerics {
  clock_days?: number
  spot_steps?: number
  time_steps?: number
  tree_steps?: number
}
/**
 * One cell of a Scenario, for one contract's Underlying.
 *
 * `spot_move` is that Underlying's Beta-weighted Move, which the caller has already worked out,
 * as a fraction of spot (-0.05 is down 5%). `iv_shift` is added to the contract's IV
 * as a decimal (0.02 is 2 vol points) in `absolute` mode, or scales it (0.25 is +25%) in
 * `proportional` mode. `days_forward` is calendar days.
 */
export interface Shock {
  days_forward: number
  iv_shift: number
  spot_move: number
}
/**
 * Price many contracts over their Shocks. `numerics` replaces each request's own numerics.
 */
export interface BatchMessage {
  contracts: BatchContract[]
  id: string | number
  iv_shift_mode: 'absolute' | 'proportional'
  numerics?: Numerics
  type: 'batch'
}
/**
 * The cash dividends from the New York date of `valuation` to the expiry
 * (`project_dividends`). The fields are Schwab's quote fundamentals, already parsed.
 */
export interface DividendsMessage {
  div_freq: number
  div_pay_amount: number
  div_yield: number
  expiry: string
  id: string | number
  next_div_ex_date: string | null
  type: 'dividends'
  valuation: string
}
/**
 * The put-call parity forward (`parity_forward`) from a call and a put Mark at one strike,
 * over the Remaining life from `valuation` to the contract's Settlement instant.
 */
export interface ForwardMessage {
  call_mark: number
  expiry: string
  id: string | number
  put_mark: number
  rate: number
  root: string
  strike: number
  type: 'forward'
  valuation: string
}
/**
 * Price one contract: a `PriceRequest` with the request id and type beside its fields.
 */
export interface PriceMessage {
  borrow_rate?: Sourced
  continuous_yield?: Sourced
  contract: Contract
  cross_check?: boolean
  dividends?: CashDividend[]
  forward?: Sourced | null
  greeks?: boolean
  hard_to_borrow?: boolean
  id: string | number
  mark?: Sourced | null
  numerics?: Numerics
  rate: Sourced
  spot: Sourced
  type: 'price'
  valuation: string
  volatility?: Sourced | null
}
/**
 * The Treasury rate for an expiry (`TreasuryCurves.rate`) on the New York date of
 * `valuation`. `fallback_percent` is Schwab's chain `interestRate`, used with no curve.
 */
export interface RateMessage {
  expiry: string
  fallback_percent: number | null
  id: string | number
  type: 'rate'
  valuation: string
}
/**
 * One entry per contract of the request, in order.
 */
export interface BatchResult {
  contracts: (PricedContract | FailedContract)[]
}
/**
 * `prices[i]` is the per-share price under `shocks[i]`; `shock_flags` lists only the Shocks
 * whose price carries a flag the base's `flags` do not (`expired`, `dividend_not_in_life`).
 *
 * `iv` is the Mark-implied IV. With none (`iv.value` is null), every Shock keeps the model's value
 * at the lowest σ plus the residual, ignores the IV Shift, and `flags` includes `no_iv`.
 */
export interface PricedContract {
  flags: ('hard_to_borrow' | 'no_iv' | 'dividend_not_in_life' | 'expired')[]
  iv: ImpliedVolatility
  ok: true
  prices: number[]
  shock_flags: ShockFlags[]
}
/**
 * The Mark-implied IV as a decimal, or why there is none.
 *
 * `residual` is the Mark minus the model value at the lowest σ bound; it is set only when
 * there is no IV, and ADR 0001 carries it unchanged under Shocks.
 */
export interface ImpliedVolatility {
  reason: ('at_or_below_intrinsic' | 'no_bracket') | null
  residual: number | null
  value: number | null
}
/**
 * The flags on one Shock, by its index in the contract's `shocks`.
 */
export interface ShockFlags {
  flags: ('hard_to_borrow' | 'no_iv' | 'dividend_not_in_life' | 'expired')[]
  shock: number
}
export interface FailedContract {
  error: WorkerError
  ok: false
}
export interface WorkerError {
  code:
    | 'invalid_json'
    | 'invalid_request'
    | 'unknown_type'
    | 'model_error'
    | 'rate_unavailable'
    | 'internal'
  message: string
}
export interface CrossCheck {
  difference: number
  model: 'leisen_reimer'
  price: number
  steps: number
}
/**
 * The rule that projected the dividends, and the dividends. `rolled_forward` is set when
 * Schwab's next ex-date was already past, so the schedule starts at a later quarter.
 */
export interface DividendsResult {
  dividends: CashDividend[]
  rolled_forward: boolean
  rule:
    | 'quarterly-from-next-ex-date'
    | 'none'
    | 'none-before-expiry'
    | 'needs-continuous-yield'
    | 'unsupported-frequency'
    | 'missing-ex-date'
}
/**
 * `id` is null when the line had no readable id.
 */
export interface Failure {
  error: WorkerError
  id: string | number | null
  ok: false
}
/**
 * Bump-and-reprice sensitivities: vega per vol point, theta per day, rho per rate point.
 */
export interface Greeks {
  delta: number
  gamma: number
  rho: number
  theta: number
  vega: number
}
/**
 * A price and the inputs that produced it. `price` is null when there is no Mark-implied IV.
 */
export interface PriceResult {
  cross_check: CrossCheck | null
  flags: ('hard_to_borrow' | 'no_iv' | 'dividend_not_in_life' | 'expired')[]
  greeks: Greeks | null
  inputs: PricedInputs
  iv: ImpliedVolatility | null
  model:
    | 'black_scholes_merton'
    | 'black_76'
    | 'american_closed_form'
    | 'american_fd_cash_drop'
    | 'intrinsic'
  price: number | null
  remaining_life_years: number
  settlement_instant: string
}
/**
 * The request's inputs, echoed with their provenance. `volatility` is the σ priced at.
 */
export interface PricedInputs {
  borrow_rate: Sourced
  continuous_yield: Sourced
  dividends: CashDividend[]
  forward: Sourced | null
  rate: Sourced
  spot: Sourced
  volatility: Sourced | null
}
/**
 * A continuous rate as a decimal, with its source. `curve_date` is null for the fallback.
 */
export interface RateQuote {
  curveDate: string | null
  from: string
  value: number
}
/**
 * The first line on stdout, printed once the worker can price without further start-up cost.
 */
export interface Ready {
  pid: number
  protocol: 1
  type: 'ready'
  workers: number
}
/**
 * `result` is a `PriceResult` for `price`, a `BatchResult` for `batch`, a `RateQuote` for
 * `rate`, a `DividendsResult` for `dividends` and a `Sourced` forward for `forward`.
 */
export interface Success {
  id: string | number
  ok: true
  result: PriceResult | BatchResult | RateQuote | DividendsResult | Sourced
}
