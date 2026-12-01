// Options for the searchable dropdowns in the admin forms.
//   GET /api/lookups/countries | funders | investigators | personnel | phases | claims | projects
//   GET /api/lookups/remittances?projectId=  (with each one's net balance)
import { Hono } from 'hono'
import { requirePermission, requireUser } from '../lib/auth'
import { rows } from '../lib/db'
import { REMITTANCE_ISSUED, projectGhsRate } from '../lib/funds'
import { projectScope } from '../lib/scope'

let countryCache: Array<{ value: number; label: string; code: string }> | null = null

export const lookupsRoute = new Hono()
  .use('*', requireUser)
  .get('/countries', async (c) => {
    countryCache ??= await rows('SELECT id AS value, name AS label, code FROM countries ORDER BY name')
    return c.json(countryCache)
  })
  .get('/funders', async (c) => c.json(await rows('SELECT id AS value, name AS label FROM funders ORDER BY name')))
  .get('/investigators', async (c) =>
    c.json(
      await rows(
        `SELECT id AS value, TRIM(CONCAT_WS(' ', title, first_name, middle_name, last_name)) AS label,
                CONCAT_WS(' · ', staff_no, department) AS hint
           FROM investigators WHERE is_active = 1 ORDER BY last_name, first_name`,
      ),
    ),
  )
  .get('/personnel', async (c) =>
    c.json(
      await rows(
        `SELECT id AS value, TRIM(CONCAT_WS(' ', title, first_name, middle_name, last_name)) AS label,
                CONCAT_WS(' · ', staff_no, department) AS hint
           FROM personnel WHERE is_active = 1 ORDER BY last_name, first_name`,
      ),
    ),
  )
  .get('/projects', async (c) => {
    const scope = projectScope(c.get('user'))
    return c.json(
      await rows(
        `SELECT p.id AS value, p.title AS label, CONCAT_WS(' · ', p.code, f.name) AS hint, p.code, p.currency, p.funder_id
           FROM projects p LEFT JOIN funders f ON f.id = p.funder_id WHERE ${scope.sql} ORDER BY p.title`,
        scope.params,
      ),
    )
  })
  // "Phase N: <title> — <project>", for the claim form.
  .get('/phases', async (c) => {
    const scope = projectScope(c.get('user'))
    return c.json(
      await rows(
        `SELECT ph.id AS value, CONCAT('Phase ', ph.phase_no, ': ', ph.title) AS label,
                CONCAT(p.code, ' — ', p.title) AS hint, p.currency, p.pi_id, p.id AS project_id
           FROM phases ph JOIN projects p ON p.id = ph.project_id
          WHERE ${scope.sql} AND p.status IN ('ONGOING','COMPLETED')
          ORDER BY p.title, ph.phase_no`,
        scope.params,
      ),
    )
  })
  // Approved claims still owed money: "<phase> — <project> — <PI>". Only for
  // those who record tranche payments.
  .get('/claims', requirePermission('payments', 'manage'), async (c) =>
    c.json(
      await rows(
        `SELECT cl.id AS value,
                CONCAT(cl.reference, ' · Phase ', ph.phase_no, ': ', ph.title) AS label,
                CONCAT(p.title, ' — ', COALESCE(TRIM(CONCAT_WS(' ', i.title, i.first_name, i.last_name)), 'No PI')) AS hint,
                cl.amount, cl.currency, p.currency AS project_currency, p.id AS project_id, ${projectGhsRate()} AS ghs_rate,
                cl.amount - COALESCE((SELECT SUM(pm.amount * pm.conversion_rate) FROM payments pm WHERE pm.claim_id = cl.id), 0) AS balance
           FROM claims cl
           JOIN phases ph ON ph.id = cl.phase_id
           JOIN projects p ON p.id = ph.project_id
           LEFT JOIN investigators i ON i.id = COALESCE(cl.investigator_id, p.pi_id)
          WHERE cl.status = 'APPROVED'
          ORDER BY cl.created_at DESC`,
      ),
    ),
  )
  // Every remittance with its rates, project and what is left of it, for the
  // payment form: "RMT-XXXXXX · 12 Jan 2026". The form unlocks only those
  // connected to the chosen tranche request (its project) whose balance
  // covers the tranche; claim_tranches counts the tranches of that claim
  // already paid from each one.
  .get('/remittances', requirePermission('payments', 'manage'), async (c) => {
    const claimId = Number(c.req.query('claimId')) || 0
    const projectId = Number(c.req.query('projectId')) || 0
    return c.json(
      await rows(
        `SELECT r.id AS value, CONCAT(r.reference, ' · ', DATE_FORMAT(r.received_at, '%e %b %Y')) AS label,
                r.reference, r.description, r.received_at, r.amount, r.currency, r.exchange_rate, r.ghs_rate,
                r.project_id, p.code AS project_code, p.title AS project_title,
                p.currency AS project_currency, f.name AS funder_name,
                r.amount * r.exchange_rate AS received, ${REMITTANCE_ISSUED} AS issued,
                r.amount * r.exchange_rate - ${REMITTANCE_ISSUED} AS net_balance,
                (SELECT COUNT(*) FROM payments x WHERE x.remittance_id = r.id AND x.claim_id = ?) AS claim_tranches
           FROM remittances r JOIN projects p ON p.id = r.project_id LEFT JOIN funders f ON f.id = r.funder_id
          WHERE (? = 0 OR r.project_id = ?)
          ORDER BY r.received_at, r.id`,
        [claimId, projectId, projectId],
      ),
    )
  })
