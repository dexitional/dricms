import { Fragment } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { FileSpreadsheet, Loader2 } from 'lucide-react'
import { errorMessage } from '#/lib/api-client'
import { date, money } from '#/lib/format'
import { LOCAL_CURRENCY, showRate } from '#/lib/funds'
import { Box, PrintPage, SectionTitle, Stamp, TwoCol } from '#/components/print/sheet'
import { figure, useStatement, useStatementExport } from '#/components/admin/reports-data'

export const Route = createFileRoute('/print/statement/$projectId')({
  head: () => ({ meta: [{ title: 'Balance statement' }, { name: 'robots', content: 'noindex' }] }),
  component: PrintStatement,
})

function PrintStatement() {
  const projectId = Number(Route.useParams().projectId)
  const { data: st, error, isLoading } = useStatement(projectId)
  const exporter = useStatementExport(projectId)
  const cur = st?.currency ?? 'USD'
  const dual = Boolean(st?.dual)
  const cell = 'cell text-right whitespace-nowrap'
  return (
    <PrintPage
      runningHead="UCC-DRIC Research/Consultancy Project Funds — Balance Statement"
      title="Project Balance Statement"
      loading={isLoading}
      error={error ? errorMessage(error) : null}
      landscape={dual}
      actions={
        <button
          type="button"
          onClick={() => void exporter.run()}
          disabled={!exporter.ready || exporter.busy}
          className="inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-accent disabled:opacity-50"
        >
          {exporter.busy ? <Loader2 className="size-4 animate-spin" /> : <FileSpreadsheet className="size-4" />} Excel
        </button>
      }
    >
      {st && (
        <>
          <Box label="Project Title:">{`${st.project.title} (${st.project.code})`}</Box>
          <div className="mt-2 space-y-2">
            <TwoCol left={['Coordinator:', st.project.piName]} right={['Funding Agency:', st.project.funderName]} />
            <TwoCol
              left={['Statement Date:', date(new Date().toISOString().slice(0, 10), 'long')]}
              right={[
                'Currency of Account:',
                dual ? `${cur}, with GHS equivalents at each remittance’s rate` : LOCAL_CURRENCY,
              ]}
            />
          </div>

          <SectionTitle>Statement of Account</SectionTitle>
          <table className="text-[8.5pt] leading-tight">
            <thead>
              <tr>
                <th className="cell text-left" rowSpan={dual ? 2 : 1}>
                  Date
                </th>
                <th className="cell text-left" rowSpan={dual ? 2 : 1}>
                  Details
                </th>
                {dual ? (
                  <>
                    <th className="cell text-center" colSpan={2}>
                      DEBIT
                    </th>
                    <th className="cell text-center" colSpan={2}>
                      CREDIT
                    </th>
                    <th className="cell text-center" colSpan={2}>
                      BALANCE
                    </th>
                  </>
                ) : (
                  <>
                    <th className="cell text-right">DEBIT</th>
                    <th className="cell text-right">CREDIT</th>
                    <th className="cell text-right">BALANCE</th>
                  </>
                )}
                <th className="cell text-left" rowSpan={dual ? 2 : 1}>
                  {dual ? 'Rate / Ref.' : 'Ref.'}
                </th>
              </tr>
              {dual && (
                <tr>
                  {['GHS', cur, 'GHS', cur, 'GHS', cur].map((c, i) => (
                    <th key={i} className="cell text-center">
                      {c}
                    </th>
                  ))}
                </tr>
              )}
            </thead>
            <tbody>
              {st.lines.map((l, i) => {
                const isIn = l.kind === 'remittance'
                const year = i === 0 || st.lines[i - 1]!.date.slice(0, 4) !== l.date.slice(0, 4)
                return (
                  <Fragment key={`${l.kind}-${l.id}`}>
                    {year && (
                      <tr>
                        <td className="cell font-bold" colSpan={dual ? 9 : 6}>
                          {l.date.slice(0, 4)}
                        </td>
                      </tr>
                    )}
                    <tr className="print-avoid-break">
                      <td className="cell whitespace-nowrap">{date(l.date, 'short')}</td>
                      <td className="cell">
                        {l.details}
                        {!isIn && !l.charged && <i> (no rate; not counted)</i>}
                      </td>
                      {dual ? (
                        <>
                          <td className={cell}>{isIn ? '' : figure(l.debit.ghs ?? 0)}</td>
                          <td className={cell}>{isIn ? '' : figure(l.debit.pc)}</td>
                          <td className={cell}>{isIn ? figure(l.credit.ghs ?? 0) : ''}</td>
                          <td className={cell}>{isIn ? figure(l.credit.pc) : ''}</td>
                          <td className={`${cell} font-bold`}>{figure(l.balance.ghs ?? 0)}</td>
                          <td className={`${cell} font-bold`}>{figure(l.balance.pc)}</td>
                        </>
                      ) : (
                        <>
                          <td className={cell}>{isIn ? '' : figure(l.debit.pc)}</td>
                          <td className={cell}>{isIn ? figure(l.credit.pc) : ''}</td>
                          <td className={`${cell} font-bold`}>{figure(l.balance.pc)}</td>
                        </>
                      )}
                      <td className="cell font-mono whitespace-nowrap">
                        {isIn && dual ? showRate(l.rate) : l.reference}
                      </td>
                    </tr>
                  </Fragment>
                )
              })}
              <tr>
                <td className="cell text-right font-bold" colSpan={2}>
                  TOTAL / CLOSING BALANCE
                </td>
                {dual ? (
                  <>
                    <td className={`${cell} font-bold`}>{figure(st.totals.debit.ghs ?? 0)}</td>
                    <td className={`${cell} font-bold`}>{figure(st.totals.debit.pc)}</td>
                    <td className={`${cell} font-bold`}>{figure(st.totals.credit.ghs ?? 0)}</td>
                    <td className={`${cell} font-bold`}>{figure(st.totals.credit.pc)}</td>
                    <td className={`${cell} font-bold`}>{figure(st.totals.balance.ghs ?? 0)}</td>
                    <td className={`${cell} font-bold`}>{figure(st.totals.balance.pc)}</td>
                  </>
                ) : (
                  <>
                    <td className={`${cell} font-bold`}>{figure(st.totals.debit.pc)}</td>
                    <td className={`${cell} font-bold`}>{figure(st.totals.credit.pc)}</td>
                    <td className={`${cell} font-bold`}>{figure(st.totals.balance.pc)}</td>
                  </>
                )}
                <td className="cell" />
              </tr>
            </tbody>
          </table>
          <p className="mt-2 text-[9pt] italic">
            Closing balance: {money(st.totals.balance.pc, cur)}
            {dual && st.totals.balance.ghs != null && ` (${money(st.totals.balance.ghs, LOCAL_CURRENCY)})`}.
            {dual && ' GHS figures use the rate of the remittance each tranche was paid from.'}
            {st.estimated && ' Some older records use the nearest remittance’s or the register’s rate.'}
          </p>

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
          <Stamp reference={st.project.code} />
        </>
      )}
    </PrintPage>
  )
}
