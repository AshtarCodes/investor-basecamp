// The server's side of the pricing worker protocol (ADR 0007, `packages/pricing-engine/AGENTS.md`
// under "The worker"): spawn the worker, wait for its ready line, send one request at a time,
// match each response by `id`, restart a dead worker and retry a request once, and stop it with
// SIGTERM.

import { spawn } from 'node:child_process'
import type { ChildProcessByStdio } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'

import type {
  BatchResult,
  DividendsResult,
  Failure,
  PriceResult,
  RateQuote,
  Sourced,
  Success,
  WorkerError,
  WorkerRequest,
  WorkerResponse,
} from './protocol.gen.ts'

/** The result each request type answers with. */
interface WorkerResults {
  price: PriceResult
  batch: BatchResult
  rate: RateQuote
  dividends: DividendsResult
  forward: Sourced
}

type RequestType = WorkerRequest['type']

/** A request's fields, without the `id` and `type` the host adds. */
type RequestBody<T extends RequestType> = Omit<Extract<WorkerRequest, { type: T }>, 'id' | 'type'>

/** A response line to a request of type `T`. */
type Reply<T extends RequestType> = (Omit<Success, 'result'> & { result: WorkerResults[T] }) | Failure

/**
 * A request that failed. `code` is the worker's error code, or `worker_failed` when the worker
 * could not be started, died or hung on both attempts, or was stopped.
 */
export class PricingError extends Error {
  readonly code: WorkerError['code'] | 'worker_failed'

  constructor(code: PricingError['code'], message: string) {
    super(message)
    this.name = 'PricingError'
    this.code = code
  }
}

interface WorkerHostOptions {
  command: string
  args: readonly string[]
  cwd?: string
  env?: NodeJS.ProcessEnv
  /** How long a start may take to print the ready line. `uv run` may sync the venv first. */
  readyTimeoutMs?: number
  /** How long a request may take before the worker is treated as hung, killed and restarted. */
  requestTimeoutMs?: number
  /** How long `stop` waits after SIGTERM before it kills the worker. */
  stopTimeoutMs?: number
}

export interface WorkerHost {
  /** Rejects with a `PricingError`. */
  request<T extends RequestType>(type: T, body: RequestBody<T>): Promise<WorkerResults[T]>
  /** SIGTERM the worker and wait for it to exit. Requests after this are refused. */
  stop(): Promise<void>
}

const PROTOCOL_VERSION = 1

/** The worker went away (an exit, a failed spawn, a hang), so this attempt has no answer. */
class WorkerGone extends Error {}

type Child = ChildProcessByStdio<Writable, Readable, null>

interface Exit {
  code: number | null
  signal: NodeJS.Signals | null
}

// A stop is clean on exit code 0, or on death by the SIGTERM the host sent: the worker exits -15
// when the signal lands before its handler is installed. Through `uv run` that is code 0 once the
// handler is in, 143 (128 + 15) while QuantLib imports, and the signal itself before uv has
// started the worker.
function isCleanStop({ code, signal }: Exit): boolean {
  return code === 0 || code === 128 + 15 || signal === 'SIGTERM'
}

function describeExit({ code, signal }: Exit): string {
  return signal ? `signal ${signal}` : `exit code ${code}`
}

interface Waiter<T> {
  resolve: (value: T) => void
  reject: (error: WorkerGone) => void
}

/** One spawned worker process. */
class Connection {
  readonly ready: Promise<void>
  readonly exited: Promise<Exit>
  private alive = true
  private readyWaiter: Waiter<void> | null = null
  private waiting: (Waiter<string> & { id: number }) | null = null

  constructor(
    private readonly child: Child,
    readyTimeoutMs: number,
  ) {
    this.ready = new Promise<void>((resolve, reject) => {
      this.readyWaiter = { resolve, reject }
    })
    const timer = setTimeout(() => {
      this.fail(new WorkerGone(`the pricing worker printed no ready line in ${readyTimeoutMs} ms`))
    }, readyTimeoutMs)
    const clear = () => clearTimeout(timer)
    this.ready.then(clear, clear)
    this.exited = new Promise<Exit>((resolve) => {
      child.once('exit', (code, signal) => {
        this.gone(new WorkerGone(`the pricing worker ended with ${describeExit({ code, signal })}`))
        resolve({ code, signal })
      })
      child.once('error', (error) => {
        this.gone(new WorkerGone(`the pricing worker failed: ${error.message}`))
        if (child.pid === undefined) resolve({ code: null, signal: null }) // it never started
      })
    })
    child.stdin.on('error', () => {}) // a write to a dead worker; its exit reports the failure
    createInterface({ input: child.stdout }).on('line', (line) => this.read(line))
  }

  get isAlive(): boolean {
    return this.alive
  }

  /** The response line to the request `line` with this `id`. */
  send(id: number, line: string, timeoutMs: number): Promise<string> {
    if (!this.alive) return Promise.reject(new WorkerGone('the pricing worker is not running'))
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.fail(new WorkerGone(`the pricing worker did not answer request ${id} in ${timeoutMs} ms`))
      }, timeoutMs)
      const settle = () => {
        clearTimeout(timer)
        this.waiting = null
      }
      this.waiting = {
        id,
        resolve: (answer) => {
          settle()
          resolve(answer)
        },
        reject: (error) => {
          settle()
          reject(error)
        },
      }
      this.child.stdin.write(`${line}\n`)
    })
  }

  /** SIGTERM, then SIGKILL if the worker has not exited within `timeoutMs`. */
  async stop(timeoutMs: number): Promise<Exit> {
    if (this.child.exitCode !== null || this.child.signalCode !== null) return this.exited
    this.child.kill('SIGTERM')
    const timer = setTimeout(() => this.child.kill('SIGKILL'), timeoutMs)
    const exit = await this.exited
    clearTimeout(timer)
    return exit
  }

  private read(line: string) {
    let message: WorkerResponse
    try {
      message = JSON.parse(line)
    } catch {
      console.error(`pricing worker: unreadable line ignored: ${line.slice(0, 200)}`)
      return
    }
    if (this.readyWaiter) {
      if (!('type' in message)) {
        this.fail(new WorkerGone('the pricing worker answered before its ready line'))
      } else if (message.protocol !== PROTOCOL_VERSION) {
        this.fail(new WorkerGone(`the pricing worker speaks protocol ${String(message.protocol)}`))
      } else {
        this.readyWaiter.resolve()
        this.readyWaiter = null
      }
      return
    }
    // One request is in flight, so a failure with no readable id is that request's.
    const id = 'type' in message ? undefined : message.id
    if (this.waiting && (id === this.waiting.id || id === null)) {
      this.waiting.resolve(line)
    } else {
      console.error(`pricing worker: unexpected line ignored: ${line.slice(0, 200)}`)
    }
  }

  /** The worker is unusable: fail whatever waits on it, and kill it. */
  private fail(error: WorkerGone) {
    this.gone(error)
    this.child.kill('SIGKILL')
  }

  private gone(error: WorkerGone) {
    this.alive = false
    this.readyWaiter?.reject(error)
    this.readyWaiter = null
    this.waiting?.reject(error)
  }
}

/**
 * A host for one pricing worker, started on the first request. Requests run one at a time, in
 * order. A request that meets an `internal` error or a dead or hung worker is retried once, on a
 * restarted worker if needed; a second failure is the request's.
 */
export function createWorkerHost(options: WorkerHostOptions): WorkerHost {
  const { readyTimeoutMs = 120_000, requestTimeoutMs = 120_000, stopTimeoutMs = 5_000 } = options
  let connection: Connection | null = null
  let stopped = false
  let nextId = 1
  let queue: Promise<unknown> = Promise.resolve()

  async function running(): Promise<Connection> {
    if (!connection?.isAlive) {
      const child = spawn(options.command, options.args, {
        cwd: options.cwd,
        env: options.env,
        stdio: ['pipe', 'pipe', 'inherit'],
      })
      connection = new Connection(child, readyTimeoutMs)
    }
    await connection.ready
    return connection
  }

  async function run<T extends RequestType>(type: T, body: RequestBody<T>): Promise<WorkerResults[T]> {
    let failure = new PricingError('worker_failed', 'the request was not sent')
    for (let tries = 0; tries < 2; tries += 1) {
      if (stopped) throw new PricingError('worker_failed', 'the pricing worker was stopped')
      const id = nextId++
      let reply: Reply<T>
      try {
        const worker = await running()
        reply = JSON.parse(await worker.send(id, JSON.stringify({ ...body, id, type }), requestTimeoutMs))
      } catch (error) {
        if (!(error instanceof WorkerGone)) throw error
        if (!stopped) console.error(`pricing worker: ${error.message}`)
        failure = new PricingError('worker_failed', error.message)
        continue
      }
      if (reply.ok) return reply.result
      failure = new PricingError(reply.error.code, reply.error.message)
      if (reply.error.code !== 'internal') break
    }
    throw failure
  }

  return {
    request(type, body) {
      const result = queue.then(() => run(type, body))
      queue = result.catch(() => {})
      return result
    },
    async stop() {
      stopped = true
      const current = connection
      connection = null
      if (!current) return
      const exit = await current.stop(stopTimeoutMs)
      if (!isCleanStop(exit)) console.error(`pricing worker: stopped with ${describeExit(exit)}`)
    },
  }
}
