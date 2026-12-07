/** A Snapshot's Margin Cushion inputs, as Sync stores them. */
interface MarginInputs {
  netLiquidationValue: number
  /** Signed: negative is margin owed. */
  cash: number
  /** Schwab's `equity`: NLV less long option value. */
  schwabEquity: number | null
  maintenanceRequirement: number | null
}

/**
 * The Margin Cushion in percent: how far Net Liquidation Value can fall before
 * a margin call. Null when the Account is not borrowing.
 *
 * Marginable value is Schwab's equity plus the margin owed, and it carries the
 * maintenance requirement at today's ratio. With the loan fixed, a fall F in
 * marginable value meets the call when equity − F = ratio × (marginable − F),
 * so F = (equity − requirement) / (1 − ratio), shown as a percent of NLV. It
 * assumes the fall comes from marginable holdings at today's requirement
 * ratio; long option value is outside it.
 *
 * At or below the requirement it is the shortfall instead, negative: equity −
 * requirement as a percent of NLV. (Then the ratio can reach 1 or more, where
 * the fall formula divides by zero or flips sign.)
 */
export function marginCushion({
  netLiquidationValue,
  cash,
  schwabEquity,
  maintenanceRequirement,
}: MarginInputs): number | null {
  if (cash >= 0 || schwabEquity === null || maintenanceRequirement === null) return null
  if (schwabEquity <= maintenanceRequirement) {
    return (100 * (schwabEquity - maintenanceRequirement)) / netLiquidationValue
  }
  // Equity above the requirement and a loan keep the ratio under 1.
  const marginable = schwabEquity - cash
  const ratio = maintenanceRequirement / marginable
  const fall = (schwabEquity - maintenanceRequirement) / (1 - ratio)
  return (100 * fall) / netLiquidationValue
}
