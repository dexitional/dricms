// A popup with everything paid out of one funder remittance: its tranches
// (and how far each is retired) and the claims they were paid against, with
// the remittance's live net balance. Prints via /print/remittance/:id.
import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { Banknote, HandCoins, History, Printer } from 'lucide-react'
import { cn } from '@dric/ui'
import { api } from '#/lib/api-client'
import { date, money, percent } from '#/lib/format'
import { LOCAL_CURRENCY, showRate } from '#/lib/funds'
import { CLAIM_STATUS_LABELS, RETIREMENT_STATE_LABELS } from '#/lib/labels'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent } from '#/components/ui/dialog'
import { EmptyState, ProgressBar, StatusBadge } from './page'
import { GhsLine } from './ghs'

type Row = Record<string, any>

export function useRemittanceHistory(id: number | null) {
  return useQuery({
    queryKey: ['remittances', String(id), 'history'],
    queryFn: () => api.get<Row>(`/remittances/${id}/history`),
    enabled: Boolean(id),
  })
}

/** A small "History" button that opens the popup. */
export function RemittanceHistoryButton({
  id,
  className,
  label = 'History',
}: {
  id: number
  className?: string
  label?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOpen(true)
        }}
        className={cn(
          'inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-primary',
          className,
        )}
        aria-label="Payment and claim history"
      >
        <History className="size-3.5" /> {label}
      </button>
      {open && <RemittanceHistoryDialog id={id} open={open} onOpenChange={setOpen} />}
    </>
  )
}

export function RemittanceHistoryDialog({
  id,
  open,
  onOpenChange,
}: {
  id: number
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { data: h, isLoading } = useRemittanceHistory(open ? id : null)
  const [tab, setTab] = useState<'payments' | 'claims'>('payments')
  const r = h?.remittance
  const cur: string = h?.currency ?? ''
  const s = h?.summary
  const dual = cur && cur !== LOCAL_CURRENCY

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-4xl"
        title={`Remittance ${r?.reference ?? ''} — payments and claims`}
        description={r ? `${r.projectTitle} (${r.projectCode}) · ${r.funderName ?? 'Funder not set'}` : 'Loading…'}
        onClick={(e) => e.stopPropagation()}
      >
        {isLoading || !h || !s ? (
          <div className="space-y-3">
            <div className="h-24 animate-pulse rounded-2xl bg-muted" />
            <div className="h-48 animate-pulse rounded-2xl bg-muted" />
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>
                Received {date(r.receivedAt, 'long')} · {money(r.amount, r.currency)}
                {r.currency !== cur && ` at ${showRate(r.exchangeRate)}`}
                {dual && r.ghsRate && (
                  <>
                    {' '}
                    · <b className="font-mono text-slate-700">1 {cur} = {showRate(r.ghsRate)} GHS</b>
                    {r.rateDate && ` (register, ${date(r.rateDate)}${r.rateSource ? `, ${r.rateSource}` : ''})`}
                  </>
                )}
              </span>
              <Button size="sm" variant="outline" asChild>
                <a href={`/print/remittance/${id}`} target="_blank" rel="noreferrer">
                  <Printer /> Print
                </a>
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <Stat
                label="Received"
                value={money(s.received, cur)}
                ghs={<GhsLine currency={cur} value={s.receivedGhs} />}
              />
              <Stat
                label="Issued in tranches"
                value={money(s.issued, cur)}
                ghs={<GhsLine currency={cur} value={s.issuedGhs} />}
                sub={`${s.tranches} tranche${s.tranches === 1 ? '' : 's'}`}
                progress={percent(s.issued, s.received)}
              />
              <Stat
                label="Retired"
                value={money(s.retired, cur)}
                ghs={<GhsLine currency={cur} amount={s.retired} rate={r.ghsRate} />}
                sub={`${money(s.awaitingReview, cur)} in review · ${money(s.unretired, cur)} not retired`}
                progress={percent(s.retired, s.issued)}
                tone="success"
              />
              <div
                className={cn(
                  'rounded-2xl border p-3.5',
                  s.netBalance < 0 ? 'border-red-200 bg-secondary/60' : 'border-primary bg-primary text-white',
                )}
              >
                <p className={cn('eyebrow', s.netBalance >= 0 && 'text-white/60')}>Net balance</p>
                <p className="mt-1 font-mono text-base font-semibold tabular-nums">{money(s.netBalance, cur)}</p>
                <GhsLine currency={cur} value={s.netBalanceGhs} inverse={s.netBalance >= 0} />
              </div>
            </div>

            <div className="flex gap-1 rounded-full bg-muted p-1 text-sm font-medium">
              {(
                [
                  ['payments', `Tranches paid (${s.tranches})`, Banknote],
                  ['claims', `Claim requests (${s.claims})`, HandCoins],
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={cn(
                    'flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-1.5',
                    tab === key ? 'bg-white text-slate-900 shadow-sm' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon className="size-4" /> {label}
                </button>
              ))}
            </div>

            {tab === 'payments' ? (
              (h.payments as Array<Row>).length === 0 ? (
                <EmptyState
                  icon={Banknote}
                  title="Nothing paid from this remittance yet"
                  description="Tranches paid from it will show here with the running balance."
                  className="py-8"
                />
              ) : (
                <div className="overflow-x-auto rounded-2xl border">
                  <table className="w-full min-w-[760px] text-sm">
                    <thead className="bg-slate-50/80 text-left">
                      <tr>
                        <th className="eyebrow px-3 py-2.5">Tranche</th>
                        <th className="eyebrow px-3 py-2.5">Claim · payee</th>
                        <th className="eyebrow px-3 py-2.5">Retirement</th>
                        <th className="eyebrow px-3 py-2.5 text-right">Paid</th>
                        <th className="eyebrow px-3 py-2.5 text-right">In {cur}</th>
                        {dual && <th className="eyebrow px-3 py-2.5 text-right">In GHS</th>}
                        <th className="eyebrow px-3 py-2.5 text-right">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      <tr className="bg-emerald-50/50 text-xs">
                        <td className="px-3 py-2 font-mono font-semibold" colSpan={3}>
                          Received {date(r.receivedAt)}
                        </td>
                        <td />
                        <td className="px-3 py-2 text-right font-mono text-emerald-700">{money(s.received, cur)}</td>
                        {dual && (
                          <td className="px-3 py-2 text-right font-mono text-emerald-700">
                            {money(s.receivedGhs, 'GHS')}
                          </td>
                        )}
                        <td className="px-3 py-2 text-right font-mono font-semibold">{money(s.received, cur)}</td>
                      </tr>
                      {(h.payments as Array<Row>).map((p) => (
                        <tr key={p.id} className="align-top">
                          <td className="px-3 py-2.5">
                            <Link
                              to="/admin/payments/$paymentId"
                              params={{ paymentId: String(p.id) }}
                              className="font-mono text-xs font-semibold text-primary hover:underline"
                              onClick={() => onOpenChange(false)}
                            >
                              {p.reference}
                            </Link>
                            <p className="text-[0.7rem] text-muted-foreground">{date(p.paidAt)}</p>
                          </td>
                          <td className="max-w-56 px-3 py-2.5 text-xs">
                            <p className="truncate font-medium text-slate-800">{p.claimPurpose}</p>
                            <p className="truncate text-muted-foreground">
                              <span className="font-mono">{p.claimReference}</span> · {p.payee ?? '—'}
                            </p>
                          </td>
                          <td className="px-3 py-2.5">
                            <StatusBadge status={p.retirement} label={RETIREMENT_STATE_LABELS[p.retirement]} />
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-xs">{money(p.amount, p.currency)}</td>
                          <td className="px-3 py-2.5 text-right font-mono text-xs">{money(p.projectAmount, cur)}</td>
                          {dual && (
                            <td className="px-3 py-2.5 text-right font-mono text-xs">
                              {p.ghsAmount == null ? '—' : money(p.ghsAmount, 'GHS')}
                            </td>
                          )}
                          <td
                            className={cn(
                              'px-3 py-2.5 text-right font-mono text-xs font-semibold',
                              p.balance < 0 && 'text-destructive',
                            )}
                          >
                            {money(p.balance, cur)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : (h.claims as Array<Row>).length === 0 ? (
              <EmptyState
                icon={HandCoins}
                title="No claims paid from this remittance yet"
                className="py-8"
              />
            ) : (
              <div className="overflow-x-auto rounded-2xl border">
                <table className="w-full min-w-[700px] text-sm">
                  <thead className="bg-slate-50/80 text-left">
                    <tr>
                      <th className="eyebrow px-3 py-2.5">Claim</th>
                      <th className="eyebrow px-3 py-2.5">Status</th>
                      <th className="eyebrow px-3 py-2.5 text-right">Requested</th>
                      <th className="eyebrow px-3 py-2.5 text-right">Paid from here</th>
                      <th className="eyebrow px-3 py-2.5 text-right">Paid in all</th>
                      <th className="eyebrow px-3 py-2.5 text-right">Outstanding</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {(h.claims as Array<Row>).map((c) => (
                      <tr key={c.id} className="align-top">
                        <td className="max-w-64 px-3 py-2.5 text-xs">
                          <Link
                            to="/admin/claims/$claimId"
                            params={{ claimId: String(c.id) }}
                            className="font-mono font-semibold text-primary hover:underline"
                            onClick={() => onOpenChange(false)}
                          >
                            {c.reference}
                          </Link>
                          <p className="truncate font-medium text-slate-800">{c.purpose}</p>
                          <p className="truncate text-muted-foreground">
                            Phase {c.phaseNo} · {c.requester ?? '—'}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <StatusBadge
                            status={c.status}
                            label={CLAIM_STATUS_LABELS[c.status as keyof typeof CLAIM_STATUS_LABELS]}
                          />
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs">{money(c.amount, c.currency)}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs">
                          {money(c.paidHere, c.currency)}
                          <span className="block text-[0.7rem] text-muted-foreground">
                            {c.tranchesHere} tranche{c.tranchesHere === 1 ? '' : 's'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs">{money(c.paid, c.currency)}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs font-semibold">
                          {money(c.balance, c.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Stat({
  label,
  value,
  sub,
  progress,
  tone = 'primary',
  ghs,
}: {
  label: string
  value: string
  sub?: string
  ghs?: React.ReactNode
  progress?: number
  tone?: 'primary' | 'success'
}) {
  return (
    <div className="rounded-2xl border bg-white p-3.5">
      <p className="eyebrow">{label}</p>
      <p className="mt-1 font-mono text-base font-semibold tabular-nums">{value}</p>
      {ghs}
      {progress !== undefined && <ProgressBar value={progress} tone={tone} className="mt-1.5" />}
      {sub && <p className="mt-1 text-[0.7rem] text-muted-foreground">{sub}</p>}
    </div>
  )
}
