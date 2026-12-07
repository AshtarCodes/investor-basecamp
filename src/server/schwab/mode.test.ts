import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test, vi } from 'vitest'

import { getSchwabClient, schwabModeFrom } from './mode.ts'

// The Keychain is read through the `security` command. Every way to start a
// process throws here, and is watched.
vi.mock('node:child_process', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  return Object.fromEntries(
    Object.entries(original).map(([name, value]) => [
      name,
      typeof value === 'function'
        ? vi.fn<() => never>(() => {
            throw new Error(`child_process.${name} was called`)
          })
        : value,
    ]),
  )
})

test('SCHWAB_MODE defaults to fixture, and only production forces live', () => {
  expect(schwabModeFrom({})).toBe('fixture')
  expect(schwabModeFrom({ SCHWAB_MODE: 'live' })).toBe('live')
  expect(schwabModeFrom({ SCHWAB_MODE: 'fixture', NODE_ENV: 'production' })).toBe('live')
  expect(() => schwabModeFrom({ SCHWAB_MODE: 'Live' })).toThrow(/SCHWAB_MODE/)
})

test('the fixture client never touches the Keychain', async () => {
  const childProcess = await import('node:child_process')
  const client = getSchwabClient()

  expect(client.mode).toBe('fixture')
  await client.accountNumbers()
  await client.accounts()
  await client.quotes(['IREN', 'IREN  270115C00035000'])
  await client.chain({ symbol: 'IREN' })
  await client.priceHistory({ symbol: 'SPY' })

  const called = Object.entries(childProcess)
    .filter(([, value]) => vi.isMockFunction(value) && value.mock.calls.length > 0)
    .map(([name]) => name)
  expect(called).toEqual([])
})

test('no Schwab order endpoint, and no method but GET, appears in src/server/schwab', () => {
  const dir = import.meta.dirname
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(
    (file) => /\.(ts|json)$/.test(file) && !file.endsWith('.test.ts'),
  )
  expect(files).toContain('client.ts')

  const offending = files.filter((file) => {
    const text = readFileSync(join(dir, file), 'utf8')
    return (
      /orders|previewOrder|placeOrder|replaceOrder|cancelOrder/i.test(text) ||
      /method\s*:\s*['"`](?!GET['"`])/i.test(text)
    )
  })
  expect(offending).toEqual([])
})
