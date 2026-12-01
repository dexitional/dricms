import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { api, errorMessage } from '#/lib/api-client'
import { date, money } from '#/lib/format'
import { LOCAL_CURRENCY, showRate } from '#/lib/funds'
import { CLAIM_STATUS_LABELS, RETIREMENT_STATE_LABELS } from '#/lib/labels'
import { Box, PrintPage, SectionTitle, Stamp, TwoCol, Value } from '#/components/print/sheet'

export const Route = createFileRoute('/print/remittance/$remittanceId')({
  head: () => ({ meta: [{ title: 'Remittance history' }, { name: 'robots', content: 'noindex' }] }),
  component: PrintRemittance,
})

type Row = Record<string, any>

function PrintRemittance() {
  const { remittanceId } = Route.useParams()
  const {
    data: h,
    error,
    isLoading,
  } = useQuery({
    queryKey: ['remittances', remittanceId, 'history'],
    queryFn: () => api.get<Row>(`/remittances/${remittanceId}/history`),
    retry: false,
  })
  const r = h?.remittance
  const s = h?.summary
  const cur: string = h?.currency ?? 'USD'
  const dual = cur !== LOCAL_CURRENCY
  return (
    <PrintPage
      runningHead="UCC-DRIC Research/Consultancy Project Funds — Remittance History"
      title="Funder Remittance: Payments and Claims"
      loading={isLoading}
      error={error ? errorMessage(error) : null}
      landscape={dual}
    >
      {h && r && s && (
        <>
          <Box label="Project Title:">{`${r.projectTitle} (${r.projectCode})`}</Box>
          <div className="mt-2 space-y-2">
            <TwoCol left={['Funding Agency:', r.funderName]} right={['Remittance Ref.:', r.reference]} />
            <TwoCol
              left={['Amount Received:', `${money(r.amount, r.currency)} on ${date(r.receivedAt, 'long')}`]}
              right={[
                'Rate(s):',
                [
                  r.currency !== cur ? `1 ${r.currency} = ${showRate(r.exchangeRate)} ${cur}` : null,
                  dual && r.ghsRate ? `1 ${cur} = ${showRate(r.ghsRate)} GHS` : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Project currency',
              ]}
            />
            {r.description && <Box label="Description:">{r.description}</Box>}
          </div>

          <SectionTitle>Position (Real Time)</SectionTitle>
          <table>
            <tbody>
              <tr>
                <td className="cell w-1/5 text-center">Received</td>
                <td className="cell w-1/5 text-center">Issued in Tranches</td>
                <td className="cell w-1/5 text-center">Retired (Accepted)</td>
                <td className="cell w-1/5 text-center">Not Yet Retired</td>
                <td className="cell w-1/5 text-center font-bold">Net Balance</td>
              </tr>
              <tr>
                <td className="cell text-center">
                  <Value>{money(s.received, cur)}</Value>
                  {dual && <div className="text-[9pt]">{money(s.receivedGhs, 'GHS')}</div>}
                </td>
                <td className="cell text-center">
                  <Value>{money(s.issued, cur)}</Value>
                  {dual && <div className="text-[9pt]">{money(s.issuedGhs, 'GHS')}</div>}
                </td>
                <td className="cell text-center">
                  <Value>{money(s.retired, cur)}</Value>
                </td>
                <td className="cell text-center">
                  <Value>{money(s.unretired + s.awaitingReview, cur)}</Value>
                </td>
                <td className="cell text-center font-bold">
                  <Value>{money(s.netBalance, cur)}</Value>
                  {dual && <div className="text-[9pt]">{money(s.netBalanceGhs, 'GHS')}</div>}
                </td>
              </tr>
            </tbody>
          </table>

          <SectionTitle>Tranches Paid from this Remittance</SectionTitle>
          <table className="text-[9.5pt]">
            <thead>
              <tr>
                <th className="cell text-left">Date</th>
                <th className="cell text-left">Voucher</th>
                <th className="cell text-left">Claim / Payee</th>
                <th className="cell text-left">Retirement</th>
                <th className="cell text-right">Amount Paid</th>
                <th className="cell text-right">In {cur}</th>
                {dual && <th className="cell text-right">In GHS</th>}
                <th className="cell text-right">Balance</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="cell">{date(r.receivedAt, 'short')}</td>
                <td className="cell font-mono">{r.reference}</td>
                <td className="cell" colSpan={3}>
                  Received from {r.funderName ?? 'funder'}
                </td>
                <td className="cell text-right">{money(s.received, cur)}</td>
                {dual && <td className="cell text-right">{money(s.receivedGhs, 'GHS')}</td>}
                <td className="cell text-right font-bold">{money(s.received, cur)}</td>
              </tr>
              {(h.payments as Array<Row>).map((p) => (
                <tr key={p.id} className="print-avoid-break">
                  <td className="cell">{date(p.paidAt, 'short')}</td>
                  <td className="cell font-mono">{p.reference}</td>
                  <td className="cell">
                    <Value>{p.claimPurpose}</Value>
                    <div className="text-[8.5pt]">
                      {p.claimReference} · Phase {p.phaseNo} · {p.payee ?? '—'}
                    </div>
                  </td>
                  <td className="cell">{RETIREMENT_STATE_LABELS[p.retirement]}</td>
                  <td className="cell text-right">{money(p.amount, p.currency)}</td>
                  <td className="cell text-right">({money(p.projectAmount, cur)})</td>
                  {dual && (
                    <td className="cell text-right">{p.ghsAmount == null ? '—' : `(${money(p.ghsAmount, 'GHS')})`}</td>
                  )}
                  <td className="cell text-right font-bold">{money(p.balance, cur)}</td>
                </tr>
              ))}
              {(h.payments as Array<Row>).length === 0 && (
                <tr>
                  <td className="cell text-center italic" colSpan={dual ? 8 : 7}>
                    No tranches have been paid from this remittance.
                  </td>
                </tr>
              )}
              <tr>
                <td className="cell text-right font-bold" colSpan={5}>
                  NET BALANCE
                </td>
                <td className="cell text-right font-bold">({money(s.issued, cur)})</td>
                {dual && <td className="cell text-right font-bold">({money(s.issuedGhs, 'GHS')})</td>}
                <td className="cell text-right font-bold">{money(s.netBalance, cur)}</td>
              </tr>
            </tbody>
          </table>

          <SectionTitle>Claim Requests Paid from this Remittance</SectionTitle>
          <table className="text-[9.5pt]">
            <thead>
              <tr>
                <th className="cell text-left">Claim</th>
                <th className="cell text-left">Purpose / Requester</th>
                <th className="cell text-left">Status</th>
                <th className="cell text-right">Requested</th>
                <th className="cell text-right">Paid from Here</th>
                <th className="cell text-right">Paid in All</th>
                <th className="cell text-right">Outstanding</th>
              </tr>
            </thead>
            <tbody>
              {(h.claims as Array<Row>).map((c) => (
                <tr key={c.id} className="print-avoid-break">
                  <td className="cell font-mono">{c.reference}</td>
                  <td className="cell">
                    <Value>{c.purpose}</Value>
                    <div className="text-[8.5pt]">
                      Phase {c.phaseNo} · {c.requester ?? '—'}
                    </div>
                  </td>
                  <td className="cell">{CLAIM_STATUS_LABELS[c.status as keyof typeof CLAIM_STATUS_LABELS]}</td>
                  <td className="cell text-right">{money(c.amount, c.currency)}</td>
                  <td className="cell text-right">{money(c.paidHere, c.currency)}</td>
                  <td className="cell text-right">{money(c.paid, c.currency)}</td>
                  <td className="cell text-right">{money(c.balance, c.currency)}</td>
                </tr>
              ))}
              {(h.claims as Array<Row>).length === 0 && (
                <tr>
                  <td className="cell text-center italic" colSpan={7}>
                    No claims have been paid from this remittance.
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          <table className="print-avoid-break mt-8">
            <tbody>
              <tr className="h-[20mm]">
                <td className="cell w-1/2">Prepared by (Accountant):</td>
                <td className="cell w-1/2">Certified by (Director, DRIC):</td>
              </tr>
              <tr>
                <td className="cell">Date:</td>
                <td className="cell">Date:</td>
              </tr>
            </tbody>
          </table>
          <Stamp reference={r.reference} />
        </>
      )}
    </PrintPage>
  )
}
