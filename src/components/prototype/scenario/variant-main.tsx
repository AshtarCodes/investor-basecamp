import { useState } from 'react'

import { Button } from '#/components/ui/button.tsx'
import { type VariantProps } from './model.ts'
import { GridContributionsView, ScenarioBuilderAndWorst } from './variant-a-grid.tsx'
import { CurvesContributionsView } from './variant-b-curves.tsx'

export const variantMainName = 'Grid + Risk curves'

type MainTab = 'grid' | 'curves'

export function VariantMain(props: VariantProps) {
  const [tab, setTab] = useState<MainTab>('grid')
  const [selected, setSelected] = useState({ spy: props.primary.worst.spy, iv: props.primary.worst.iv })
  const [open, setOpen] = useState<string | null>('IREN')

  return (
    <div className="flex h-full flex-col overflow-auto bg-zinc-50 pb-20">
      <ScenarioBuilderAndWorst {...props} />
      <section className="flex gap-1 border-b bg-background px-3 py-2">
        <Button size="sm" variant={tab === 'grid' ? 'default' : 'outline'} onClick={() => setTab('grid')}>
          Grid
        </Button>
        <Button size="sm" variant={tab === 'curves' ? 'default' : 'outline'} onClick={() => setTab('curves')}>
          Risk curves
        </Button>
      </section>
      {tab === 'grid' ? (
        <GridContributionsView props={props} selected={selected} onSelect={setSelected} open={open} setOpen={setOpen} />
      ) : (
        <CurvesContributionsView props={props} selected={selected} onSelect={setSelected} />
      )}
    </div>
  )
}
