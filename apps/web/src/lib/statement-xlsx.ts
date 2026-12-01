// Exports a project's balance statement (GET /api/reports/projects/:id/statement)
// to Excel in DRIC's ledger layout (files/TEST.xlsx):
//
//   PROJECT TITLE / COORDINATOR / FUNDER
//   DETAILS | DEBIT (GHS, PC) | CREDIT (GHS, PC) | BALANCE (GHS, PC) | rate or voucher
//
// Receipts carry their GHS rate in the last column and their cedi credit is
// a formula on it; each tranche's cedi (or project-currency) figure is a
// formula on the rate of the remittance it was paid from, and balances run
// as formulas, so the sheet stays live when edited. Projects kept in cedis
// get single Debit / Credit / Balance columns. ExcelJS is loaded only when a
// statement is exported.

type Pair = { pc: number; ghs: number | null }
export type StatementLine = {
  kind: 'remittance' | 'payment'
  id: number
  date: string
  reference: string
  details: string
  currency: string
  amount: number
  rate: number | null
  rateEstimated: boolean
  charged: boolean
  remittanceId: number | null
  remittanceReference: string | null
  debit: Pair
  credit: Pair
  balance: Pair
}
export type Statement = {
  project: { code: string; title: string; currency: string; funderName: string | null; piName: string | null }
  currency: string
  dual: boolean
  lines: Array<StatementLine>
  totals: { debit: Pair; credit: Pair; balance: Pair }
}

const ACCOUNTING = '_(* #,##0.00_);_(* \\(#,##0.00\\);_(* "-"??_);_(@_)'
const BALANCE = '#,##0.00;\\(#,##0.00\\)'
const RATE = '0.0000'
const FONT = { name: 'Calibri', size: 12 }
const BOLD = { ...FONT, bold: true }
const THIN = { style: 'thin' as const, color: { argb: 'FF000000' } }
const BOX = { top: THIN, left: THIN, bottom: THIN, right: THIN }

/** "2026-01-23" → a local date Excel stores without shifting the day. */
function excelDate(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1))
}

export async function downloadStatementXlsx(st: Statement) {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'DRIC Grants Portal'
  wb.created = new Date()
  const pc = st.currency
  const dual = st.dual
  const ws = wb.addWorksheet('Statement', {
    views: [{ state: 'frozen', ySplit: 8 }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
    },
    headerFooter: { oddFooter: `&L${st.project.code}&RPage &P of &N` },
  })

  // Column letters for each figure.
  const col = dual
    ? { debitGhs: 'C', debitPc: 'D', creditGhs: 'E', creditPc: 'F', balGhs: 'G', balPc: 'H', ref: 'I' }
    : { debitGhs: 'C', debitPc: '', creditGhs: 'D', creditPc: '', balGhs: 'E', balPc: '', ref: 'F' }
  const widths = dual ? [21.4, 65.9, 20, 20.4, 18, 18, 20, 20, 19.3] : [21.4, 65.9, 20, 20, 20, 19.3]
  ws.columns = widths.map((width) => ({ width }))
  const last = dual ? 'I' : 'F'
  const letters = dual ? ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'] : ['A', 'B', 'C', 'D', 'E', 'F']

  const styleRow = (r: number, font = FONT) => {
    for (const l of letters) {
      const cell = ws.getCell(`${l}${r}`)
      cell.font = font
      if (r >= 7) cell.border = BOX
    }
    ws.getRow(r).height = 15.75
  }

  // Heading block, as in the DRIC ledger.
  ws.getCell('A2').value = `PROJECT TITLE:            ${st.project.title}`
  ws.getCell('A3').value = 'PROJECT CODE:'
  ws.getCell('B3').value = st.project.code
  ws.getCell('A4').value = 'COORDINATOR:'
  ws.getCell('B4').value = st.project.piName ?? ''
  ws.getCell('A5').value = 'FUNDER:'
  ws.getCell('B5').value = st.project.funderName ?? ''
  ws.getCell('A6').value = 'STATEMENT DATE:'
  ws.getCell('B6').value = excelDate(new Date().toISOString().slice(0, 10))
  ws.getCell('B6').numFmt = 'dd/mm/yyyy'
  ws.getCell('B6').alignment = { horizontal: 'left' }
  for (let r = 2; r <= 6; r++) {
    ws.getCell(`A${r}`).font = BOLD
    ws.getCell(`B${r}`).font = FONT
  }

  // Column headings (rows 7–8).
  ws.getCell('B7').value = 'DETAILS'
  ws.getCell(`${col.ref}7`).value = dual ? 'RATE / REF.' : 'REF.'
  if (dual) {
    ws.mergeCells('C7:D7')
    ws.mergeCells('E7:F7')
    ws.mergeCells('G7:H7')
    ws.getCell('C7').value = 'DEBIT'
    ws.getCell('E7').value = 'CREDIT'
    ws.getCell('G7').value = 'BALANCE'
    ;['C', 'E', 'G'].forEach((l) => (ws.getCell(`${l}8`).value = 'GHS'))
    ;['D', 'F', 'H'].forEach((l) => (ws.getCell(`${l}8`).value = pc))
  } else {
    ws.getCell('C7').value = 'DEBIT'
    ws.getCell('D7').value = 'CREDIT'
    ws.getCell('E7').value = 'BALANCE'
    ;['C', 'D', 'E'].forEach((l) => (ws.getCell(`${l}8`).value = 'GHS'))
  }
  ws.getCell('A7').value = 'DATE'
  styleRow(7, BOLD)
  styleRow(8, BOLD)
  for (const l of letters) {
    ws.getCell(`${l}7`).alignment = { horizontal: 'center' }
    ws.getCell(`${l}8`).alignment = { horizontal: 'center' }
  }

  // Lay the rows out first, so a tranche's formula can point at the rate
  // cell of its remittance's row wherever that row lands.
  type Planned = { row: number; year?: number; line?: StatementLine }
  const plan: Array<Planned> = []
  const remittanceRow = new Map<number, number>()
  let row = 9
  let year: number | null = null
  for (const line of st.lines) {
    const y = Number(line.date.slice(0, 4))
    if (y !== year) {
      plan.push({ row: row++, year: y })
      year = y
    }
    if (line.kind === 'remittance') remittanceRow.set(line.id, row)
    plan.push({ row: row++, line })
  }

  let prev: number | null = null
  const runningBalance = (letter: string, r: number, credit: string, debit: string) =>
    prev == null ? `${credit}${r}-${debit}${r}` : `${letter}${prev}+${credit}${r}-${debit}${r}`

  for (const p of plan) {
    if (p.year) {
      ws.getCell(`A${p.row}`).value = p.year
      styleRow(p.row, BOLD)
      ws.getCell(`A${p.row}`).alignment = { horizontal: 'left' }
      continue
    }
    const line = p.line!
    const r = p.row
    styleRow(r)
    ws.getCell(`A${r}`).value = excelDate(line.date)
    ws.getCell(`A${r}`).numFmt = 'dd/mm/yyyy'
    ws.getCell(`A${r}`).alignment = { horizontal: 'left' }
    ws.getCell(`B${r}`).value = line.details
    const ghs = (v: number | null) => v ?? 0

    if (line.kind === 'remittance') {
      if (dual) {
        ws.getCell(`${col.creditPc}${r}`).value = line.credit.pc
        ws.getCell(`${col.ref}${r}`).value = line.rate ?? null
        ws.getCell(`${col.ref}${r}`).numFmt = RATE
        ws.getCell(`${col.creditGhs}${r}`).value =
          line.rate != null
            ? { formula: `${col.creditPc}${r}*${col.ref}${r}`, result: ghs(line.credit.ghs) }
            : ghs(line.credit.ghs)
      } else {
        ws.getCell(`${col.creditGhs}${r}`).value = line.credit.pc
        ws.getCell(`${col.ref}${r}`).value = line.reference
      }
    } else {
      const rateRow = line.remittanceId != null ? remittanceRow.get(line.remittanceId) : undefined
      const rateCell = rateRow ? `$${col.ref}$${rateRow}` : null
      if (dual) {
        if (!line.charged) {
          ws.getCell(`${col.debitGhs}${r}`).value = 0
          ws.getCell(`${col.debitPc}${r}`).value = 0
        } else if (line.currency === 'GHS') {
          // Paid in cedis: the cedi amount is the fact, the project figure follows from the rate.
          ws.getCell(`${col.debitGhs}${r}`).value = ghs(line.debit.ghs)
          ws.getCell(`${col.debitPc}${r}`).value = rateCell
            ? { formula: `${col.debitGhs}${r}/${rateCell}`, result: line.debit.pc }
            : line.debit.pc
        } else {
          ws.getCell(`${col.debitPc}${r}`).value = line.debit.pc
          ws.getCell(`${col.debitGhs}${r}`).value = rateCell
            ? { formula: `${col.debitPc}${r}*${rateCell}`, result: ghs(line.debit.ghs) }
            : ghs(line.debit.ghs)
        }
        ws.getCell(`${col.ref}${r}`).value = line.charged ? line.reference : `${line.reference} (no rate)`
      } else {
        ws.getCell(`${col.debitGhs}${r}`).value = line.charged ? line.debit.pc : 0
        ws.getCell(`${col.ref}${r}`).value = line.charged ? line.reference : `${line.reference} (no rate)`
      }
    }

    ws.getCell(`${col.balGhs}${r}`).value = {
      formula: runningBalance(col.balGhs, r, col.creditGhs, col.debitGhs),
      result: dual ? ghs(line.balance.ghs) : line.balance.pc,
    }
    ws.getCell(`${col.balGhs}${r}`).font = BOLD
    if (dual) {
      ws.getCell(`${col.balPc}${r}`).value = {
        formula: runningBalance(col.balPc, r, col.creditPc, col.debitPc),
        result: line.balance.pc,
      }
      ws.getCell(`${col.balPc}${r}`).font = BOLD
    }
    for (const l of [col.debitGhs, col.debitPc, col.creditGhs, col.creditPc].filter(Boolean)) {
      ws.getCell(`${l}${r}`).numFmt = ACCOUNTING
    }
    ws.getCell(`${col.balGhs}${r}`).numFmt = BALANCE
    if (dual) ws.getCell(`${col.balPc}${r}`).numFmt = BALANCE
    prev = r
  }

  // Totals and closing balance.
  const end = row - 1
  const total = row + 1
  styleRow(total, BOLD)
  ws.getCell(`B${total}`).value = 'TOTAL / CLOSING BALANCE'
  ws.getCell(`B${total}`).alignment = { horizontal: 'right' }
  const sum = (l: string, result: number) =>
    end >= 9 ? { formula: `SUM(${l}9:${l}${end})`, result } : result
  ws.getCell(`${col.debitGhs}${total}`).value = sum(col.debitGhs, dual ? (st.totals.debit.ghs ?? 0) : st.totals.debit.pc)
  ws.getCell(`${col.creditGhs}${total}`).value = sum(
    col.creditGhs,
    dual ? (st.totals.credit.ghs ?? 0) : st.totals.credit.pc,
  )
  ws.getCell(`${col.balGhs}${total}`).value = {
    formula: `${col.creditGhs}${total}-${col.debitGhs}${total}`,
    result: dual ? (st.totals.balance.ghs ?? 0) : st.totals.balance.pc,
  }
  if (dual) {
    ws.getCell(`${col.debitPc}${total}`).value = sum(col.debitPc, st.totals.debit.pc)
    ws.getCell(`${col.creditPc}${total}`).value = sum(col.creditPc, st.totals.credit.pc)
    ws.getCell(`${col.balPc}${total}`).value = {
      formula: `${col.creditPc}${total}-${col.debitPc}${total}`,
      result: st.totals.balance.pc,
    }
  }
  for (const l of letters.slice(2)) {
    const cell = ws.getCell(`${l}${total}`)
    cell.numFmt = l === col.balGhs || l === col.balPc ? BALANCE : ACCOUNTING
    cell.border = { ...BOX, top: { style: 'double', color: { argb: 'FF000000' } } }
  }
  ws.getCell(`${col.ref}${total}`).value = null
  ws.getCell(`A${total + 2}`).value = dual
    ? `GHS figures use the ${pc}/GHS rate of the remittance each tranche was paid from (column ${col.ref} on receipt rows).`
    : 'All figures in Ghana cedis.'
  ws.getCell(`A${total + 2}`).font = { ...FONT, italic: true, size: 10 }
  ws.pageSetup.printArea = `A1:${last}${total + 2}`

  const buffer = await wb.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${st.project.code} balance statement ${new Date().toISOString().slice(0, 10)}.xlsx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
