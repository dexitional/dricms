import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { Link2, Loader2, Save } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@dric/ui'
import { api, errorMessage } from '#/lib/api-client'
import type { Option } from '#/lib/api-client'
import { paymentSchema } from '#/lib/schemas'
import { date, money, today } from '#/lib/format'
import { LOCAL_CURRENCY, ratesToAsk, showRate, trancheRates } from '#/lib/funds'
import type { RemittanceRates } from '#/lib/funds'
import { Button } from '#/components/ui/button'
import { Input, NativeSelect } from '#/components/ui/input'
import { Field, FormActions, FormSection } from '#/components/admin/form'
import { Combobox } from '#/components/admin/combobox'
import { CURRENCY_OPTIONS, useLookup } from '#/components/admin/lookups'
import { RateField, saveRatesToRegister } from '#/components/admin/rate-field'
import type { RateEntry } from '#/components/admin/rate-field'
import { RemittanceHistoryButton } from '#/components/admin/remittance-history'
import { GhsLine } from '#/components/admin/ghs'
import { sectionColor } from '#/lib/remittance-colors'

type In = z.input<typeof paymentSchema>
type Out = z.output<typeof paymentSchema>
type ClaimOption = Option & {
  amount: number
  currency: string
  balance: number
  projectCurrency: string
  projectId: number
  ghsRate: number | null
}
type RemittanceOption = Option &
  RemittanceRates & {
    reference: string
    receivedAt: string
    amount: number
    projectId: number
    projectCode: string
    projectTitle: string
    claimTranches: number
    received: number
    issued: number
    netBalance: number
    funderName: string | null
  }

const TOLERANCE = 0.01

export function PaymentForm({ payment, claimId }: { payment?: Record<string, any>; claimId?: number }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const claims = useLookup<ClaimOption>('claims')
  // Rates typed in only when the remittance's rates don't cover the currencies.
  const [projectRate, setProjectRate] = useState<number | null>(null)
  // Rates ticked "save to the register", added once the tranche is saved.
  const remembered = useRef<Record<string, RateEntry | null>>({})
  const {
    register,
    control,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<In, unknown, Out>({
    resolver: zodResolver(paymentSchema),
    defaultValues: {
      claimId: claimId ?? ('' as never),
      remittanceId: '' as never,
      currency: 'GHS',
      conversionRate: 1,
      amount: '' as never,
      paidAt: today(),
    },
  })
  useEffect(() => {
    if (payment?.projectRate) setProjectRate(Number(payment.projectRate))
    if (payment)
      reset({
        claimId: payment.claimId,
        remittanceId: payment.remittanceId ?? ('' as never),
        description: payment.description ?? '',
        amount: payment.amount,
        currency: payment.currency,
        conversionRate: payment.conversionRate,
        paidAt: payment.paidAt,
      })
  }, [payment, reset])

  const selectedId = Number(watch('claimId'))
  const claimOptions = useMemo(() => {
    if (!payment || claims.data?.some((c) => c.value === payment.claimId)) return claims.data
    // A fully paid claim drops out of the lookup; keep the one being edited.
    return [
      ...(claims.data ?? []),
      {
        value: payment.claimId,
        label: payment.claimReference,
        hint: payment.projectTitle,
        amount: payment.claimAmount,
        currency: payment.claimCurrency,
        balance: 0,
        projectCurrency: payment.projectCurrency,
        projectId: payment.projectId,
      } as ClaimOption,
    ]
  }, [claims.data, payment])
  const claim = claimOptions?.find((c) => c.value === selectedId)
  const projectId = claim?.projectId ?? 0
  // Default the tranche currency to the claim's currency for new payments.
  useEffect(() => {
    if (!payment && claim) setValue('currency', claim.currency as never)
  }, [payment, claim, setValue])

  // Every remittance is listed; only those connected to the chosen claim unlock.
  const remittances = useQuery({
    queryKey: ['lookup', 'remittances', { claimId: selectedId || 0 }],
    queryFn: () => api.get<Array<RemittanceOption>>('/lookups/remittances', { claimId: selectedId || undefined }),
    staleTime: 15_000,
  })

  const currency = watch('currency') as string
  const paidAt = watch('paidAt') as string
  const amount = Number(watch('amount')) || 0
  const typedConversion = Number(watch('conversionRate')) || null
  const remittanceId = Number(watch('remittanceId')) || 0
  const projectCurrency = (claim?.projectCurrency ?? payment?.projectCurrency) as string | undefined
  const claimCurrency = (claim?.currency ?? payment?.claimCurrency) as string | undefined

  // Each remittance's net balance (this tranche added back when editing) and
  // what this tranche would draw from it at its rates.
  const options = useMemo(() => {
    if (!remittances.data) return undefined
    // Numbered within each project, oldest first — as on the project's Expenditure tab.
    const numbers = new Map<number, number>()
    const seen = new Map<number, number>()
    for (const r of [...remittances.data].sort(
      (a, b) => a.receivedAt.localeCompare(b.receivedAt) || a.value - b.value,
    )) {
      const n = (seen.get(r.projectId) ?? 0) + 1
      seen.set(r.projectId, n)
      numbers.set(r.value, n)
    }
    const list = remittances.data.map((raw) => {
      const no = numbers.get(raw.value) ?? 0
      const r = { ...raw, no, label: `Remittance ${no} · ${raw.label}` }
      // Connected: received for the claim's project (the money it may be paid from).
      const connected = Boolean(claim) && r.projectId === projectId
      if (!connected || !claimCurrency) {
        return {
          ...r,
          connected: false,
          available: r.netBalance,
          need: null as number | null,
          hint: `${r.projectCode} — ${r.projectTitle} · Net balance ${money(r.netBalance, r.projectCurrency)}${ghsAt(r.netBalance, r)}`,
          disabled: true,
          disabledReason: claim
            ? `Not connected to ${claim.label.split(' · ')[0]}: received for another project.`
            : 'Choose the tranche request first.',
        }
      }
      const own = payment && payment.remittanceId === r.value ? Number(payment.amount) * Number(payment.projectRate) : 0
      const available = r.netBalance + own
      const rates = trancheRates(r, currency, claimCurrency, { conversionRate: typedConversion, projectRate })
      const need = rates.projectRate ? amount * rates.projectRate : null
      const short = need != null && amount > 0 && need > available + TOLERANCE
      const noRate = r.ghsRate == null
      return {
        ...r,
        connected: true,
        available,
        need,
        hintNode: (
          <>
            {r.claimTranches > 0 && `Paid ${r.claimTranches} tranche${r.claimTranches === 1 ? '' : 's'} of this claim · `}
            Net balance <b className="font-mono text-slate-800">{money(available, r.projectCurrency)}</b>
            {r.projectCurrency !== LOCAL_CURRENCY && r.ghsRate ? (
              <>
                {' '}
                (≈ <b className="font-mono text-slate-800">{money(available * r.ghsRate, LOCAL_CURRENCY)}</b> at 1{' '}
                {r.projectCurrency} = {showRate(r.ghsRate)})
              </>
            ) : null}{' '}
            of {money(r.received, r.projectCurrency)}
            {r.funderName ? ` · ${r.funderName}` : ''}
          </>
        ),
        hint: [
          r.claimTranches > 0
            ? `Paid ${r.claimTranches} tranche${r.claimTranches === 1 ? '' : 's'} of this claim`
            : null,
          `Net balance ${money(available, r.projectCurrency)}${ghsAt(available, r)} of ${money(r.received, r.projectCurrency)}`,
          r.funderName,
        ]
          .filter(Boolean)
          .join(' · '),
        disabled: noRate || short,
        disabledReason: noRate
          ? `No ${r.projectCurrency}/GHS rate tied yet. Edit the remittance first.`
          : short
            ? `Net balance is less than this tranche (${money(need, r.projectCurrency)}).`
            : undefined,
      }
    })
    // Connected first: those that already paid this claim, then the project's
    // others (oldest first); everything else stays listed but locked.
    const rank = (o: (typeof list)[number]) => (o.connected ? (o.claimTranches > 0 ? 0 : 1) : 2)
    return list.sort((a, b) => rank(a) - rank(b) || a.receivedAt.localeCompare(b.receivedAt) || a.value - b.value)
  }, [remittances.data, claim, projectId, claimCurrency, payment, currency, typedConversion, projectRate, amount])
  const remittance = options?.find((r) => r.value === remittanceId)

  // A new tranche draws from the oldest remittance that can cover it.
  useEffect(() => {
    if (payment || remittanceId || !options?.length) return
    const first = options.find((r) => !r.disabled)
    if (first) setValue('remittanceId', first.value)
  }, [payment, remittanceId, options, setValue])

  const ask = remittance && claimCurrency ? ratesToAsk(remittance, currency, claimCurrency) : null
  const rates =
    remittance && claimCurrency
      ? trancheRates(remittance, currency, claimCurrency, { conversionRate: typedConversion, projectRate })
      : { conversionRate: currency === claimCurrency ? 1 : null, projectRate: null }
  // Same currency as the claim means rate 1; derived rates fill the field so the form validates.
  useEffect(() => {
    if (!ask?.conversion && rates.conversionRate) setValue('conversionRate', rates.conversionRate)
  }, [ask?.conversion, rates.conversionRate, setValue])

  const converted = amount * (rates.conversionRate ?? 0)
  // When editing, this payment is already counted in the balance.
  const balance = claim ? claim.balance + (payment ? Number(payment.amount) * Number(payment.conversionRate) : 0) : 0
  const over = claim ? converted > balance + TOLERANCE : false
  const toProject = rates.projectRate ? amount * rates.projectRate : null
  const shortOnRemittance = Boolean(remittance?.disabled)
  // Claim figures in cedis: at the chosen remittance's rate, else the project's latest one.
  const claimGhs = (value: number) => ({
    currency: claimCurrency ?? 'GHS',
    amount: value,
    rate: remittance?.ghsRate ?? claim?.ghsRate ?? null,
    projectCurrency,
    showRateUsed: true,
    strong: true,
  })

  const [submitted, setSubmitted] = useState(false)
  const conversionMissing = Boolean(ask?.conversion) && !(typedConversion && typedConversion > 0)
  const projectRateMissing = Boolean(ask?.project) && !rates.projectRate

  const save = useMutation({
    mutationFn: (values: Out) =>
      payment
        ? api.put<{ id: number }>(`/payments/${payment.id}`, values)
        : api.post<{ id: number; reference: string }>('/payments', values),
    onSuccess: async (res, values) => {
      toast.success(payment ? 'Tranche updated' : `Tranche ${'reference' in res ? res.reference : ''} recorded`)
      const reference = 'reference' in res ? res.reference : payment?.reference
      try {
        const saved = await saveRatesToRegister(
          Object.values(remembered.current),
          values.paidAt,
          `Tranche ${reference ?? ''}`.trim(),
        )
        if (saved) {
          toast.success(saved === 1 ? 'Rate saved to the register' : `${saved} rates saved to the register`)
          await queryClient.invalidateQueries({ queryKey: ['rates'] })
        }
      } catch (err) {
        toast.error(`The tranche was saved, but the rate register wasn’t updated: ${errorMessage(err)}`)
      }
      await queryClient.invalidateQueries({ queryKey: ['payments'] })
      await queryClient.invalidateQueries({ queryKey: ['claims'] })
      await queryClient.invalidateQueries({ queryKey: ['remittances'] })
      await queryClient.invalidateQueries({ queryKey: ['lookup', 'claims'] })
      await queryClient.invalidateQueries({ queryKey: ['lookup', 'remittances'] })
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      await queryClient.invalidateQueries({ queryKey: ['projects'] })
      await navigate({ to: '/admin/payments/$paymentId', params: { paymentId: String(res.id) } })
    },
    onError: (err) => toast.error(errorMessage(err)),
  })

  return (
    <form
      onSubmit={(e) => {
        setSubmitted(true)
        void handleSubmit((v) => {
          if (conversionMissing || projectRateMissing || shortOnRemittance) return
          save.mutate({
            ...v,
            conversionRate: rates.conversionRate ?? v.conversionRate,
            projectRate: rates.projectRate,
          })
        })(e)
      }}
      noValidate
    >
      <FormSection index={1} title="Tranche request" description="The approved claim this payment is made against.">
        <Field
          label="Tranche request"
          required
          error={errors.claimId?.message}
          className="sm:col-span-2"
          hint="Approved claims only, shown as reference · phase — project — principal investigator."
        >
          <Controller
            control={control}
            name="claimId"
            render={({ field }) => (
              <Combobox
                options={claimOptions}
                loading={claims.isLoading}
                value={field.value as number | null}
                onChange={(v) => {
                  field.onChange(v)
                  // Another project's remittances don't apply.
                  if (!payment) setValue('remittanceId', '' as never)
                }}
                clearable={false}
                invalid={Boolean(errors.claimId)}
                placeholder="Search approved claims…"
              />
            )}
          />
        </Field>
        {claim && (
          <div className="grid grid-cols-3 gap-3 rounded-2xl bg-muted p-4 text-sm sm:col-span-2">
            <div>
              <p className="eyebrow">Claim amount</p>
              <p className="mt-1 font-mono font-bold text-slate-900">{money(claim.amount, claim.currency)}</p>
              <GhsLine {...claimGhs(claim.amount)} />
            </div>
            <div>
              <p className="eyebrow">Outstanding</p>
              <p className="mt-1 font-mono font-bold text-slate-900">{money(balance, claim.currency)}</p>
              <GhsLine {...claimGhs(balance)} />
            </div>
            <div>
              <p className="eyebrow">After this tranche</p>
              <p className={cn('mt-1 font-mono font-bold text-slate-900', over && 'text-destructive')}>
                {money(balance - converted, claim.currency)}
              </p>
              <GhsLine {...claimGhs(balance - converted)} />
            </div>
          </div>
        )}
      </FormSection>
      <FormSection index={2} title="Payment" description="A five-character reference is generated when you save.">
        <Field label="Tranche amount" required error={errors.amount?.message}>
          <Input
            type="number"
            step="0.01"
            min="0"
            {...register('amount')}
            className="font-mono"
            aria-invalid={Boolean(errors.amount) || over || shortOnRemittance}
          />
        </Field>
        <Field label="Tranche currency" required>
          <NativeSelect {...register('currency')}>
            {CURRENCY_OPTIONS.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Date issued" required error={errors.paidAt?.message}>
          <Input type="date" {...register('paidAt')} />
        </Field>
        <Field label="Description" error={errors.description?.message}>
          <Input {...register('description')} placeholder="e.g. First tranche — field work advance" />
        </Field>
      </FormSection>
      <FormSection
        index={3}
        title="Pay from remittance"
        description="The funder remittance this tranche is paid out of. Its exchange rates convert the tranche, and its net balance must cover it."
      >
        <Field
          label="Funder remittance"
          required
          className="sm:col-span-2"
          error={
            errors.remittanceId?.message ??
            (shortOnRemittance ? remittance?.disabledReason : undefined) ??
            (claim && options && !options.some((o) => o.connected)
              ? 'No remittance has been recorded for this project yet. Record the funds received first.'
              : undefined)
          }
          hint={
            claim
              ? 'Only remittances received for this claim’s project unlock, and only while their net balance covers the tranche. Others are listed but locked.'
              : 'Choose the tranche request first; the remittances connected to it then unlock.'
          }
        >
          <Controller
            control={control}
            name="remittanceId"
            render={({ field }) => (
              <Combobox
                options={options?.map((o) => ({
                  ...o,
                  leading: <RemittanceNumber n={o.no} />,
                  badge: (
                    <span
                      className={cn(
                        'flex flex-col items-end rounded-xl px-2 py-0.5 font-mono text-[0.7rem] leading-tight font-bold',
                        o.disabled ? 'bg-slate-100 text-muted-foreground' : 'bg-emerald-50 text-emerald-700',
                      )}
                    >
                      <span>{money(o.available, o.projectCurrency, { compact: true })}</span>
                      {o.projectCurrency !== LOCAL_CURRENCY && o.ghsRate && (
                        <span className="text-[0.62rem] opacity-80">
                          ≈ {money(o.available * o.ghsRate, LOCAL_CURRENCY, { compact: true })}
                        </span>
                      )}
                    </span>
                  ),
                }))}
                loading={remittances.isLoading}
                value={(field.value as number | null) || null}
                onChange={field.onChange}
                clearable={false}
                invalid={Boolean(errors.remittanceId) || shortOnRemittance}
                placeholder={claim ? 'Choose the remittance to pay from…' : 'Choose the tranche request first'}
              />
            )}
          />
        </Field>
        {remittance && projectCurrency && (
          <div className="grid gap-3 rounded-2xl border border-dashed p-4 text-sm sm:col-span-2 sm:grid-cols-4">
            <div className="sm:col-span-4 flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <RemittanceNumber n={remittance.no} />
                <span className="font-semibold text-slate-800">Remittance {remittance.no}</span>
                <span className="font-mono font-semibold text-slate-800">{remittance.reference}</span> received{' '}
                {date(remittance.receivedAt)} · {money(remittance.amount, remittance.currency)}
              </p>
              <RemittanceHistoryButton id={remittance.value} label="Payment history" />
            </div>
            <div>
              <p className="eyebrow">Received</p>
              <p className="mt-1 font-mono font-bold text-slate-900">{money(remittance.received, projectCurrency)}</p>
              <GhsLine currency={projectCurrency} amount={remittance.received} rate={remittance.ghsRate} showRateUsed strong />
            </div>
            <div>
              <p className="eyebrow">Net balance</p>
              <p className="mt-1 font-mono font-bold text-slate-900">{money(remittance.available, projectCurrency)}</p>
              <GhsLine currency={projectCurrency} amount={remittance.available} rate={remittance.ghsRate} showRateUsed strong />
            </div>
            <div>
              <p className="eyebrow">This tranche</p>
              <p className="mt-1 font-mono font-bold text-slate-900">{toProject == null ? '—' : money(toProject, projectCurrency)}</p>
              {toProject != null && (
                <GhsLine
                  currency={projectCurrency}
                  value={currency === 'GHS' ? amount : remittance.ghsRate ? toProject * remittance.ghsRate : null}
                  rate={remittance.ghsRate}
                  showRateUsed
                  strong
                />
              )}
            </div>
            <div>
              <p className="eyebrow">Left after it</p>
              <p className={cn('mt-1 font-mono font-bold text-slate-900', shortOnRemittance && 'text-destructive')}>
                {money(remittance.available - (toProject ?? 0), projectCurrency)}
              </p>
              <GhsLine
                currency={projectCurrency}
                amount={remittance.available - (toProject ?? 0)}
                rate={remittance.ghsRate}
                showRateUsed
                strong
              />
            </div>
          </div>
        )}
        {remittance && claimCurrency && projectCurrency && (
          <>
            <Field
              label={`Tranche conversion rate (${currency} → ${claimCurrency})`}
              required
              className="sm:col-span-2"
              error={submitted && conversionMissing ? 'Enter the rate' : errors.conversionRate?.message}
              hint={ask?.conversion ? `Converted: ${money(converted, claimCurrency)}` : undefined}
            >
              {ask?.conversion ? (
                <Controller
                  control={control}
                  name="conversionRate"
                  render={({ field }) => (
                    <RateField
                      from={currency}
                      to={claimCurrency}
                      on={paidAt}
                      value={Number(field.value) > 0 ? Number(field.value) : null}
                      onChange={(r) => field.onChange(r ?? '')}
                      autoApply={!payment}
                      invalid={submitted && conversionMissing}
                      onRemember={(e) => (remembered.current.claim = e)}
                    />
                  )}
                />
              ) : (
                <DerivedRate
                  from={currency}
                  to={claimCurrency}
                  rate={rates.conversionRate}
                  source={currency === claimCurrency ? 'Same currency as the claim' : `From remittance ${remittance.no} (${remittance.reference})`}
                />
              )}
            </Field>
            {ask?.project ? (
              <Field
                label={`Rate to project currency (${currency} → ${projectCurrency})`}
                required
                className="sm:col-span-2"
                error={submitted && projectRateMissing ? 'Enter the rate' : undefined}
                hint="The remittance’s rates don’t cover this currency, so give the rate used."
              >
                <RateField
                  from={currency}
                  to={projectCurrency}
                  on={paidAt}
                  value={projectRate}
                  onChange={setProjectRate}
                  autoApply={!payment}
                  invalid={submitted && projectRateMissing}
                  onRemember={(e) => (remembered.current.project = e)}
                />
              </Field>
            ) : (
              currency !== projectCurrency && (
                <Field label={`Rate to project currency (${currency} → ${projectCurrency})`} className="sm:col-span-2">
                  <DerivedRate
                    from={currency}
                    to={projectCurrency}
                    rate={rates.projectRate}
                    source={`From remittance ${remittance.no} (${remittance.reference})`}
                  />
                </Field>
              )
            )}
          </>
        )}
        {projectCurrency && toProject !== null && amount > 0 && (
          <p className="rounded-xl bg-primary-soft/60 px-3 py-2 text-sm text-primary sm:col-span-2">
            Charged to the project’s balance sheet as <b className="font-mono">{money(toProject, projectCurrency)}</b>
            {projectCurrency !== LOCAL_CURRENCY && remittance?.ghsRate ? (
              <>
                {' '}
                ≈{' '}
                <b className="font-mono">
                  {money(currency === LOCAL_CURRENCY ? amount : toProject * remittance.ghsRate, LOCAL_CURRENCY)}
                </b>{' '}
                at 1 {projectCurrency} = {showRate(remittance.ghsRate)} GHS (remittance {remittance.no})
              </>
            ) : null}
            .
          </p>
        )}
        {over && (
          <p className="rounded-xl bg-secondary px-3 py-2 text-sm text-secondary-foreground sm:col-span-2">
            This tranche is more than the outstanding balance on the claim.
          </p>
        )}
      </FormSection>
      <FormActions>
        <Button type="button" variant="ghost" onClick={() => history.back()}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending || over || shortOnRemittance}>
          {save.isPending ? <Loader2 className="animate-spin" /> : <Save />}{' '}
          {payment ? 'Save changes' : 'Record payment'}
        </Button>
      </FormActions>
    </form>
  )
}

function DerivedRate({
  from,
  to,
  rate,
  source,
}: {
  from: string
  to: string
  rate: number | null
  source: string
}) {
  // Shown the readable way round, like "1 USD = 12.13 GHS".
  const flip = rate != null && rate < 1
  return (
    <p className="flex h-10 items-center justify-between gap-3 rounded-xl bg-muted px-3 text-sm">
      <span className="font-mono text-xs font-semibold text-slate-800">
        {rate == null
          ? '—'
          : flip
            ? `1 ${to} = ${showRate(1 / rate)} ${from}`
            : `1 ${from} = ${showRate(rate)} ${to}`}
      </span>
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <Link2 className="size-3.5" /> {source}
      </span>
    </p>
  )
}

/** The remittance's number in its project, in the colour of its Expenditure-tab section. */
function RemittanceNumber({ n }: { n: number }) {
  if (!n) return null
  return (
    <span
      className="inline-flex size-6 items-center justify-center rounded-full font-mono text-[0.7rem] font-bold text-white"
      style={{ background: sectionColor(n - 1).accent }}
      aria-label={`Remittance ${n}`}
    >
      {n}
    </span>
  )
}

/** " (≈ GHS 7,278,000.00 at 1 USD = 12.13)" for a figure in the remittance's project currency. */
function ghsAt(value: number, r: { projectCurrency: string; ghsRate: number | null }) {
  if (r.projectCurrency === LOCAL_CURRENCY || !r.ghsRate) return ''
  return ` (≈ ${money(value * r.ghsRate, LOCAL_CURRENCY)} at 1 ${r.projectCurrency} = ${showRate(r.ghsRate)})`
}
