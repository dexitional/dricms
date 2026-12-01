// Charts for a project's Expenditure tab. Each remittance keeps its section
// colour (lib/remittance-colors.ts, validated as a categorical palette) and
// its number, so a remittance looks the same in the charts and the table.
// The running balance is one series, so it is navy (--chart-single).
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { date, money, percent } from '#/lib/format'
import { LOCAL_CURRENCY, showRate } from '#/lib/funds'
import { sectionColor } from '#/lib/remittance-colors'
import { Card, CardBody, CardHeader } from '#/components/ui/card'
import { useRemittanceExpenditure } from './remittance-expenditure'
import { Donut, TooltipCard } from './charts'

type Pair = { pc: number; ghs: number | null }
type Row = Record<string, any>

const dayValue = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1).getTime()
}

/** The charts for a project, loading its expenditure by remittance (project Overview tab). */
export function ProjectFundsCharts({ projectId }: { projectId: string }) {
  const { data } = useRemittanceExpenditure(projectId)
  if (!data) return <div className="h-72 animate-pulse rounded-2xl bg-muted" />
  return <ExpenditureCharts data={data} />
}

export function ExpenditureCharts({ data }: { data: Row }) {
  const groups = data.groups as Array<Row>
  if (!groups.length) return null
  const cur: string = data.currency
  const dual: boolean = data.dual
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Net balance over time"
            description={`What is left of the funds received after each payment request, in ${cur}. Dots mark remittances received.`}
          />
          <CardBody>
            <RunningBalance data={data} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Received by remittance" description={`Share of the funds received, in ${cur}`} />
          <CardBody>
            <Donut
              items={groups.map((g, i) => ({ label: `Remittance ${i + 1}`, value: g.remittance.credit.pc }))}
              colors={groups.map((_, i) => sectionColor(i).accent)}
              centerLabel="Received"
              centerValue={money((data.totals.received as Pair).pc, cur, { compact: true })}
              format={(v) => money(v, cur, { compact: true })}
            />
          </CardBody>
        </Card>
      </div>
      <Card>
        <CardHeader
          title="Drawdown by remittance"
          description={`How much of each remittance has been issued in payment requests, and the net balance left${dual ? ' (with its GHS value at that remittance’s rate)' : ''}`}
        />
        <CardBody>
          <Drawdown groups={groups} cur={cur} dual={dual} />
        </CardBody>
      </Card>
    </div>
  )
}

/** Step area of the project's net balance: up at each remittance, down at each payment. */
function RunningBalance({ data }: { data: Row }) {
  const cur: string = data.currency
  const dual: boolean = data.dual
  const groups = data.groups as Array<Row>
  type Event = {
    t: number
    date: string
    kind: 'in' | 'out'
    label: string
    detail: string
    change: Pair
    no: number | null
    order: number
  }
  const events: Array<Event> = []
  groups.forEach((g, i) => {
    const r = g.remittance
    events.push({
      t: dayValue(r.receivedAt),
      date: r.receivedAt,
      kind: 'in',
      label: `Remittance ${i + 1} received`,
      detail: `${r.reference}${dual && r.ghsRate ? ` · 1 ${cur} = ${showRate(r.ghsRate)} GHS` : ''}`,
      change: r.credit,
      no: i + 1,
      order: 0,
    })
    for (const l of g.lines as Array<Row>) {
      if (!l.charged) continue
      events.push({
        t: dayValue(l.paidAt),
        date: l.paidAt,
        kind: 'out',
        label: `Payment ${l.reference} (remittance ${i + 1})`,
        detail: `${l.claimReference} · ${l.payee ?? ''}`,
        change: l.debit,
        no: i + 1,
        order: 1,
      })
    }
  })
  for (const l of data.unallocated as Array<Row>) {
    if (!l.charged) continue
    events.push({
      t: dayValue(l.paidAt),
      date: l.paidAt,
      kind: 'out',
      label: `Payment ${l.reference} (no remittance)`,
      detail: `${l.claimReference} · ${l.payee ?? ''}`,
      change: l.debit,
      no: null,
      order: 1,
    })
  }
  events.sort((a, b) => a.t - b.t || a.order - b.order)
  let pc = 0
  let ghs: number | null = 0
  const points = events.map((e) => {
    const sign = e.kind === 'in' ? 1 : -1
    pc += sign * e.change.pc
    ghs = ghs == null || e.change.ghs == null ? null : ghs + sign * e.change.ghs
    return { ...e, balance: Math.round(pc * 100) / 100, balanceGhs: ghs }
  })
  // A flat start just before the first event, so the first step shows.
  // …and the final balance carried on to today (or a few days on), so the last step shows.
  const first = points[0]
  const last = points[points.length - 1]
  const end = last ? Math.max(last.t + 3 * 86_400_000, new Date().setHours(0, 0, 0, 0)) : 0
  const series = first
    ? [
        { ...first, t: first.t - 86_400_000, balance: 0, balanceGhs: 0, kind: 'start' as const },
        ...points,
        { ...last!, t: end, kind: 'start' as const },
      ]
    : []

  return (
    <div className="h-64 w-full" role="img" aria-label={`Net balance over time in ${cur}`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={series} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="netBalanceFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-single)" stopOpacity={0.22} />
              <stop offset="100%" stopColor="var(--chart-single)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={['dataMin', 'dataMax']}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: '#64748b' }}
            tickFormatter={(t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
            minTickGap={28}
            dy={6}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={60}
            tick={{ fontSize: 11, fill: '#94a3b8' }}
            tickFormatter={(v: number) => money(v, cur, { compact: true }).replace(`${cur} `, '')}
          />
          <Tooltip
            cursor={{ stroke: '#94a3b8', strokeDasharray: '3 3' }}
            content={(props: { active?: boolean; payload?: ReadonlyArray<{ payload?: any }> }) => {
              const p = props.payload?.[0]?.payload as (typeof points)[number] | undefined
              if (!props.active || !p || (p as { kind: string }).kind === 'start') return null
              const sign = p.kind === 'in' ? '+' : '−'
              return (
                <TooltipCard
                  title={`${p.label} · ${date(p.date)}`}
                  rows={[
                    {
                      label: p.kind === 'in' ? 'Received' : 'Issued',
                      value: `${sign}${money(p.change.pc, cur)}`,
                      color: p.no ? sectionColor(p.no - 1).accent : '#64748b',
                    },
                    { label: 'Net balance', value: money(p.balance, cur), color: 'var(--chart-single)' },
                    ...(dual && p.balanceGhs != null
                      ? [{ label: 'Net balance (GHS)', value: money(p.balanceGhs, LOCAL_CURRENCY) }]
                      : []),
                    { label: 'Details', value: p.detail },
                  ]}
                />
              )
            }}
          />
          <Area
            type="stepAfter"
            dataKey="balance"
            stroke="var(--chart-single)"
            strokeWidth={2}
            fill="url(#netBalanceFill)"
            isAnimationActive
            activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2, fill: 'var(--chart-single)' }}
            dot={(props: { cx?: number; cy?: number; index?: number; payload?: any }) => {
              const p = props.payload
              if (!p || p.kind !== 'in' || props.cx == null || props.cy == null) {
                return <g key={`d-${props.index}`} />
              }
              return (
                <circle
                  key={`d-${props.index}`}
                  cx={props.cx}
                  cy={props.cy}
                  r={5}
                  fill={sectionColor(p.no - 1).accent}
                  stroke="#fff"
                  strokeWidth={2}
                />
              )
            }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

/** One bar per remittance: issued (solid) and net balance left (tint), with direct labels. */
function Drawdown({ groups, cur, dual }: { groups: Array<Row>; cur: string; dual: boolean }) {
  const max = Math.max(1, ...groups.map((g) => g.remittance.credit.pc))
  return (
    <ul className="space-y-5">
      {groups.map((g, i) => {
        const c = sectionColor(i)
        const received = g.remittance.credit.pc as number
        const issued = (g.issued as Pair).pc
        const net = g.net as Pair
        const used = percent(issued, received)
        const width = (received / max) * 100
        return (
          <li
            key={g.remittance.id}
            title={`Remittance ${i + 1} (${g.remittance.reference}): ${money(issued, cur)} issued of ${money(received, cur)} · net balance ${money(net.pc, cur)}`}
          >
            <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
              <span className="flex items-center gap-2 font-medium text-slate-800">
                <span
                  className="inline-flex size-6 items-center justify-center rounded-full font-mono text-[0.7rem] font-bold text-white"
                  style={{ background: c.accent }}
                >
                  {i + 1}
                </span>
                Remittance {i + 1}
                <span className="font-mono text-xs text-muted-foreground">{g.remittance.reference}</span>
              </span>
              <span className="font-mono text-xs text-slate-700 tabular-nums">
                <b className="text-slate-900">{money(issued, cur)}</b> issued of {money(received, cur)} · {used}%
              </span>
            </div>
            {/* Bars share one scale, so a smaller remittance draws a shorter bar. */}
            <div className="h-3 rounded-full bg-slate-100">
              <div className="flex h-full gap-0.5" style={{ width: `${Math.max(2, width)}%` }}>
                {issued > 0 && (
                  <div
                    className="h-full rounded-full transition-[width] duration-700"
                    style={{ width: `${Math.max(1.5, (issued / received) * 100)}%`, background: c.accent }}
                  />
                )}
                <div className="h-full flex-1 rounded-full" style={{ background: c.header, boxShadow: `inset 0 0 0 1px ${c.accent}33` }} />
              </div>
            </div>
            <p className="mt-1.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
              <span>
                Net balance <b className="font-mono text-slate-900">{money(net.pc, cur)}</b>
              </span>
              {dual && net.ghs != null && (
                <span>
                  ≈ <b className="font-mono text-slate-900">{money(net.ghs, LOCAL_CURRENCY)}</b> at 1 {cur} ={' '}
                  {showRate(g.remittance.ghsRate)}
                </span>
              )}
            </p>
          </li>
        )
      })}
      <li className="flex flex-wrap gap-4 border-t pt-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-5 rounded-full bg-slate-500" /> Issued in payment requests (solid)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-5 rounded-full bg-slate-200" /> Net balance left (light)
        </span>
      </li>
    </ul>
  )
}
