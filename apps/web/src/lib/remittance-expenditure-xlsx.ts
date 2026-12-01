// Exports a project's expenditure by remittance (GET /api/projects/:id/expenditure)
// to Excel: each numbered remittance in its own colour band, the payment
// requests issued from it, and its running net balance — in the project's
// currency and GHS. Net balances are live formulas. ExcelJS loads on demand.
import { UNALLOCATED_COLOR, argb, sectionColor } from './remittance-colors'

type Pair = { pc: number; ghs: number | null }
type Row = Record<string, any>

const MONEY = '_(* #,##0.00_);_(* \\(#,##0.00\\);_(* "-"??_);_(@_)'
const BALANCE = '#,##0.00;\\(#,##0.00\\)'
const FONT = { name: 'Calibri', size: 11 }
const BOLD = { ...FONT, bold: true }
const THIN = { style: 'thin' as const, color: { argb: 'FFBFBFBF' } }
const BOX = { top: THIN, left: THIN, bottom: THIN, right: THIN }

function excelDate(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1))
}

export async function downloadRemittanceExpenditureXlsx(e: Row) {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'DRIC Grants Portal'
  const cur: string = e.currency
  const dual: boolean = e.dual
  const ws = wb.addWorksheet('Expenditure', {
    views: [{ state: 'frozen', ySplit: 7 }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  })

  // A No. Date Reference Details | Received | Issued | Net balance (each in project currency, then GHS)
  const head = ['No.', 'Date', 'Reference', 'Details']
  const money: Array<{ key: 'received' | 'issued' | 'balance'; label: string; ghs: boolean }> = []
  for (const [key, label] of [
    ['received', 'Received'],
    ['issued', 'Issued'],
    ['balance', 'Net balance'],
  ] as const) {
    money.push({ key, label: `${label} (${cur})`, ghs: false })
    if (dual) money.push({ key, label: `${label} (GHS)`, ghs: true })
  }
  ws.columns = [{ width: 7 }, { width: 13 }, { width: 15 }, { width: 62 }, ...money.map(() => ({ width: 18 }))]
  const col = (i: number) => String.fromCharCode(65 + i) // A…
  const colOf = (key: string, ghs: boolean) => col(4 + money.findIndex((m) => m.key === key && m.ghs === ghs))
  const last = col(3 + money.length)

  ws.getCell('A1').value = 'UNIVERSITY OF CAPE COAST — DRIC'
  ws.getCell('A2').value = `PROJECT TITLE: ${e.project.title}`
  ws.getCell('A3').value = `PROJECT CODE: ${e.project.code}`
  ws.getCell('A4').value = `FUNDER: ${e.project.funderName ?? ''}`
  ws.getCell('A5').value = `EXPENDITURE BY REMITTANCE · ${new Date().toISOString().slice(0, 10)}`
  for (let r = 1; r <= 5; r++) ws.getCell(`A${r}`).font = r === 1 || r === 5 ? BOLD : FONT

  const header = ws.getRow(7)
  ;[...head, ...money.map((m) => m.label)].forEach((h, i) => {
    const c = header.getCell(i + 1)
    c.value = h
    c.font = { ...BOLD, color: { argb: 'FFFFFFFF' } }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF172554' } }
    c.alignment = { horizontal: i >= 4 ? 'right' : 'left', vertical: 'middle' }
    c.border = BOX
  })
  header.height = 20

  let r = 8
  const fill = (row: number, hex: string, bold = false) => {
    for (let i = 0; i < 4 + money.length; i++) {
      const c = ws.getCell(`${col(i)}${row}`)
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(hex) } }
      c.border = BOX
      c.font = bold ? BOLD : FONT
      if (i >= 4) c.numFmt = money[i - 4]!.key === 'balance' ? BALANCE : MONEY
    }
  }
  const put = (row: number, key: string, v: Pair) => {
    ws.getCell(`${colOf(key, false)}${row}`).value = v.pc
    if (dual) ws.getCell(`${colOf(key, true)}${row}`).value = v.ghs ?? null
  }
  const netRows: Array<number> = []

  const section = (
    color: { header: string; body: string; accent: string },
    title: string,
    no: number | null,
    opening: Row | null,
    lines: Array<Row>,
  ) => {
    // The remittance (opening) row.
    const first = r
    if (opening) {
      fill(r, color.header, true)
      ws.getCell(`A${r}`).value = no
      ws.getCell(`A${r}`).font = { ...BOLD, color: { argb: argb(color.accent) } }
      ws.getCell(`B${r}`).value = excelDate(opening.receivedAt)
      ws.getCell(`B${r}`).numFmt = 'dd/mm/yyyy'
      ws.getCell(`C${r}`).value = opening.reference
      ws.getCell(`D${r}`).value =
        `${title}: ${opening.description || `Received from ${opening.funderName ?? 'funder'}`}${dual && opening.ghsRate ? ` (1 ${cur} = ${opening.ghsRate} GHS)` : ''}`
      put(r, 'received', opening.credit)
      ws.getCell(`${colOf('balance', false)}${r}`).value = {
        formula: `${colOf('received', false)}${r}`,
        result: opening.credit.pc,
      }
      if (dual)
        ws.getCell(`${colOf('balance', true)}${r}`).value = {
          formula: `${colOf('received', true)}${r}`,
          result: opening.credit.ghs ?? 0,
        }
    } else {
      fill(r, color.header, true)
      ws.getCell(`D${r}`).value = title
    }
    r++
    // Payment requests issued from it, the net balance running down.
    for (const l of lines) {
      fill(r, color.body)
      ws.getCell(`B${r}`).value = excelDate(l.paidAt)
      ws.getCell(`B${r}`).numFmt = 'dd/mm/yyyy'
      ws.getCell(`C${r}`).value = l.reference
      ws.getCell(`D${r}`).value =
        `${l.description || l.claimPurpose} — ${l.claimReference}, Phase ${l.phaseNo}, ${l.payee ?? ''}${l.charged ? '' : ' (no rate; not counted)'}`
      put(r, 'issued', l.debit)
      for (const ghs of dual ? [false, true] : [false]) {
        const bal = colOf('balance', ghs)
        ws.getCell(`${bal}${r}`).value = {
          formula: `${bal}${r - 1}-${colOf('issued', ghs)}${r}`,
          result: ghs ? (l.balance.ghs ?? 0) : l.balance.pc,
        }
      }
      r++
    }
    // Net balance on the remittance.
    fill(r, color.header, true)
    ws.getCell(`D${r}`).value = opening
      ? `NET BALANCE ON ${title.toUpperCase()} (${opening.reference})`
      : `TOTAL ${title.toUpperCase()}`
    ws.getCell(`D${r}`).alignment = { horizontal: 'right' }
    const issued = lines.reduce(
      (t, l) => ({ pc: t.pc + l.debit.pc, ghs: t.ghs + (l.debit.ghs ?? 0) }),
      { pc: 0, ghs: 0 },
    )
    const closing = lines.length ? lines[lines.length - 1]!.balance : (opening?.credit ?? { pc: 0, ghs: 0 })
    for (const ghs of dual ? [false, true] : [false]) {
      const iss = colOf('issued', ghs)
      const bal = colOf('balance', ghs)
      ws.getCell(`${iss}${r}`).value = lines.length
        ? { formula: `SUM(${iss}${first + 1}:${iss}${r - 1})`, result: ghs ? issued.ghs : issued.pc }
        : 0
      ws.getCell(`${bal}${r}`).value = {
        formula: `${bal}${r - 1}`,
        result: ghs ? (closing.ghs ?? 0) : closing.pc,
      }
    }
    for (let i = 0; i < 4 + money.length; i++) {
      ws.getCell(`${col(i)}${r}`).border = { ...BOX, bottom: { style: 'medium', color: { argb: argb(color.accent) } } }
    }
    if (opening) netRows.push(r)
    r += 2
  }

  ;(e.groups as Array<Row>).forEach((g, i) =>
    section(sectionColor(i), `Remittance ${i + 1}`, i + 1, g.remittance, g.lines),
  )
  if ((e.unallocated as Array<Row>).length) {
    section(UNALLOCATED_COLOR, 'Not tied to a remittance', null, null, e.unallocated)
  }

  // Totals.
  const t = e.totals as { received: Pair; issued: Pair; net: Pair }
  fill(r, '#E2E8F0', true)
  ws.getCell(`D${r}`).value = 'TOTAL / CLOSING NET BALANCE'
  ws.getCell(`D${r}`).alignment = { horizontal: 'right' }
  put(r, 'received', t.received)
  put(r, 'issued', t.issued)
  put(r, 'balance', t.net)
  for (let i = 0; i < 4 + money.length; i++) {
    ws.getCell(`${col(i)}${r}`).border = { ...BOX, top: { style: 'double', color: { argb: 'FF000000' } } }
  }
  if (dual) {
    ws.getCell(`A${r + 2}`).value = `GHS figures use each remittance's own ${cur}/GHS rate.`
    ws.getCell(`A${r + 2}`).font = { ...FONT, italic: true, size: 10 }
  }
  ws.pageSetup.printArea = `A1:${last}${r + 2}`

  const buffer = await wb.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${e.project.code} expenditure by remittance ${new Date().toISOString().slice(0, 10)}.xlsx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
