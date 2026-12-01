// Bank of Ghana interbank FX rates, used to prefill the rate fields.
//
// BoG publishes no documented API. Its "Historical interbank FX rates" page
// (a WordPress wpDataTables table) loads its rows from admin-ajax.php with a
// nonce printed in the page; this does the same: read the page for the nonce,
// then ask for the newest rows of one currency pair. Columns: Date, Currency,
// Currency Pair (e.g. USDGHS), Buying, Selling, Mid Rate.
//
// Results are cached in memory (rates change once a day). Anything going
// wrong returns null with a reason, and the forms carry on without a
// suggestion; nothing is ever saved from BoG without someone confirming it.

const PAGE_URL = 'https://www.bog.gov.gh/treasury-and-the-markets/historical-interbank-fx-rates/'
const AJAX_URL = 'https://www.bog.gov.gh/wp-admin/admin-ajax.php?action=get_wdtable&table_id=40'
const TABLE_ID = 40
const HEADERS = { 'user-agent': 'Mozilla/5.0 (compatible; DRIC-Grants-Portal)' }
const NONCE_TTL = 20 * 60_000
const RATES_TTL = 60 * 60_000

export type BogRate = {
  pair: string
  date: string
  buying: number
  selling: number
  mid: number
}

let nonce: { value: string; at: number } | null = null
const cache = new Map<string, { at: number; rows: Array<BogRate> }>()
const failures = new Map<string, { at: number; message: string }>()
const FAILURE_TTL = 5 * 60_000

const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
}

/** "03 Jan 2026", "2026-01-03" or "03/01/2026" → "2026-01-03". */
function isoDate(value: string): string | null {
  const v = value.replace(/<[^>]+>/g, '').trim()
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = /^(\d{1,2})[\s-]([A-Za-z]{3})[a-z]*[\s-,]+(\d{4})$/.exec(v)
  if (m && MONTHS[m[2]!.toLowerCase()]) return `${m[3]}-${MONTHS[m[2]!.toLowerCase()]}-${m[1]!.padStart(2, '0')}`
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v)
  if (m) return `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`
  return null
}

const num = (value: unknown) => {
  const n = Number(String(value ?? '').replace(/<[^>]+>/g, '').replace(/,/g, '').trim())
  return Number.isFinite(n) && n > 0 ? n : null
}

async function getNonce(force = false) {
  if (!force && nonce && Date.now() - nonce.at < NONCE_TTL) return nonce.value
  const res = await fetch(PAGE_URL, { headers: HEADERS, signal: AbortSignal.timeout(10_000) })
  if (!res.ok) throw new Error(`BoG page answered ${res.status}`)
  const html = await res.text()
  const found = new RegExp(`wdtNonceFrontendServerSide_${TABLE_ID}"[^>]*value="([a-f0-9]+)"`).exec(html)
  if (!found) throw new Error('BoG page layout changed (no table nonce)')
  nonce = { value: found[1]!, at: Date.now() }
  return nonce.value
}

/** One row of the table, whether wpDataTables sends arrays or keyed objects. */
export function parseRow(row: unknown): BogRate | null {
  const cells = Array.isArray(row) ? row : row && typeof row === 'object' ? Object.values(row) : null
  if (!cells || cells.length < 6) return null
  const [d, , pair, buying, selling, mid] = cells.map((c) => String(c ?? ''))
  const date = isoDate(d!)
  const b = num(buying)
  const s = num(selling)
  const m = num(mid) ?? (b && s ? (b + s) / 2 : null)
  if (!date || !m) return null
  return { pair: pair!.replace(/<[^>]+>/g, '').trim().toUpperCase(), date, buying: b ?? m, selling: s ?? m, mid: m }
}

async function queryTable(pair: string, retry = true): Promise<Array<BogRate>> {
  const body = new URLSearchParams({
    draw: '1',
    start: '0',
    length: '60',
    wdtNonce: await getNonce(!retry),
    'order[0][column]': '0',
    'order[0][dir]': 'desc',
    'search[value]': '',
    'search[regex]': 'false',
  })
  // The six columns, the pair column filtered to the one wanted.
  for (let i = 0; i < 6; i++) {
    body.set(`columns[${i}][data]`, String(i))
    body.set(`columns[${i}][searchable]`, 'true')
    body.set(`columns[${i}][orderable]`, 'true')
    body.set(`columns[${i}][search][value]`, i === 2 ? pair : '')
    body.set(`columns[${i}][search][regex]`, 'false')
  }
  const res = await fetch(AJAX_URL, {
    method: 'POST',
    headers: { ...HEADERS, 'content-type': 'application/x-www-form-urlencoded', referer: PAGE_URL },
    body,
    signal: AbortSignal.timeout(10_000),
  })
  const text = await res.text()
  let json: { data?: Array<unknown> } | null = null
  try {
    json = JSON.parse(text)
  } catch {
    json = null
  }
  // A stale nonce answers with something other than the table: fetch a new one once.
  if (!res.ok || !json || !Array.isArray(json.data)) {
    if (retry) return queryTable(pair, false)
    throw new Error(`BoG rates answered ${res.status} without table data`)
  }
  return json.data
    .map(parseRow)
    .filter((r): r is BogRate => r != null && r.pair === pair)
    .sort((a, b) => b.date.localeCompare(a.date))
}

/** The newest BoG rows for `CURGHS`, newest first (cached for an hour). */
async function pairRows(currency: string) {
  const pair = `${currency}GHS`
  const hit = cache.get(pair)
  if (hit && Date.now() - hit.at < RATES_TTL) return hit.rows
  // A recent failure is remembered for a few minutes so forms don't wait on BoG each time.
  const failed = failures.get(pair)
  if (failed && Date.now() - failed.at < FAILURE_TTL) throw new Error(failed.message)
  try {
    const rows = await queryTable(pair)
    cache.set(pair, { at: Date.now(), rows })
    failures.delete(pair)
    return rows
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Bank of Ghana rates are unavailable'
    failures.set(pair, { at: Date.now(), message })
    throw err
  }
}

/** BoG's rate for `currency` against GHS in effect on `on` (the latest dated on or before it). */
async function againstCedi(currency: string, on: string) {
  const rows = await pairRows(currency)
  if (!rows.length) throw new Error(`Bank of Ghana publishes no ${currency}/GHS rate`)
  return rows.find((r) => r.date <= on) ?? rows[rows.length - 1]!
}

/**
 * 1 `from` = rate `to`, from BoG's interbank mid-rates on `on`. Pairs without
 * GHS are crossed through the cedi (e.g. EUR→USD = EURGHS / USDGHS).
 */
export async function bogRate(from: string, to: string, on: string) {
  if (from === to) return { rate: 1, date: on, legs: [] as Array<BogRate> }
  try {
    if (to === 'GHS') {
      const r = await againstCedi(from, on)
      return { rate: r.mid, date: r.date, legs: [r] }
    }
    if (from === 'GHS') {
      const r = await againstCedi(to, on)
      return { rate: 1 / r.mid, date: r.date, legs: [r] }
    }
    const [a, b] = await Promise.all([againstCedi(from, on), againstCedi(to, on)])
    return { rate: a.mid / b.mid, date: a.date < b.date ? a.date : b.date, legs: [a, b] }
  } catch (err) {
    return { rate: null, error: err instanceof Error ? err.message : 'Bank of Ghana rates are unavailable' }
  }
}
