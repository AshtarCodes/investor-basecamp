import { createMiddleware, createServerFn, createServerOnlyFn } from '@tanstack/react-start'
import { getRequestHeaders, setResponseStatus } from '@tanstack/react-start/server'

import { auth } from '#/lib/auth.ts'

/** The incoming request's session, or null. */
const readSession = createServerOnlyFn(() => auth.api.getSession({ headers: getRequestHeaders() }))

export const getSession = createServerFn({ method: 'GET' }).handler(() => readSession())

/** The signed-in user's id; with no session, answers 401 and throws. */
export const signedInUserId = createServerOnlyFn(async (): Promise<string> => {
  const session = await readSession()
  if (!session) {
    setResponseStatus(401)
    throw new Error('Unauthorized: sign in first')
  }
  return session.user.id
})

/** The session gate for a protected server function: its handler's `context.userId`. */
export const requireSession = createMiddleware({ type: 'function' }).server(async ({ next }) =>
  next({ context: { userId: await signedInUserId() } }),
)
