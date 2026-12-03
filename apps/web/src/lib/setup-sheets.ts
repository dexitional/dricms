// The setup workbook: one sheet per kind of record, in the order they depend
// on each other. Shared by the sample download and upload parser
// (lib/setup-xlsx.ts), the admin Setup page and the import API
// (server/api/modules/setup.ts), so a column is defined once.
//
// Rows refer to each other by name or by a short "Ref" the person chooses:
//   Projects.Funder          → a funder's name (this workbook or already in the system)
//   Phases/Activities/…      → Project ref: a Ref from the Projects sheet, or an existing project code
//   Activities, Expenditure  → Phase no within that project
//   Expenditure.Activity     → an activity's title within that phase
//   Expenditure.Remittance   → a Ref from the Remittances sheet, or an existing RMT- reference
import { ACTIVITY_STATUSES, CURRENCIES, PROJECT_STATUSES, PROJECT_TYPES } from '@dric/db/types'

export type SetupCellKind = 'text' | 'number' | 'date' | 'enum'

export type SetupColumn = {
  key: string
  header: string
  required?: boolean
  kind: SetupCellKind
  /** Shown as the header's note in Excel and on the Setup page. */
  hint: string
  /** Allowed values for an enum column, as written in the sheet. */
  options?: ReadonlyArray<string>
  width?: number
}

export const SETUP_SHEET_KEYS = ['funders', 'projects', 'phases', 'activities', 'remittances', 'expenditure'] as const
export type SetupSheetKey = (typeof SETUP_SHEET_KEYS)[number]

export type SetupSheet = {
  key: SetupSheetKey
  name: string
  /** What a row becomes in the system. */
  creates: string
  description: string
  columns: Array<SetupColumn>
  sample: Array<Record<string, string | number | null>>
}

/** "ONGOING" → "Ongoing", the way enums are written in the sheet. */
export const sheetLabel = (value: string) => value.charAt(0) + value.slice(1).toLowerCase()

const PROJECT_REF: SetupColumn = {
  key: 'project',
  header: 'Project ref',
  required: true,
  kind: 'text',
  hint: 'The Ref of a project on the Projects sheet, or the code of a project already in the system (e.g. DRIC-2024-003).',
  width: 16,
}
const PHASE_NO: SetupColumn = {
  key: 'phaseNo',
  header: 'Phase no',
  required: true,
  kind: 'number',
  hint: 'The phase number within that project (1, 2, 3…).',
  width: 10,
}
const START: SetupColumn = { key: 'startDate', header: 'Start date', kind: 'date', hint: 'Date (YYYY-MM-DD).', width: 13 }
const END: SetupColumn = { key: 'endDate', header: 'End date', kind: 'date', hint: 'Date (YYYY-MM-DD).', width: 13 }
const DESCRIPTION: SetupColumn = { key: 'description', header: 'Description', kind: 'text', hint: 'Optional notes.', width: 40 }

export const SETUP_SHEETS: Array<SetupSheet> = [
  {
    key: 'funders',
    name: 'Funders',
    creates: 'Funders',
    description: 'Organisations that fund projects. A funder whose name is already in the system is reused, not duplicated.',
    columns: [
      { key: 'name', header: 'Name', required: true, kind: 'text', hint: 'The funder’s full name.', width: 34 },
      { key: 'country', header: 'Country', kind: 'text', hint: 'Country name or 2-letter code (GH, GB, US…).', width: 16 },
      { key: 'location', header: 'Location', kind: 'text', hint: 'City or region.', width: 16 },
      { key: 'address', header: 'Address', kind: 'text', hint: 'Postal address.', width: 28 },
      { key: 'phone', header: 'Phone', kind: 'text', hint: 'Contact phone number.', width: 16 },
      { key: 'email', header: 'Email', kind: 'text', hint: 'Contact email address.', width: 26 },
      { key: 'websiteUrl', header: 'Website', kind: 'text', hint: 'Starting with https://', width: 28 },
      DESCRIPTION,
    ],
    sample: [
      {
        name: 'Wellcome Trust',
        country: 'GB',
        location: 'London',
        address: '215 Euston Road, London NW1 2BE',
        phone: '+44 20 7611 8888',
        email: 'grants@wellcome.org',
        websiteUrl: 'https://wellcome.org',
        description: 'Health research funder.',
      },
      {
        name: 'Ghana Education Trust Fund',
        country: 'Ghana',
        location: 'Accra',
        address: 'PMB 4, Accra',
        phone: '+233 30 266 2255',
        email: 'info@getfund.gov.gh',
        websiteUrl: 'https://getfund.gov.gh',
        description: 'Public education fund.',
      },
    ],
  },
  {
    key: 'projects',
    name: 'Projects',
    creates: 'Projects',
    description:
      'Grants and consultancies. Give each a short Ref (P1, P2…) that the other sheets use. Leave Code blank for the next DRIC code, or enter the code the project already has.',
    columns: [
      { key: 'ref', header: 'Ref', required: true, kind: 'text', hint: 'A short label for this project, unique in the workbook (P1, P2…). Other sheets use it as their Project ref.', width: 8 },
      { key: 'code', header: 'Code', kind: 'text', hint: 'Optional. The project’s existing code (up to 20 characters). Blank: the next DRIC-<year>-<nnn> code is given.', width: 15 },
      { key: 'title', header: 'Title', required: true, kind: 'text', hint: 'The project title.', width: 44 },
      { key: 'funder', header: 'Funder', kind: 'text', hint: 'The funder’s name, from the Funders sheet or already in the system.', width: 28 },
      { key: 'type', header: 'Type', kind: 'enum', options: PROJECT_TYPES.map(sheetLabel), hint: 'Project or Consultancy. Blank: Project.', width: 13 },
      { key: 'status', header: 'Status', kind: 'enum', options: PROJECT_STATUSES.map(sheetLabel), hint: 'Ongoing, Completed, Closed or Suspended. Blank: Ongoing.', width: 12 },
      { key: 'currency', header: 'Currency', required: true, kind: 'enum', options: CURRENCIES, hint: 'The currency the project is funded and accounted in (USD, GHS, EUR…).', width: 10 },
      { key: 'totalFunding', header: 'Total funding', kind: 'number', hint: 'The award, in the project’s currency.', width: 15 },
      { key: 'awardedAt', header: 'Awarded on', kind: 'date', hint: 'Date (YYYY-MM-DD).', width: 13 },
      START,
      END,
      { key: 'country', header: 'Country', kind: 'text', hint: 'Where the work takes place: country name or 2-letter code.', width: 12 },
      { key: 'pi', header: 'PI', kind: 'text', hint: 'The principal investigator’s email or staff number, as on their investigator record. Left blank if not found.', width: 26 },
      DESCRIPTION,
    ],
    sample: [
      {
        ref: 'P1',
        code: null,
        title: 'Malaria vector surveillance in coastal Ghana',
        funder: 'Wellcome Trust',
        type: 'Project',
        status: 'Ongoing',
        currency: 'USD',
        totalFunding: 250000,
        awardedAt: '2025-01-06',
        startDate: '2025-01-15',
        endDate: '2027-01-14',
        country: 'GH',
        pi: null,
        description: 'Entomological surveillance across six coastal districts.',
      },
      {
        ref: 'P2',
        code: null,
        title: 'Digital literacy for basic school teachers',
        funder: 'Ghana Education Trust Fund',
        type: 'Consultancy',
        status: 'Ongoing',
        currency: 'GHS',
        totalFunding: 180000,
        awardedAt: '2025-02-10',
        startDate: '2025-03-01',
        endDate: '2026-02-28',
        country: 'Ghana',
        pi: null,
        description: 'Training of trainers and classroom follow-up in the Central Region.',
      },
    ],
  },
  {
    key: 'phases',
    name: 'Phases',
    creates: 'Phases',
    description: 'The stages each project’s budget is released in. Number them from 1 within each project.',
    columns: [
      PROJECT_REF,
      PHASE_NO,
      { key: 'title', header: 'Title', required: true, kind: 'text', hint: 'The phase title.', width: 34 },
      { key: 'budget', header: 'Budget', kind: 'number', hint: 'The phase budget, in the project’s currency.', width: 14 },
      { key: 'balanceBf', header: 'Balance b/f', kind: 'number', hint: 'Balance brought forward from the previous phase, in the project’s currency.', width: 14 },
      { key: 'spent', header: 'Spent', kind: 'number', hint: 'Optional. Blank: the total of this phase’s rows on the Expenditure sheet.', width: 14 },
      START,
      END,
      DESCRIPTION,
    ],
    sample: [
      { project: 'P1', phaseNo: 1, title: 'Baseline survey', budget: 90000, balanceBf: 0, spent: null, startDate: '2025-01-15', endDate: '2025-08-31', description: null },
      { project: 'P1', phaseNo: 2, title: 'Intervention and monitoring', budget: 160000, balanceBf: 0, spent: null, startDate: '2025-09-01', endDate: '2027-01-14', description: null },
      { project: 'P2', phaseNo: 1, title: 'Training of trainers', budget: 100000, balanceBf: 0, spent: null, startDate: '2025-03-01', endDate: '2025-07-31', description: null },
      { project: 'P2', phaseNo: 2, title: 'Classroom follow-up', budget: 80000, balanceBf: 0, spent: null, startDate: '2025-08-01', endDate: '2026-02-28', description: null },
    ],
  },
  {
    key: 'activities',
    name: 'Activities',
    creates: 'Activities',
    description: 'The work each phase pays for. Expenditure is charged to activities, so list every activity money was spent on.',
    columns: [
      PROJECT_REF,
      PHASE_NO,
      { key: 'title', header: 'Title', required: true, kind: 'text', hint: 'The activity title, unique within its phase.', width: 34 },
      { key: 'amount', header: 'Budget', kind: 'number', hint: 'The activity’s budget.', width: 14 },
      { key: 'currency', header: 'Currency', kind: 'enum', options: CURRENCIES, hint: 'Blank: the project’s currency.', width: 10 },
      { key: 'status', header: 'Status', kind: 'enum', options: ACTIVITY_STATUSES.map(sheetLabel), hint: 'Planned, Ongoing or Completed. Blank: Planned.', width: 12 },
      { key: 'location', header: 'Location', kind: 'text', hint: 'Where it takes place.', width: 18 },
      START,
      END,
      DESCRIPTION,
    ],
    sample: [
      { project: 'P1', phaseNo: 1, title: 'Field team training', amount: 15000, currency: null, status: 'Completed', location: 'Cape Coast', startDate: '2025-01-20', endDate: '2025-02-07', description: null },
      { project: 'P1', phaseNo: 1, title: 'Household mosquito collections', amount: 60000, currency: null, status: 'Completed', location: 'Six coastal districts', startDate: '2025-02-10', endDate: '2025-07-31', description: null },
      { project: 'P1', phaseNo: 2, title: 'Larval source management', amount: 90000, currency: null, status: 'Ongoing', location: 'Elmina', startDate: '2025-09-01', endDate: '2026-08-31', description: null },
      { project: 'P2', phaseNo: 1, title: 'Trainer workshop', amount: 55000, currency: null, status: 'Completed', location: 'UCC campus', startDate: '2025-03-10', endDate: '2025-03-21', description: null },
      { project: 'P2', phaseNo: 1, title: 'Training materials', amount: 25000, currency: null, status: 'Completed', location: null, startDate: '2025-03-01', endDate: '2025-04-30', description: null },
      { project: 'P2', phaseNo: 2, title: 'School visits', amount: 60000, currency: null, status: 'Planned', location: 'Central Region', startDate: '2025-08-01', endDate: '2026-02-28', description: null },
    ],
  },
  {
    key: 'remittances',
    name: 'Remittances',
    creates: 'Funder remittances',
    description:
      'Money each funder has sent to a project, in the project’s currency. Projects not in cedis need the GHS rate of the day; it is added to the exchange-rate register.',
    columns: [
      { key: 'ref', header: 'Ref', kind: 'text', hint: 'Optional short label (R1, R2…) for the Expenditure sheet’s Remittance ref column.', width: 8 },
      PROJECT_REF,
      { key: 'receivedAt', header: 'Received on', required: true, kind: 'date', hint: 'Date the money was received (YYYY-MM-DD).', width: 13 },
      { key: 'amount', header: 'Amount', required: true, kind: 'number', hint: 'Amount received, in the project’s currency.', width: 14 },
      { key: 'ghsRate', header: 'GHS rate', kind: 'number', hint: '1 project currency = ? GHS on that date. Not needed for cedi projects. Blank: the register’s rate in effect on that date.', width: 11 },
      { key: 'funder', header: 'Funder', kind: 'text', hint: 'Blank: the project’s funder.', width: 26 },
      DESCRIPTION,
    ],
    sample: [
      { ref: 'R1', project: 'P1', receivedAt: '2025-01-20', amount: 100000, ghsRate: 15.2, funder: null, description: 'First instalment' },
      { ref: 'R2', project: 'P1', receivedAt: '2025-09-05', amount: 80000, ghsRate: 15.6, funder: null, description: 'Second instalment' },
      { ref: 'R3', project: 'P2', receivedAt: '2025-03-03', amount: 120000, ghsRate: null, funder: null, description: 'Mobilisation advance' },
    ],
  },
  {
    key: 'expenditure',
    name: 'Expenditure',
    creates: 'Expenditure to date',
    description:
      'What has already been spent, per activity. Each phase’s rows become one approved claim, paid in tranches from the project’s remittances, with every row an accepted retirement line.',
    columns: [
      PROJECT_REF,
      PHASE_NO,
      { key: 'activity', header: 'Activity', required: true, kind: 'text', hint: 'The activity’s title in that phase, as on the Activities sheet or in the system.', width: 32 },
      { key: 'spentAt', header: 'Spent on', required: true, kind: 'date', hint: 'Date of the spending (YYYY-MM-DD).', width: 13 },
      { key: 'amount', header: 'Amount', required: true, kind: 'number', hint: 'Amount spent, in the project’s currency.', width: 14 },
      { key: 'description', header: 'Description', required: true, kind: 'text', hint: 'What the money was spent on.', width: 40 },
      { key: 'remittance', header: 'Remittance ref', kind: 'text', hint: 'Optional. The Ref of the remittance it was paid from, or an existing RMT- reference. Blank: the earliest remittance with money left.', width: 15 },
    ],
    sample: [
      { project: 'P1', phaseNo: 1, activity: 'Field team training', spentAt: '2025-02-07', amount: 14200, description: 'Training venue, meals and allowances', remittance: 'R1' },
      { project: 'P1', phaseNo: 1, activity: 'Household mosquito collections', spentAt: '2025-04-30', amount: 28750, description: 'Field allowances and transport, Feb–Apr', remittance: null },
      { project: 'P1', phaseNo: 1, activity: 'Household mosquito collections', spentAt: '2025-07-31', amount: 24100, description: 'Field allowances and transport, May–Jul', remittance: null },
      { project: 'P1', phaseNo: 2, activity: 'Larval source management', spentAt: '2025-10-15', amount: 31500, description: 'Larvicide and spraying equipment', remittance: 'R2' },
      { project: 'P2', phaseNo: 1, activity: 'Trainer workshop', spentAt: '2025-03-21', amount: 52800, description: 'Workshop costs for 40 trainers', remittance: null },
      { project: 'P2', phaseNo: 1, activity: 'Training materials', spentAt: '2025-04-15', amount: 23400, description: 'Printing of manuals', remittance: null },
    ],
  },
]

export const SETUP_MAX_ROWS = 2000

/** A row as the browser read it: its row number in the sheet and its cells by column key. */
export type SetupRow = { row: number; values: Record<string, string | number | null> }
export type SetupPayload = { dryRun: boolean; fileName?: string; sheets: Partial<Record<SetupSheetKey, Array<SetupRow>>> }

export type SetupIssue = { sheet: string; row: number | null; message: string }

export type SetupProjectPreview = {
  ref: string
  code: string | null
  title: string
  currency: string
  isNew: boolean
  phases: number
  activities: number
  /** Before this import (existing projects), in the project's currency. */
  openingBalance: number
  received: number
  expended: number
  /** Received − paid out after the import. */
  closingBalance: number
  /** The same in cedis, when every remittance involved has a GHS rate. */
  receivedGhs: number | null
}

export type SetupResult = {
  ok: boolean
  imported: boolean
  errors: Array<SetupIssue>
  warnings: Array<SetupIssue>
  counts: {
    funders: { created: number; reused: number }
    projects: number
    phases: number
    activities: number
    remittances: number
    rates: number
    expenditure: { lines: number; claims: number; tranches: number }
  }
  projects: Array<SetupProjectPreview & { id?: number }>
}
