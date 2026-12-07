import { Button } from '#/components/ui/button.tsx'

/** `/` with no Portfolio yet: the first Sync found no Account, or Schwab needs reconnecting. */
export function NoPortfolios({
  email,
  reconnect,
  onSync,
  onSignOut,
}: {
  email: string
  reconnect: string | null
  onSync: () => void
  onSignOut: () => void
}) {
  return (
    <main className="mx-auto max-w-xl space-y-4 p-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Investor Basecamp</h1>
        <div className="flex items-center gap-3 text-xs">
          <span className="text-muted-foreground">{email}</span>
          <Button size="xs" variant="outline" onClick={onSignOut}>
            Sign out
          </Button>
        </div>
      </div>
      {reconnect ? (
        <p role="alert" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {reconnect}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">Sync found no Schwab Account.</p>
      )}
      <Button onClick={onSync}>{reconnect ? 'Reconnect' : 'Sync again'}</Button>
    </main>
  )
}
