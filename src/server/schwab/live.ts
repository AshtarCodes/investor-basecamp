import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { createSchwabClient, type SchwabClient, SchwabReconnectError } from './client.ts'

// The CLI (`pnpm schwab`, tools/schwab) owns the Schwab login and the one
// Keychain item holding the OAuth tokens. The app only reads that item; it
// never refreshes or writes it (ADR 0006), so only one process rotates the
// refresh token. An expired access token comes back as a 401.
const KEYCHAIN_SERVICE = 'investor-basecamp'
const KEYCHAIN_ACCOUNT = 'schwab'

/** Reads the CLI's access token from the macOS Keychain. Never logs it. */
async function readKeychainAccessToken(): Promise<string> {
  let blob: string
  try {
    const { stdout } = await promisify(execFile)('security', [
      'find-generic-password',
      '-a',
      KEYCHAIN_ACCOUNT,
      '-s',
      KEYCHAIN_SERVICE,
      '-w',
    ])
    blob = stdout.trim()
  } catch {
    // No item, a locked Keychain, or not macOS: all need `pnpm schwab login`.
    throw new SchwabReconnectError('no-token')
  }
  let tokens: unknown
  try {
    tokens = JSON.parse(blob)
  } catch {
    tokens = undefined
  }
  if (
    typeof tokens === 'object' &&
    tokens !== null &&
    'access_token' in tokens &&
    typeof tokens.access_token === 'string' &&
    tokens.access_token
  ) {
    return tokens.access_token
  }
  // A corrupt item needs a fresh login too.
  throw new SchwabReconnectError('no-token')
}

/** The live `SchwabClient`: real GETs with the CLI's Keychain token. */
export function createLiveSchwabClient({
  accessToken = readKeychainAccessToken,
  fetch = globalThis.fetch,
}: {
  accessToken?: () => Promise<string>
  fetch?: (url: URL, init: RequestInit) => Promise<Response>
} = {}): SchwabClient {
  return createSchwabClient('live', { accessToken, fetch })
}
