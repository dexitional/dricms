// The Ghana cedi equivalent shown under any card figure in another currency.
// Rates come from the funder remittances: a figure tied to a remittance or
// tranche uses that one's rate (worked out by the API), anything else the
// rate of the project's latest remittance.
import { cn } from '@dric/ui'
import { money } from '#/lib/format'
import { LOCAL_CURRENCY, showRate } from '#/lib/funds'

/**
 * `amount` in `currency` as cedis, using `rate` (GHS per unit of the project's
 * currency). Null when it can't be worked out; the amount itself when it is
 * already in cedis.
 */
export function toGhs(
  amount: number | string | null | undefined,
  currency: string,
  rate: number | null | undefined,
  projectCurrency: string = currency,
): number | null {
  const n = Number(amount ?? 0)
  if (currency === LOCAL_CURRENCY) return n
  if (currency !== projectCurrency || rate == null || !(rate > 0)) return null
  return n * rate
}

/**
 * "≈ GHS 1,234.00" under a figure. Renders nothing for cedi figures. Pass
 * `value` when the API already worked the cedi amount out exactly, or
 * `amount` + `rate` to convert here.
 */
export function GhsLine({
  currency,
  value,
  amount,
  rate,
  projectCurrency,
  compact,
  showRateUsed,
  inverse,
  strong,
  className,
}: {
  /** The currency of the figure above. */
  currency: string
  /** The cedi amount, when already known. */
  value?: number | string | null
  amount?: number | string | null
  /** GHS per unit of the project's currency (from the remittances). */
  rate?: number | null
  projectCurrency?: string
  compact?: boolean
  /** Also show "at 1 USD = 12.13". */
  showRateUsed?: boolean
  /** On a dark (primary) card. */
  inverse?: boolean
  /** Bold, dark figure (the rate text stays regular). */
  strong?: boolean
  className?: string
}) {
  if (currency === LOCAL_CURRENCY) return null
  const raw = value !== undefined ? (value == null ? null : Number(value)) : toGhs(amount, currency, rate, projectCurrency)
  // Rounding leftovers would otherwise show as "-GHS 0.00".
  const ghs = raw == null ? null : Math.abs(raw) < 0.005 ? 0 : raw
  return (
    <span
      className={cn(
        'block font-mono text-[0.75rem] font-semibold tabular-nums',
        inverse ? 'text-white/85' : 'text-slate-600',
        className,
      )}
      title={rate ? `At 1 ${projectCurrency ?? currency} = ${showRate(rate)} GHS (remittance rate)` : undefined}
    >
      {ghs == null ? (
        <span className={cn('font-sans font-medium', !inverse && 'text-amber-700')}>
          No GHS rate yet — record a remittance
        </span>
      ) : (
        <>
          ≈ <span className={cn(strong && 'font-bold', strong && !inverse && 'text-slate-900')}>{money(ghs, LOCAL_CURRENCY, { compact })}</span>
          {showRateUsed && rate ? (
            <span className="font-sans font-normal">
              {' '}
              at 1 {projectCurrency ?? currency} = {showRate(rate)}
            </span>
          ) : null}
        </>
      )}
    </span>
  )
}

export type RemittanceGhs = {
  id: number
  reference: string
  receivedAt: string
  amount: number
  rate: number | null
  ghs: number | null
  estimated: boolean
}

/**
 * "Received from funder" in cedis: every remittance converted at its own
 * rate, added up. Shows the total and, unless `totalOnly`, the line for
 * each remittance.
 */
export function ReceivedGhs({
  currency,
  total,
  remittances,
  totalOnly,
  inverse,
}: {
  currency: string
  total: number | null | undefined
  remittances: Array<RemittanceGhs>
  totalOnly?: boolean
  inverse?: boolean
}) {
  if (currency === LOCAL_CURRENCY) return null
  const muted = inverse ? 'text-white/70' : 'text-muted-foreground'
  if (!remittances.length) return <GhsLine currency={currency} value={0} inverse={inverse} />
  return (
    <div className="space-y-1">
      <GhsLine currency={currency} value={total ?? null} inverse={inverse} />
      <p className={cn('text-[0.68rem]', muted)}>
        Sum of {remittances.length} remittance{remittances.length === 1 ? '' : 's'}, each at its own rate
      </p>
      {!totalOnly && (
        <ul className={cn('space-y-0.5 border-t border-dashed pt-1 font-mono text-[0.68rem]', muted)}>
          {remittances.map((r) => (
            <li key={r.id}>
              <span className="block font-semibold">{r.reference}</span>
              <span className="block">
                {money(r.amount, currency, { compact: true })} × {showRate(r.rate)}
                {r.estimated ? '*' : ''} = {r.ghs == null ? '—' : money(r.ghs, LOCAL_CURRENCY, { compact: true })}
              </span>
            </li>
          ))}
          {remittances.some((r) => r.estimated) && (
            <li className="font-sans">* not tied to a rate; register rate for the day used</li>
          )}
        </ul>
      )}
    </div>
  )
}
