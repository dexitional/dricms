// Remittances as pots of money: what each one received, what tranches have
// been paid out of it, how much of that is retired, and its net balance —
// all computed from the rows on every call, so they are always current.
// Also the cedi (GHS) equivalents used by the expenditure report and the
// balance statement.
import { LOCAL_CURRENCY, round2 } from '#/lib/funds'
import type { RemittanceRates } from '#/lib/funds'
import { one, rows } from './db'
import type { Row } from './db'
import { notFound } from './errors'
import { RETIRED, RETIRE_PENDING, retirementState } from './ledger'
import { rateOn } from '../modules/rates'

const PAYEE = `TRIM(CONCAT_WS(' ', i.title, i.first_name, i.last_name))`

/** Paid out of the remittance aliased `r`, in the project's currency. */
export const REMITTANCE_ISSUED = `COALESCE((SELECT SUM(x.amount * x.project_rate) FROM payments x WHERE x.remittance_id = r.id), 0)`

export type RemittanceFunds = RemittanceRates & {
  id: number
  reference: string
  projectId: number
  receivedAt: string
  received: number
  issued: number
  netBalance: number
}

/** A remittance's rates and net balance, leaving out one tranche (the one being edited). */
export async function remittanceFunds(id: number, excludePaymentId = 0): Promise<RemittanceFunds | null> {
  const r = await one<Omit<RemittanceFunds, 'netBalance'>>(
    `SELECT r.id, r.reference, r.project_id, r.currency, r.exchange_rate, r.ghs_rate, r.received_at,
            p.currency AS project_currency, r.amount * r.exchange_rate AS received,
            COALESCE((SELECT SUM(x.amount * x.project_rate) FROM payments x WHERE x.remittance_id = r.id AND x.id <> ?), 0) AS issued
       FROM remittances r JOIN projects p ON p.id = r.project_id WHERE r.id = ?`,
    [excludePaymentId, id],
  )
  if (!r) return null
  return { ...r, netBalance: round2(r.received - r.issued) }
}

/** Everything paid out of one remittance, and the claims those tranches were for. */
export async function remittanceHistory(id: number) {
  const remittance = await one(
    `SELECT r.*, r.amount * r.exchange_rate AS received, p.code AS project_code, p.title AS project_title,
            p.currency AS project_currency, f.name AS funder_name, u.full_name AS created_by_name,
            er.base_currency AS rate_base, er.quote_currency AS rate_quote, er.rate AS rate_value,
            er.effective_date AS rate_date, er.source AS rate_source,
            ${PAYEE} AS pi_name
       FROM remittances r
       JOIN projects p ON p.id = r.project_id
       LEFT JOIN funders f ON f.id = r.funder_id
       LEFT JOIN users u ON u.id = r.created_by
       LEFT JOIN exchange_rates er ON er.id = r.rate_id
       LEFT JOIN investigators i ON i.id = p.pi_id
      WHERE r.id = ?`,
    [id],
  )
  if (!remittance) throw notFound('Remittance')
  const ghsRate: number | null = remittance.ghsRate

  const payments = await rows(
    `SELECT pm.id, pm.reference, pm.description, pm.amount, pm.currency, pm.conversion_rate, pm.project_rate,
            pm.paid_at, pm.amount * pm.project_rate AS converted, ${RETIRED} AS retired, ${RETIRE_PENDING} AS retire_pending,
            cl.id AS claim_id, cl.reference AS claim_reference, cl.purpose AS claim_purpose, cl.currency AS claim_currency,
            ph.phase_no, ph.title AS phase_title, ${PAYEE} AS payee
       FROM payments pm
       JOIN claims cl ON cl.id = pm.claim_id
       JOIN phases ph ON ph.id = cl.phase_id
       JOIN projects p ON p.id = ph.project_id
       LEFT JOIN investigators i ON i.id = COALESCE(cl.investigator_id, p.pi_id)
      WHERE pm.remittance_id = ?
      ORDER BY pm.paid_at, pm.id`,
    [id],
  )

  let balance = round2(remittance.received)
  const tranches = payments.map((pm) => {
    const projectAmount = round2(pm.converted)
    balance = round2(balance - projectAmount)
    const retiredProject = round2(Math.min(pm.retired, pm.amount) * pm.projectRate)
    return {
      ...pm,
      projectAmount,
      ghsAmount: pm.currency === LOCAL_CURRENCY ? pm.amount : ghsRate == null ? null : round2(projectAmount * ghsRate),
      retiredProject,
      pendingProject: round2(Math.min(pm.retirePending, Math.max(0, pm.amount - pm.retired)) * pm.projectRate),
      retirement: retirementState(pm.amount, pm.retired, pm.retirePending),
      balance,
    }
  })

  const claimIds = [...new Set(payments.map((pm) => pm.claimId as number))]
  const claims = claimIds.length
    ? await rows(
        `SELECT cl.id, cl.reference, cl.purpose, cl.amount, cl.currency, cl.status, cl.created_at,
                ph.phase_no, ph.title AS phase_title, ${PAYEE} AS requester,
                COALESCE((SELECT SUM(x.amount * x.conversion_rate) FROM payments x WHERE x.claim_id = cl.id), 0) AS paid,
                COALESCE((SELECT SUM(x.amount * x.conversion_rate) FROM payments x WHERE x.claim_id = cl.id AND x.remittance_id = ?), 0) AS paid_here,
                (SELECT COUNT(*) FROM payments x WHERE x.claim_id = cl.id AND x.remittance_id = ?) AS tranches_here
           FROM claims cl
           JOIN phases ph ON ph.id = cl.phase_id
           JOIN projects p ON p.id = ph.project_id
           LEFT JOIN investigators i ON i.id = COALESCE(cl.investigator_id, p.pi_id)
          WHERE cl.id IN (?)
          ORDER BY cl.created_at`,
        [id, id, claimIds],
      )
    : []

  const sum = (key: 'projectAmount' | 'retiredProject' | 'pendingProject') =>
    round2(tranches.reduce((s, t) => s + t[key], 0))
  const received = round2(remittance.received)
  const issued = sum('projectAmount')
  const retired = sum('retiredProject')
  const awaitingReview = sum('pendingProject')
  const netBalance = round2(received - issued)
  const ghs = (v: number) => (ghsRate == null ? null : round2(v * ghsRate))

  return {
    remittance: { ...remittance, attachments: remittance.attachments ?? [] },
    currency: remittance.projectCurrency as string,
    summary: {
      received,
      issued,
      retired,
      awaitingReview,
      unretired: round2(Math.max(0, issued - retired - awaitingReview)),
      netBalance,
      receivedGhs: ghs(received),
      issuedGhs: ghs(issued),
      netBalanceGhs: ghs(netBalance),
      tranches: tranches.length,
      claims: claims.length,
    },
    payments: tranches,
    claims: claims.map((cl) => ({ ...cl, balance: round2(cl.amount - cl.paid) })),
  }
}

// ------------------------------------------------------------ GHS equivalents

type Pair = { pc: number; ghs: number | null }
const pair = (pc: number, ghs: number | null): Pair => ({ pc: round2(pc), ghs: ghs == null ? null : round2(ghs) })
const addPair = (a: Pair, b: Pair): Pair => ({
  pc: round2(a.pc + b.pc),
  ghs: a.ghs == null || b.ghs == null ? null : round2(a.ghs + b.ghs),
})
const ZERO: Pair = { pc: 0, ghs: 0 }

/**
 * A project's remittances and tranches with their GHS values. Each tranche is
 * valued at its remittance's rate. Older records without one borrow the rate
 * of the nearest earlier remittance (or the register's rate for the day) and
 * are marked `estimated`.
 */
export async function projectFunds(projectId: number) {
  const project = await one<{
    id: number
    code: string
    title: string
    currency: string
    totalFunding: number
    funderName: string | null
    piName: string | null
  }>(
    `SELECT p.id, p.code, p.title, p.currency, p.total_funding, f.name AS funder_name, ${PAYEE} AS pi_name
       FROM projects p LEFT JOIN funders f ON f.id = p.funder_id LEFT JOIN investigators i ON i.id = p.pi_id
      WHERE p.id = ?`,
    [projectId],
  )
  if (!project) throw notFound('Project')
  const pc = project.currency
  const local = pc === LOCAL_CURRENCY

  const [remittances, payments] = await Promise.all([
    rows(
      `SELECT r.id, r.reference, r.description, r.amount, r.currency, r.exchange_rate, r.ghs_rate, r.received_at,
              r.amount * r.exchange_rate AS converted, f.name AS funder_name
         FROM remittances r LEFT JOIN funders f ON f.id = r.funder_id
        WHERE r.project_id = ? ORDER BY r.received_at, r.id`,
      [projectId],
    ),
    rows(
      `SELECT pm.id, pm.reference, pm.description, pm.amount, pm.currency, pm.project_rate, pm.paid_at, pm.remittance_id,
              pm.amount * pm.project_rate AS converted, ${RETIRED} AS retired, ${RETIRE_PENDING} AS retire_pending,
              cl.id AS claim_id, cl.reference AS claim_reference, cl.purpose AS claim_purpose, ph.id AS phase_id, ph.phase_no,
              ${PAYEE} AS payee
         FROM payments pm
         JOIN claims cl ON cl.id = pm.claim_id
         JOIN phases ph ON ph.id = cl.phase_id
         JOIN projects p ON p.id = ph.project_id
         LEFT JOIN investigators i ON i.id = COALESCE(cl.investigator_id, p.pi_id)
        WHERE ph.project_id = ? ORDER BY pm.paid_at, pm.id`,
      [projectId],
    ),
  ])

  let estimated = false
  const registerRate = async (on: string) => (local ? 1 : ((await rateOn(pc, LOCAL_CURRENCY, on))?.rate ?? null))

  // Remittance rates, filling gaps on older records from the register.
  const remit = await Promise.all(
    remittances.map(async (r) => {
      let ghsRate: number | null = local ? 1 : r.ghsRate
      let rateEstimated = false
      if (ghsRate == null) {
        ghsRate = await registerRate(r.receivedAt)
        rateEstimated = ghsRate != null
        estimated ||= rateEstimated
      }
      const credit = pair(r.converted, ghsRate == null ? null : r.converted * ghsRate)
      return { ...r, ghsRate, rateEstimated, credit } as Row & {
        ghsRate: number | null
        rateEstimated: boolean
        credit: Pair
      }
    }),
  )
  const byId = new Map(remit.map((r) => [r.id as number, r]))
  const nearest = (on: string) => {
    const rated = remit.filter((r) => r.ghsRate != null)
    return [...rated].reverse().find((r) => r.receivedAt <= on) ?? rated[0] ?? null
  }

  const tranches = await Promise.all(
    payments.map(async (pm) => {
      const source = pm.remittanceId ? byId.get(pm.remittanceId) : undefined
      let ghsRate: number | null = source?.ghsRate ?? null
      let rateEstimated = Boolean(source?.rateEstimated)
      if (ghsRate == null && !local) {
        ghsRate = nearest(pm.paidAt)?.ghsRate ?? (await registerRate(pm.paidAt))
        rateEstimated = ghsRate != null
      }
      if (local) ghsRate = 1
      const charged = pm.projectRate != null
      // A tranche in cedis is worth exactly its amount in cedis.
      const valueGhs = (amount: number, inProject: number) =>
        pm.currency === LOCAL_CURRENCY ? amount : ghsRate == null ? null : inProject * ghsRate
      const projectAmount = charged ? pm.converted : 0
      if (rateEstimated && pm.currency !== LOCAL_CURRENCY) estimated = true
      const retiredAmt = Math.min(pm.retired, pm.amount)
      const pendingAmt = Math.min(pm.retirePending, Math.max(0, pm.amount - pm.retired))
      const result: Row & {
        ghsRate: number | null
        rateEstimated: boolean
        charged: boolean
        debit: Pair
        retiredValue: Pair
        pendingValue: Pair
      } = {
        ...pm,
        remittanceReference: source?.reference ?? null,
        remittanceRow: source ? source.id : null,
        ghsRate,
        rateEstimated,
        charged,
        debit: pair(projectAmount, charged ? valueGhs(pm.amount, projectAmount) : 0),
        retiredValue: pair(
          charged ? retiredAmt * pm.projectRate : 0,
          charged ? valueGhs(retiredAmt, retiredAmt * pm.projectRate) : 0,
        ),
        pendingValue: pair(
          charged ? pendingAmt * pm.projectRate : 0,
          charged ? valueGhs(pendingAmt, pendingAmt * pm.projectRate) : 0,
        ),
      }
      return result
    }),
  )

  const received = remit.reduce((s, r) => addPair(s, r.credit), ZERO)
  const disbursed = tranches.reduce((s, t) => addPair(s, t.debit), ZERO)
  return {
    project,
    currency: pc,
    dual: !local,
    estimated,
    remittances: remit,
    tranches,
    received,
    disbursed,
    unconverted: tranches.filter((t) => !t.charged).length,
  }
}

export type MoneyPair = Pair
export { addPair, pair, ZERO }

// ------------------------------------------------------------ GHS in SQL
// For cards that show a figure in a currency other than cedis. A figure tied
// to a remittance or tranche uses that one's rate; anything else (awards,
// budgets, claims) uses the rate of the project's latest remittance.

/** GHS per unit of the currency of project alias `p`: 1 for cedi projects, else its latest remittance's rate. */
export const projectGhsRate = (p = 'p') =>
  `(CASE WHEN ${p}.currency = 'GHS' THEN 1 ELSE (SELECT gr.ghs_rate FROM remittances gr
     WHERE gr.project_id = ${p}.id AND gr.ghs_rate IS NOT NULL ORDER BY gr.received_at DESC, gr.id DESC LIMIT 1) END)`

/** An amount in currency `cur` of project `p` in GHS; NULL when there is no rate for it. */
export const amountGhs = (amount: string, cur: string, p = 'p') =>
  `(CASE WHEN ${cur} = 'GHS' THEN ${amount} WHEN ${cur} = ${p}.currency THEN ${amount} * ${projectGhsRate(p)} END)`

/** Tranche `pm` (of project `p`) in GHS: cedi tranches at face value, others at their remittance's rate. */
export const paymentGhs = (pm = 'pm', p = 'p') =>
  `(CASE WHEN ${pm}.currency = 'GHS' THEN ${pm}.amount ELSE ${pm}.amount * ${pm}.project_rate *
     COALESCE((SELECT gr.ghs_rate FROM remittances gr WHERE gr.id = ${pm}.remittance_id), ${projectGhsRate(p)}) END)`

/** Remittance `r` (of project `p`) in GHS at its own rate. */
export const remittanceGhs = (r = 'r', p = 'p') =>
  `(CASE WHEN ${r}.currency = 'GHS' THEN ${r}.amount ELSE ${r}.amount * ${r}.exchange_rate * COALESCE(${r}.ghs_rate, ${projectGhsRate(p)}) END)`

/** Money received and paid out of project `p`, in GHS. */
export const PROJECT_RECEIVED_GHS = `COALESCE((SELECT SUM(${remittanceGhs('rx', 'p')}) FROM remittances rx WHERE rx.project_id = p.id), 0)`
export const PROJECT_DISBURSED_GHS = `COALESCE((SELECT SUM(${paymentGhs('px', 'p')}) FROM payments px
  JOIN claims clx ON clx.id = px.claim_id JOIN phases phx ON phx.id = clx.phase_id WHERE phx.project_id = p.id AND px.project_rate IS NOT NULL), 0)`

/**
 * The balance sheet's figures in GHS: money in and out at each remittance's
 * own rate, the award and what is still expected at the latest remittance's.
 */
export async function ledgerGhs(projectId: number) {
  const funds = await projectFunds(projectId)
  const rated = funds.remittances.filter((r) => r.ghsRate != null)
  const rate: number | null = !funds.dual ? 1 : (rated[rated.length - 1]?.ghsRate ?? null)
  const sumOf = (items: Array<Pair>) => items.reduce(addPair, ZERO).ghs
  const received = funds.received.ghs
  const disbursed = funds.disbursed.ghs
  const retired = sumOf(funds.tranches.map((t) => t.retiredValue))
  const awaitingReview = sumOf(funds.tranches.map((t) => t.pendingValue))
  const sub = (a: number | null, b: number | null) => (a == null || b == null ? null : round2(a - b))
  const award = rate == null ? null : round2(funds.project.totalFunding * rate)
  return {
    rate,
    award,
    received,
    disbursed,
    balance: sub(received, disbursed),
    expected: award == null || received == null ? null : round2(Math.max(0, award - received)),
    retired,
    awaitingReview,
    unretired: sub(sub(disbursed, retired), awaitingReview),
    // What makes up "received" in cedis: each remittance at its own rate.
    remittances: funds.remittances.map((r) => ({
      id: r.id as number,
      reference: r.reference as string,
      receivedAt: r.receivedAt as string,
      amount: r.credit.pc,
      rate: r.ghsRate,
      ghs: r.credit.ghs,
      estimated: r.rateEstimated,
    })),
  }
}

/**
 * A project's expenditure by remittance: each remittance (oldest first) with
 * the tranches paid out of it (in date order) and its running net balance,
 * in the project's currency and in GHS at the remittance's rate. Tranches not
 * tied to a remittance (recorded before that existed) come last.
 */
export async function expenditureByRemittance(projectId: number) {
  const funds = await projectFunds(projectId)
  type Line = {
    id: number
    reference: string
    paidAt: string
    description: string | null
    claimId: number
    claimReference: string
    claimPurpose: string
    payee: string | null
    phaseNo: number
    amount: number
    currency: string
    charged: boolean
    debit: Pair
    balance: Pair
    retirement: string
  }
  const toLine = (t: (typeof funds.tranches)[number], balance: Pair): Line => ({
    id: t.id,
    reference: t.reference,
    paidAt: t.paidAt,
    description: t.description,
    claimId: t.claimId,
    claimReference: t.claimReference,
    claimPurpose: t.claimPurpose,
    payee: t.payee,
    phaseNo: t.phaseNo,
    amount: t.amount,
    currency: t.currency,
    charged: t.charged,
    debit: t.debit,
    balance,
    retirement: retirementState(t.amount, t.retired, t.retirePending),
  })
  const byDate = (a: Row, b: Row) => String(a.paidAt).localeCompare(String(b.paidAt)) || a.id - b.id
  const minus = (a: Pair, b: Pair): Pair => pair(a.pc - b.pc, a.ghs == null || b.ghs == null ? null : a.ghs - b.ghs)

  const groups = funds.remittances.map((r) => {
    let balance: Pair = r.credit
    const lines = funds.tranches
      .filter((t) => t.remittanceRow === r.id)
      .sort(byDate)
      .map((t) => {
        balance = minus(balance, t.debit)
        return toLine(t, balance)
      })
    const issued = lines.reduce((s, l) => addPair(s, l.debit), ZERO)
    return {
      remittance: {
        id: r.id as number,
        reference: r.reference as string,
        receivedAt: r.receivedAt as string,
        description: r.description as string | null,
        funderName: r.funderName as string | null,
        amount: r.amount as number,
        currency: r.currency as string,
        ghsRate: r.ghsRate,
        rateEstimated: r.rateEstimated,
        credit: r.credit,
      },
      lines,
      issued,
      net: minus(r.credit, issued),
    }
  })

  let loose: Pair = ZERO
  const unallocated = funds.tranches
    .filter((t) => t.remittanceRow == null)
    .sort(byDate)
    .map((t) => {
      loose = minus(loose, t.debit)
      return toLine(t, loose)
    })
  const issued = funds.tranches.reduce((s, t) => addPair(s, t.debit), ZERO)
  return {
    project: funds.project,
    currency: funds.currency,
    dual: funds.dual,
    estimated: funds.estimated,
    groups,
    unallocated,
    totals: { received: funds.received, issued, net: minus(funds.received, issued) },
  }
}
