// PROTOTYPE (throwaway). Scenario views: grid + curves (tabs) or ranked alt, on /prototype/scenario.

import { useMemo, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'

import { Button } from '#/components/ui/button.tsx'
import { PrototypeSwitcher } from '#/components/prototype/switcher.tsx'
import {
  accountBook,
  compute,
  DEFAULT_SCENARIO,
  LOSS_THRESHOLD_PERCENT,
  simulatedBook,
  type Scenario,
} from '#/components/prototype/scenario/model.ts'
import { VariantMain, variantMainName } from '#/components/prototype/scenario/variant-main.tsx'
import { VariantC, variantCName } from '#/components/prototype/scenario/variant-c-ranked.tsx'

const VARIANTS = [
  { key: 'main', name: variantMainName },
  { key: 'C', name: variantCName },
] as const

type VariantKey = (typeof VARIANTS)[number]['key']
type Mode = 'account' | 'simulated' | 'compare'

function normalizeVariant(raw: unknown): VariantKey {
  if (raw === 'C') return 'C'
  // legacy ?variant=A|B and old bookmarks
  return 'main'
}

export const Route = createFileRoute('/prototype/scenario')({
  validateSearch: (search: Record<string, unknown>): { variant: VariantKey } => ({
    variant: normalizeVariant(search.variant),
  }),
  component: ScenarioPrototypeRoute,
})

function ScenarioPrototypeRoute() {
  const { variant } = Route.useSearch()
  const navigate = Route.useNavigate()
  const [mode, setMode] = useState<Mode>('account')
  const [scenario, setScenario] = useState<Scenario>(DEFAULT_SCENARIO)
  const [thresholdPercent, setThresholdPercent] = useState(LOSS_THRESHOLD_PERCENT)

  const account = useMemo(() => compute(accountBook(), scenario), [scenario])
  const simulated = useMemo(() => compute(simulatedBook(), scenario), [scenario])
  const primary = mode === 'simulated' ? simulated : account
  const secondary = mode === 'compare' ? simulated : undefined
  const props = { scenario, setScenario, primary, secondary, thresholdPercent, setThresholdPercent }

  return (
    <div className="flex h-dvh flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b-2 border-zinc-900 bg-yellow-300 px-3 py-2 text-xs text-zinc-900">
        <span className="font-mono font-bold">PROTOTYPE CONTROLS</span>
        {(['account', 'simulated', 'compare'] as const).map((m) => (
          <Button key={m} size="xs" variant={mode === m ? 'default' : 'outline'} onClick={() => setMode(m)}>
            {m === 'account' ? 'Account' : m === 'simulated' ? 'Simulated Portfolio' : 'Compare'}
          </Button>
        ))}
        <label className="ml-2 flex items-center gap-1">
          Loss Threshold %
          <input type="number" min={1} max={50} value={thresholdPercent} onChange={(e) => setThresholdPercent(Number(e.target.value))} className="w-14 rounded border border-zinc-900 bg-white px-1" />
        </label>
        <Button size="xs" variant="outline" onClick={() => setScenario(DEFAULT_SCENARIO)}>
          Reset Scenario
        </Button>
        <span className="font-mono">
          NLV ${Math.round(primary.nlv).toLocaleString()} · fixture is a toy Black-Scholes, not the engine
        </span>
      </div>

      <div className="min-h-0 flex-1">
        {variant === 'main' ? <VariantMain {...props} /> : null}
        {variant === 'C' ? <VariantC {...props} /> : null}
      </div>

      <PrototypeSwitcher
        variants={VARIANTS}
        current={variant}
        onChange={(key) => {
          if (key === 'main' || key === 'C') void navigate({ search: { variant: key } })
        }}
      />
    </div>
  )
}
