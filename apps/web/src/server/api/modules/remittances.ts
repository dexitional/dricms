// Funds a funder distributes to a project. Each remittance is credited to
// the project's balance sheet in the project's currency (amount *
// exchange_rate); tranche payments are what draw it down (lib/ledger.ts).
//
// Every remittance is also tied to an exchange-rate register entry between
// the project's currency and GHS (ghs_rate). Tranches are paid out of a
// remittance and converted at its rates, so each remittance keeps its own
// net balance: received less the tranches paid from it (lib/funds.ts).
//
//   /api/remittances               list, create
//   /api/remittances/:id           detail, update, delete
//   /api/remittances/:id/history   tranches and claims paid from it
import { Hono } from 'hono'
import type { z } from 'zod'
import { remittanceSchema } from '#/lib/schemas'
import { money } from '#/lib/format'
import { LOCAL_CURRENCY } from '#/lib/funds'
import { requirePermission } from '../lib/auth'
import { audit } from '../lib/audit'
import { exec, insert, like, one, paging, parseId, rows, scalar, update } from '../lib/db'
import { AppError, notFound } from '../lib/errors'
import { REMITTANCE_ISSUED, remittanceGhs, remittanceHistory } from '../lib/funds'
import { projectLedger } from '../lib/ledger'
import { code, retryOnDuplicate } from '../lib/refs'
import { projectScope } from '../lib/scope'
import { validate } from '../lib/validate'
import { assertProjectAccess } from './projects'

const remittanceReference = () => `RMT-${code(6)}`

type RemittanceInput = z.output<typeof remittanceSchema>

/**
 * The project must exist; a remittance in the project's own currency has rate
 * 1. Works out the GHS rate from the tied register entry (never trusting a
 * typed figure), and for a remittance in cedis the rate into the project's
 * currency follows from it.
 */
async function checkProject(data: RemittanceInput, existing?: { currency: string; projectId: number }) {
  const project = await one<{ title: string; currency: string; funderId: number | null }>(
    'SELECT title, currency, funder_id FROM projects WHERE id = ?',
    [data.projectId],
  )
  if (!project) throw notFound('Project')
  // Remittances are recorded in their project's currency; one recorded before
  // that rule may keep its own currency while it stays with its project.
  const keepsOwn = existing && existing.projectId === data.projectId && existing.currency === data.currency
  if (data.currency !== project.currency && !keepsOwn) {
    throw new AppError(`Record the remittance in the project's currency (${project.currency}).`, 422)
  }
  if (data.currency === project.currency && data.exchangeRate !== 1) {
    throw new AppError(
      `The remittance is in the project's currency (${project.currency}), so the exchange rate must be 1.`,
      422,
    )
  }
  if (project.currency === LOCAL_CURRENCY) {
    return { project, rates: { exchangeRate: data.exchangeRate, ghsRate: 1, rateId: null } }
  }
  if (!data.rateId) {
    throw new AppError(
      `Choose the ${project.currency} → ${LOCAL_CURRENCY} rate for this remittance from the register, or add a new one.`,
      422,
    )
  }
  const entry = await one<{ baseCurrency: string; quoteCurrency: string; rate: number }>(
    'SELECT base_currency, quote_currency, rate FROM exchange_rates WHERE id = ?',
    [data.rateId],
  )
  if (!entry) throw notFound('Exchange rate')
  const pairOk =
    (entry.baseCurrency === project.currency && entry.quoteCurrency === LOCAL_CURRENCY) ||
    (entry.baseCurrency === LOCAL_CURRENCY && entry.quoteCurrency === project.currency)
  if (!pairOk) {
    throw new AppError(`Choose a ${project.currency}/${LOCAL_CURRENCY} rate from the register.`, 422)
  }
  const ghsRate = entry.baseCurrency === project.currency ? entry.rate : 1 / entry.rate
  return {
    project,
    rates: {
      // Cedis into the project's currency is the GHS rate turned round.
      exchangeRate: data.currency === LOCAL_CURRENCY ? 1 / ghsRate : data.exchangeRate,
      ghsRate,
      rateId: data.rateId,
    },
  }
}

const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(Math.abs(b), 1) * 1e-9

export const remittancesRoute = new Hono()
  .get('/', requirePermission('remittances', 'view'), async (c) => {
    const q = c.req.query()
    const { page, pageSize, limit, offset } = paging(q)
    const scope = projectScope(c.get('user'))
    const where: Array<string> = [scope.sql]
    const params: Array<unknown> = [...scope.params]
    if (q.q) {
      where.push('(r.reference LIKE ? OR r.description LIKE ? OR p.title LIKE ? OR p.code LIKE ? OR f.name LIKE ?)')
      params.push(like(q.q), like(q.q), like(q.q), like(q.q), like(q.q))
    }
    if (q.funderId) (where.push('r.funder_id = ?'), params.push(Number(q.funderId)))
    if (q.projectId) (where.push('r.project_id = ?'), params.push(Number(q.projectId)))
    if (q.from) (where.push('r.received_at >= ?'), params.push(q.from))
    if (q.to) (where.push('r.received_at <= ?'), params.push(q.to))
    const from = `FROM remittances r
      JOIN projects p ON p.id = r.project_id
      LEFT JOIN funders f ON f.id = r.funder_id
      WHERE ${where.join(' AND ')}`
    const [data, total, totals] = await Promise.all([
      rows(
        `SELECT r.id, r.reference, r.description, r.amount, r.currency, r.exchange_rate, r.ghs_rate, r.received_at,
                r.amount * r.exchange_rate AS converted, JSON_LENGTH(COALESCE(r.attachments, JSON_ARRAY())) AS attachments_count,
                ${REMITTANCE_ISSUED} AS issued, r.amount * r.exchange_rate - ${REMITTANCE_ISSUED} AS net_balance,
                (SELECT COUNT(*) FROM payments x WHERE x.remittance_id = r.id) AS tranches,
                p.id AS project_id, p.code AS project_code, p.title AS project_title, p.currency AS project_currency,
                f.id AS funder_id, f.name AS funder_name, f.logo_url AS funder_logo
           ${from} ORDER BY r.received_at DESC, r.id DESC LIMIT ? OFFSET ?`,
        [...params, limit, offset],
      ),
      scalar(`SELECT COUNT(*) ${from}`, params),
      rows(
        `SELECT r.currency, SUM(r.amount) AS total, COUNT(*) AS count, SUM(${remittanceGhs()}) AS total_ghs,
                SUM(${remittanceGhs()} IS NULL) AS unrated
           ${from} GROUP BY r.currency ORDER BY total DESC`,
        params,
      ),
    ])
    return c.json({ data, total, page, pageSize, totals })
  })
  .get('/:id', requirePermission('remittances', 'view'), async (c) => {
    const id = parseId(c.req.param('id'))
    const remittance = await one(
      `SELECT r.*, r.amount * r.exchange_rate AS converted, p.code AS project_code, p.title AS project_title,
              p.currency AS project_currency, f.name AS funder_name, u.full_name AS created_by_name,
              ${REMITTANCE_ISSUED} AS issued, (SELECT COUNT(*) FROM payments x WHERE x.remittance_id = r.id) AS tranches
         FROM remittances r
         JOIN projects p ON p.id = r.project_id
         LEFT JOIN funders f ON f.id = r.funder_id
         LEFT JOIN users u ON u.id = r.created_by
        WHERE r.id = ?`,
      [id],
    )
    if (!remittance) throw notFound('Remittance')
    await assertProjectAccess(c.get('user'), remittance.projectId)
    return c.json({ ...remittance, attachments: remittance.attachments ?? [] })
  })
  .get('/:id/history', requirePermission('remittances', 'view'), async (c) => {
    const id = parseId(c.req.param('id'))
    const projectId = await scalar<number | null>('SELECT project_id FROM remittances WHERE id = ?', [id])
    if (!projectId) throw notFound('Remittance')
    await assertProjectAccess(c.get('user'), projectId)
    return c.json(await remittanceHistory(id))
  })
  .post('/', requirePermission('remittances', 'manage'), validate('json', remittanceSchema), async (c) => {
    const { attachments, ...data } = c.req.valid('json')
    const { project, rates } = await checkProject({ ...data, attachments })
    const result = await retryOnDuplicate(async () => {
      const reference = remittanceReference()
      const id = await insert('remittances', {
        ...data,
        ...rates,
        funderId: data.funderId ?? project.funderId,
        reference,
        attachments: JSON.stringify(attachments),
        createdBy: c.get('user').id,
      })
      return { id, reference }
    })
    audit(
      c.get('user'),
      'create',
      'remittance',
      result.id,
      `Received ${money(data.amount, data.currency)} (${result.reference}) for ${project.title}`,
    )
    const ledger = await projectLedger(data.projectId)
    return c.json({ ...result, balance: ledger.summary.balance, currency: ledger.currency }, 201)
  })
  .put('/:id', requirePermission('remittances', 'manage'), validate('json', remittanceSchema), async (c) => {
    const id = parseId(c.req.param('id'))
    const existing = await one<{
      reference: string
      projectId: number
      currency: string
      exchangeRate: number
      ghsRate: number | null
      issued: number
      tranches: number
    }>(
      `SELECT r.reference, r.project_id, r.currency, r.exchange_rate, r.ghs_rate,
              ${REMITTANCE_ISSUED} AS issued, (SELECT COUNT(*) FROM payments x WHERE x.remittance_id = r.id) AS tranches
         FROM remittances r WHERE r.id = ?`,
      [id],
    )
    if (!existing) throw notFound('Remittance')
    const { attachments, ...data } = c.req.valid('json')
    const { project, rates } = await checkProject({ ...data, attachments }, existing)
    // Tranches paid from it were converted at its rates and drew on its balance.
    if (existing.tranches > 0) {
      if (data.projectId !== existing.projectId) {
        throw new AppError('Tranches have been paid from this remittance, so it must stay with its project.', 409)
      }
      const ratesChanged =
        data.currency !== existing.currency ||
        !close(rates.exchangeRate, existing.exchangeRate) ||
        existing.ghsRate == null ||
        !close(rates.ghsRate, existing.ghsRate)
      if (ratesChanged) {
        throw new AppError(
          'Tranches have been paid from this remittance at its rates, so its currency and rates are fixed.',
          409,
        )
      }
      if (data.amount * rates.exchangeRate < existing.issued - 0.01) {
        throw new AppError(
          `${money(existing.issued, project.currency)} has been paid out of this remittance, so it can't be less than that.`,
          409,
        )
      }
    }
    await update('remittances', id, {
      ...data,
      ...rates,
      funderId: data.funderId ?? project.funderId,
      attachments: JSON.stringify(attachments),
    })
    audit(c.get('user'), 'update', 'remittance', id, `Updated remittance ${existing.reference} for ${project.title}`)
    return c.json({ id })
  })
  .delete('/:id', requirePermission('remittances', 'manage'), async (c) => {
    const id = parseId(c.req.param('id'))
    const existing = await one<{ reference: string; amount: number; currency: string }>(
      'SELECT reference, amount, currency FROM remittances WHERE id = ?',
      [id],
    )
    if (!existing) throw notFound('Remittance')
    if (await scalar('SELECT COUNT(*) FROM payments WHERE remittance_id = ?', [id])) {
      throw new AppError('Tranches have been paid from this remittance, so it cannot be deleted.', 409)
    }
    await exec('DELETE FROM remittances WHERE id = ?', [id])
    audit(
      c.get('user'),
      'delete',
      'remittance',
      id,
      `Deleted remittance ${existing.reference} of ${money(existing.amount, existing.currency)}`,
    )
    return c.json({ ok: true })
  })
