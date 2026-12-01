import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { AlertTriangle, ChevronRight, FileSpreadsheet, Loader2, PieChart, Printer, Scale } from 'lucide-react'
import { cn } from '@dric/ui'
import { api } from '#/lib/api-client'
import { date, money, percent } from '#/lib/format'
import { LOCAL_CURRENCY, showRate } from '#/lib/funds'
import { ACTIVITY_STATUS_LABELS } from '#/lib/labels'
import type { Statement } from '#/lib/statement-xlsx'
import { Button } from '#/components/ui/button'
import { Card, CardBody, CardHeader } from '#/components/ui/card'
import { Combobox } from '#/components/admin/combobox'
import { useLookup } from '#/components/admin/lookups'
import { EmptyState, PageHeader, ProgressBar, StatusBadge } from '#/components/admin/page'
import { RemittanceHistoryButton } from '#/components/admin/remittance-history'
import { GhsLine } from '#/components/admin/ghs'
import { figure, useExpenditure, useStatement, useStatementExport } from '#/components/admin/reports-data'

export const Route = createFileRoute('/admin/reports')({
  validateSearch: z.object({
    projectId: z.coerce.number().optional(),
    tab: z.enum(['expenditure', 'statement']).optional(),
  }),
  component: ReportsPage,
})

type Row = Record<string, any>
type Pair = { pc: number; ghs: number | null }

function ReportsPage() {
  const { projectId, tab = 'expenditure' } = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const projects = useLookup('projects')
  const exporter = useStatementExport(projectId)
  return (
    <>
      <PageHeader
        title="Finance reports"
        description="Project expenditure by activity and the balance statement, in each project’s currency and in Ghana cedis at the rates of the remittances the money came from."
        actions={
          projectId ? (
            <>
              <Button variant="outline" asChild>
                <a href={`/print/expenditure/${projectId}`} target="_blank" rel="noreferrer">
                  <Printer /> Expenditure report
                </a>
              </Button>
              <Button variant="outline" asChild>
                <a href={`/print/statement/${projectId}`} target="_blank" rel="noreferrer">
                  <Printer /> Balance statement
                </a>
              </Button>
              <Button onClick={() => void exporter.run()} disabled={!exporter.ready || exporter.busy}>
                {exporter.busy ? <Loader2 className="animate-spin" /> : <FileSpreadsheet />} Export to Excel
              </Button>
            </>
          ) : undefined
        }
      />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="w-full max-w-xl">
          <Combobox
            options={projects.data}
            loading={projects.isLoading}
            value={projectId ?? null}
            onChange={(v) => navigate({ search: (prev) => ({ ...prev, projectId: v ?? undefined }) })}
            placeholder="All projects — choose one for its expenditure and statement…"
          />
        </div>
        {projectId && (
          <div className="flex gap-1 rounded-full bg-muted p-1 text-sm font-medium">
            {(
              [
                ['expenditure', 'Expenditure by activity', PieChart],
                ['statement', 'Balance statement', Scale],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => navigate({ search: (prev) => ({ ...prev, tab: key }) })}
                className={cn(
                  'flex items-center gap-1.5 rounded-full px-3.5 py-1.5',
                  tab === key ? 'bg-white text-slate-900 shadow-sm' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="size-4" /> {label}
              </button>
            ))}
          </div>
        )}
      </div>
      {!projectId ? (
        <Overview onPick={(id) => navigate({ search: { projectId: id } })} />
      ) : tab === 'statement' ? (
        <StatementView projectId={projectId} />
      ) : (
        <ExpenditureView projectId={projectId} />
      )}
    </>
  )
}

// ---------------------------------------------------------------- Overview

function Overview({ onPick }: { onPick: (id: number) => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ['reports', 'overview'],
    queryFn: () => api.get<{
        data: Array<Row>
        totalsGhs: { received: number; disbursed: number; expended: number; balance: number }
      }>('/reports/overview'),
  })
  if (isLoading || !data) return <div className="h-80 animate-pulse rounded-2xl bg-muted" />
  const t = data.totalsGhs
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Received from funders" value={money(t.received, LOCAL_CURRENCY)} sub="All projects, in cedis" />
        <Tile
          label="Paid out in tranches"
          value={money(t.disbursed, LOCAL_CURRENCY)}
          sub={`${percent(t.disbursed, t.received)}% of funds received`}
          progress={percent(t.disbursed, t.received)}
        />
        <Tile
          label="Expended (accepted receipts)"
          value={money(t.expended, LOCAL_CURRENCY)}
          sub={`${percent(t.expended, t.disbursed)}% of what was paid out`}
          progress={percent(t.expended, t.disbursed)}
          tone="success"
        />
        <Tile label="Net balance" value={money(t.balance, LOCAL_CURRENCY)} sub="Received less paid out" strong />
      </div>
      <Card>
        <CardHeader
          title="Projects"
          description="Each project in its own currency, with the cedi equivalent beneath. Choose one for the full report."
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-b bg-slate-50/70 text-left">
              <tr>
                <th className="eyebrow px-4 py-3">Project</th>
                <th className="eyebrow px-4 py-3 text-right">Award</th>
                <th className="eyebrow px-4 py-3 text-right">Received</th>
                <th className="eyebrow px-4 py-3 text-right">Paid out</th>
                <th className="eyebrow px-4 py-3 text-right">Expended</th>
                <th className="eyebrow px-4 py-3 text-right">Net balance</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y">
              {data.data.map((p) => (
                <tr key={p.id} className="cursor-pointer hover:bg-slate-50/70" onClick={() => onPick(p.id)}>
                  <td className="max-w-sm px-4 py-3">
                    <p className="truncate font-medium text-slate-800">{p.title}</p>
                    <p className="text-xs text-muted-foreground">
                      <span className="font-mono">{p.code}</span> · {p.funderName ?? 'No funder'} · {p.currency}
                      {p.estimated && <span className="text-amber-700"> · some GHS rates estimated</span>}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs">{money(p.award, p.currency)}</td>
                  <PairCell v={p.received} currency={p.currency} />
                  <PairCell v={p.disbursed} currency={p.currency} />
                  <PairCell v={p.expended} currency={p.currency} />
                  <PairCell v={p.balance} currency={p.currency} strong />
                  <td className="px-2 text-muted-foreground">
                    <ChevronRight className="size-4" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}

function PairCell({ v, currency, strong }: { v: Pair; currency: string; strong?: boolean }) {
  return (
    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
      <span className={cn('block', strong && 'font-semibold', v.pc < 0 && 'text-destructive')}>
        {money(v.pc, currency)}
      </span>
      {currency !== LOCAL_CURRENCY && (
        <span className="block text-[0.7rem] text-muted-foreground">
          {v.ghs == null ? 'no GHS rate' : money(v.ghs, LOCAL_CURRENCY)}
        </span>
      )}
    </td>
  )
}

// ---------------------------------------------------------------- Expenditure

function ExpenditureView({ projectId }: { projectId: number }) {
  const { data: e, isLoading } = useExpenditure(projectId)
  if (isLoading || !e) return <div className="h-96 animate-pulse rounded-2xl bg-muted" />
  const cur: string = e.currency
  const dual: boolean = e.dual
  const s = e.summary
  return (
    <div className="space-y-4">
      <Notes estimated={e.estimated} unconverted={e.unconverted} currency={cur} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <PairTile label="Received from funder" v={s.received} currency={cur} sub={`${s.remittances} remittances`} />
        <PairTile
          label="Paid out in tranches"
          v={s.disbursed}
          currency={cur}
          sub={`${s.tranches} tranches`}
          progress={percent(s.disbursed.pc, s.received.pc)}
        />
        <PairTile
          label="Expended"
          v={s.expended}
          currency={cur}
          sub="Accepted retirement receipts"
          progress={percent(s.expended.pc, s.disbursed.pc)}
          tone="success"
        />
        <PairTile label="Paid out, not yet accounted" v={pairAdd(s.unretired, s.pending)} currency={cur} sub="Unretired or in review" />
        <PairTile label="Net balance" v={s.balance} currency={cur} sub="Received less paid out" strong />
      </div>
      {(e.phases as Array<Row>).length === 0 ? (
        <Card>
          <EmptyState icon={PieChart} title="No phases yet" description="Expenditure is reported by phase and activity." />
        </Card>
      ) : (
        <Card>
          <CardHeader
            title="Expenditure by activity"
            description={
              dual
                ? `What each activity has spent, from accepted receipts, in ${cur} and in GHS at the rate of the remittance each tranche came from.`
                : 'What each activity has spent, from accepted receipts.'
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-sm">
              <thead className="border-b bg-slate-50/70 text-left">
                <tr>
                  <th className="eyebrow px-4 py-3">Activity</th>
                  <th className="eyebrow px-4 py-3 text-right">Budget</th>
                  <th className="eyebrow px-4 py-3 text-right">Expended ({cur})</th>
                  {dual && <th className="eyebrow px-4 py-3 text-right">Expended (GHS)</th>}
                  <th className="eyebrow px-4 py-3 text-right">In review ({cur})</th>
                  <th className="eyebrow px-4 py-3 text-right">Budget left</th>
                  <th className="eyebrow w-36 px-4 py-3">Used</th>
                </tr>
              </thead>
              {(e.phases as Array<Row>).map((ph) => (
                <tbody key={ph.id} className="divide-y border-b">
                  <tr className="bg-primary-soft/40">
                    <td className="px-4 py-2.5" colSpan={dual ? 7 : 6}>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="font-semibold text-slate-900">
                          Phase {ph.phaseNo}: {ph.title}
                        </span>
                        <span className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          <span>
                            Budget <b className="font-mono text-slate-700">{money(ph.budget, cur)}</b>
                          </span>
                          <span>
                            Paid out <b className="font-mono text-slate-700">{fmtPair(ph.disbursed, cur, dual)}</b>
                          </span>
                          <span>
                            Not yet accounted{' '}
                            <b className="font-mono text-slate-700">{fmtPair(pairAdd(ph.unretired, ph.pending), cur, dual)}</b>
                          </span>
                        </span>
                      </div>
                    </td>
                  </tr>
                  {(ph.activities as Array<Row>).length === 0 && (
                    <tr>
                      <td className="px-4 py-3 text-xs text-muted-foreground" colSpan={dual ? 7 : 6}>
                        No activities in this phase.
                      </td>
                    </tr>
                  )}
                  {(ph.activities as Array<Row>).map((a) => {
                    const comparable = a.budgetCurrency === cur
                    const used = comparable ? percent(a.expended.pc, a.budget) : null
                    return (
                      <tr key={a.id} className="align-top hover:bg-slate-50/60">
                        <td className="max-w-sm px-4 py-3">
                          <p className="font-medium text-slate-800">{a.title}</p>
                          <p className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                            <StatusBadge status={a.status} label={ACTIVITY_STATUS_LABELS[a.status as 'PLANNED']} />
                            {a.receipts} receipt line{a.receipts === 1 ? '' : 's'}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs">{money(a.budget, a.budgetCurrency)}</td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold">{money(a.expended.pc, cur)}</td>
                        {dual && (
                          <td className="px-4 py-3 text-right font-mono text-xs">
                            {a.expended.ghs == null ? '—' : money(a.expended.ghs, LOCAL_CURRENCY)}
                          </td>
                        )}
                        <td className="px-4 py-3 text-right font-mono text-xs text-amber-700">
                          {a.pending.pc ? money(a.pending.pc, cur) : '—'}
                        </td>
                        <td
                          className={cn(
                            'px-4 py-3 text-right font-mono text-xs',
                            a.variance && a.variance.pc < 0 && 'text-destructive',
                          )}
                        >
                          {a.variance ? money(a.variance.pc, cur) : '—'}
                        </td>
                        <td className="px-4 py-3">
                          {used == null ? (
                            <span className="text-[0.7rem] text-muted-foreground">Budget in {a.budgetCurrency}</span>
                          ) : (
                            <>
                              <ProgressBar value={used} tone={used > 100 ? 'danger' : 'success'} />
                              <span className="font-mono text-[0.68rem] text-muted-foreground">{used}%</span>
                            </>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                  <tr className="bg-slate-50/80 text-xs font-semibold">
                    <td className="px-4 py-2.5 text-right uppercase" colSpan={2}>
                      Phase {ph.phaseNo} total
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono">{money(ph.expended.pc, cur)}</td>
                    {dual && (
                      <td className="px-4 py-2.5 text-right font-mono">
                        {ph.expended.ghs == null ? '—' : money(ph.expended.ghs, LOCAL_CURRENCY)}
                      </td>
                    )}
                    <td className="px-4 py-2.5 text-right font-mono">{money(ph.pending.pc, cur)}</td>
                    <td colSpan={2} />
                  </tr>
                </tbody>
              ))}
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
                  <td className="px-4 py-3 text-right text-xs uppercase" colSpan={2}>
                    Project total
                  </td>
                  <td className="px-4 py-3 text-right font-mono">{money(s.expended.pc, cur)}</td>
                  {dual && (
                    <td className="px-4 py-3 text-right font-mono">
                      {s.expended.ghs == null ? '—' : money(s.expended.ghs, LOCAL_CURRENCY)}
                    </td>
                  )}
                  <td className="px-4 py-3 text-right font-mono">{money(s.pending.pc, cur)}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      )}
      {dual && (e.remittances as Array<Row>).length > 0 && (
        <Card>
          <CardHeader title="Rates used" description="Each remittance’s rate into cedis, tied from the rate register." />
          <CardBody className="flex flex-wrap gap-2">
            {(e.remittances as Array<Row>).map((r) => (
              <span key={r.id} className="inline-flex items-center gap-2 rounded-full border bg-white py-1 pr-1 pl-3 text-xs">
                <span className="font-mono font-semibold">{r.reference}</span>
                <span className="text-muted-foreground">{date(r.receivedAt)}</span>
                <span className={cn('font-mono', r.rateEstimated && 'text-amber-700')}>
                  1 {cur} = {showRate(r.ghsRate)} GHS{r.rateEstimated ? ' (register)' : ''}
                </span>
                <RemittanceHistoryButton id={r.id} label="" />
              </span>
            ))}
          </CardBody>
        </Card>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- Statement

function StatementView({ projectId }: { projectId: number }) {
  const { data: st, isLoading } = useStatement(projectId)
  if (isLoading || !st) return <div className="h-96 animate-pulse rounded-2xl bg-muted" />
  const cur = st.currency
  const dual = st.dual
  const lines = st.lines
  const t = st.totals
  const head = 'eyebrow px-3 py-2.5 text-right'
  return (
    <div className="space-y-4">
      <Notes estimated={st.estimated} unconverted={st.unconverted} currency={cur} />
      <Card>
        <CardHeader
          title="Balance statement"
          description={
            dual
              ? `Receipts (credit) and tranches paid (debit), with running balances in GHS and ${cur}. Receipts show their GHS rate; tranches their voucher.`
              : 'Receipts (credit) and tranches paid (debit), with the running balance.'
          }
        />
        {lines.length === 0 ? (
          <EmptyState icon={Scale} title="Nothing recorded yet" description="Remittances and tranches appear here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] text-sm">
              <thead className="border-b bg-slate-50/70 text-left">
                <tr>
                  <th className="eyebrow px-3 py-2.5" rowSpan={dual ? 2 : 1}>
                    Date
                  </th>
                  <th className="eyebrow px-3 py-2.5" rowSpan={dual ? 2 : 1}>
                    Details
                  </th>
                  {dual ? (
                    <>
                      <th className="eyebrow border-l px-3 py-2 text-center" colSpan={2}>
                        Debit
                      </th>
                      <th className="eyebrow border-l px-3 py-2 text-center" colSpan={2}>
                        Credit
                      </th>
                      <th className="eyebrow border-l px-3 py-2 text-center" colSpan={2}>
                        Balance
                      </th>
                    </>
                  ) : (
                    <>
                      <th className={head}>Debit</th>
                      <th className={head}>Credit</th>
                      <th className={head}>Balance</th>
                    </>
                  )}
                  <th className="eyebrow px-3 py-2.5" rowSpan={dual ? 2 : 1}>
                    {dual ? 'Rate / Ref.' : 'Ref.'}
                  </th>
                </tr>
                {dual && (
                  <tr className="border-t">
                    {['GHS', cur, 'GHS', cur, 'GHS', cur].map((c, i) => (
                      <th key={i} className={cn(head, i % 2 === 0 && 'border-l')}>
                        {c}
                      </th>
                    ))}
                  </tr>
                )}
              </thead>
              <tbody className="divide-y">
                {lines.map((l, i) => {
                  const newYear = i === 0 || lines[i - 1]!.date.slice(0, 4) !== l.date.slice(0, 4)
                  const isIn = l.kind === 'remittance'
                  return (
                    <StatementRow key={`${l.kind}-${l.id}`} l={l} cur={cur} dual={dual} isIn={isIn} year={newYear ? l.date.slice(0, 4) : null} />
                  )
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
                  <td className="px-3 py-3 text-right text-xs uppercase" colSpan={2}>
                    Total / closing balance
                  </td>
                  {dual ? (
                    <>
                      <Num v={t.debit.ghs} c="GHS" />
                      <Num v={t.debit.pc} c={cur} />
                      <Num v={t.credit.ghs} c="GHS" />
                      <Num v={t.credit.pc} c={cur} />
                      <Num v={t.balance.ghs} c="GHS" strong />
                      <Num v={t.balance.pc} c={cur} strong />
                    </>
                  ) : (
                    <>
                      <Num v={t.debit.pc} c={cur} />
                      <Num v={t.credit.pc} c={cur} />
                      <Num v={t.balance.pc} c={cur} strong />
                    </>
                  )}
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}

function StatementRow({
  l,
  cur,
  dual,
  isIn,
  year,
}: {
  l: Statement['lines'][number]
  cur: string
  dual: boolean
  isIn: boolean
  year: string | null
}) {
  return (
    <>
      {year && (
        <tr className="bg-slate-50/60">
          <td className="px-3 py-1.5 font-mono text-xs font-bold text-slate-700" colSpan={dual ? 9 : 6}>
            {year}
          </td>
        </tr>
      )}
      <tr className={cn('align-top', isIn && 'bg-emerald-50/40')}>
        <td className="px-3 py-2.5 text-xs whitespace-nowrap text-muted-foreground">{date(l.date, 'short')}</td>
        <td className="max-w-md px-3 py-2.5 text-xs">
          <p className="text-slate-800">{l.details}</p>
          <p className="text-[0.7rem] text-muted-foreground">
            {isIn ? (
              <>
                <span className="font-mono">{l.reference}</span> · {money(l.amount, l.currency)}
              </>
            ) : (
              <>
                {money(l.amount, l.currency)}
                {l.remittanceReference ? (
                  <>
                    {' '}
                    · from <span className="font-mono">{l.remittanceReference}</span>
                  </>
                ) : (
                  <span className="text-amber-700"> · not tied to a remittance</span>
                )}
                {!l.charged && <span className="font-semibold text-amber-700"> · no rate, not counted</span>}
              </>
            )}
          </p>
        </td>
        {dual ? (
          <>
            <Num v={isIn ? null : l.debit.ghs} c="GHS" blank={isIn} />
            <Num v={isIn ? null : l.debit.pc} c={cur} blank={isIn} />
            <Num v={isIn ? l.credit.ghs : null} c="GHS" blank={!isIn} tone="in" />
            <Num v={isIn ? l.credit.pc : null} c={cur} blank={!isIn} tone="in" />
            <Num v={l.balance.ghs} c="GHS" strong />
            <Num v={l.balance.pc} c={cur} strong />
          </>
        ) : (
          <>
            <Num v={isIn ? null : l.debit.pc} c={cur} blank={isIn} />
            <Num v={isIn ? l.credit.pc : null} c={cur} blank={!isIn} tone="in" />
            <Num v={l.balance.pc} c={cur} strong />
          </>
        )}
        <td className="px-3 py-2.5 font-mono text-xs whitespace-nowrap">
          {isIn && dual ? (
            <span className={cn(l.rateEstimated && 'text-amber-700')}>{showRate(l.rate)}</span>
          ) : (
            l.reference
          )}
        </td>
      </tr>
    </>
  )
}

function Num({
  v,
  strong,
  blank,
  tone,
}: {
  v: number | null
  /** The column's currency (shown in the heading). */
  c: string
  strong?: boolean
  blank?: boolean
  tone?: 'in'
}) {
  return (
    <td
      className={cn(
        'px-3 py-2.5 text-right font-mono text-xs whitespace-nowrap tabular-nums',
        strong && 'font-semibold',
        tone === 'in' && 'text-emerald-700',
        v != null && v < 0 && 'text-destructive',
      )}
    >
      {blank ? '' : v == null ? '—' : figure(v)}
    </td>
  )
}

// ---------------------------------------------------------------- Bits

function Notes({ estimated, unconverted, currency }: { estimated: boolean; unconverted: number; currency: string }) {
  if (!estimated && !unconverted) return null
  return (
    <div className="space-y-2">
      {estimated && (
        <p className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-warning-soft px-4 py-3 text-sm text-amber-800">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          Some older records aren’t tied to a remittance rate, so their GHS values use the nearest remittance’s rate or
          the rate register for the day.
        </p>
      )}
      {unconverted > 0 && (
        <p className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-warning-soft px-4 py-3 text-sm text-amber-800">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          {unconverted} older tranche{unconverted === 1 ? ' has' : 's have'} no rate into {currency} and{' '}
          {unconverted === 1 ? 'is' : 'are'} not counted. Edit {unconverted === 1 ? 'it' : 'them'} to choose the
          remittance paid from.
        </p>
      )}
    </div>
  )
}

const pairAdd = (a: Pair, b: Pair): Pair => ({
  pc: a.pc + b.pc,
  ghs: a.ghs == null || b.ghs == null ? null : a.ghs + b.ghs,
})
const fmtPair = (v: Pair, cur: string, dual: boolean) =>
  dual && v.ghs != null ? `${money(v.pc, cur)} · ${money(v.ghs, LOCAL_CURRENCY)}` : money(v.pc, cur)

function Tile({
  label,
  value,
  sub,
  progress,
  tone = 'primary',
  strong,
  ghs,
}: {
  label: string
  value: string
  sub?: string
  progress?: number
  tone?: 'primary' | 'success'
  strong?: boolean
  ghs?: React.ReactNode
}) {
  return (
    <div className={cn('rounded-2xl border p-4', strong ? 'border-primary bg-primary text-white' : 'bg-white')}>
      <p className={cn('eyebrow', strong && 'text-white/60')}>{label}</p>
      <p className="mt-1.5 font-mono text-lg font-semibold tabular-nums">{value}</p>
      {ghs}
      {progress !== undefined && <ProgressBar value={progress} tone={tone} className="mt-2" />}
      {sub && <p className={cn('mt-1.5 text-xs', strong ? 'text-white/65' : 'text-muted-foreground')}>{sub}</p>}
    </div>
  )
}

function PairTile({
  label,
  v,
  currency,
  sub,
  progress,
  tone,
  strong,
}: {
  label: string
  v: Pair
  currency: string
  sub?: string
  progress?: number
  tone?: 'primary' | 'success'
  strong?: boolean
}) {
  return (
    <Tile
      label={label}
      value={money(v.pc, currency)}
      ghs={<GhsLine currency={currency} value={v.ghs} inverse={strong} />}
      sub={sub}
      progress={progress}
      tone={tone}
      strong={strong}
    />
  )
}
