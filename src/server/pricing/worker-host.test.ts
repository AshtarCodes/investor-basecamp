import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, expect, test, vi } from 'vitest'

import { PricingError, createWorkerHost } from './worker-host.ts'
import type { WorkerHost } from './worker-host.ts'

// A stand-in for `pricing-worker`, speaking its JSON-lines protocol. Each request line is
// answered by the next action in `plan`, counted across every process the host spawns, so a
// test can make the first attempt fail and the retry succeed. `starts` does the same for each
// spawn: `ready`, or `exit` before the ready line. The journal records what the host did.
const FAKE_WORKER = String.raw`
const fs = require('node:fs')
const readline = require('node:readline')
const { plan, starts = [], journal, readyDelayMs = 0, onSigterm = 'exit0' } =
  JSON.parse(process.env.FAKE_WORKER)
const log = (entry) => fs.appendFileSync(journal, JSON.stringify(entry) + '\n')
const seen = () => fs.readFileSync(journal, 'utf8').split('\n').filter(Boolean).map(JSON.parse)
const spawn = seen().filter((e) => e.event === 'spawn').length
log({ event: 'spawn', spawn, pid: process.pid })
if (onSigterm === 'exit0') {
  process.on('SIGTERM', () => { log({ event: 'sigterm', spawn }); process.exit(0) })
}
const send = (message) => process.stdout.write(JSON.stringify(message) + '\n')
let ready = false
if ((starts[spawn] ?? 'ready') === 'exit') process.exit(3)
setTimeout(() => {
  ready = true
  send({ type: 'ready', pid: process.pid, workers: 1, protocol: 1 })
}, readyDelayMs)
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const request = JSON.parse(line)
  const index = seen().filter((e) => e.event === 'request').length
  log({ event: 'request', spawn, index, ready, request })
  const action = plan[index] ?? 'ok'
  const result = { spawn, index, type: request.type }
  const fail = (code) => send({ id: request.id, ok: false, error: { code, message: code } })
  if (action === 'ok') send({ id: request.id, ok: true, result })
  if (action === 'stale-then-ok') {
    send({ id: 'someone-else', ok: true, result: { stale: true } })
    send({ id: request.id, ok: true, result })
  }
  if (action === 'internal' || action === 'model_error') fail(action)
  if (action === 'ok-then-exit') { send({ id: request.id, ok: true, result }); process.exit(0) }
  if (action === 'die') process.exit(1)
  if (action === 'hang') {
    // Like 'uv run' over the Python worker: the hung process has a child of its own.
    const child = require('node:child_process').spawn(
      process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
    log({ event: 'child', spawn, pid: child.pid })
  }
})
`

type Action = 'ok' | 'stale-then-ok' | 'internal' | 'model_error' | 'die' | 'ok-then-exit' | 'hang'
interface Fake {
  plan?: Action[]
  starts?: ('ready' | 'exit')[]
  readyDelayMs?: number
  onSigterm?: 'exit0' | 'default'
}
interface Entry {
  event: 'spawn' | 'request' | 'sigterm' | 'child'
  spawn: number
  pid?: number
  index?: number
  ready?: boolean
  request?: { id: string | number; type: string }
}

const hosts: WorkerHost[] = []
const journals: string[] = []
afterEach(async () => {
  await Promise.all(hosts.splice(0).map((host) => host.stop()))
  for (const dir of journals.splice(0)) rmSync(dir, { recursive: true })
  vi.restoreAllMocks()
})

function fakeHost(fake: Fake = {}, options: { requestTimeoutMs?: number } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fake-worker-'))
  journals.push(dir)
  const journal = join(dir, 'journal.jsonl')
  writeFileSync(journal, '')
  const host = createWorkerHost({
    command: process.execPath,
    args: ['-e', FAKE_WORKER],
    env: { ...process.env, FAKE_WORKER: JSON.stringify({ plan: [], ...fake, journal }) },
    ...options,
  })
  hosts.push(host)
  const entries = (): Entry[] =>
    readFileSync(journal, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line): Entry => JSON.parse(line))
  const spawns = () => entries().filter((entry) => entry.event === 'spawn')
  const requests = () => entries().filter((entry) => entry.event === 'request')
  return { host, entries, spawns, requests }
}

function isRunning(pid: number | undefined): boolean {
  if (pid === undefined) throw new Error('no pid recorded')
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

// The host logs each worker death and restart; tests that cause one keep it out of the output.
function quietErrors() {
  return vi.spyOn(console, 'error').mockImplementation(() => {})
}

const RATE = { valuation: '2026-10-24T14:00:00Z', expiry: '2027-01-22', fallback_percent: 4.043 }
const FORWARD = {
  root: 'SPXW',
  expiry: '2026-12-18',
  strike: 5100,
  valuation: '2026-12-01T15:00:00Z',
  call_mark: 60,
  put_mark: 50,
  rate: 0.043,
}

test('a request waits for the ready line, then gets its result', async () => {
  const { host, requests } = fakeHost({ readyDelayMs: 200 })
  await expect(host.request('rate', RATE)).resolves.toEqual({ spawn: 0, index: 0, type: 'rate' })
  const [request] = requests()
  expect(request?.ready).toBe(true)
  expect(request?.request).toMatchObject({ type: 'rate', ...RATE })
})

test('a response is matched to its request by id, and a stray one is ignored', async () => {
  quietErrors()
  const { host } = fakeHost({ plan: ['stale-then-ok', 'ok'] })
  await expect(host.request('rate', RATE)).resolves.toEqual({ spawn: 0, index: 0, type: 'rate' })
  await expect(host.request('forward', FORWARD)).resolves.toEqual({
    spawn: 0,
    index: 1,
    type: 'forward',
  })
})

test('requests made together are sent one at a time, in order, each with its own id', async () => {
  const { host, requests } = fakeHost()
  const results = await Promise.all([
    host.request('rate', RATE),
    host.request('forward', FORWARD),
    host.request('rate', RATE),
  ])
  expect(results).toEqual([
    { spawn: 0, index: 0, type: 'rate' },
    { spawn: 0, index: 1, type: 'forward' },
    { spawn: 0, index: 2, type: 'rate' },
  ])
  expect(new Set(requests().map((entry) => entry.request?.id)).size).toBe(3)
})

test('an internal error is retried once on the same worker', async () => {
  const { host, spawns } = fakeHost({ plan: ['internal', 'ok'] })
  await expect(host.request('rate', RATE)).resolves.toEqual({ spawn: 0, index: 1, type: 'rate' })
  expect(spawns()).toHaveLength(1)
})

test("a second internal error is the request's, and is not retried again", async () => {
  const { host, requests } = fakeHost({ plan: ['internal', 'internal', 'ok'] })
  const failed = host.request('rate', RATE)
  await expect(failed).rejects.toBeInstanceOf(PricingError)
  await expect(failed).rejects.toMatchObject({ code: 'internal' })
  expect(requests()).toHaveLength(2)
  await expect(host.request('rate', RATE)).resolves.toMatchObject({ index: 2 })
})

test('an error other than internal is not retried', async () => {
  const { host, requests } = fakeHost({ plan: ['model_error'] })
  await expect(host.request('forward', FORWARD)).rejects.toMatchObject({ code: 'model_error' })
  expect(requests()).toHaveLength(1)
})

test('a worker that dies mid-request is restarted and the request retried once', async () => {
  quietErrors()
  const { host, spawns } = fakeHost({ plan: ['die', 'ok'] })
  await expect(host.request('rate', RATE)).resolves.toEqual({ spawn: 1, index: 1, type: 'rate' })
  expect(spawns()).toHaveLength(2)
})

test('a request whose worker dies twice fails, and the next request restarts it', async () => {
  quietErrors()
  const { host, requests } = fakeHost({ plan: ['die', 'die', 'ok'] })
  await expect(host.request('rate', RATE)).rejects.toMatchObject({ code: 'worker_failed' })
  expect(requests()).toHaveLength(2)
  await expect(host.request('rate', RATE)).resolves.toEqual({ spawn: 2, index: 2, type: 'rate' })
})

test('a worker that died while idle is restarted without using the retry', async () => {
  quietErrors()
  const { host, spawns } = fakeHost({ plan: ['ok-then-exit', 'internal', 'ok'] })
  await host.request('rate', RATE)
  await vi.waitFor(() => expect(isRunning(spawns()[0]?.pid)).toBe(false))
  await expect(host.request('rate', RATE)).resolves.toEqual({ spawn: 1, index: 2, type: 'rate' })
  expect(spawns()).toHaveLength(2)
})

test('a worker that hangs is killed with its children, restarted, and the request retried', async () => {
  quietErrors()
  const { host, entries, spawns } = fakeHost({ plan: ['hang', 'ok'] }, { requestTimeoutMs: 300 })
  await expect(host.request('rate', RATE)).resolves.toEqual({ spawn: 1, index: 1, type: 'rate' })
  const child = entries().find((entry) => entry.event === 'child')
  await vi.waitFor(() => {
    expect(isRunning(spawns()[0]?.pid)).toBe(false)
    expect(isRunning(child?.pid)).toBe(false)
  })
})

test('a worker that exits before its ready line is started once more, not twice', async () => {
  quietErrors()
  const once = fakeHost({ starts: ['exit'] })
  await expect(once.host.request('rate', RATE)).resolves.toMatchObject({ spawn: 1 })
  const twice = fakeHost({ starts: ['exit', 'exit'] })
  await expect(twice.host.request('rate', RATE)).rejects.toMatchObject({ code: 'worker_failed' })
  expect(twice.spawns()).toHaveLength(2)
})

test('stop sends SIGTERM, waits for the exit, and refuses later requests', async () => {
  const errors = quietErrors()
  const { host, entries, spawns } = fakeHost()
  await host.request('rate', RATE)
  await host.stop()
  expect(entries().some((entry) => entry.event === 'sigterm')).toBe(true)
  expect(isRunning(spawns()[0]?.pid)).toBe(false)
  expect(errors).not.toHaveBeenCalled()
  await expect(host.request('rate', RATE)).rejects.toMatchObject({ code: 'worker_failed' })
  expect(spawns()).toHaveLength(1)
})

test('a worker killed by the SIGTERM itself (exit -15) is a clean stop', async () => {
  const errors = quietErrors()
  const { host, spawns } = fakeHost({ onSigterm: 'default' })
  await host.request('rate', RATE)
  await host.stop()
  expect(isRunning(spawns()[0]?.pid)).toBe(false)
  expect(errors).not.toHaveBeenCalled()
})

test('stopping a host that never started spawns nothing', async () => {
  const { host, spawns } = fakeHost()
  await host.stop()
  expect(spawns()).toHaveLength(0)
})
