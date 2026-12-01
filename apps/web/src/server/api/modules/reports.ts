// Finance reports for the accountant, in each project's currency and in
// Ghana cedis (GHS). Cedi values come from the rate of the remittance each
// tranche was paid from (lib/funds.ts).
//
//   /api/reports/overview                       every project: received, paid out, expended, balance
//   /api/reports/projects/:id/expenditure       spending by phase and activity
//   /api/reports/projects/:id/statement         balance statement (debit / credit / balance)
import { Hono } from 'hono'
import { requirePermission } from '../lib/auth'
import { parseId, rows } from '../lib/db'
import { ZERO, addPair, pair, projectFunds } from '../lib/funds'
import type { MoneyPair } from '../lib/funds'

const sumPairs = (items: Array<MoneyPair>) => items.reduce(addPair, ZERO)
const minus = (a: MoneyPair, b: MoneyPair): MoneyPair =>
  pair(a.pc - b.pc, a.ghs == null || b.ghs == null ? null : a.ghs - b.ghs)

async function expenditure(projectId: number) {
  const funds = await projectFunds(projectId)
  const [phases, activities, lines] = await Promise.all([
    rows('SELECT id, phase_no, title, budget FROM phases WHERE project_id = ? ORDER BY phase_no, id', [projectId]),
    rows(
      `SELECT a.id, a.phase_id, a.title, a.amount, a.currency, a.status, a.start_date, a.end_date
         FROM activities a JOIN phases ph ON ph.id = a.phase_id
        WHERE ph.project_id = ? ORDER BY a.start_date, a.id`,
      [projectId],
    ),
    rows(
      `SELECT rt.activity_id, rt.payment_id, rt.amount, rt.status
         FROM retirements rt
         JOIN payments pm ON pm.id = rt.payment_id
         JOIN claims cl ON cl.id = pm.claim_id
         JOIN phases ph ON ph.id = cl.phase_id
        WHERE ph.project_id = ? AND rt.status <> 'REJECTED'`,
      [projectId],
    ),
  ])
  const tranches = new Map(funds.tranches.map((t) => [t.id as number, t]))
  // A receipt line, valued like its tranche.
  const value = (line: Record<string, any>): MoneyPair => {
    const t = tranches.get(line.paymentId)
    if (!t || !t.charged) return ZERO
    const inProject = line.amount * t.projectRate
    return pair(inProject, t.currency === 'GHS' ? line.amount : t.ghsRate == null ? null : inProject * t.ghsRate)
  }

  const phaseRows = phases.map((ph) => {
    const acts = activities
      .filter((a) => a.phaseId === ph.id)
      .map((a) => {
        const own = lines.filter((l) => l.activityId === a.id)
        const expended = sumPairs(own.filter((l) => l.status === 'ACCEPTED').map(value))
        const pending = sumPairs(own.filter((l) => l.status === 'SUBMITTED').map(value))
        return {
          id: a.id,
          title: a.title,
          status: a.status,
          budget: a.amount,
          budgetCurrency: a.currency,
          expended,
          pending,
          receipts: own.length,
          // Only comparable when the budget is in the project's currency.
          variance: a.currency === funds.currency ? pair(a.amount - expended.pc, null) : null,
        }
      })
    const disbursed = sumPairs(funds.tranches.filter((t) => t.phaseId === ph.id).map((t) => t.debit))
    const expended = sumPairs(acts.map((a) => a.expended))
    const pending = sumPairs(acts.map((a) => a.pending))
    return {
      id: ph.id,
      phaseNo: ph.phaseNo,
      title: ph.title,
      budget: ph.budget,
      disbursed,
      expended,
      pending,
      unretired: minus(minus(disbursed, expended), pending),
      activities: acts,
    }
  })

  const expended = sumPairs(phaseRows.map((p) => p.expended))
  const pending = sumPairs(phaseRows.map((p) => p.pending))
  return {
    project: funds.project,
    currency: funds.currency,
    dual: funds.dual,
    estimated: funds.estimated,
    unconverted: funds.unconverted,
    summary: {
      award: funds.project.totalFunding,
      received: funds.received,
      disbursed: funds.disbursed,
      expended,
      pending,
      unretired: minus(minus(funds.disbursed, expended), pending),
      balance: minus(funds.received, funds.disbursed),
      remittances: funds.remittances.length,
      tranches: funds.tranches.length,
    },
    phases: phaseRows,
    remittances: funds.remittances.map((r) => ({
      id: r.id,
      reference: r.reference,
      receivedAt: r.receivedAt,
      amount: r.amount,
      currency: r.currency,
      ghsRate: r.ghsRate,
      rateEstimated: r.rateEstimated,
      credit: r.credit,
    })),
  }
}

async function statement(projectId: number) {
  const funds = await projectFunds(projectId)
  type Line = {
    kind: 'remittance' | 'payment'
    id: number
    date: string
    reference: string
    details: string
    currency: string
    amount: number
    /** GHS per unit of project currency used for this line. */
    rate: number | null
    rateEstimated: boolean
    /** False for an old tranche with no rate into the project's currency (not counted). */
    charged: boolean
    remittanceId: number | null
    remittanceReference: string | null
    debit: MoneyPair
    credit: MoneyPair
    balance: MoneyPair
  }
  const lines: Array<Line> = [
    ...funds.remittances.map((r) => ({
      kind: 'remittance' as const,
      id: r.id,
      date: r.receivedAt,
      reference: r.reference,
      details: r.description || `Receipt from ${r.funderName ?? 'funder'}`,
      currency: r.currency,
      amount: r.amount,
      rate: r.ghsRate,
      rateEstimated: r.rateEstimated,
      charged: true,
      remittanceId: r.id,
      remittanceReference: r.reference,
      debit: ZERO,
      credit: r.credit,
      balance: ZERO,
    })),
    ...funds.tranches.map((t) => ({
      kind: 'payment' as const,
      id: t.id,
      date: t.paidAt,
      reference: t.reference,
      details:
        t.description ||
        `${t.payee ? `${t.payee}: ` : ''}${t.claimPurpose} (${t.claimReference}, Phase ${t.phaseNo})`,
      currency: t.currency,
      amount: t.amount,
      rate: t.ghsRate,
      rateEstimated: t.rateEstimated,
      charged: t.charged,
      remittanceId: t.remittanceRow,
      remittanceReference: t.remittanceReference,
      debit: t.debit,
      credit: ZERO,
      balance: ZERO,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date) || (a.kind === b.kind ? a.id - b.id : a.kind === 'remittance' ? -1 : 1))

  let balance: MoneyPair = ZERO
  for (const line of lines) {
    balance = minus(addPair(balance, line.credit), line.debit)
    line.balance = balance
  }
  return {
    project: funds.project,
    currency: funds.currency,
    dual: funds.dual,
    estimated: funds.estimated,
    unconverted: funds.unconverted,
    lines,
    totals: { debit: funds.disbursed, credit: funds.received, balance },
  }
}

export const reportsRoute = new Hono()
  .get('/overview', requirePermission('reports', 'view'), async (c) => {
    const projects = await rows<{ id: number }>('SELECT id FROM projects ORDER BY created_at DESC, id DESC')
    const data = await Promise.all(
      projects.map(async ({ id }) => {
        const r = await expenditure(id)
        return {
          id,
          code: r.project.code,
          title: r.project.title,
          currency: r.currency,
          funderName: r.project.funderName,
          award: r.summary.award,
          received: r.summary.received,
          disbursed: r.summary.disbursed,
          expended: r.summary.expended,
          balance: r.summary.balance,
          estimated: r.estimated,
        }
      }),
    )
    const local = data.filter((p) => p.currency === 'GHS' || p.received.ghs != null)
    return c.json({
      data,
      // Cedi totals across every project, whatever its currency.
      totalsGhs: {
        received: local.reduce((s, p) => s + (p.received.ghs ?? 0), 0),
        disbursed: local.reduce((s, p) => s + (p.disbursed.ghs ?? 0), 0),
        expended: local.reduce((s, p) => s + (p.expended.ghs ?? 0), 0),
        balance: local.reduce((s, p) => s + (p.balance.ghs ?? 0), 0),
      },
    })
  })
  .get('/projects/:id/expenditure', requirePermission('reports', 'view'), async (c) =>
    c.json(await expenditure(parseId(c.req.param('id')))),
  )
  .get('/projects/:id/statement', requirePermission('reports', 'view'), async (c) =>
    c.json(await statement(parseId(c.req.param('id')))),
  )
