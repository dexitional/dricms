// Setting the system up from an Excel workbook (administrators only):
// funders, projects, phases, activities, funder remittances and the
// expenditure to date. The browser reads the workbook (lib/setup-xlsx.ts) and
// posts its rows here.
//
//   POST /api/setup/import   { dryRun, sheets }  checks every row; with
//                            dryRun false, saves it all in one transaction
//
// The whole workbook is checked before anything is written, and nothing is
// written while any row has an error. Expenditure is recorded the way the
// system records spending: for each phase, one approved claim, paid in one
// tranche per remittance the money came from, retired with one accepted line
// per expenditure row on its activity. Rows without a remittance are paid
// from the project's earliest remittance with money left (first in, first
// out); the import never overdraws a remittance.
import { Hono } from 'hono'
import { z } from 'zod'
import type { PoolConnection } from 'mysql2/promise'
import { ACTIVITY_STATUSES, CURRENCIES, PROJECT_STATUSES, PROJECT_TYPES } from '@dric/db'
import { LOCAL_CURRENCY } from '#/lib/funds'
import { money } from '#/lib/format'
import { SETUP_MAX_ROWS, SETUP_SHEETS } from '#/lib/setup-sheets'
import type { SetupIssue, SetupProjectPreview, SetupResult, SetupRow, SetupSheetKey } from '#/lib/setup-sheets'
import type { SessionUser } from '#/server/session-core'
import { requirePermission } from '../lib/auth'
import { audit } from '../lib/audit'
import { insert, rows, scalar, withTransaction } from '../lib/db'
import { REMITTANCE_ISSUED } from '../lib/funds'
import { claimReference, code, paymentReference, retryOnDuplicate } from '../lib/refs'
import { validate } from '../lib/validate'

type Conn = PoolConnection | undefined
type Value = string | number | null

const round2 = (n: number) => Math.round(n * 100) / 100
const key = (v: string) => v.trim().toLowerCase()
const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(Math.abs(b), 1) * 1e-6
const IMPORT_NOTE = 'Imported with the setup workbook'

const cell = z.union([z.string().max(5000), z.number(), z.null()])
const sheetRows = z
  .array(z.object({ row: z.number().int().min(1), values: z.record(z.string(), cell) }))
  .max(SETUP_MAX_ROWS)
  .optional()
const payloadSchema = z.object({
  dryRun: z.boolean(),
  fileName: z.string().max(255).optional(),
  sheets: z.object({
    funders: sheetRows,
    projects: sheetRows,
    phases: sheetRows,
    activities: sheetRows,
    remittances: sheetRows,
    expenditure: sheetRows,
  }),
})
type Payload = z.output<typeof payloadSchema>

// ── Plan types ───────────────────────────────────────────────────────────────

type FunderPlan = { name: string; id?: number; row?: Record<string, unknown> }
type ProjectPlan = {
  ref: string
  isNew: boolean
  id?: number
  code: string | null
  title: string
  currency: string
  funder: FunderPlan | null
  piId: number | null
  data?: Record<string, unknown>
  year?: number
  openingBalance: number
}
type PhasePlan = { project: ProjectPlan; phaseNo: number; isNew: boolean; id?: number; data?: Record<string, unknown>; spentGiven?: boolean }
type ActivityPlan = { phase: PhasePlan; title: string; isNew: boolean; id?: number; data?: Record<string, unknown> }
type RatePlan = { currency: string; date: string; rate: number; id?: number }
type RemittancePlan = {
  label: string
  project: ProjectPlan
  isNew: boolean
  id?: number
  receivedAt: string
  /** What is left to pay out of it, in the project's currency. */
  available: number
  ghsRate: number | null
  rate?: RatePlan | null
  data?: Record<string, unknown>
  funder?: FunderPlan | null
}
type SpendLine = {
  phase: PhasePlan
  activity: ActivityPlan
  remittance: RemittancePlan
  amount: number
  spentAt: string
  description: string
}

// ── Cell readers ─────────────────────────────────────────────────────────────

class Sheet {
  constructor(
    readonly name: string,
    private readonly issues: Array<SetupIssue>,
  ) {}
  error(row: number | null, message: string) {
    this.issues.push({ sheet: this.name, row, message })
  }
}

function makeReader(sheet: Sheet, r: SetupRow) {
  const header = (k: string) => SETUP_SHEETS.flatMap((s) => s.columns).find((c) => c.key === k)?.header ?? k
  const fail = (k: string, msg: string) => sheet.error(r.row, `${header(k)}: ${msg}`)
  return {
    text(k: string, max: number, required = false): string | null {
      const raw = r.values[k]
      const v = raw == null ? '' : String(raw).trim()
      if (!v) {
        if (required) fail(k, 'required.')
        return null
      }
      if (v.length > max) fail(k, `at most ${max} characters.`)
      return v.slice(0, max)
    },
    number(k: string, opts: { required?: boolean; min?: number; positive?: boolean; integer?: boolean } = {}) {
      const raw = r.values[k]
      if (raw == null || raw === '') {
        if (opts.required) fail(k, 'required.')
        return null
      }
      const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/[,\s]/g, '').replace(/^[A-Z]{3}/i, ''))
      if (!Number.isFinite(n)) return (fail(k, `“${raw}” is not a number.`), null)
      if (opts.integer && !Number.isInteger(n)) return (fail(k, 'must be a whole number.'), null)
      if (opts.positive && n <= 0) return (fail(k, 'must be more than 0.'), null)
      if (opts.min != null && n < opts.min) return (fail(k, `must be at least ${opts.min}.`), null)
      if (Math.abs(n) >= 1e13) return (fail(k, 'is too large.'), null)
      return opts.integer ? n : round2(n)
    },
    date(k: string, required = false): string | null {
      const raw = r.values[k]
      if (raw == null || raw === '') {
        if (required) fail(k, 'required.')
        return null
      }
      const iso = parseDate(raw)
      if (!iso) fail(k, `“${raw}” is not a date. Use YYYY-MM-DD.`)
      return iso
    },
    choice<T extends string>(k: string, allowed: ReadonlyArray<T>, fallback: T | null): T | null {
      const raw = r.values[k]
      if (raw == null || raw === '') return fallback
      const v = String(raw).trim().toUpperCase().replace(/\s+/g, '_') as T
      if (!allowed.includes(v)) {
        fail(k, `“${raw}” is not one of ${allowed.map((a) => a.charAt(0) + a.slice(1).toLowerCase()).join(', ')}.`)
        return fallback
      }
      return v
    },
    raw: (k: string) => r.values[k],
  }
}

/** YYYY-MM-DD, DD/MM/YYYY or an Excel serial day number → YYYY-MM-DD. */
function parseDate(raw: Value): string | null {
  let y: number, m: number, d: number
  if (typeof raw === 'number') {
    if (raw < 20000 || raw > 80000) return null
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(raw) * 86400000)
    return dt.toISOString().slice(0, 10)
  }
  const s = String(raw).trim()
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s)
  if (match) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])]
  else if ((match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s))) [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])]
  else return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d || y < 1990 || y > 2100) return null
  return dt.toISOString().slice(0, 10)
}

function checkRange(sheet: Sheet, row: number, start: string | null, end: string | null) {
  if (start && end && end < start) sheet.error(row, 'End date is before the start date.')
}

// ── Planning ─────────────────────────────────────────────────────────────────

async function plan(payload: Payload, conn: Conn) {
  const errors: Array<SetupIssue> = []
  const warnings: Array<SetupIssue> = []
  const S = Object.fromEntries(SETUP_SHEETS.map((s) => [s.key, new Sheet(s.name, errors)])) as Record<
    SetupSheetKey,
    Sheet
  >
  const warn = (sheet: string, row: number | null, message: string) => warnings.push({ sheet, row, message })
  const sheet = (k: SetupSheetKey) => payload.sheets[k] ?? []
  // Everything a sheet lists, valid or not. A row that refers to a listed row
  // which had errors is skipped quietly: that row's own error says what to fix.
  const raw = (v: Value | undefined) => (v == null ? '' : key(String(v)))
  const listed = {
    projects: new Set(sheet('projects').map((r) => raw(r.values.ref)).filter(Boolean)),
    phases: new Set(sheet('phases').map((r) => `${raw(r.values.project)}#${raw(r.values.phaseNo)}`)),
    activities: new Set(sheet('activities').map((r) => `${raw(r.values.project)}#${raw(r.values.phaseNo)}#${raw(r.values.title)}`)),
    remittances: new Set(sheet('remittances').map((r) => raw(r.values.ref)).filter(Boolean)),
  }

  const [countries, existingFunders] = await Promise.all([
    rows<{ id: number; code: string; name: string }>('SELECT id, code, name FROM countries', [], conn),
    rows<{ id: number; name: string }>('SELECT id, name FROM funders', [], conn),
  ])
  const countryId = (sheetName: string, row: number, value: string | null) => {
    if (!value) return null
    const found = countries.find((c) => key(c.code) === key(value) || key(c.name) === key(value))
    if (!found) warn(sheetName, row, `Country “${value}” was not recognised and is left blank.`)
    return found?.id ?? null
  }

  // Funders ------------------------------------------------------------------
  const funders = new Map<string, FunderPlan>()
  for (const f of existingFunders) if (!funders.has(key(f.name))) funders.set(key(f.name), { name: f.name, id: f.id })
  let fundersCreated = 0
  let fundersReused = 0
  const seenFunders = new Set<string>()
  for (const r of sheet('funders')) {
    const read = makeReader(S.funders, r)
    const name = read.text('name', 200, true)
    if (!name) continue
    if (seenFunders.has(key(name))) {
      S.funders.error(r.row, `“${name}” is listed more than once.`)
      continue
    }
    seenFunders.add(key(name))
    const email = read.text('email', 150)
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) S.funders.error(r.row, `Email: “${email}” is not an email address.`)
    const website = read.text('websiteUrl', 255)
    const data = {
      name,
      description: read.text('description', 5000),
      location: read.text('location', 150),
      address: read.text('address', 255),
      phone: read.text('phone', 40),
      email,
      websiteUrl: website && !/^https?:\/\//i.test(website) ? `https://${website}` : website,
      countryId: countryId(S.funders.name, r.row, read.text('country', 100)),
    }
    if (funders.get(key(name))?.id) {
      fundersReused++
      warn(S.funders.name, r.row, `“${name}” is already in the system, so it is reused and not changed.`)
      continue
    }
    fundersCreated++
    funders.set(key(name), { name, row: data })
  }
  const findFunder = (sheetObj: Sheet, row: number, name: string | null) => {
    if (!name) return null
    const f = funders.get(key(name))
    if (!f) sheetObj.error(row, `Funder: “${name}” is not on the Funders sheet or in the system.`)
    return f ?? null
  }

  // Projects -----------------------------------------------------------------
  const projects = new Map<string, ProjectPlan>()
  const projectRows = sheet('projects')
  const existingProjects = await rows<{
    id: number
    code: string
    title: string
    currency: string
    funderId: number | null
    piId: number | null
  }>('SELECT id, code, title, currency, funder_id, pi_id FROM projects', [], conn)
  const projectByCode = new Map(existingProjects.map((p) => [key(p.code), p]))
  const usedCodes = new Set<string>()
  for (const r of projectRows) {
    const read = makeReader(S.projects, r)
    const ref = read.text('ref', 40, true)
    const projectCode = read.text('code', 20)
    const title = read.text('title', 300, true)
    const currency = read.choice('currency', CURRENCIES, null)
    if (read.raw('currency') == null) S.projects.error(r.row, 'Currency: required.')
    if (!ref || !title || !currency) continue
    if (projects.has(key(ref))) {
      S.projects.error(r.row, `Ref “${ref}” is used more than once.`)
      continue
    }
    if (projectByCode.has(key(ref)) && key(ref) !== key(projectCode ?? '')) {
      S.projects.error(r.row, `Ref “${ref}” is the code of a project already in the system; choose another Ref.`)
      continue
    }
    // Guards against importing the same workbook twice.
    const sameTitle = existingProjects.find((p) => key(p.title) === key(title))
    if (sameTitle) {
      S.projects.error(
        r.row,
        `A project titled “${title}” is already in the system (${sameTitle.code}). To add to it, remove this row and use ${sameTitle.code} as the Project ref on the other sheets.`,
      )
      continue
    }
    if (projectCode) {
      if (projectByCode.has(key(projectCode))) S.projects.error(r.row, `Code ${projectCode} is already used by a project in the system.`)
      if (usedCodes.has(key(projectCode))) S.projects.error(r.row, `Code ${projectCode} is used more than once.`)
      usedCodes.add(key(projectCode))
    }
    const funder = findFunder(S.projects, r.row, read.text('funder', 200))
    const startDate = read.date('startDate')
    const endDate = read.date('endDate')
    const awardedAt = read.date('awardedAt')
    checkRange(S.projects, r.row, startDate, endDate)
    const pi = read.text('pi', 150)
    let piId: number | null = null
    if (pi) {
      piId = await scalar<number | null>(
        'SELECT id FROM investigators WHERE LOWER(email) = ? OR staff_no = ? ORDER BY id LIMIT 1',
        [key(pi), pi],
        conn,
      )
      if (!piId) warn(S.projects.name, r.row, `PI “${pi}” has no investigator record, so the PI is left blank.`)
    }
    projects.set(key(ref), {
      ref,
      isNew: true,
      code: projectCode,
      title,
      currency,
      funder,
      piId,
      year: Number((awardedAt ?? startDate ?? '').slice(0, 4)) || new Date().getFullYear(),
      openingBalance: 0,
      data: {
        title,
        description: read.text('description', 5000),
        totalFunding: read.number('totalFunding', { min: 0 }) ?? 0,
        currency,
        type: read.choice('type', PROJECT_TYPES, 'PROJECT'),
        status: read.choice('status', PROJECT_STATUSES, 'ONGOING'),
        awardedAt,
        startDate,
        endDate,
        countryId: countryId(S.projects.name, r.row, read.text('country', 100)),
        piId,
      },
    })
  }

  // A Project ref: the workbook's own Ref, or an existing project's code.
  const existingPlans = new Map<number, ProjectPlan>()
  const findProject = (sheetObj: Sheet, row: number, value: string | null) => {
    if (!value) return null
    const own = projects.get(key(value))
    if (own) return own
    const found = projectByCode.get(key(value))
    if (!found) {
      if (!listed.projects.has(key(value)))
        sheetObj.error(row, `Project ref: “${value}” is not a Ref on the Projects sheet or a project code in the system.`)
      return null
    }
    let p = existingPlans.get(found.id)
    if (!p) {
      p = {
        ref: found.code,
        isNew: false,
        id: found.id,
        code: found.code,
        title: found.title,
        currency: found.currency,
        funder: found.funderId ? ([...funders.values()].find((f) => f.id === found.funderId) ?? null) : null,
        piId: found.piId,
        openingBalance: 0,
      }
      existingPlans.set(found.id, p)
    }
    return p
  }
  // Resolve every project ref first so existing projects' rows can be loaded in one go.
  for (const k of ['phases', 'activities', 'remittances', 'expenditure'] as const) {
    for (const r of sheet(k)) {
      const v = r.values.project
      if (v != null && v !== '' && !projects.has(key(String(v)))) {
        const found = projectByCode.get(key(String(v)))
        if (found) findProject(S[k], r.row, String(v))
      }
    }
  }
  const existingIds = [...existingPlans.keys()]
  const [oldPhases, oldActivities, oldRemittances, balances] = existingIds.length
    ? await Promise.all([
        rows<{ id: number; projectId: number; phaseNo: number }>(
          'SELECT id, project_id, phase_no FROM phases WHERE project_id IN (?)',
          [existingIds],
          conn,
        ),
        rows<{ id: number; phaseId: number; title: string }>(
          'SELECT a.id, a.phase_id, a.title FROM activities a JOIN phases ph ON ph.id = a.phase_id WHERE ph.project_id IN (?)',
          [existingIds],
          conn,
        ),
        rows<{ id: number; reference: string; projectId: number; receivedAt: string; amount: number; ghsRate: number | null; available: number }>(
          `SELECT r.id, r.reference, r.project_id, DATE_FORMAT(r.received_at, '%Y-%m-%d') AS received_at,
                  r.amount * r.exchange_rate AS amount, r.ghs_rate, r.amount * r.exchange_rate - ${REMITTANCE_ISSUED} AS available
             FROM remittances r WHERE r.project_id IN (?) ORDER BY r.received_at, r.id`,
          [existingIds],
          conn,
        ),
        rows<{ projectId: number; balance: number }>(
          `SELECT p.id AS project_id,
                  COALESCE((SELECT SUM(r.amount * r.exchange_rate) FROM remittances r WHERE r.project_id = p.id), 0)
                  - COALESCE((SELECT SUM(pm.amount * pm.project_rate) FROM payments pm JOIN claims cl ON cl.id = pm.claim_id
                               JOIN phases ph ON ph.id = cl.phase_id WHERE ph.project_id = p.id), 0) AS balance
             FROM projects p WHERE p.id IN (?)`,
          [existingIds],
          conn,
        ),
      ])
    : [[], [], [], []]
  for (const b of balances) {
    const p = existingPlans.get(b.projectId)
    if (p) p.openingBalance = round2(Number(b.balance))
  }

  // Phases -------------------------------------------------------------------
  const projectKey = (p: ProjectPlan) => (p.isNew ? `new:${key(p.ref)}` : `id:${p.id}`)
  const phases = new Map<string, PhasePlan>()
  for (const ph of oldPhases) {
    const p = existingPlans.get(ph.projectId)!
    phases.set(`${projectKey(p)}#${ph.phaseNo}`, { project: p, phaseNo: ph.phaseNo, isNew: false, id: ph.id })
  }
  for (const r of sheet('phases')) {
    const read = makeReader(S.phases, r)
    const project = findProject(S.phases, r.row, read.text('project', 40, true))
    const phaseNo = read.number('phaseNo', { required: true, integer: true, min: 1 })
    const title = read.text('title', 255, true)
    if (!project || phaseNo == null || !title) continue
    const k = `${projectKey(project)}#${phaseNo}`
    const existing = phases.get(k)
    if (existing) {
      S.phases.error(
        r.row,
        existing.isNew
          ? `Phase ${phaseNo} of ${project.ref} is listed more than once.`
          : `${project.ref} already has a phase ${phaseNo} in the system.`,
      )
      continue
    }
    const startDate = read.date('startDate')
    const endDate = read.date('endDate')
    checkRange(S.phases, r.row, startDate, endDate)
    const spent = read.number('spent', { min: 0 })
    phases.set(k, {
      project,
      phaseNo,
      isNew: true,
      spentGiven: spent != null,
      data: {
        title,
        description: read.text('description', 5000),
        phaseNo,
        budget: read.number('budget', { min: 0 }) ?? 0,
        balanceBf: read.number('balanceBf') ?? 0,
        spent: spent ?? 0,
        startDate,
        endDate,
      },
    })
  }
  const findPhase = (sheetObj: Sheet, row: number, project: ProjectPlan | null, phaseNo: number | null) => {
    if (!project || phaseNo == null) return null
    const ph = phases.get(`${projectKey(project)}#${phaseNo}`)
    if (!ph && !listed.phases.has(`${key(project.ref)}#${phaseNo}`))
      sheetObj.error(row, `Phase ${phaseNo} of ${project.ref} is not on the Phases sheet or in the system.`)
    return ph ?? null
  }
  const phaseKey = (ph: PhasePlan) => `${projectKey(ph.project)}#${ph.phaseNo}`

  // Activities ---------------------------------------------------------------
  const activities = new Map<string, ActivityPlan>()
  const phaseById = new Map([...phases.values()].filter((p) => p.id).map((p) => [p.id!, p]))
  for (const a of oldActivities) {
    const ph = phaseById.get(a.phaseId)
    if (ph) activities.set(`${phaseKey(ph)}#${key(a.title)}`, { phase: ph, title: a.title, isNew: false, id: a.id })
  }
  for (const r of sheet('activities')) {
    const read = makeReader(S.activities, r)
    const project = findProject(S.activities, r.row, read.text('project', 40, true))
    const phase = findPhase(S.activities, r.row, project, read.number('phaseNo', { required: true, integer: true, min: 1 }))
    const title = read.text('title', 255, true)
    if (!phase || !title) continue
    const k = `${phaseKey(phase)}#${key(title)}`
    const existing = activities.get(k)
    if (existing) {
      S.activities.error(
        r.row,
        existing.isNew
          ? `“${title}” is listed more than once in phase ${phase.phaseNo} of ${phase.project.ref}.`
          : `Phase ${phase.phaseNo} of ${phase.project.ref} already has an activity “${title}”.`,
      )
      continue
    }
    const startDate = read.date('startDate')
    const endDate = read.date('endDate')
    checkRange(S.activities, r.row, startDate, endDate)
    activities.set(k, {
      phase,
      title,
      isNew: true,
      data: {
        title,
        description: read.text('description', 5000),
        amount: read.number('amount', { min: 0 }) ?? 0,
        currency: read.choice('currency', CURRENCIES, phase.project.currency as (typeof CURRENCIES)[number]),
        status: read.choice('status', ACTIVITY_STATUSES, 'PLANNED'),
        location: read.text('location', 200),
        startDate,
        endDate,
      },
    })
  }

  // Remittances --------------------------------------------------------------
  const remittances: Array<RemittancePlan> = []
  const remittanceByLabel = new Map<string, RemittancePlan>()
  for (const old of oldRemittances) {
    const p = existingPlans.get(old.projectId)!
    const plan: RemittancePlan = {
      label: old.reference,
      project: p,
      isNew: false,
      id: old.id,
      receivedAt: old.receivedAt,
      available: round2(Number(old.available)),
      ghsRate: old.ghsRate == null ? null : Number(old.ghsRate),
    }
    remittances.push(plan)
    remittanceByLabel.set(key(old.reference), plan)
  }
  // The register, for every currency the remittances need a GHS rate for.
  const foreign = [
    ...new Set(
      sheet('remittances')
        .map((r) => (r.values.project == null ? null : (projects.get(key(String(r.values.project))) ?? existingPlansByCode(String(r.values.project)))))
        .filter((p): p is ProjectPlan => !!p && p.currency !== LOCAL_CURRENCY)
        .map((p) => p.currency),
    ),
  ]
  function existingPlansByCode(v: string) {
    const found = projectByCode.get(key(v))
    return found ? existingPlans.get(found.id) : undefined
  }
  const register = foreign.length
    ? await rows<{ id: number; baseCurrency: string; quoteCurrency: string; rate: number; effectiveDate: string }>(
        `SELECT id, base_currency, quote_currency, rate, DATE_FORMAT(effective_date, '%Y-%m-%d') AS effective_date
           FROM exchange_rates
          WHERE (base_currency IN (?) AND quote_currency = ?) OR (base_currency = ? AND quote_currency IN (?))
          ORDER BY effective_date`,
        [foreign, LOCAL_CURRENCY, LOCAL_CURRENCY, foreign],
        conn,
      )
    : []
  /** GHS per unit of `currency` from a register entry. */
  const ghsPer = (e: (typeof register)[number], currency: string) =>
    e.baseCurrency === currency ? Number(e.rate) : 1 / Number(e.rate)
  const newRates = new Map<string, RatePlan>()
  for (const r of sheet('remittances')) {
    const read = makeReader(S.remittances, r)
    const label = read.text('ref', 40)
    const project = findProject(S.remittances, r.row, read.text('project', 40, true))
    const receivedAt = read.date('receivedAt', true)
    const amount = read.number('amount', { required: true, positive: true })
    const givenRate = read.number('ghsRate', { positive: true })
    const funderName = read.text('funder', 200)
    const funder = funderName ? findFunder(S.remittances, r.row, funderName) : (project?.funder ?? null)
    if (label && remittanceByLabel.has(key(label))) {
      S.remittances.error(r.row, `Ref “${label}” is already used; give each remittance its own Ref.`)
      continue
    }
    if (!project || !receivedAt || amount == null) continue
    const currency = project.currency
    let ghsRate: number | null = 1
    let rate: RatePlan | null = null
    if (currency !== LOCAL_CURRENCY) {
      const onDay = register.filter(
        (e) => e.effectiveDate === receivedAt && (e.baseCurrency === currency || e.quoteCurrency === currency),
      )
      const planned = newRates.get(`${currency}#${receivedAt}`)
      if (givenRate != null) {
        ghsRate = givenRate
        if (onDay.length) {
          const same = onDay.find((e) => close(ghsPer(e, currency), givenRate))
          if (same) rate = { currency, date: receivedAt, rate: givenRate, id: same.id }
          else
            S.remittances.error(
              r.row,
              `GHS rate: the exchange-rate register already has 1 ${currency} = ${ghsPer(onDay[0]!, currency).toFixed(4)} GHS on ${receivedAt}. Use that rate, or leave GHS rate blank.`,
            )
        } else if (planned) {
          if (!close(planned.rate, givenRate))
            S.remittances.error(r.row, `GHS rate: another row gives 1 ${currency} = ${planned.rate} GHS on ${receivedAt}; one rate per day.`)
          rate = planned
        } else {
          rate = { currency, date: receivedAt, rate: givenRate }
          newRates.set(`${currency}#${receivedAt}`, rate)
        }
      } else {
        const inForce =
          planned ??
          [...newRates.values()].filter((p) => p.currency === currency && p.date <= receivedAt).sort((a, b) => b.date.localeCompare(a.date))[0]
        const fromRegister = register
          .filter((e) => (e.baseCurrency === currency || e.quoteCurrency === currency) && e.effectiveDate <= receivedAt)
          .at(-1)
        if (inForce && (!fromRegister || inForce.date >= fromRegister.effectiveDate)) {
          rate = inForce
          ghsRate = inForce.rate
        } else if (fromRegister) {
          ghsRate = ghsPer(fromRegister, currency)
          rate = { currency, date: fromRegister.effectiveDate, rate: ghsRate, id: fromRegister.id }
        } else {
          S.remittances.error(
            r.row,
            `GHS rate: the register has no ${currency} → GHS rate on or before ${receivedAt}. Enter the rate (1 ${currency} = ? GHS).`,
          )
          ghsRate = null
        }
      }
    } else if (givenRate != null && givenRate !== 1) {
      warn(S.remittances.name, r.row, `${project.ref} is kept in cedis, so its GHS rate is 1; the rate given is ignored.`)
    }
    if (
      !project.isNew &&
      oldRemittances.some((o) => o.projectId === project.id && o.receivedAt === receivedAt && close(Number(o.amount), amount))
    ) {
      warn(S.remittances.name, r.row, `${project.ref} already has a remittance of ${money(amount, currency)} on ${receivedAt}. Is this a duplicate?`)
    }
    const plan: RemittancePlan = {
      label: label ?? `row ${r.row}`,
      project,
      isNew: true,
      receivedAt,
      available: amount,
      ghsRate,
      rate,
      funder,
      data: { description: read.text('description', 500), amount, currency, exchangeRate: 1, receivedAt },
    }
    remittances.push(plan)
    if (label) remittanceByLabel.set(key(label), plan)
  }

  // Expenditure --------------------------------------------------------------
  type Row = { r: SetupRow; phase: PhasePlan; activity: ActivityPlan; amount: number; spentAt: string; description: string; remittance: RemittancePlan | null }
  const spend: Array<Row> = []
  for (const r of sheet('expenditure')) {
    const read = makeReader(S.expenditure, r)
    const project = findProject(S.expenditure, r.row, read.text('project', 40, true))
    const phase = findPhase(S.expenditure, r.row, project, read.number('phaseNo', { required: true, integer: true, min: 1 }))
    const title = read.text('activity', 255, true)
    const spentAt = read.date('spentAt', true)
    const amount = read.number('amount', { required: true, positive: true })
    const description = read.text('description', 500, true)
    const remittanceLabel = read.text('remittance', 40)
    if (!phase || !title || !spentAt || amount == null || !description) continue
    const activity = activities.get(`${phaseKey(phase)}#${key(title)}`)
    if (!activity) {
      if (!listed.activities.has(`${key(phase.project.ref)}#${phase.phaseNo}#${key(title)}`))
        S.expenditure.error(r.row, `Activity: “${title}” is not an activity of phase ${phase.phaseNo} of ${phase.project.ref}.`)
      continue
    }
    let remittance: RemittancePlan | null = null
    if (remittanceLabel) {
      remittance = remittanceByLabel.get(key(remittanceLabel)) ?? null
      if (!remittance) {
        if (!listed.remittances.has(key(remittanceLabel)))
          S.expenditure.error(r.row, `Remittance ref: “${remittanceLabel}” is not on the Remittances sheet or in the system.`)
        continue
      }
      if (remittance.project !== phase.project) {
        S.expenditure.error(r.row, `Remittance ref: ${remittanceLabel} was received for another project.`)
        continue
      }
    }
    spend.push({ r, phase, activity, amount, spentAt, description, remittance })
  }

  // Pay each row from a remittance: named ones first, then oldest money first.
  const lines: Array<SpendLine> = []
  for (const s of spend.filter((x) => x.remittance)) {
    const rem = s.remittance!
    if (s.amount > rem.available + 0.005) {
      S.expenditure.error(
        s.r.row,
        `Remittance ${rem.label} has ${money(Math.max(0, rem.available), s.phase.project.currency)} left, not enough for ${money(s.amount, s.phase.project.currency)}.`,
      )
      continue
    }
    rem.available = round2(rem.available - s.amount)
    lines.push({ phase: s.phase, activity: s.activity, remittance: rem, amount: s.amount, spentAt: s.spentAt, description: s.description })
  }
  const auto = spend.filter((x) => !x.remittance).sort((a, b) => a.spentAt.localeCompare(b.spentAt) || a.r.row - b.r.row)
  for (const s of auto) {
    const pool = remittances
      .filter((rem) => rem.project === s.phase.project && rem.available > 0.005)
      .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))
    const left = round2(pool.reduce((t, rem) => t + rem.available, 0))
    const cur = s.phase.project.currency
    if (s.amount > left + 0.005) {
      S.expenditure.error(
        s.r.row,
        left > 0
          ? `${s.phase.project.ref} has ${money(left, cur)} left in its remittances, not enough for ${money(s.amount, cur)}. Add the remittance it was paid from on the Remittances sheet.`
          : `${s.phase.project.ref} has no remittance money left to pay ${money(s.amount, cur)} from. Add its remittances on the Remittances sheet.`,
      )
      continue
    }
    let due = s.amount
    for (const rem of pool) {
      if (due <= 0.005) break
      const take = round2(Math.min(due, rem.available))
      rem.available = round2(rem.available - take)
      due = round2(due - take)
      lines.push({ phase: s.phase, activity: s.activity, remittance: rem, amount: take, spentAt: s.spentAt, description: s.description })
    }
  }

  // A new phase with no Spent given spends what its expenditure rows add up to.
  for (const ph of phases.values()) {
    if (ph.isNew && !ph.spentGiven && ph.data) {
      ph.data.spent = round2(lines.filter((l) => l.phase === ph).reduce((t, l) => t + l.amount, 0))
    }
  }

  const claims = new Map<PhasePlan, Array<SpendLine>>()
  for (const l of lines) claims.set(l.phase, [...(claims.get(l.phase) ?? []), l])
  const tranches = new Map<string, Array<SpendLine>>()
  for (const l of lines) {
    const k = `${phaseKey(l.phase)}|${remittances.indexOf(l.remittance)}`
    tranches.set(k, [...(tranches.get(k) ?? []), l])
  }

  // Per-project preview ------------------------------------------------------
  const touched = [...projects.values(), ...existingPlans.values()]
  const previews: Array<SetupProjectPreview & { plan: ProjectPlan }> = touched.map((p) => {
    const rems = remittances.filter((r) => r.isNew && r.project === p)
    const received = round2(rems.reduce((t, r) => t + Number(r.data!.amount), 0))
    const expended = round2(lines.filter((l) => l.phase.project === p).reduce((t, l) => t + l.amount, 0))
    return {
      plan: p,
      ref: p.ref,
      code: p.code,
      title: p.title,
      currency: p.currency,
      isNew: p.isNew,
      phases: [...phases.values()].filter((ph) => ph.isNew && ph.project === p).length,
      activities: [...activities.values()].filter((a) => a.isNew && a.phase.project === p).length,
      openingBalance: p.openingBalance,
      received,
      expended,
      closingBalance: round2(p.openingBalance + received - expended),
      receivedGhs: rems.every((r) => r.ghsRate != null)
        ? round2(rems.reduce((t, r) => t + Number(r.data!.amount) * (r.ghsRate ?? 0), 0))
        : null,
    }
  })

  const counts: SetupResult['counts'] = {
    funders: { created: fundersCreated, reused: fundersReused },
    projects: projects.size,
    phases: [...phases.values()].filter((p) => p.isNew).length,
    activities: [...activities.values()].filter((a) => a.isNew).length,
    remittances: remittances.filter((r) => r.isNew).length,
    rates: newRates.size,
    expenditure: { lines: lines.length, claims: claims.size, tranches: tranches.size },
  }
  // In workbook order: sheet by sheet, row by row.
  const order = (i: SetupIssue) => SETUP_SHEETS.findIndex((sh) => sh.name === i.sheet) * 1e6 + (i.row ?? 0)
  errors.sort((x, y) => order(x) - order(y))
  warnings.sort((x, y) => order(x) - order(y))
  return { errors, warnings, counts, previews, funders, projects, phases, activities, remittances, newRates, claims, tranches }
}

// ── Saving ───────────────────────────────────────────────────────────────────

async function nextProjectCode(conn: PoolConnection, year: number) {
  const max = await scalar<number | null>(
    `SELECT MAX(CAST(SUBSTRING_INDEX(code, '-', -1) AS UNSIGNED)) FROM projects WHERE code LIKE ?`,
    [`DRIC-${year}-%`],
    conn,
  )
  return `DRIC-${year}-${String((max ?? 0) + 1).padStart(3, '0')}`
}

async function apply(p: Awaited<ReturnType<typeof plan>>, conn: PoolConnection, user: SessionUser) {
  const by = user.id
  for (const f of p.funders.values()) {
    if (!f.id && f.row) f.id = await insert('funders', f.row, conn)
  }
  for (const project of p.projects.values()) {
    project.code ??= await nextProjectCode(conn, project.year!)
    project.id = await insert(
      'projects',
      { ...project.data, code: project.code, funderId: project.funder?.id ?? null, createdBy: by },
      conn,
    )
  }
  for (const ph of p.phases.values()) {
    if (ph.isNew) ph.id = await insert('phases', { ...ph.data, projectId: ph.project.id }, conn)
  }
  for (const a of p.activities.values()) {
    if (a.isNew) a.id = await insert('activities', { ...a.data, phaseId: a.phase.id }, conn)
  }
  for (const rate of p.newRates.values()) {
    rate.id = await insert(
      'exchange_rates',
      {
        baseCurrency: rate.currency,
        quoteCurrency: LOCAL_CURRENCY,
        rate: rate.rate,
        effectiveDate: rate.date,
        source: 'Setup import',
        createdBy: by,
      },
      conn,
    )
  }
  for (const r of p.remittances) {
    if (!r.isNew) continue
    r.id = await insert(
      'remittances',
      {
        ...r.data,
        reference: `RMT-${code(6)}`,
        projectId: r.project.id,
        funderId: r.funder?.id ?? null,
        ghsRate: r.ghsRate,
        rateId: r.rate?.id ?? null,
        attachments: '[]',
        createdBy: by,
      },
      conn,
    )
  }
  const claimIds = new Map<PhasePlan, number>()
  for (const [phase, lines] of p.claims) {
    const total = round2(lines.reduce((t, l) => t + l.amount, 0))
    const first = lines.map((l) => l.spentAt).sort()[0]!
    claimIds.set(
      phase,
      await insert(
        'claims',
        {
          reference: claimReference(),
          phaseId: phase.id,
          investigatorId: phase.project.piId,
          purpose: `Expenditure to date, phase ${phase.phaseNo}`,
          description: `${IMPORT_NOTE}: spending recorded before the project was set up in the portal.`,
          amount: total,
          currency: phase.project.currency,
          status: 'APPROVED',
          statusChangedAt: new Date(),
          receivedAt: first,
          attachments: '[]',
          createdBy: by,
        },
        conn,
      ),
    )
  }
  const now = new Date()
  for (const lines of p.tranches.values()) {
    const { phase, remittance } = lines[0]!
    const first = lines.map((l) => l.spentAt).sort()[0]!
    const paymentId = await insert(
      'payments',
      {
        reference: paymentReference(),
        claimId: claimIds.get(phase),
        remittanceId: remittance.id,
        description: `${IMPORT_NOTE} (phase ${phase.phaseNo})`,
        amount: round2(lines.reduce((t, l) => t + l.amount, 0)),
        currency: phase.project.currency,
        conversionRate: 1,
        projectRate: 1,
        // Paid once the money had arrived and before it was first spent.
        paidAt: first < remittance.receivedAt ? remittance.receivedAt : first,
        createdBy: by,
      },
      conn,
    )
    for (const l of lines) {
      await insert(
        'retirements',
        {
          paymentId,
          activityId: l.activity.id,
          description: l.description,
          amount: l.amount,
          spentAt: l.spentAt,
          receipts: '[]',
          status: 'ACCEPTED',
          reviewNote: IMPORT_NOTE,
          reviewedBy: by,
          reviewedAt: now,
          createdBy: by,
        },
        conn,
      )
    }
  }
}

function result(p: Awaited<ReturnType<typeof plan>>, imported: boolean): SetupResult {
  return {
    ok: p.errors.length === 0,
    imported,
    errors: p.errors,
    warnings: p.warnings,
    counts: p.counts,
    projects: p.previews.map(({ plan: pl, ...rest }) => ({ ...rest, code: pl.code ?? rest.code, id: pl.id })),
  }
}

export const setupRoute = new Hono().post(
  '/import',
  requirePermission('setup', 'manage'),
  validate('json', payloadSchema),
  async (c) => {
    const payload = c.req.valid('json')
    const user = c.get('user')
    if (payload.dryRun) return c.json(result(await plan(payload, undefined), false))

    // Plan again inside the transaction, so the checks see what is saved now.
    const outcome = await retryOnDuplicate(() =>
      withTransaction(async (conn) => {
        const p = await plan(payload, conn)
        if (p.errors.length) return result(p, false)
        await apply(p, conn, user)
        return result(p, true)
      }),
    )
    if (outcome.imported) {
      const n = outcome.counts
      audit(
        user,
        'import',
        'setup',
        null,
        `Imported setup workbook${payload.fileName ? ` ${payload.fileName}` : ''}: ${n.funders.created} funders, ${n.projects} projects, ${n.phases} phases, ${n.activities} activities, ${n.remittances} remittances, ${n.expenditure.lines} expenditure lines`,
      )
    }
    // Row errors are part of the answer (ok: false), not a failed request.
    return c.json(outcome)
  },
)
