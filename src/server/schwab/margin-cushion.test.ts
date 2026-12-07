import { expect, test } from 'vitest'

import { marginCushion } from './margin-cushion.ts'

test('a borrowing Account: the percent NLV can fall before equity meets the maintenance requirement', () => {
  // The fixture's second Account. Marginable value 4,518.89 + 3,250.40 =
  // 7,769.29 carries a 4,083.79 requirement (52.563%). It can fall 917.22
  // before equity (3,601.67) equals the requirement: 6.75% of NLV 13,590.89.
  const cushion = marginCushion({
    netLiquidationValue: 13590.89,
    cash: -3250.4,
    schwabEquity: 4518.89,
    maintenanceRequirement: 4083.79,
  })

  expect(cushion).toBeCloseTo(6.7488, 4)
})

test('an Account that is not borrowing has no Margin Cushion', () => {
  expect(
    marginCushion({
      netLiquidationValue: 19466.5,
      cash: 412.66,
      schwabEquity: 17772.5,
      maintenanceRequirement: 7500.85,
    }),
  ).toBeNull()
})

test('an Account already below its requirement has a negative Margin Cushion', () => {
  expect(
    marginCushion({
      netLiquidationValue: 10000,
      cash: -5000,
      schwabEquity: 9000,
      maintenanceRequirement: 9100,
    }),
  ).toBeLessThan(0)
})
