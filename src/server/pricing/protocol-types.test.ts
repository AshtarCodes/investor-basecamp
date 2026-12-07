import { readFile } from 'node:fs/promises'

import { expect, test } from 'vitest'

import { PROTOCOL_TYPES_FILE, renderProtocolTypes } from './generate-protocol-types.ts'

test('the committed protocol types match the engine schemas', async () => {
  const committed = await readFile(PROTOCOL_TYPES_FILE, 'utf8')
  expect(committed, 'protocol.gen.ts is stale: run `pnpm pricing:types`').toBe(
    await renderProtocolTypes(),
  )
})
