import { createContext, use } from 'react'

interface Reconnect {
  /** Set when a Sync found the Schwab token lapsed: what to do about it. One for every Account. */
  reconnect: string | null
  setReconnect: (message: string | null) => void
}

export const ReconnectContext = createContext<Reconnect>({ reconnect: null, setReconnect: () => undefined })

export function useReconnect() {
  return use(ReconnectContext)
}
