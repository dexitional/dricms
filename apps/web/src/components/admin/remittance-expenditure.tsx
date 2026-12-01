// A project's expenditure by remittance (GET /api/projects/:id/expenditure):
// each funder remittance, oldest first, with the tranches (payment requests
// issued) paid out of it in date order and its running net balance — laid
// out like the balance sheet, in the project's currency and in GHS.
import { Fragment, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  ChartNoAxesCombined,
  FileSpreadsheet,
  Landmark,
  Loader2,
  Plus,
  Printer,
  Receipt,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@dric/ui'
import { api, errorMessage } from '#/lib/api-client'
import { date, money, percent } from '#/lib/format'
import { showRate } from '#/lib/funds'
import { RETIREMENT_STATE_LABELS } from '#/lib/labels'
import { UNALLOCATED_COLOR, sectionColor } from '#/lib/remittance-colors'
import type { SectionColor } from '#/lib/remittance-colors'
import { downloadRemittanceExpenditureXlsx } from '#/lib/remittance-expenditure-xlsx'
import { Button } from '#/components/ui/button'
import { Card, CardHeader } from '#/components/ui/card'
import { EmptyState, ProgressBar, StatusBadge } from './page'
import { GhsLine } from './ghs'
import { RemittanceHistoryButton } from './remittance-history'
import { BalanceSheetSkeleton } from './skeletons'
import { useCan } from './session'

type Pair = { pc: number; ghs: number | null }
type Row = Record<string, any>

export function useRemittanceExpenditure(projectId: string) {
  return useQuery({
    queryKey: ['projects', projectId, 'expenditure'],
    queryFn: () => api.get<Row>(`/projects/${projectId}/expenditure`),
  })
}

/** Exports the expenditure by remittance to Excel (ExcelJS loads on demand). */
export function useExpenditureExport(data: Row | undefined) {
  const [busy, setBusy] = useState(false)
  const run = async () => {
    if (!data) return
    setBusy(true)
    try {
      await downloadRemittanceExpenditureXlsx(data)
    } catch (err) {
      toast.error(`Couldn’t create the Excel file: ${errorMessage(err)}`)
    } finally {
      setBusy(false)
    }
  }
  return { run, busy }
}

export function RemittanceExpenditure({ projectId }: { projectId: string }) {
  const { data: e } = useRemittanceExpenditure(projectId)
  const exporter = useExpenditureExport(e)
  const canRecord = useCan('remittances', 'manage')
  const canReport = useCan('reports')
  if (!e) return <BalanceSheetSkeleton />
  const cur: string = e.currency
  const dual: boolean = e.dual
  const groups = e.groups as Array<Row>
  const unallocated = e.unallocated as Array<Row>
  const t = e.totals as { received: Pair; issued: Pair; net: Pair }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Tile label="Received in remittances" v={t.received} cur={cur} sub={`${groups.length} remittance${groups.length === 1 ? '' : 's'}`} />
        <Tile
          label="Issued in payment requests"
          v={t.issued}
          cur={cur}
          sub={`${percent(t.issued.pc, t.received.pc)}% of funds received`}
          progress={percent(t.issued.pc, t.received.pc)}
        />
        <Tile label="Net balance" v={t.net} cur={cur} sub="Received less issued" strong />
      </div>

      {e.estimated && (
        <p className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-warning-soft px-4 py-3 text-sm text-amber-800">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          Some older records aren’t tied to a remittance rate; their GHS values use the nearest remittance’s or the
          register’s rate.
        </p>
      )}

      <Card>
        <CardHeader
          title="Expenditure by remittance"
          description={`Each remittance and the payment requests issued from it, oldest first, with its running net balance in ${cur}${dual ? ' and GHS' : ''}`}
          action={
            <div className="flex flex-wrap gap-2">
              {canReport && (
                <Button size="sm" variant="outline" asChild>
                  <Link to="/admin/reports" search={{ projectId: Number(projectId) }}>
                    <ChartNoAxesCombined /> Finance report
                  </Link>
                </Button>
              )}
              <Button size="sm" variant="outline" asChild>
                <a href={`/print/remittance-expenditure/${projectId}`} target="_blank" rel="noreferrer">
                  <Printer /> Print
                </a>
              </Button>
              <Button size="sm" variant="outline" onClick={() => void exporter.run()} disabled={exporter.busy}>
                {exporter.busy ? <Loader2 className="animate-spin" /> : <FileSpreadsheet />} Export to Excel
              </Button>
              {canRecord && (
                <Button size="sm" asChild>
                  <Link to="/admin/remittances/new" search={{ projectId: Number(projectId) }}>
                    <Plus /> Record remittance
                  </Link>
                </Button>
              )}
            </div>
          }
        />
        {groups.length === 0 && unallocated.length === 0 ? (
          <EmptyState
            icon={Landmark}
            title="Nothing recorded yet"
            description="Record what the funder sends; payments issued from each remittance appear under it."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="border-b bg-slate-50/70 text-left">
                <tr>
                  <th className="eyebrow px-4 py-3">Date</th>
                  <th className="eyebrow px-4 py-3">Reference</th>
                  <th className="eyebrow px-4 py-3">Details</th>
                  <th className="eyebrow px-4 py-3 text-right">Received</th>
                  <th className="eyebrow px-4 py-3 text-right">Issued</th>
                  <th className="eyebrow px-4 py-3 text-right">Net balance</th>
                </tr>
              </thead>
              {groups.map((g, i) => {
                const c = sectionColor(i)
                return (
                  <tbody key={g.remittance.id} className="border-b-4 border-white">
                    <tr className="align-top" style={{ background: c.header }}>
                      <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-700" style={edge(c)}>
                        <span className="flex items-center gap-2">
                          <NumberBadge n={i + 1} color={c} />
                          {date(g.remittance.receivedAt)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold whitespace-nowrap text-slate-800">
                          <Landmark className="size-3.5" style={{ color: c.accent }} /> {g.remittance.reference}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-sm font-semibold text-slate-900">
                          Remittance {i + 1}:{' '}
                          {g.remittance.description || `Received from ${g.remittance.funderName ?? 'funder'}`}
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-600">
                          {g.remittance.currency !== cur && (
                            <span>{money(g.remittance.amount, g.remittance.currency)}</span>
                          )}
                          {dual && (
                            <span className={cn('font-mono', g.remittance.rateEstimated && 'text-amber-700')}>
                              1 {cur} = {showRate(g.remittance.ghsRate)} GHS
                            </span>
                          )}
                          <span>
                            {g.lines.length} payment request{g.lines.length === 1 ? '' : 's'} issued
                          </span>
                          <RemittanceHistoryButton id={g.remittance.id} className="-my-1" />
                        </p>
                      </td>
                      <Amount v={g.remittance.credit} cur={cur} tone="in" />
                      <td />
                      <Amount v={g.remittance.credit} cur={cur} />
                    </tr>
                    {g.lines.map((l: Row) => (
                      <Line key={l.id} l={l} cur={cur} color={c} />
                    ))}
                    <tr style={{ background: c.header }}>
                      <td colSpan={4} className="px-4 py-3 text-right text-xs font-bold tracking-wide text-slate-800 uppercase" style={edge(c)}>
                        Net balance on remittance {i + 1} ({g.remittance.reference})
                      </td>
                      <Amount v={g.issued} cur={cur} strong />
                      <Amount v={g.net} cur={cur} strong emphasise />
                    </tr>
                  </tbody>
                )
              })}
              {unallocated.length > 0 && (
                <tbody className="border-b-2 border-slate-200">
                  <tr style={{ background: UNALLOCATED_COLOR.header }}>
                    <td colSpan={6} className="px-4 py-2.5 text-xs font-semibold text-amber-800" style={edge(UNALLOCATED_COLOR)}>
                      <span className="inline-flex items-center gap-1.5">
                        <AlertTriangle className="size-3.5" /> Not tied to a remittance (recorded before payments were
                        drawn from remittances). Edit each one to choose its remittance.
                      </span>
                    </td>
                  </tr>
                  {unallocated.map((l) => (
                    <Line key={l.id} l={l} cur={cur} color={UNALLOCATED_COLOR} />
                  ))}
                </tbody>
              )}
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
                  <td colSpan={3} className="px-4 py-3 text-right text-xs tracking-wide uppercase">
                    Total / closing net balance
                  </td>
                  <Amount v={t.received} cur={cur} strong />
                  <Amount v={t.issued} cur={cur} strong />
                  <Amount v={t.net} cur={cur} strong emphasise />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}

/** A coloured left edge marking which remittance section a row belongs to. */
const edge = (c: SectionColor) => ({ boxShadow: `inset 4px 0 0 ${c.accent}` })

function NumberBadge({ n, color }: { n: number; color: SectionColor }) {
  return (
    <span
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-full font-mono text-[0.7rem] font-bold text-white"
      style={{ background: color.accent }}
      aria-label={`Remittance ${n}`}
    >
      {n}
    </span>
  )
}

function Line({ l, cur, color }: { l: Row; cur: string; color: SectionColor }) {
  return (
    <Fragment>
      <tr className="align-top" style={{ background: color.body }}>
        <td className="px-4 py-3 pl-12 text-xs whitespace-nowrap text-slate-600" style={edge(color)}>
          {date(l.paidAt)}
        </td>
        <td className="px-4 py-3">
          <Link
            to="/admin/payments/$paymentId"
            params={{ paymentId: String(l.id) }}
            className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold whitespace-nowrap text-primary hover:underline"
          >
            <Receipt className="size-3.5" /> {l.reference}
          </Link>
        </td>
        <td className="max-w-md px-4 py-3">
          <p className="text-sm text-slate-800">{l.description || l.claimPurpose}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <Link
              to="/admin/claims/$claimId"
              params={{ claimId: String(l.claimId) }}
              className="font-mono hover:text-primary"
            >
              {l.claimReference}
            </Link>
            <span>
              Phase {l.phaseNo} · {l.payee ?? '—'}
            </span>
            {l.currency !== cur && <span>{money(l.amount, l.currency)}</span>}
            <StatusBadge status={l.retirement} label={RETIREMENT_STATE_LABELS[l.retirement]} />
            {!l.charged && <span className="font-semibold text-amber-700">no rate, not counted</span>}
          </p>
        </td>
        <td />
        <Amount v={l.debit} cur={cur} />
        <Amount v={l.balance} cur={cur} />
      </tr>
    </Fragment>
  )
}

function Amount({
  v,
  cur,
  strong,
  emphasise,
  tone,
}: {
  v: Pair
  cur: string
  strong?: boolean
  /** The net balance at the end of a remittance: bold and a touch larger. */
  emphasise?: boolean
  tone?: 'in'
}) {
  return (
    <td className="px-4 py-3 text-right font-mono text-xs whitespace-nowrap tabular-nums">
      <span
        className={cn(
          'block',
          (strong || emphasise) && 'font-bold text-slate-900',
          emphasise && 'text-sm',
          tone === 'in' && 'text-emerald-700',
          v.pc < -0.004 && 'text-destructive',
        )}
      >
        {money(v.pc, cur)}
      </span>
      <GhsLine currency={cur} value={v.ghs} className={emphasise ? 'font-bold text-slate-800' : undefined} />
    </td>
  )
}

function Tile({
  label,
  v,
  cur,
  sub,
  progress,
  strong,
}: {
  label: string
  v: Pair
  cur: string
  sub: string
  progress?: number
  strong?: boolean
}) {
  return (
    <div className={cn('rounded-2xl border p-4', strong ? 'border-primary bg-primary text-white' : 'bg-white')}>
      <p className={cn('eyebrow', strong && 'text-white/60')}>{label}</p>
      <p className={cn('mt-1.5 font-mono text-lg font-semibold tabular-nums', v.pc < -0.004 && !strong && 'text-destructive')}>
        {money(v.pc, cur)}
      </p>
      <GhsLine currency={cur} value={v.ghs} inverse={strong} />
      {progress !== undefined && <ProgressBar value={progress} className="mt-2" />}
      <p className={cn('mt-1.5 text-xs', strong ? 'text-white/65' : 'text-muted-foreground')}>{sub}</p>
    </div>
  )
}

