// Add Position (⌘K) in a Simulated Portfolio: type an OCC symbol, or an Underlying's symbol to
// pick a contract from its chain (Schwab's, through the server), or shares. What is added is a
// Hypothetical Trade, at its Mark.

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '#/components/ui/dialog.tsx'
import { Input } from '#/components/ui/input.tsx'
import { Separator } from '#/components/ui/separator.tsx'
import { instrumentLabel, usdCents } from '#/lib/format.ts'
import type { ChainView } from '#/server/market/chain.ts'

const OCC_TYPED = /^([A-Z]{1,5}\d?)\s*(\d{6}[CP]\d{8})$/
const TICKER = /^\$?[A-Z]{1,6}$/
const SHOWN = 60

/** An OCC symbol typed with any spacing, padded as Schwab prints it; undefined otherwise. */
function typedOcc(text: string) {
  const match = OCC_TYPED.exec(text.trim().toUpperCase())
  return match ? `${match[1].padEnd(6)}${match[2]}` : undefined
}

interface Choice {
  instrument: string
  label: string
  mark: number | null
}

export function AddPositionDialog({
  open,
  onClose,
  onAdd,
  fetchChain,
}: {
  open: boolean
  onClose: () => void
  /** Rejects with the reason it could not be added. */
  onAdd: (trade: { instrument: string; quantity: number }) => Promise<unknown>
  fetchChain: (symbol: string) => Promise<ChainView>
}) {
  const [query, setQuery] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  const [first = '', ...rest] = query.trim().toUpperCase().split(/\s+/)
  const occ = typedOcc(query)
  const symbol = !occ && TICKER.test(first) ? first : null
  const chain = useQuery({
    queryKey: ['chain', symbol],
    queryFn: () => fetchChain(symbol ?? ''),
    enabled: open && symbol !== null,
    staleTime: 60_000,
    retry: false,
  })

  const choices: Choice[] = []
  if (occ) choices.push({ instrument: occ, label: instrumentLabel(occ), mark: null })
  if (symbol) {
    choices.push({ instrument: symbol, label: `${symbol} shares`, mark: null })
    const words = rest.map((w) => w.toLowerCase())
    for (const contract of chain.data?.contracts ?? []) {
      const label = instrumentLabel(contract.symbol)
      if (words.every((w) => label.toLowerCase().includes(w))) {
        choices.push({ instrument: contract.symbol, label, mark: contract.mark })
      }
    }
  }

  const size = Number(quantity)
  const add = async (choice: Choice) => {
    if (!Number.isFinite(size) || size === 0) {
      setError('Quantity must be a non-zero number: negative is short.')
      return
    }
    setAdding(true)
    setError(null)
    try {
      await onAdd({ instrument: choice.instrument, quantity: size })
      setQuery('')
      onClose()
    } catch (failed) {
      setError(failed instanceof Error ? failed.message : String(failed))
    } finally {
      setAdding(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="p-0 sm:max-w-lg">
        <DialogHeader className="px-4 pt-4">
          <DialogTitle>Add Position</DialogTitle>
          <DialogDescription>
            An OCC symbol (IREN 270115P00025000), or a symbol and words to pick from its chain (IREN put 25).
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 px-4">
          <Input
            aria-label="Contract or symbol"
            placeholder="IREN put 25"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setError(null)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && choices[0]) void add(choices[0])
            }}
          />
          <Input
            aria-label="Quantity"
            type="number"
            className="w-24"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
          />
        </div>
        {error ? (
          <p role="alert" className="px-4 text-sm text-red-700">
            {error}
          </p>
        ) : null}
        <Separator />
        <ul aria-label="Contracts" className="max-h-80 overflow-auto p-2">
          {chain.isFetching ? <li className="px-3 py-2 text-sm text-muted-foreground">Loading the chain…</li> : null}
          {chain.isError ? (
            <li className="px-3 py-2 text-sm text-muted-foreground">No chain for {symbol}.</li>
          ) : null}
          {choices.slice(0, SHOWN).map((choice) => (
            <li key={choice.instrument}>
              <button
                type="button"
                disabled={adding}
                className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm hover:bg-muted"
                onClick={() => void add(choice)}
              >
                <span>
                  Add {choice.label}
                  {choice.instrument !== choice.label && choice.label !== `${choice.instrument} shares` ? (
                    <span className="ml-2 font-mono text-xs text-muted-foreground">{choice.instrument}</span>
                  ) : null}
                </span>
                {choice.mark !== null ? (
                  <span className="text-muted-foreground tabular-nums">{usdCents(choice.mark)}</span>
                ) : null}
              </button>
            </li>
          ))}
          {choices.length > SHOWN ? (
            <li className="px-3 py-2 text-xs text-muted-foreground">
              {choices.length - SHOWN} more: add words to narrow, such as put or a strike.
            </li>
          ) : null}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
