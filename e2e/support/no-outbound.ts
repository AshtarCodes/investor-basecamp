// Preloaded into the e2e dev server with `node --import`, so the server cannot reach the network.
// Every `fetch` to a host other than this machine is refused and its URL appended to the file
// `E2E_OUTBOUND_LOG` names; a spec reads that file to prove the flow made no such call. The
// Schwab client's transport is `globalThis.fetch`, so a call to api.schwabapi.com lands here.

import { appendFileSync } from 'node:fs'

const log = process.env.E2E_OUTBOUND_LOG
if (!log) throw new Error('E2E_OUTBOUND_LOG must name the file that records refused requests')

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])
const realFetch = globalThis.fetch

globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input)
  if (!LOOPBACK.has(url.hostname)) {
    appendFileSync(log, `${url.href}\n`)
    throw new TypeError(`e2e: the server may not reach ${url.origin}`)
  }
  return realFetch(input, init)
}
