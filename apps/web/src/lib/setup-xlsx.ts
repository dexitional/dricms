// The setup workbook in the browser: builds the sample to download and reads
// an uploaded one into rows for POST /api/setup/import. Columns come from
// lib/setup-sheets.ts; headers are matched by name (ignoring case and the
// "*" on required ones), so columns may be reordered and extra ones are
// ignored. ExcelJS is loaded only when needed.
import type { CellValue, Workbook } from 'exceljs'
import { SETUP_MAX_ROWS, SETUP_SHEETS } from './setup-sheets'
import type { SetupColumn, SetupIssue, SetupPayload, SetupRow, SetupSheetKey } from './setup-sheets'

const NAVY = 'FF172554'
const FONT = { name: 'Calibri', size: 11 }
const VALIDATED_ROWS = 500

const headerText = (col: SetupColumn) => (col.required ? `${col.header} *` : col.header)
const normalise = (text: string) =>
  text
    .replace(/\*/g, '')
    .replace(/[^a-z0-9]+/gi, ' ')
    .trim()
    .toLowerCase()

/** "2025-01-20" → a date Excel shows as that day whatever the time zone. */
function excelDate(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1))
}

async function newWorkbook(): Promise<Workbook> {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'DRIC Grants Portal'
  wb.created = new Date()
  return wb
}

function save(buffer: ArrayBuffer, name: string) {
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Downloads the setup workbook: an Instructions sheet, then each data sheet with sample rows (or empty). */
export async function downloadSetupWorkbook({ withSamples = true } = {}) {
  const wb = await newWorkbook()

  const guide = wb.addWorksheet('Instructions', { properties: { tabColor: { argb: NAVY } } })
  guide.columns = [{ width: 16 }, { width: 18 }, { width: 11 }, { width: 90 }]
  guide.addRow(['DRIC Grants — setup workbook']).font = { ...FONT, size: 16, bold: true, color: { argb: NAVY } }
  const lines = [
    'Fill in the sheets you need, then upload this file on Setup import in the portal (administrators only).',
    'Columns marked * are required. Keep the header row; columns can be reordered and extra columns are ignored.',
    'Dates as YYYY-MM-DD (or real Excel dates). Amounts as plain numbers in the project’s currency.',
    'Nothing is saved until you press Import, and then all of it is saved or none of it.',
    'Rows refer to each other: Projects name a Funder; the other sheets give a Project ref (a Ref from the Projects sheet, or an existing project code) and a Phase no.',
    'Expenditure becomes, per phase, one approved claim paid in tranches from the project’s remittances, with each row an accepted retirement line on its activity.',
    'Delete the sample rows before filling in your own.',
  ]
  for (const line of lines) guide.addRow([`•  ${line}`]).font = FONT
  guide.addRow([])
  const head = guide.addRow(['Sheet', 'Column', 'Required', 'What to enter'])
  head.eachCell((cell) => {
    cell.font = { ...FONT, bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }
  })
  for (const sheet of SETUP_SHEETS) {
    sheet.columns.forEach((col, i) => {
      const row = guide.addRow([i === 0 ? sheet.name : '', col.header, col.required ? 'Yes' : '', col.hint])
      row.font = FONT
      row.getCell(4).alignment = { wrapText: true, vertical: 'top' }
      if (i === 0) row.getCell(1).font = { ...FONT, bold: true }
    })
  }

  for (const sheet of SETUP_SHEETS) {
    const ws = wb.addWorksheet(sheet.name, { views: [{ state: 'frozen', ySplit: 1 }] })
    ws.columns = sheet.columns.map((col) => ({
      header: headerText(col),
      key: col.key,
      width: col.width ?? 16,
      style: {
        font: FONT,
        numFmt: col.kind === 'date' ? 'yyyy-mm-dd' : col.kind === 'number' && col.key !== 'phaseNo' ? '#,##0.00##' : undefined,
      },
    }))
    const header = ws.getRow(1)
    header.height = 22
    sheet.columns.forEach((col, i) => {
      const cell = header.getCell(i + 1)
      cell.font = { ...FONT, bold: true, color: { argb: 'FFFFFFFF' } }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: col.required ? NAVY : 'FF475569' } }
      cell.alignment = { vertical: 'middle' }
      cell.note = col.hint
    })
    if (withSamples) {
      for (const sample of sheet.sample) {
        const values: Record<string, unknown> = {}
        for (const col of sheet.columns) {
          const v = sample[col.key]
          values[col.key] = v == null ? null : col.kind === 'date' ? excelDate(String(v)) : v
        }
        ws.addRow(values)
      }
    }
    // Drop-downs for the columns with fixed values.
    sheet.columns.forEach((col, i) => {
      if (col.kind !== 'enum' || !col.options) return
      const list = `"${col.options.join(',')}"`
      for (let r = 2; r <= VALIDATED_ROWS; r++) {
        ws.getRow(r).getCell(i + 1).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [list],
          showErrorMessage: true,
          errorTitle: col.header,
          error: `Choose one of: ${col.options.join(', ')}`,
        }
      }
    })
  }

  const buffer = await wb.xlsx.writeBuffer()
  save(buffer as ArrayBuffer, withSamples ? 'dric-setup-sample.xlsx' : 'dric-setup-template.xlsx')
}

/** A cell as text, number or ISO date; blank cells are null. */
function cellValue(value: CellValue): string | number | null {
  if (value == null) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') return value.trim() || null
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  if (value instanceof Date) {
    // Excel dates come back as UTC midnight; half a day guards against rounding.
    const d = new Date(value.getTime() + 12 * 3600 * 1000)
    return d.toISOString().slice(0, 10)
  }
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((t) => t.text).join('').trim() || null
    if ('formula' in value || 'sharedFormula' in value) return cellValue((value as { result?: CellValue }).result ?? null)
    if ('text' in value) return cellValue((value as { text: CellValue }).text)
    if ('error' in value) return null
  }
  return null
}

export type ParsedWorkbook = {
  payload: SetupPayload['sheets']
  /** Problems found while reading (missing columns, too many rows…). */
  issues: Array<SetupIssue>
  /** Rows read per sheet. */
  rowCounts: Partial<Record<SetupSheetKey, number>>
}

/** Reads an uploaded setup workbook. Sheets are found by name; missing ones are treated as empty. */
export async function readSetupWorkbook(file: File): Promise<ParsedWorkbook> {
  const wb = await newWorkbook()
  await wb.xlsx.load(await file.arrayBuffer())
  const payload: ParsedWorkbook['payload'] = {}
  const issues: Array<SetupIssue> = []
  const rowCounts: ParsedWorkbook['rowCounts'] = {}

  for (const sheet of SETUP_SHEETS) {
    const ws = wb.worksheets.find((w) => normalise(w.name) === normalise(sheet.name))
    if (!ws) continue
    // The header row is the first of the top five that names at least two columns.
    let headerRow = 0
    let map = new Map<number, SetupColumn>()
    for (let r = 1; r <= Math.min(5, ws.rowCount) && !headerRow; r++) {
      const found = new Map<number, SetupColumn>()
      ws.getRow(r).eachCell((cell, colNo) => {
        const text = cellValue(cell.value)
        if (typeof text !== 'string') return
        const col = sheet.columns.find((c) => normalise(c.header) === normalise(text))
        if (col) found.set(colNo, col)
      })
      if (found.size >= 2) ((headerRow = r), (map = found))
    }
    if (!headerRow) {
      issues.push({ sheet: sheet.name, row: null, message: 'No header row found. Keep the header row from the sample.' })
      continue
    }
    const present = new Set([...map.values()].map((c) => c.key))
    const missing = sheet.columns.filter((c) => c.required && !present.has(c.key))
    if (missing.length) {
      issues.push({
        sheet: sheet.name,
        row: headerRow,
        message: `Missing required column${missing.length > 1 ? 's' : ''}: ${missing.map((c) => c.header).join(', ')}.`,
      })
    }

    const rows: Array<SetupRow> = []
    for (let r = headerRow + 1; r <= ws.rowCount; r++) {
      const values: SetupRow['values'] = {}
      let filled = false
      for (const [colNo, col] of map) {
        const v = cellValue(ws.getRow(r).getCell(colNo).value)
        values[col.key] = v
        if (v != null) filled = true
      }
      if (filled) rows.push({ row: r, values })
    }
    if (rows.length > SETUP_MAX_ROWS) {
      issues.push({ sheet: sheet.name, row: null, message: `Has ${rows.length} rows; import at most ${SETUP_MAX_ROWS} at a time.` })
      continue
    }
    payload[sheet.key] = rows
    rowCounts[sheet.key] = rows.length
  }
  if (!Object.values(rowCounts).some((n) => n && n > 0) && !issues.length) {
    issues.push({
      sheet: 'Workbook',
      row: null,
      message: `No rows found. Use the sheet names ${SETUP_SHEETS.map((s) => s.name).join(', ')}.`,
    })
  }
  return { payload, issues, rowCounts }
}
