import { Fragment } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { FileSpreadsheet, Loader2 } from 'lucide-react'
import { errorMessage } from '#/lib/api-client'
import { date, money } from '#/lib/format'
import { LOCAL_CURRENCY, showRate } from '#/lib/funds'
import { RETIREMENT_STATE_LABELS } from '#/lib/labels'
import { UNALLOCATED_COLOR, sectionColor } from '#/lib/remittance-colors'
import type { SectionColor } from '#/lib/remittance-colors'
import { Box, PrintPage, SectionTitle, Stamp, TwoCol } from '#/components/print/sheet'
import { figure } from '#/components/admin/reports-data'
import { useExpenditureExport, useRemittanceExpenditure } from '#/components/admin/remittance-expenditure'

export const Route = createFileRoute('/print/remittance-expenditure/$projectId')({
  head: () => ({ meta: [{ title: 'Expenditure by remittance' }, { name: 'robots', content: 'noindex' }] }),
  component: PrintRemittanceExpenditure,
})

type Row = Record<string, any>
type Pair = { pc: number; ghs: number | null }

function PrintRemittanceExpenditure() {
  const { projectId } = Route.useParams()
  const { data: e, error, isLoading } = useRemittanceExpenditure(projectId)
  const exporter = useExpenditureExport(e)
  const cur: string = e?.currency ?? 'USD'
  const dual = Boolean(e?.dual)
  const cols = dual ? 9 : 6
  const num = 'cell text-right whitespace-nowrap'
  // Keep the section colours when printing.
  const tint = (hex: string) => ({ background: hex, printColorAdjust: 'exact' as const, WebkitPrintColorAdjust: 'exact' as const })
  const amounts = (v: Pair | null, bold = false) =>
    dual ? (
      <>
        <td className={`${num} ${bold ? 'font-bold' : ''}`}>{v ? figure(v.pc) : ''}</td>
        <td className={`${num} ${bold ? 'font-bold' : ''}`}>{v ? (v.ghs == null ? '—' : figure(v.ghs)) : ''}</td>
      </>
    ) : (
      <td className={`${num} ${bold ? 'font-bold' : ''}`}>{v ? figure(v.pc) : ''}</td>
    )
  const lineRow = (l: Row, c: SectionColor) => (
    <tr key={l.id} className="print-avoid-break" style={tint(c.body)}>
      <td className="cell whitespace-nowrap">{date(l.paidAt, 'short')}</td>
      <td className="cell whitespace-nowrap">{l.reference}</td>
      <td className="cell">
        {l.description || l.claimPurpose}
        <div className="text-[8pt]">
          {l.claimReference} · Phase {l.phaseNo} · {l.payee ?? '—'} · {RETIREMENT_STATE_LABELS[l.retirement]}
          {l.currency !== cur && ` · ${money(l.amount, l.currency)}`}
          {!l.charged && ' · no rate, not counted'}
        </div>
      </td>
      {amounts(null)}
      {amounts(l.debit)}
      {amounts(l.balance)}
    </tr>
  )

  return (
    <PrintPage
      runningHead="UCC-DRIC Research/Consultancy Project Funds — Expenditure by Remittance"
      title="Project Expenditure by Remittance"
      loading={isLoading}
      error={error ? errorMessage(error) : null}
      landscape={dual}
      actions={
        <button
          type="button"
          onClick={() => void exporter.run()}
          disabled={!e || exporter.busy}
          className="inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-accent disabled:opacity-50"
        >
          {exporter.busy ? <Loader2 className="size-4 animate-spin" /> : <FileSpreadsheet className="size-4" />} Excel
        </button>
      }
    >
      {e && (
        <>
          <Box label="Project Title:">{`${e.project.title} (${e.project.code})`}</Box>
          <div className="mt-2 space-y-2">
            <TwoCol left={['Coordinator:', e.project.piName]} right={['Funding Agency:', e.project.funderName]} />
            <TwoCol
              left={['Statement Date:', date(new Date().toISOString().slice(0, 10), 'long')]}
              right={['Currency of Account:', dual ? `${cur}, with GHS at each remittance’s rate` : LOCAL_CURRENCY]}
            />
          </div>

          <SectionTitle>Summary</SectionTitle>
          <table className="text-[10pt]">
            <tbody>
              <tr>
                <td className="cell w-1/3 text-center">Received in Remittances</td>
                <td className="cell w-1/3 text-center">Issued in Payment Requests</td>
                <td className="cell w-1/3 text-center font-bold">Net Balance</td>
              </tr>
              <tr>
                {(['received', 'issued', 'net'] as const).map((k) => (
                  <td key={k} className={`cell text-center ${k === 'net' ? 'font-bold' : ''}`}>
                    {money(e.totals[k].pc, cur)}
                    {dual && <div className="text-[9pt]">{money(e.totals[k].ghs, LOCAL_CURRENCY)}</div>}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>

          <SectionTitle>Remittances and Payment Requests Issued</SectionTitle>
          <table className="text-[8.5pt] leading-tight">
            <thead>
              <tr>
                <th className="cell text-left" rowSpan={dual ? 2 : 1}>
                  Date
                </th>
                <th className="cell text-left" rowSpan={dual ? 2 : 1}>
                  Ref.
                </th>
                <th className="cell text-left" rowSpan={dual ? 2 : 1}>
                  Details
                </th>
                {['RECEIVED', 'ISSUED', 'NET BALANCE'].map((h) => (
                  <th key={h} className="cell text-center" colSpan={dual ? 2 : 1}>
                    {h}
                  </th>
                ))}
              </tr>
              {dual && (
                <tr>
                  {[cur, 'GHS', cur, 'GHS', cur, 'GHS'].map((c, i) => (
                    <th key={i} className="cell text-center">
                      {c}
                    </th>
                  ))}
                </tr>
              )}
            </thead>
            <tbody>
              {(e.groups as Array<Row>).map((g, i) => {
                const c = sectionColor(i)
                const r = g.remittance
                return (
                  <Fragment key={r.id}>
                    <tr className="print-avoid-break" style={tint(c.header)}>
                      <td className="cell font-bold whitespace-nowrap">{date(r.receivedAt, 'short')}</td>
                      <td className="cell font-bold whitespace-nowrap">{r.reference}</td>
                      <td className="cell font-bold">
                        Remittance {i + 1}: {r.description || `Received from ${r.funderName ?? 'funder'}`}
                        {dual && r.ghsRate && (
                          <span className="font-normal">
                            {' '}
                            (1 {cur} = {showRate(r.ghsRate)} GHS)
                          </span>
                        )}
                      </td>
                      {amounts(r.credit)}
                      {amounts(null)}
                      {amounts(r.credit)}
                    </tr>
                    {(g.lines as Array<Row>).map((l) => lineRow(l, c))}
                    <tr className="print-avoid-break" style={tint(c.header)}>
                      <td className="cell text-right font-bold" colSpan={dual ? 5 : 4}>
                        NET BALANCE ON REMITTANCE {i + 1} ({r.reference})
                      </td>
                      {amounts(g.issued, true)}
                      {amounts(g.net, true)}
                    </tr>
                  </Fragment>
                )
              })}
              {(e.unallocated as Array<Row>).length > 0 && (
                <>
                  <tr style={tint(UNALLOCATED_COLOR.header)}>
                    <td className="cell font-bold" colSpan={cols}>
                      Not tied to a remittance (recorded before payments were drawn from remittances)
                    </td>
                  </tr>
                  {(e.unallocated as Array<Row>).map((l) => lineRow(l, UNALLOCATED_COLOR))}
                </>
              )}
              <tr>
                <td className="cell text-right font-bold" colSpan={3}>
                  TOTAL / CLOSING NET BALANCE
                </td>
                {amounts(e.totals.received, true)}
                {amounts(e.totals.issued, true)}
                {amounts(e.totals.net, true)}
              </tr>
            </tbody>
          </table>

          <table className="print-avoid-break mt-8">
            <tbody>
              <tr className="h-[20mm]">
                <td className="cell w-1/3">Prepared by (Accountant):</td>
                <td className="cell w-1/3">Checked by (Principal Investigator):</td>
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
