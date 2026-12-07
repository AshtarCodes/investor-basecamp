/** Chooses Compare's second Portfolio; it defaults to a Simulated Portfolio's source. */
export function CompareBar({
  name,
  portfolios,
  withId,
  sourceId,
  onPick,
}: {
  name: string
  /** Every other Portfolio. */
  portfolios: readonly { id: string; name: string }[]
  withId: string
  sourceId: string | null
  onPick: (id: string) => void
}) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-b bg-background px-4 py-2 text-sm">
      <span>{name} against</span>
      <select
        aria-label="Compare with"
        className="rounded border px-1 py-0.5"
        value={withId}
        onChange={(event) => onPick(event.target.value)}
      >
        {portfolios.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      {sourceId === withId ? <span className="text-xs text-muted-foreground">its source</span> : null}
      {portfolios.length === 0 ? (
        <span className="text-xs text-muted-foreground">Copy it to a Simulated Portfolio to compare.</span>
      ) : null}
    </div>
  )
}
