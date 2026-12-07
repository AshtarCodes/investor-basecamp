import { beforeEach, expect, test, vi } from 'vitest'

import { signedInUserId } from './session.ts'

// The session gate's check (`requireSession` hands its answer to the handler), with Better Auth
// and the response status replaced.

const { getSession, setResponseStatus } = vi.hoisted(() => ({
  getSession: vi.fn<(options: { headers: Headers }) => Promise<unknown>>(),
  setResponseStatus: vi.fn<(status: number) => void>(),
}))
vi.mock('#/lib/auth.ts', () => ({ auth: { api: { getSession } } }))
vi.mock('@tanstack/react-start/server', () => ({
  getRequestHeaders: () => new Headers(),
  setResponseStatus,
}))

beforeEach(() => {
  getSession.mockReset()
  setResponseStatus.mockReset()
})

test("a signed-in request's user is the one the handler gets", async () => {
  getSession.mockResolvedValue({ user: { id: 'me' }, session: {} })

  await expect(signedInUserId()).resolves.toBe('me')
  expect(setResponseStatus).not.toHaveBeenCalled()
})

test('a request with no session is answered 401 and goes no further', async () => {
  getSession.mockResolvedValue(null)

  await expect(signedInUserId()).rejects.toThrow(/Unauthorized/)
  expect(setResponseStatus).toHaveBeenCalledWith(401)
})
