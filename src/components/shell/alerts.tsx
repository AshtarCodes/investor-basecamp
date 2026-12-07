import { Button } from '#/components/ui/button.tsx'

/** The last failed edit, under the top bar, until dismissed. */
export function ErrorBanner({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div role="alert" className="flex items-center gap-3 border-b bg-red-50 px-4 py-2 text-sm text-red-800">
      {message}
      <Button size="xs" variant="ghost" onClick={onDismiss}>
        Dismiss
      </Button>
    </div>
  )
}

/**
 * A Portfolio that could not be priced, such as when the Schwab token has lapsed (ticket 08:
 * Reconnect). Sync tries the token again; Try again reloads without it.
 */
export function LoadError({
  message,
  syncing,
  onSync,
  onRetry,
}: {
  message: string
  syncing: boolean
  onSync: () => void
  onRetry: () => void
}) {
  return (
    <main className="mx-auto max-w-xl space-y-4 p-8">
      <h1 className="text-lg font-semibold">This Portfolio could not be priced</h1>
      <p role="alert" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
        {message}
      </p>
      <div className="flex gap-2">
        <Button onClick={onSync} disabled={syncing}>
          {syncing ? 'Syncing…' : 'Reconnect and Sync'}
        </Button>
        <Button variant="outline" onClick={onRetry}>
          Try again
        </Button>
      </div>
    </main>
  )
}
