// Generates `protocol.gen.ts`, the TypeScript types of the pricing worker's protocol, from the
// engine's committed JSON Schemas (ADR 0007). Run `pnpm pricing:types` after
// `pnpm --filter pricing-engine schema`; `protocol-types.test.ts` fails while the file is stale.
//
// The two worker schemas hold every type the server sends or reads: `price-request` and
// `price-result` are their `PriceRequest` and `PriceResult` definitions.

import { readFile, writeFile } from 'node:fs/promises'

import { compile } from 'json-schema-to-typescript'
import type { JSONSchema } from 'json-schema-to-typescript'

const SCHEMA_DIR = new URL('../../../packages/pricing-engine/schema/', import.meta.url)
export const PROTOCOL_TYPES_FILE = new URL('./protocol.gen.ts', import.meta.url)

const BANNER = `// Generated from packages/pricing-engine/schema/worker-*.schema.json by \`pnpm pricing:types\`.
// Do not edit.`

// The generator needs one root schema and emits definitions the root does not reach only when
// the root is an object, so the two schemas hang off an empty object that is removed after.
const ROOT = 'PricingProtocol'

type Schema = JSONSchema & { $defs?: Record<string, JSONSchema> }

async function readSchema(name: string): Promise<Schema> {
  const schema: Schema = JSON.parse(await readFile(new URL(name, SCHEMA_DIR), 'utf8'))
  return schema
}

// Property titles would each become a named alias (`Id3`, `Valuation2`), and a `$ref` with a
// sibling such as `default` would become a copy of the referenced type, so both are dropped.
function plain(schema: JSONSchema): JSONSchema {
  const text = JSON.stringify(schema, (key, value: unknown) => {
    if (key === 'title' && typeof value === 'string') return undefined
    if (typeof value === 'object' && value !== null && '$ref' in value) return { $ref: value.$ref }
    return value
  })
  const stripped: JSONSchema = JSON.parse(text)
  return stripped
}

function named(name: string, schema: JSONSchema): JSONSchema {
  return { ...plain(schema), title: name }
}

function definitions(request: Schema, response: Schema): Record<string, JSONSchema> {
  const merged: Record<string, JSONSchema> = {}
  for (const { $defs = {} } of [request, response]) {
    for (const [name, raw] of Object.entries($defs)) {
      const definition = named(name, raw)
      if (name in merged && JSON.stringify(merged[name]) !== JSON.stringify(definition)) {
        throw new Error(`the worker schemas define ${name} differently`)
      }
      merged[name] = definition
    }
  }
  const { $defs: _request, ...requestRoot } = request
  const { $defs: _response, ...responseRoot } = response
  return {
    ...merged,
    WorkerRequest: named('WorkerRequest', requestRoot),
    WorkerResponse: named('WorkerResponse', responseRoot),
  }
}

/** The text of `protocol.gen.ts`, from the committed schemas. */
export async function renderProtocolTypes(): Promise<string> {
  const request = await readSchema('worker-request.schema.json')
  const response = await readSchema('worker-response.schema.json')
  const schema: Schema = {
    title: ROOT,
    type: 'object',
    properties: {},
    additionalProperties: false,
    $defs: definitions(request, response),
  }
  const text = await compile(schema, ROOT, {
    additionalProperties: false,
    bannerComment: BANNER,
    unreachableDefinitions: true,
    style: { semi: false, singleQuote: true, trailingComma: 'all', printWidth: 100 },
  })
  const root = `\nexport interface ${ROOT} {}\n`
  if (!text.includes(root)) throw new Error(`the generated types have no empty ${ROOT}`)
  return text
    .replace(root, '')
    .replaceAll(
      new RegExp(
        `\\n \\*\\n \\* This interface was referenced by \`${ROOT}\`'s JSON-Schema\\n \\* via the \`definition\` "\\w+"\\.`,
        'g',
      ),
      '',
    )
    .replaceAll(
      new RegExp(
        `/\\*\\*\\n \\* This interface was referenced by \`${ROOT}\`'s JSON-Schema\\n \\* via the \`definition\` "\\w+"\\.\\n \\*/\\n`,
        'g',
      ),
      '',
    )
}

if (import.meta.main) {
  await writeFile(PROTOCOL_TYPES_FILE, await renderProtocolTypes())
}
