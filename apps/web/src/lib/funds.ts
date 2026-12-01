// How money moves between currencies once it is tied to a funder remittance.
// Shared by the API (which enforces it) and the forms (which preview it), so
// both always agree.
//
// A remittance records:
//   exchangeRate  1 remittance currency = exchangeRate project currency
//   ghsRate       1 project currency    = ghsRate GHS (from the rate register)
//
// A tranche paid from the remittance is converted with those rates whenever
// its currency (and its claim's currency) is the project's, GHS, or the
// remittance's own currency. Only other currencies need a rate typed in.

export const LOCAL_CURRENCY = 'GHS'

export type RemittanceRates = {
  currency: string
  exchangeRate: number
  ghsRate: number | null
  projectCurrency: string
}

/** 1 `currency` = ? project currency, from the remittance's rates; null when they don't cover it. */
export function toProjectRate(r: RemittanceRates, currency: string): number | null {
  if (currency === r.projectCurrency) return 1
  if (currency === LOCAL_CURRENCY && r.ghsRate && r.ghsRate > 0) return 1 / r.ghsRate
  if (currency === r.currency && r.exchangeRate > 0) return r.exchangeRate
  return null
}

export type TrancheRates = {
  /** Tranche currency → project currency; null when it must be typed. */
  projectRate: number | null
  /** Tranche currency → claim currency; null when it must be typed. */
  conversionRate: number | null
}

/**
 * The rates a tranche in `currency`, against a claim in `claimCurrency`, takes
 * from remittance `r`. `typed` supplies what the remittance can't: the
 * tranche → claim rate and/or the tranche → project rate.
 */
export function trancheRates(
  r: RemittanceRates,
  currency: string,
  claimCurrency: string,
  typed: { conversionRate?: number | null; projectRate?: number | null } = {},
): TrancheRates {
  const toProject = toProjectRate(r, currency)
  const claimToProject = toProjectRate(r, claimCurrency)
  const typedConversion = typed.conversionRate && typed.conversionRate > 0 ? typed.conversionRate : null
  const typedProject = typed.projectRate && typed.projectRate > 0 ? typed.projectRate : null

  if (currency === claimCurrency) return { conversionRate: 1, projectRate: toProject ?? typedProject }
  if (toProject != null && claimToProject != null) {
    return { projectRate: toProject, conversionRate: toProject / claimToProject }
  }
  if (toProject != null) return { projectRate: toProject, conversionRate: typedConversion }
  if (claimToProject != null) {
    return { conversionRate: typedConversion, projectRate: typedConversion ? typedConversion * claimToProject : null }
  }
  return { conversionRate: typedConversion, projectRate: typedProject }
}

/** Whether the form has to ask for each rate (the remittance can't supply it). */
export function ratesToAsk(r: RemittanceRates, currency: string, claimCurrency: string) {
  const toProject = toProjectRate(r, currency)
  const claimToProject = toProjectRate(r, claimCurrency)
  return {
    conversion: currency !== claimCurrency && (toProject == null || claimToProject == null),
    project: toProject == null && (currency === claimCurrency || claimToProject == null),
  }
}

/** GHS value of an amount in the project's currency at the remittance's rate. */
export function inGhs(amountInProjectCurrency: number, ghsRate: number | null) {
  return ghsRate == null ? null : amountInProjectCurrency * ghsRate
}

export const round2 = (n: number) => Math.round(n * 100) / 100

/** A rate written for people: up to six decimals, no trailing zeros. */
export function showRate(rate: number | null | undefined) {
  if (rate == null) return '—'
  return Number(rate).toLocaleString('en-GB', { maximumFractionDigits: 6 })
}
