// Picks the exchange-rate register entry a record is tied to (e.g. a
// remittance's project-currency → GHS rate), with a small popup to add a new
// dated rate to the register without leaving the form.
import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ArrowLeftRight, CalendarClock, Loader2, Plus, Save } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@dric/ui'
import { api, errorMessage } from '#/lib/api-client'
import { date as formatDate } from '#/lib/format'
import { can } from '#/lib/permissions'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent } from '#/components/ui/dialog'
import { Input, NativeSelect } from '#/components/ui/input'
import { Field } from './form'
import { formatRate, useBogRate } from './rate-field'
import { useUser } from './session'

export type RegisterEntry = {
  id: number
  baseCurrency: string
  quoteCurrency: string
  rate: number
  effectiveDate: string
  source: string | null
  remittances?: number
}

/** 1 `from` = ? `to` for an entry recorded either way round. */
export function entryRate(e: RegisterEntry, from: string) {
  return e.baseCurrency === from ? e.rate : 1 / e.rate
}

export function useRatePair(a: string | undefined, b: string | undefined) {
  return useQuery({
    queryKey: ['rates', 'pair', a, b],
    queryFn: () => api.get<Array<RegisterEntry>>('/rates/pair', { a, b }),
    enabled: Boolean(a && b && a !== b),
    staleTime: 30_000,
  })
}

/** The entry in effect on a date: the latest dated on or before it. */
function inEffect(entries: Array<RegisterEntry>, on: string | undefined) {
  if (!on) return entries[0]
  return entries.find((e) => e.effectiveDate <= on)
}

export function RatePicker({
  from,
  to,
  on,
  value,
  onChange,
  autoSelect = false,
  invalid,
}: {
  from: string
  to: string
  /** The transaction date the rate is for. */
  on: string | undefined
  value: number | null
  onChange: (id: number | null, entry?: RegisterEntry) => void
  /** Pick the rate in effect on `on` while nothing is chosen (new records). */
  autoSelect?: boolean
  invalid?: boolean
}) {
  const user = useUser()
  const canAdd = can(user.role, 'rates', 'manage')
  const pairQuery = useRatePair(from, to)
  const entries = useMemo(() => pairQuery.data ?? [], [pairQuery.data])
  const [adding, setAdding] = useState(false)
  const selected = entries.find((e) => e.id === value)
  const current = inEffect(entries, on)

  // New records start on the rate in effect on the transaction date.
  useEffect(() => {
    if (!autoSelect || value || !current) return
    onChange(current.id, current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSelect, current?.id])

  const describe = (e: RegisterEntry) =>
    `1 ${from} = ${formatRate(entryRate(e, from))} ${to} · from ${formatDate(e.effectiveDate)}${e.source ? ` · ${e.source}` : ''}`

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <NativeSelect
          value={value ? String(value) : ''}
          onChange={(e) => {
            const id = Number(e.target.value) || null
            onChange(
              id,
              entries.find((x) => x.id === id),
            )
          }}
          aria-invalid={invalid}
          className="min-w-0 flex-1 font-mono text-[0.8rem]"
          disabled={pairQuery.isLoading}
        >
          <option value="">
            {pairQuery.isLoading
              ? 'Loading the rate register…'
              : entries.length
                ? `Choose a ${from} → ${to} rate…`
                : `No ${from}/${to} rates in the register yet`}
          </option>
          {entries.map((e) => (
            <option key={e.id} value={e.id}>
              {describe(e)}
              {current?.id === e.id ? '  (in effect)' : ''}
            </option>
          ))}
        </NativeSelect>
        {canAdd && (
          <Button type="button" variant="outline" size="sm" className="h-10" onClick={() => setAdding(true)}>
            <Plus /> New rate
          </Button>
        )}
      </div>
      {selected ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 font-mono font-semibold text-primary">
            1 {from} = {formatRate(entryRate(selected, from))} {to}
          </span>
          {selected.baseCurrency !== from && (
            <span>
              (entered as 1 {selected.baseCurrency} = {formatRate(selected.rate)} {selected.quoteCurrency})
            </span>
          )}
          {on && selected.effectiveDate > on && (
            <span className="inline-flex items-center gap-1 font-medium text-amber-700">
              <AlertTriangle className="size-3.5" /> takes effect after {formatDate(on)}
            </span>
          )}
          {current && current.id !== selected.id && (
            <button
              type="button"
              className="font-medium text-primary underline-offset-2 hover:underline"
              onClick={() => onChange(current.id, current)}
            >
              Use the rate in effect ({formatRate(entryRate(current, from))})
            </button>
          )}
        </p>
      ) : (
        !pairQuery.isLoading && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <CalendarClock className="size-3.5" />
            {current
              ? `The register's rate for ${on ? formatDate(on) : 'today'} is 1 ${from} = ${formatRate(entryRate(current, from))} ${to}.`
              : canAdd
                ? `No rate in effect on ${on ? formatDate(on) : 'this date'}. Add the rate used with “New rate”.`
                : 'No rate in effect on this date. Ask the accountant to add it to the register.'}
          </p>
        )
      )}
      {canAdd && (
        <AddRateDialog
          open={adding}
          onOpenChange={setAdding}
          base={from}
          quote={to}
          effectiveDate={on}
          onSaved={(entry) => onChange(entry.id, entry)}
        />
      )}
    </div>
  )
}

/** A small popup that adds a dated rate to the register. */
export function AddRateDialog({
  open,
  onOpenChange,
  base,
  quote,
  effectiveDate,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  base: string
  quote: string
  effectiveDate?: string
  onSaved: (entry: RegisterEntry) => void
}) {
  const queryClient = useQueryClient()
  const [inverted, setInverted] = useState(false)
  const [rate, setRate] = useState('')
  const [on, setOn] = useState(effectiveDate ?? '')
  const [source, setSource] = useState('')
  useEffect(() => {
    if (!open) return
    setInverted(false)
    setRate('')
    setOn(effectiveDate ?? new Date().toISOString().slice(0, 10))
    setSource('')
    setFromBog(false)
  }, [open, effectiveDate])
  const shownBase = inverted ? quote : base
  const shownQuote = inverted ? base : quote
  const n = Number(rate)

  // Bank of Ghana's interbank mid-rate for the date fills an empty rate.
  const bog = useBogRate(base, quote, on || undefined, open)
  const bogRate = bog.data?.rate ?? null
  const [fromBog, setFromBog] = useState(false)
  const applyBog = () => {
    if (bogRate == null) return
    setRate(formatRate(inverted ? 1 / bogRate : bogRate))
    setSource('Bank of Ghana')
    setFromBog(true)
  }
  useEffect(() => {
    if (!open || bogRate == null) return
    if (rate === '' || fromBog) applyBog()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, bogRate])

  const save = useMutation({
    mutationFn: () =>
      api.post<RegisterEntry>('/rates', {
        baseCurrency: shownBase,
        quoteCurrency: shownQuote,
        rate: n,
        effectiveDate: on,
        source,
      }),
    onSuccess: async (entry) => {
      toast.success(`Rate added: 1 ${entry.baseCurrency} = ${formatRate(entry.rate)} ${entry.quoteCurrency}`)
      await queryClient.invalidateQueries({ queryKey: ['rates'] })
      onSaved(entry)
      onOpenChange(false)
    },
    onError: (err) => toast.error(errorMessage(err)),
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="New exchange rate"
        description="Added to the dated rate register, and tied to this record."
        className="max-w-md"
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            e.stopPropagation()
            if (n > 0 && on) save.mutate()
          }}
        >
          <Field label="Rate" required hint="Type it the way the bank quotes it; flip the pair if needed.">
            <div className="flex items-center gap-2">
              <span className="shrink-0 font-mono text-xs text-muted-foreground">1 {shownBase} =</span>
              <Input
                type="number"
                step="any"
                min="0"
                inputMode="decimal"
                autoFocus
                value={rate}
                onChange={(e) => (setRate(e.target.value), setFromBog(false))}
                className="font-mono"
                aria-invalid={rate !== '' && !(n > 0)}
              />
              <span className="shrink-0 font-mono text-xs text-muted-foreground">{shownQuote}</span>
              <button
                type="button"
                onClick={() => {
                  setInverted(!inverted)
                  if (n > 0) setRate(formatRate(1 / n))
                }}
                className="shrink-0 rounded-full p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                aria-label={`Enter as 1 ${shownQuote} = ? ${shownBase}`}
                title={`Enter as 1 ${shownQuote} = ? ${shownBase}`}
              >
                <ArrowLeftRight className="size-4" />
              </button>
            </div>
          </Field>
          <p className="-mt-2 text-xs text-muted-foreground">
            {bog.isLoading ? (
              'Fetching the Bank of Ghana rate…'
            ) : bogRate != null ? (
              <>
                Bank of Ghana interbank mid-rate of {formatDate(bog.data?.date)}: 1 {base} = {formatRate(bogRate)} {quote}
                {bog.data?.legs?.length === 1 &&
                  ` (buying ${formatRate(bog.data.legs[0]!.buying)}, selling ${formatRate(bog.data.legs[0]!.selling)})`}
                {fromBog ? (
                  ' — filled in.'
                ) : (
                  <>
                    .{' '}
                    <button
                      type="button"
                      className="font-medium text-primary underline-offset-2 hover:underline"
                      onClick={applyBog}
                    >
                      Use it
                    </button>
                  </>
                )}
              </>
            ) : (
              'Bank of Ghana rates are unavailable right now; type the rate used.'
            )}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Effective from" required>
              <Input type="date" value={on} onChange={(e) => setOn(e.target.value)} />
            </Field>
            <Field label="Source">
              <Input value={source} onChange={(e) => setSource(e.target.value)} placeholder="e.g. Bank of Ghana" />
            </Field>
          </div>
          {n > 0 && (
            <p className={cn('rounded-xl bg-muted px-3 py-2 font-mono text-xs')}>
              1 {base} = {formatRate(inverted ? 1 / n : n)} {quote} · 1 {quote} = {formatRate(inverted ? n : 1 / n)}{' '}
              {base}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending || !(n > 0) || !on}>
              {save.isPending ? <Loader2 className="animate-spin" /> : <Save />} Add and use
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
