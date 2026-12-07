import { createMiddleware, createServerFn } from '@tanstack/react-start'
import { getRequestHeaders, setResponseStatus } from '@tanstack/react-start/server'

import { auth } from '#/lib/auth.ts'

export const getSession = createServerFn({ method: 'GET' }).handler(() =>
  auth.api.getSession({ headers: getRequestHeaders() }),
)

/**
 * The session gate for a protected server function: with no session it answers 401 and throws;
 * otherwise the handler's `context.userId` is the signed-in user.
 */
export const requireSession = createMiddleware({ type: 'function' }).server(async ({ next }) => {
  const session = await getSession()
  if (!session) {
    setResponseStatus(401)
    throw new Error('Unauthorized: sign in first')
  }
  return next({ context: { userId: session.user.id } })
})
