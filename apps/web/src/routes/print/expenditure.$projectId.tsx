import { Fragment } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { errorMessage } from '#/lib/api-client'
import { date, money, percent } from '#/lib/format'
import { LOCAL_CURRENCY, showRate } from '#/lib/funds'
import { ACTIVITY_STATUS_LABELS } from '#/lib/labels'
import { Box, PrintPage, SectionTitle, Stamp, TwoCol } from '#/components/print/sheet'
import { figure, useExpenditure } from '#/components/admin/reports-data'

export const Route = createFileRoute('/print/expenditure/$projectId')({
  head: () => ({ meta: [{ title: 'Project expenditure report' }, { name: 'robots', content: 'noindex' }] }),
  component: PrintExpenditure,
})

type Row = Record<string, any>
type Pair = { pc: number; ghs: number | null }

function PrintExpenditure() {
  const projectId = Number(Route.useParams().projectId)
  const { data: e, error, isLoading } = useExpenditure(projectId)
  const cur: string = e?.currency ?? 'USD'
  const dual = Boolean(e?.dual)
  const s = e?.summary
  const both = (v: Pair) =>
    dual ? (
      <>
        {money(v.pc, cur)}
        <div className="text-[8.5pt]">{v.ghs == null ? '—' : money(v.ghs, LOCAL_CURRENCY)}</div>
      </>
    ) : (
      money(v.pc, cur)
    )
  const cell = 'cell text-right whitespace-nowrap'
  const cols = dual ? 7 : 6
  return (
    <PrintPage
      runningHead="UCC-DRIC Research/Consultancy Project Funds — Expenditure Report"
      title="Project Expenditure Report"
      loading={isLoading}
      error={error ? errorMessage(error) : null}
      landscape={dual}
    >
      {e && s && (
        <>
          <Box label="Project Title:">{`${e.project.title} (${e.project.code})`}</Box>
          <div className="mt-2 space-y-2">
            <TwoCol left={['Coordinator:', e.project.piName]} right={['Funding Agency:', e.project.funderName]} />
            <TwoCol
              left={['Report Date:', date(new Date().toISOString().slice(0, 10), 'long')]}
              right={['Currency of Account:', dual ? `${cur} (with GHS equivalents)` : LOCAL_CURRENCY]}
            />
          </div>

          <SectionTitle>Summary</SectionTitle>
          <table className="text-[10pt]">
            <tbody>
              <tr>
                {['Total Award', 'Received from Funder', 'Paid Out in Tranches', 'Expended (Accepted Receipts)', 'Not Yet Accounted For', 'Net Balance'].map(
                  (h) => (
                    <td key={h} className="cell text-center">
                      {h}
                    </td>
                  ),
                )}
              </tr>
              <tr>
                <td className="cell text-center">{money(s.award, cur)}</td>
                <td className="cell text-center">{both(s.received)}</td>
                <td className="cell text-center">{both(s.disbursed)}</td>
                <td className="cell text-center">{both(s.expended)}</td>
                <td className="cell text-center">
                  {both({
                    pc: s.unretired.pc + s.pending.pc,
                    ghs: s.unretired.ghs == null || s.pending.ghs == null ? null : s.unretired.ghs + s.pending.ghs,
                  })}
                </td>
                <td className="cell text-center font-bold">{both(s.balance)}</td>
              </tr>
            </tbody>
          </table>

          <SectionTitle>Expenditure by Phase and Activity</SectionTitle>
          <table className="text-[9pt] leading-tight">
            <thead>
              <tr>
                <th className="cell text-left">Activity</th>
                <th className="cell text-left">Status</th>
                <th className="cell text-right">Budget</th>
                <th className="cell text-right">Expended ({cur})</th>
                {dual && <th className="cell text-right">Expended (GHS)</th>}
                <th className="cell text-right">In Review ({cur})</th>
                <th className="cell text-right">Budget Left</th>
              </tr>
            </thead>
            <tbody>
              {(e.phases as Array<Row>).map((ph) => (
                <Fragment key={ph.id}>
                  <tr className="print-avoid-break">
                    <td className="cell font-bold" colSpan={cols}>
                      Phase {ph.phaseNo}: {ph.title} — budget {money(ph.budget, cur)}; paid out{' '}
                      {money(ph.disbursed.pc, cur)}
                      {dual && ph.disbursed.ghs != null && ` (${money(ph.disbursed.ghs, LOCAL_CURRENCY)})`}
                    </td>
                  </tr>
                  {(ph.activities as Array<Row>).map((a) => (
                    <tr key={a.id} className="print-avoid-break">
                      <td className="cell">{a.title}</td>
                      <td className="cell">{ACTIVITY_STATUS_LABELS[a.status as 'PLANNED']}</td>
                      <td className={cell}>{money(a.budget, a.budgetCurrency)}</td>
                      <td className={cell}>{figure(a.expended.pc)}</td>
                      {dual && <td className={cell}>{a.expended.ghs == null ? '—' : figure(a.expended.ghs)}</td>}
                      <td className={cell}>{a.pending.pc ? figure(a.pending.pc) : ''}</td>
                      <td className={cell}>
                        {a.variance
                          ? `${figure(a.variance.pc)} (${percent(a.expended.pc, a.budget)}% used)`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                  {(ph.activities as Array<Row>).length === 0 && (
                    <tr>
                      <td className="cell italic" colSpan={cols}>
                        No activities recorded.
                      </td>
                    </tr>
                  )}
                  <tr>
                    <td className="cell text-right font-bold" colSpan={3}>
                      Phase {ph.phaseNo} Total
                    </td>
                    <td className={`${cell} font-bold`}>{figure(ph.expended.pc)}</td>
                    {dual && <td className={`${cell} font-bold`}>{ph.expended.ghs == null ? '—' : figure(ph.expended.ghs)}</td>}
                    <td className={`${cell} font-bold`}>{figure(ph.pending.pc)}</td>
                    <td className="cell" />
                  </tr>
                </Fragment>
              ))}
              <tr>
                <td className="cell text-right font-bold" colSpan={3}>
                  PROJECT TOTAL
                </td>
                <td className={`${cell} font-bold`}>{figure(s.expended.pc)}</td>
                {dual && <td className={`${cell} font-bold`}>{s.expended.ghs == null ? '—' : figure(s.expended.ghs)}</td>}
                <td className={`${cell} font-bold`}>{figure(s.pending.pc)}</td>
                <td className="cell" />
              </tr>
            </tbody>
          </table>

          {dual && (e.remittances as Array<Row>).length > 0 && (
            <>
              <SectionTitle>Remittance Rates Used</SectionTitle>
              <table className="text-[9pt]">
                <thead>
                  <tr>
                    <th className="cell text-left">Remittance</th>
                    <th className="cell text-left">Received</th>
                    <th className="cell text-right">Amount</th>
                    <th className="cell text-right">Credited ({cur})</th>
                    <th className="cell text-right">Rate (1 {cur} = GHS)</th>
                    <th className="cell text-right">In GHS</th>
                  </tr>
                </thead>
                <tbody>
                  {(e.remittances as Array<Row>).map((r) => (
                    <tr key={r.id}>
                      <td className="cell font-mono">{r.reference}</td>
                      <td className="cell">{date(r.receivedAt, 'short')}</td>
                      <td className={cell}>{money(r.amount, r.currency)}</td>
                      <td className={cell}>{figure(r.credit.pc)}</td>
                      <td className={cell}>
                        {showRate(r.ghsRate)}
                        {r.rateEstimated ? ' *' : ''}
                      </td>
                      <td className={cell}>{r.credit.ghs == null ? '—' : figure(r.credit.ghs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {e.estimated && (
                <p className="mt-1 text-[8.5pt] italic">* From the rate register (record not tied to a rate).</p>
              )}
            </>
          )}
          <p className="mt-2 text-[9pt] italic">
            Expenditure is what accepted retirement receipts show was spent on each activity
            {dual ? `, in ${cur} and in GHS at the rate of the remittance each tranche was paid from` : ''}.
          </p>

          <table className="print-avoid-break mt-8">
            <tbody>
              <tr className="h-[20mm]">
                <td className="cell w-1/3">Prepared by (Accountant):</td>
                <td className="cell w-1/3">Checked by (Grant Officer):</td>
                <td className="cell w-1/3">Certified by (Director, DRIC):</td>
              </tr>
              <tr>
                <td className="cell">Date:</td>
                <td className="cell">Date:</td>
                <td className="cell">Date:</td>
              </tr>
            </tbody>
          </table>
          <Stamp reference={e.project.code} />
        </>
      )}
    </PrintPage>
  )
}
