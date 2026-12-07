/** Which of the Portfolio's Scenarios the view runs; nothing to pick with only one. */
export function ScenarioPicker({
  scenarios,
  selected,
  onPick,
}: {
  scenarios: readonly { id: string; name: string }[]
  selected: string
  onPick: (id: string) => void
}) {
  if (scenarios.length < 2) return null
  return (
    <label className="flex items-center gap-2 border-b bg-background px-3 py-2 text-sm">
      Scenario
      <select
        className="rounded border px-1 py-0.5"
        value={selected}
        onChange={(event) => onPick(event.target.value)}
      >
        {scenarios.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </label>
  )
}

/** The Scenario and Compare views of a Portfolio with no Scenario. */
export function NoScenario() {
  return <p className="p-6 text-sm text-muted-foreground">This Portfolio has no Scenario.</p>
}
