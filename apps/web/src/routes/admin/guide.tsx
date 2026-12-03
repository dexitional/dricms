// "How it works": a guide to the system for every role. It follows a grant
// from the funder's record to project, phases and activities, then the money:
// remittances in, claims (tranche requests), payments out, and retirement with
// receipts per activity. The rules quoted here are the ones the API enforces
// (server/api/modules/*.ts); keep them in step when those change.
//
// Motion (entrances, the flowing money line, the hero graphic, the worked
// example's meters) comes from the guide-* classes in styles.css and stands
// still for people who ask for reduced motion.
import { useEffect, useRef, useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import {
  ArrowLeftRight,
  ArrowRight,
  Banknote,
  Building2,
  ChartNoAxesCombined,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  HandCoins,
  Landmark,
  Layers,
  ListChecks,
  Pause,
  Play,
  Plus,
  ReceiptText,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react'
import { cn } from '@dric/ui'
import type { UserRole } from '@dric/db'
import { CLAIM_STATUS_LABELS, ROLE_LABELS } from '#/lib/labels'
import { can } from '#/lib/permissions'
import type { Module } from '#/lib/permissions'
import { useUser } from '#/components/admin/session'

export const Route = createFileRoute('/admin/guide')({
  head: () => ({ meta: [{ title: 'How it works · DRIC Grants' }] }),
  component: GuidePage,
})

type Icon = typeof Building2
type Part = 'setup' | 'money'

// ---------------------------------------------------------------- content

const ROLES: Array<{ role: UserRole; does: string }> = [
  {
    role: 'administrator',
    does: 'Keeps the whole system: user accounts, every record, and any step below. Answers administration advice on claims.',
  },
  {
    role: 'director',
    does: 'Sees everything. Moves claims through their statuses, sends them for advice, and records the approval decision.',
  },
  {
    role: 'accountant',
    does: 'Works on the money: exchange rates, remittances, tranche payments, and reviewing retirement receipts. Gives finance office advice.',
  },
  {
    role: 'grant_officer',
    does: 'Reads the grant portfolio and its money, and gives grant office advice on claims sent to them.',
  },
  {
    role: 'clerk',
    does: 'Records funders, projects, phases, activities, investigators and personnel, and handles form requests. Does not see claims or money.',
  },
  {
    role: 'investigator',
    does: 'Sees only their own projects. Logs activities, raises claims for tranches, and retires each tranche with receipts.',
  },
]

type Step = {
  key: string
  icon: Icon
  title: string
  short: string
  who: Array<UserRole>
  where?: { to: string; label: string; module: Module }
  summary: string
  records: Array<string>
  rules?: Array<string>
}

const SETUP: Array<Step> = [
  {
    key: 'funder',
    icon: Building2,
    title: 'Record the funder',
    short: 'Funder',
    who: ['clerk', 'administrator'],
    where: { to: '/admin/funders', label: 'Funders', module: 'funders' },
    summary: 'Every grant starts with the agency paying for it. A funder is recorded once and reused across all its projects.',
    records: [
      'Name, country and logo',
      'Contact person, email and phone',
      'Grant portal address and sign-in (seen only by the Director, grant officer and administrators)',
    ],
  },
  {
    key: 'project',
    icon: FolderKanban,
    title: 'Create the project',
    short: 'Project',
    who: ['clerk', 'administrator'],
    where: { to: '/admin/projects', label: 'Projects', module: 'projects' },
    summary:
      'The project is the grant itself. Its currency is the currency the funder awarded it in, and every remittance for it must come in that currency.',
    records: [
      'Title, type (research project or consultancy) and status',
      'Funder, total award and currency',
      'Award, start and end dates',
      'Principal investigator (PI) and co-investigators',
      'Signed contract and approved budget documents',
      'Kick-off meeting checklist (from the project’s menu, printable)',
    ],
    rules: [
      'The PI cannot also be listed as a co-investigator.',
      'A project that has received or paid out funds cannot be deleted.',
      'The PI and co-investigators need a portal account (made from their investigator record) to raise claims and retire tranches.',
    ],
  },
  {
    key: 'phase',
    icon: Layers,
    title: 'Break it into phases',
    short: 'Phases',
    who: ['clerk', 'administrator'],
    where: { to: '/admin/projects', label: 'Project › Phases', module: 'projects' },
    summary: 'A phase is a numbered stage of the project with its own budget. Claims are always made against one phase.',
    records: ['Phase number, title and description', 'Budget, and start and end dates', 'Phase report when it closes'],
    rules: ['Whatever a phase did not spend is carried forward as the next phase’s balance brought forward.'],
  },
  {
    key: 'activity',
    icon: ListChecks,
    title: 'Plan the activities',
    short: 'Activities',
    who: ['investigator', 'clerk', 'administrator'],
    where: { to: '/admin/projects', label: 'Project › Phase › Activities', module: 'activities' },
    summary:
      'Activities are the work a phase pays for: fieldwork, workshops, data collection. Retirement receipts are charged to them, so spending can be reported per activity.',
    records: [
      'Title, description and subjects',
      'Budgeted amount and currency',
      'Location, dates and status (planned, ongoing, completed)',
      'Personnel involved and the activity report',
    ],
    rules: ['An activity with receipts retired against it cannot be deleted.'],
  },
]

const MONEY: Array<Step> = [
  {
    key: 'rates',
    icon: ArrowLeftRight,
    title: 'Keep the exchange-rate register',
    short: 'Exchange rates',
    who: ['accountant', 'administrator'],
    where: { to: '/admin/rates', label: 'Exchange rates', module: 'rates' },
    summary:
      'A dated list of rates, for example 1 USD = 12.13 GHS on 2 Dec 2026. Rates can be prefilled from Bank of Ghana and saved with their source.',
    records: ['Base and quote currency', 'Rate and the date it takes effect', 'Source (e.g. Bank of Ghana, bank advice)'],
    rules: ['A rate a remittance is tied to cannot be changed or deleted, so past conversions never move.'],
  },
  {
    key: 'remittance',
    icon: Landmark,
    title: 'Funds come in: the remittance',
    short: 'Remittance',
    who: ['accountant', 'administrator'],
    where: { to: '/admin/remittances', label: 'Remittances', module: 'remittances' },
    summary:
      'Each transfer from the funder is recorded as a remittance on the project. It is the pot that tranches are paid out of, and it keeps its own running net balance.',
    records: [
      'Project and funder, date received and amount',
      'Currency: locked to the project’s currency',
      'GHS rate: picked from the register, or added on the spot with “New rate”',
      'Bank advice or other supporting documents',
    ],
    rules: [
      'Remittances are numbered per project in the order received (Remittance 1, 2, 3…).',
      'Net balance = amount received − every tranche paid from it.',
      'Once a tranche is paid from it, its project and rate are fixed and it cannot be deleted.',
    ],
  },
  {
    key: 'claim',
    icon: HandCoins,
    title: 'The PI asks for money: the claim',
    short: 'Claim',
    who: ['investigator'],
    where: { to: '/admin/claims', label: 'Claims', module: 'claims' },
    summary:
      'A claim (tranche request) asks DRIC to release part of the project’s funds for a phase. It moves through review before any money is paid.',
    records: [
      'Phase of the project, purpose, description and reasons',
      'Breakdown items: description × quantity × days × unit cost (they add up to the amount)',
      'Supporting documents and the PI’s signature',
    ],
    rules: [
      'The PI can change a claim only while it is Pending.',
      'Once any payment is made against it, it can no longer be edited or declined.',
    ],
  },
  {
    key: 'payment',
    icon: Banknote,
    title: 'DRIC pays a tranche',
    short: 'Payment',
    who: ['accountant', 'administrator'],
    where: { to: '/admin/payments', label: 'Payments', module: 'payments' },
    summary:
      'A payment pays all or part of an approved claim to the PI or project coordinator, out of one remittance. A claim can be paid in several tranches.',
    records: [
      'The approved claim (tranche request)',
      'The remittance to pay from: its rate converts the tranche to the project currency and GHS',
      'Amount, currency, date paid and description',
    ],
    rules: [
      'Only approved claims can be paid.',
      'Only remittances of the claim’s project are offered. Any whose net balance is less than the tranche are greyed out.',
      'A tranche cannot be more than what is still outstanding on the claim.',
    ],
  },
  {
    key: 'retirement',
    icon: ReceiptText,
    title: 'The PI retires the tranche',
    short: 'Retirement',
    who: ['investigator', 'accountant'],
    where: { to: '/admin/payments', label: 'Payment › Add receipts', module: 'retirements' },
    summary:
      'Retiring is accounting for the money with receipts. Each line charges part of the tranche to an activity of the phase it was paid for. The accountant then accepts or rejects each line.',
    records: [
      'Activity the money was spent on, description and date spent',
      'Amount, in the tranche’s currency',
      'At least one receipt (scan or photo)',
    ],
    rules: [
      'Lines cannot add up to more than the tranche.',
      'Rejecting a line needs a reason. The PI can then correct it; accepted lines are final.',
      'A tranche is Not retired, Partly retired, or Retired once accepted receipts cover it in full.',
    ],
  },
  {
    key: 'reports',
    icon: ChartNoAxesCombined,
    title: 'Report on it',
    short: 'Reports',
    who: ['accountant', 'director', 'grant_officer'],
    where: { to: '/admin/reports', label: 'Finance reports', module: 'reports' },
    summary:
      'Accepted receipts become the project’s expenditure, per activity, in the project currency and in GHS at the rate of the remittance each tranche came from.',
    records: [
      'Project › Expenditure tab: each remittance and the tranches paid from it, with running net balance (print and Excel)',
      'Expenditure report by phase and activity',
      'Balance statement (debit, credit, balance), exportable to Excel',
      'Remittance history: payments and claims drawn from one remittance',
    ],
  },
]

const CLAIM_PATH: Array<{ status: keyof typeof CLAIM_STATUS_LABELS; note: string; dot: string }> = [
  { status: 'PENDING', note: 'PI submits; still editable', dot: 'bg-amber-500' },
  { status: 'PROCESSING', note: 'Received at DRIC', dot: 'bg-sky-500' },
  { status: 'FINANCE_ADVICE', note: 'The accountant advises', dot: '' },
  { status: 'GRANT_ADVICE', note: 'The grant officer advises', dot: '' },
  { status: 'ADMIN_ADVICE', note: 'The administration advises', dot: '' },
  { status: 'APPROVED', note: 'Director approves; payable', dot: 'bg-emerald-600' },
]

const BALANCES: Array<[string, string]> = [
  ['Remittance net balance', 'received − tranches paid from it'],
  ['Claim outstanding', 'amount approved − tranches paid on it'],
  ['Not yet accounted for', 'tranche − accepted receipts'],
]

const FAQ: Array<[string, string]> = [
  [
    'Why is a remittance greyed out when I record a payment?',
    'Either it belongs to another project, or its net balance is smaller than the tranche. Pay from another remittance, or split the tranche.',
  ],
  [
    'Where does the GHS figure on a card come from?',
    'From the rate of the remittance the money came from. Where a record is not tied to a remittance yet, the project’s latest remittance rate is used and the figure is marked estimated.',
  ],
  [
    'Why can’t I change the currency of a remittance?',
    'It always follows the project’s currency, so all money on the project is counted in one unit.',
  ],
  [
    'Can a claim be paid more than once?',
    'Yes. A claim can be paid in several tranches, from one or more remittances, until its outstanding balance is zero.',
  ],
  [
    'What happens to money that has been paid but not retired?',
    'It still counts as paid out of the remittance, and shows as “not yet accounted for” in reports until receipts are accepted. Use Payments › Follow up to chase it.',
  ],
  [
    'A claim is waiting for my advice. Where do I answer?',
    'Open Claims and filter by “Awaiting my advice”, or follow the banner on the claim. Write your advice in the panel on the claim page.',
  ],
]

const SECTIONS = [
  ['overview', 'At a glance'],
  ['roles', 'Who does what'],
  ['setup', 'Setting up a grant'],
  ['money', 'How the money moves'],
  ['example', 'Worked example'],
  ['faq', 'Questions'],
] as const
const SECTION_IDS = SECTIONS.map(([id]) => id)

// ---------------------------------------------------------------- motion helpers

function useReducedMotion() {
  const [reduce, setReduce] = useState(true)
  useEffect(() => {
    const m = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReduce(m.matches)
    sync()
    m.addEventListener('change', sync)
    return () => m.removeEventListener('change', sync)
  }, [])
  return reduce
}

/** Eases a number to its new value, for counters that roll. */
function useTween(value: number, ms = 700, from?: number) {
  const [shown, setShown] = useState(from ?? value)
  const current = useRef(from ?? value)
  useEffect(() => {
    const start = current.current
    if (start === value || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      current.current = value
      setShown(value)
      return
    }
    let raf = 0
    const t0 = performance.now()
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / ms)
      const next = start + (value - start) * (1 - Math.pow(1 - k, 3))
      current.current = next
      setShown(next)
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, ms])
  return shown
}

/**
 * Hides a block until it scrolls into view, then lets it rise in. Blocks
 * already on screen when the page opens are never hidden, so nothing flashes.
 */
function useReveal(ref: React.RefObject<HTMLElement | null>) {
  const [state, setState] = useState<'idle' | 'hidden' | 'shown'>('idle')
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    if (el.getBoundingClientRect().top < window.innerHeight * 0.9) return
    setState('hidden')
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setState('shown')
          observer.disconnect()
        }
      },
      { rootMargin: '0px 0px -8% 0px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return state
}

/** Which section is being read, for the "On this page" list. */
function useScrollSpy(ids: ReadonlyArray<string>) {
  const [active, setActive] = useState<string>(ids[0] ?? '')
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const top = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (top) setActive(top.target.id)
      },
      { rootMargin: '-15% 0px -70% 0px' },
    )
    for (const id of ids) {
      const el = document.getElementById(id)
      if (el) observer.observe(el)
    }
    return () => observer.disconnect()
  }, [ids])
  return active
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-US')
const delay = (i: number) => ({ '--i': i }) as React.CSSProperties

// ---------------------------------------------------------------- page

function GuidePage() {
  const { role } = useUser()
  const [setupStep, setSetupStep] = useState(0)
  const [moneyStep, setMoneyStep] = useState(0)
  const active = useScrollSpy(SECTION_IDS)
  const reduce = useReducedMotion()

  const jump = (id: string) =>
    document.getElementById(id)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  const open = (part: Part, i: number) => {
    ;(part === 'setup' ? setSetupStep : setMoneyStep)(i)
    jump(part)
  }
  const mine = [
    ...SETUP.map((s, i) => ({ part: 'setup' as const, i, s })),
    ...MONEY.map((s, i) => ({ part: 'money' as const, i, s })),
  ].filter((m) => m.s.who.includes(role))

  return (
    <div className="pb-16">
      <Hero role={role} mine={mine.length} onStart={() => jump('overview')} />

      <nav aria-label="On this page" className="no-scrollbar -mx-1 mt-6 flex gap-2 overflow-x-auto px-1 xl:hidden">
        {SECTIONS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => jump(id)}
            className={cn(
              'shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors',
              id === active ? 'bg-slate-900 text-white' : 'bg-muted text-slate-600 hover:text-slate-900',
            )}
          >
            {label}
          </button>
        ))}
      </nav>

      <div className="mt-12 xl:grid xl:grid-cols-[minmax(0,1fr)_13rem] xl:gap-14">
        <div className="min-w-0 space-y-24">
          <Section
            id="overview"
            n="01"
            kicker="At a glance"
            title="Two chains, joined at two points"
            lead="The grant is set up once; the money then moves through it. A claim is made against a phase, and each receipt is charged to an activity of that phase. Select any step to read how it works."
          >
            <SystemMap onOpen={open} />
          </Section>

          <Section id="roles" n="02" kicker="People" title="Who does what" lead="Six roles share the work. Each sees only what its job needs.">
            <Roles role={role} />
          </Section>

          <Section
            id="setup"
            n="03"
            kicker="Part 1"
            title="Setting up a grant"
            lead="Funder → project → phases → activities. Each level hangs off the one before it."
          >
            <Explorer id="setup" steps={SETUP} active={setupStep} onChange={setSetupStep} role={role} />
          </Section>

          <Section
            id="money"
            n="04"
            kicker="Part 2"
            title="How the money moves"
            lead="Money comes in from the funder as remittances, goes out to the PI as tranches against approved claims, and is accounted for with receipts charged to activities."
          >
            <Explorer
              id="money"
              steps={MONEY}
              active={moneyStep}
              onChange={setMoneyStep}
              role={role}
              extra={(s) => (s.key === 'claim' ? <ClaimJourney /> : null)}
            />
            <div className="mt-6 grid gap-px overflow-hidden rounded-3xl border bg-border sm:grid-cols-3">
              {BALANCES.map(([label, formula]) => (
                <div key={label} className="bg-card p-5">
                  <p className="text-sm font-bold text-slate-900">{label}</p>
                  <p className="mt-1.5 font-mono text-xs text-muted-foreground">
                    <span className="text-primary">=</span> {formula}
                  </p>
                </div>
              ))}
            </div>
          </Section>

          <Section
            id="example"
            n="05"
            kicker="Worked example"
            title="Follow one remittance to its receipts"
            lead="A USD project, step by step. GHS is at the remittance’s rate, 1 USD = 10 GHS. Press play, or pick a step."
          >
            <Simulator />
          </Section>

          <Section id="faq" n="06" kicker="Help" title="Questions people ask">
            <Faq />
          </Section>
        </div>

        <aside className="hidden xl:block">
          <div className="sticky top-6 space-y-8">
            <Toc active={active} onJump={jump} />
            <YourPart role={role} mine={mine} onOpen={open} />
          </div>
        </aside>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- hero

const FLOW_PATH = 'M48 70 C 100 30, 140 34, 190 44 S 300 78, 312 132 S 262 212, 190 214 S 88 220, 60 196'
const FLOW_NODES: Array<{ x: number; y: number; icon: Icon; label: string }> = [
  { x: 48, y: 70, icon: Building2, label: 'Funder' },
  { x: 190, y: 44, icon: Landmark, label: 'Remittance' },
  { x: 312, y: 132, icon: HandCoins, label: 'Claim' },
  { x: 190, y: 214, icon: Banknote, label: 'Tranche' },
  { x: 60, y: 196, icon: ReceiptText, label: 'Receipts' },
]

function Hero({ role, mine, onStart }: { role: UserRole; mine: number; onStart: () => void }) {
  return (
    <header className="relative isolate overflow-hidden rounded-[2rem] border bg-card">
      <div
        aria-hidden
        className="absolute inset-0 -z-10 [background-image:radial-gradient(var(--border)_1px,transparent_1px)] [mask-image:radial-gradient(ellipse_80%_75%_at_75%_35%,black,transparent)] [background-size:22px_22px]"
      />
      <div aria-hidden className="guide-float absolute -top-40 right-[-6rem] -z-10 size-[26rem] rounded-full bg-primary/10 blur-3xl" />
      <div
        aria-hidden
        className="guide-float absolute -bottom-40 left-1/3 -z-10 size-80 rounded-full bg-amber-300/15 blur-3xl"
        style={delay(2)}
      />
      <div className="grid items-center gap-10 px-6 py-10 sm:px-10 sm:py-14 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div>
          <p className="eyebrow guide-fade">How DRIC Grants works</p>
          <h1
            className="guide-fade mt-4 text-4xl leading-[1.05] font-extrabold tracking-tight text-slate-900 sm:text-5xl lg:text-[3.4rem]"
            style={delay(1)}
          >
            From award
            <br />
            <span className="bg-gradient-to-r from-primary to-sky-600 bg-clip-text text-transparent">to receipt.</span>
          </h1>
          <p className="guide-fade mt-5 max-w-xl text-[0.95rem]/7 text-muted-foreground" style={delay(2)}>
            How a grant is set up, and how its money moves: received from the funder, requested by the principal
            investigator, paid in tranches, and accounted for with receipts for the activities it paid for.
          </p>
          <div className="guide-fade mt-8 flex flex-wrap items-center gap-3" style={delay(3)}>
            <button
              type="button"
              onClick={onStart}
              className="group inline-flex items-center gap-2 rounded-full bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-slate-900/10 transition hover:-translate-y-0.5 hover:bg-slate-800"
            >
              Start the tour <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
            </button>
            <span className="inline-flex items-center gap-2 rounded-full border bg-card/80 px-3.5 py-2 text-xs font-medium text-slate-600 backdrop-blur">
              <span className="guide-pulse size-2 rounded-full bg-primary" />
              Viewing as {ROLE_LABELS[role]}
            </span>
          </div>
          <dl className="guide-fade mt-10 grid max-w-md grid-cols-3 gap-6 border-t pt-6" style={delay(4)}>
            <Stat value={4} label="records set up a grant" />
            <Stat value={MONEY.length} label="steps from funds to reports" />
            <Stat value={mine} label={mine === 1 ? 'step is yours' : 'steps are yours'} />
          </dl>
        </div>
        <FlowIllustration />
      </div>
    </header>
  )
}

function Stat({ value, label }: { value: number; label: string }) {
  const shown = useTween(value, 1100, 0)
  return (
    <div className="flex flex-col-reverse">
      <dt className="mt-1 text-xs/4 text-muted-foreground">{label}</dt>
      <dd className="font-mono text-3xl font-bold text-slate-900 tabular-nums">{Math.round(shown)}</dd>
    </div>
  )
}

/** Funds travelling from the funder to the receipts, along one curve. */
function FlowIllustration() {
  const reduce = useReducedMotion()
  return (
    <div aria-hidden className="guide-fade relative mx-auto hidden w-full max-w-md md:block" style={delay(3)}>
      <svg viewBox="0 0 360 260" className="w-full overflow-visible">
        <defs>
          <linearGradient id="guide-flow-line" x1="0" x2="1">
            <stop offset="0" stopColor="var(--primary)" stopOpacity="0.2" />
            <stop offset="1" stopColor="var(--primary)" stopOpacity="0.7" />
          </linearGradient>
        </defs>
        <path d={FLOW_PATH} fill="none" stroke="var(--border)" strokeWidth="12" strokeLinecap="round" opacity="0.55" />
        <path
          d={FLOW_PATH}
          fill="none"
          stroke="url(#guide-flow-line)"
          strokeWidth="2"
          strokeLinecap="round"
          className="guide-dash"
        />
        {!reduce &&
          [0, 2, 4].map((begin) => (
            <circle key={begin} r="4.5" fill="var(--primary)" opacity="0">
              <set attributeName="opacity" to="1" begin={`${begin}s`} />
              <animateMotion dur="6s" begin={`${begin}s`} repeatCount="indefinite" path={FLOW_PATH} />
            </circle>
          ))}
        {FLOW_NODES.map((n, i) => (
          <g key={n.label} className="guide-float" style={delay(i)}>
            <circle cx={n.x} cy={n.y} r="25" fill="var(--card)" stroke="var(--border)" className="drop-shadow-sm" />
            <n.icon x={n.x - 10} y={n.y - 10} width={20} height={20} className="text-primary" strokeWidth={1.75} />
            <text x={n.x} y={n.y + 43} textAnchor="middle" className="fill-slate-600 text-[11px] font-semibold">
              {n.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  )
}

// ---------------------------------------------------------------- layout pieces

function Section({
  id,
  n,
  kicker,
  title,
  lead,
  children,
}: {
  id: string
  n: string
  kicker: string
  title: string
  lead?: string
  children: React.ReactNode
}) {
  const ref = useRef<HTMLElement>(null)
  const reveal = useReveal(ref)
  return (
    <section id={id} ref={ref} data-reveal={reveal} className="guide-reveal scroll-mt-6">
      <div className="mb-8 max-w-2xl">
        <p className="eyebrow flex items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-slate-900 via-primary to-sky-600 text-[0.72rem] font-bold tracking-normal text-white shadow-lg ring-4 shadow-primary/25 ring-primary/10">
            {n}
          </span>
          <span className="h-px w-8 bg-border" />
          {kicker}
        </p>
        <h2 className="mt-4 w-fit bg-gradient-to-r from-slate-900 via-primary to-sky-600 bg-clip-text pb-1 text-2xl font-extrabold tracking-tight text-transparent sm:text-[2rem]">
          {title}
        </h2>
        {lead && <p className="mt-3 text-sm/6 text-muted-foreground">{lead}</p>}
      </div>
      {children}
    </section>
  )
}

function Toc({ active, onJump }: { active: string; onJump: (id: string) => void }) {
  const index = Math.max(0, SECTIONS.findIndex(([id]) => id === active))
  return (
    <nav aria-label="On this page">
      <p className="eyebrow mb-3">On this page</p>
      <ol className="relative border-l">
        <span
          aria-hidden
          className="absolute top-0 -left-px h-8 w-0.5 rounded-full bg-primary transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ transform: `translateY(${index * 2}rem)` }}
        />
        {SECTIONS.map(([id, label]) => (
          <li key={id}>
            <button
              type="button"
              onClick={() => onJump(id)}
              aria-current={id === active ? 'location' : undefined}
              className={cn(
                'flex h-8 w-full items-center pl-4 text-left text-sm transition-colors',
                id === active ? 'font-semibold text-slate-900' : 'text-muted-foreground hover:text-slate-900',
              )}
            >
              {label}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  )
}

function YourPart({
  role,
  mine,
  onOpen,
}: {
  role: UserRole
  mine: Array<{ part: Part; i: number; s: Step }>
  onOpen: (part: Part, i: number) => void
}) {
  if (!mine.length) return null
  return (
    <div className="rounded-2xl border bg-card p-3">
      <p className="eyebrow px-2 pt-1 pb-2">Your part</p>
      <p className="px-2 pb-2 text-xs text-muted-foreground">{ROLE_LABELS[role]}</p>
      <ul className="space-y-0.5">
        {mine.map((m) => (
          <li key={m.s.key}>
            <button
              type="button"
              onClick={() => onOpen(m.part, m.i)}
              className="group flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs text-slate-600 transition-colors hover:bg-muted hover:text-slate-900"
            >
              <m.s.icon className="size-3.5 shrink-0 text-primary" />
              <span className="flex-1 truncate">{m.s.short}</span>
              <ChevronRight className="size-3 -translate-x-1 opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

// ---------------------------------------------------------------- at a glance

type MapNode = { icon: Icon; label: string; sub: string; col: number; go: [Part, number] }
const MAP_GRANT: Array<MapNode> = [
  { icon: Building2, label: 'Funder', sub: 'who pays', col: 1, go: ['setup', 0] },
  { icon: FolderKanban, label: 'Project', sub: 'the award', col: 2, go: ['setup', 1] },
  { icon: Layers, label: 'Phase', sub: 'budgeted stage', col: 3, go: ['setup', 2] },
  { icon: ListChecks, label: 'Activity', sub: 'the work', col: 5, go: ['setup', 3] },
]
const MAP_MONEY: Array<MapNode> = [
  { icon: Landmark, label: 'Remittance', sub: 'funds in', col: 1, go: ['money', 1] },
  { icon: HandCoins, label: 'Claim', sub: 'PI asks', col: 3, go: ['money', 2] },
  { icon: Banknote, label: 'Payment', sub: 'tranche out', col: 4, go: ['money', 3] },
  { icon: ReceiptText, label: 'Retirement', sub: 'receipts', col: 5, go: ['money', 4] },
]
const MAP_LINKS: Record<number, string> = { 1: 'sends', 3: 'made against', 5: 'charged to' }

function SystemMap({ onOpen }: { onOpen: (part: Part, i: number) => void }) {
  return (
    <>
      <div className="hidden rounded-[2rem] border bg-card p-8 md:block lg:p-10">
        <p className="eyebrow mb-6">The grant</p>
        <MapRow nodes={MAP_GRANT} onOpen={onOpen} tone="grant" />
        <div className="grid grid-cols-5">
          {[1, 2, 3, 4, 5].map((c) => (
            <div key={c} className="relative flex h-20 justify-center">
              {MAP_LINKS[c] && (
                <>
                  <svg aria-hidden className="absolute inset-y-1 left-1/2 h-[calc(100%-0.5rem)] w-px overflow-visible">
                    <line x1="0" y1="0" x2="0" y2="100%" stroke="var(--primary)" strokeOpacity="0.5" className="guide-dash" />
                  </svg>
                  <span className="relative self-center rounded-full bg-card px-2.5 py-0.5 text-[0.68rem] font-semibold text-primary ring-1 ring-primary/20">
                    {MAP_LINKS[c]}
                  </span>
                </>
              )}
            </div>
          ))}
        </div>
        <MapRow nodes={MAP_MONEY} onOpen={onOpen} tone="money" />
        <p className="eyebrow mt-6">The money</p>
      </div>

      <div className="space-y-3 md:hidden">
        {(
          [
            ['The grant', MAP_GRANT],
            ['The money', MAP_MONEY],
          ] as const
        ).map(([title, nodes]) => (
          <div key={title} className="rounded-3xl border bg-card p-4">
            <p className="eyebrow mb-2 px-2">{title}</p>
            <ol>
              {nodes.map((n) => (
                <li key={n.label}>
                  <button
                    type="button"
                    onClick={() => onOpen(...n.go)}
                    className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-muted"
                  >
                    <span className="grid size-9 place-items-center rounded-xl border text-primary">
                      <n.icon className="size-4" />
                    </span>
                    <span className="flex-1">
                      <span className="block text-sm font-bold text-slate-900">{n.label}</span>
                      <span className="block text-xs text-muted-foreground">{n.sub}</span>
                    </span>
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </button>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </>
  )
}

function MapRow({
  nodes,
  onOpen,
  tone,
}: {
  nodes: Array<MapNode>
  onOpen: (part: Part, i: number) => void
  tone: 'grant' | 'money'
}) {
  return (
    <div className="relative grid grid-cols-5">
      <div aria-hidden className={cn('absolute top-6 right-[10%] left-[10%] h-px', tone === 'grant' ? 'bg-border' : 'bg-primary/20')}>
        {tone === 'money' && <div className="guide-flow absolute inset-x-0 -inset-y-px" />}
      </div>
      {nodes.map((n) => (
        <button
          key={n.label}
          type="button"
          onClick={() => onOpen(...n.go)}
          style={{ gridColumnStart: n.col }}
          className="group relative flex flex-col items-center gap-2.5 text-center outline-none"
        >
          <span
            className={cn(
              'grid size-12 place-items-center rounded-2xl border bg-card shadow-[0_1px_2px_rgb(15_23_42/0.06)] transition duration-300 group-hover:-translate-y-1 group-hover:border-primary/40 group-hover:shadow-lg group-hover:shadow-primary/10 group-focus-visible:ring-4 group-focus-visible:ring-primary/20',
              tone === 'money' ? 'text-primary' : 'text-slate-700',
            )}
          >
            <n.icon className="size-5" />
          </span>
          <span>
            <span className="block text-sm font-bold text-slate-900 transition-colors group-hover:text-primary">{n.label}</span>
            <span className="block text-xs text-muted-foreground">{n.sub}</span>
          </span>
        </button>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- roles

function Roles({ role }: { role: UserRole }) {
  return (
    <div className="grid gap-px overflow-hidden rounded-[2rem] border bg-border sm:grid-cols-2 xl:grid-cols-3">
      {ROLES.map((r, i) => {
        const you = r.role === role
        return (
          <div key={r.role} className={cn('bg-card p-6 transition-colors hover:bg-slate-50', you && 'bg-primary-soft/40 hover:bg-primary-soft/60')}>
            <div className="flex items-center justify-between">
              <span className="font-mono text-[0.7rem] text-muted-foreground">0{i + 1}</span>
              {you && (
                <span className="inline-flex items-center gap-1.5 text-[0.7rem] font-semibold text-primary">
                  <span className="guide-pulse size-1.5 rounded-full bg-primary" /> You
                </span>
              )}
            </div>
            <p className="mt-5 text-base font-bold text-slate-900">{ROLE_LABELS[r.role]}</p>
            <p className="mt-1.5 text-sm/6 text-muted-foreground">{r.does}</p>
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------- step explorer

const ROW_REM = 3.5

function Explorer({
  id,
  steps,
  active,
  onChange,
  role,
  extra,
}: {
  id: string
  steps: Array<Step>
  active: number
  onChange: (i: number) => void
  role: UserRole
  extra?: (step: Step) => React.ReactNode
}) {
  const step = steps[active]!
  const link = step.where && can(role, step.where.module) ? step.where : null
  const go = (i: number) => onChange(Math.max(0, Math.min(steps.length - 1, i)))
  const onKey = (e: React.KeyboardEvent) => {
    const next = ['ArrowDown', 'ArrowRight'].includes(e.key) ? 1 : ['ArrowUp', 'ArrowLeft'].includes(e.key) ? -1 : 0
    if (!next) return
    e.preventDefault()
    go(active + next)
    requestAnimationFrame(() => document.getElementById(`${id}-tab-${active + next}`)?.focus())
  }
  return (
    <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-10">
      <div
        role="tablist"
        aria-label={id === 'setup' ? 'Setting up a grant' : 'How the money moves'}
        aria-orientation="vertical"
        onKeyDown={onKey}
        className="no-scrollbar relative -mx-1 flex gap-2 overflow-x-auto px-1 py-0.5 lg:mx-0 lg:block lg:self-start lg:overflow-visible lg:p-0"
      >
        <span aria-hidden className="absolute top-7 bottom-7 left-[1.375rem] hidden w-px bg-border lg:block" />
        <span
          aria-hidden
          className="absolute top-7 left-[1.375rem] hidden w-px bg-primary transition-[height] duration-500 ease-out lg:block"
          style={{ height: `${active * ROW_REM}rem` }}
        />
        <span
          aria-hidden
          className="absolute inset-x-0 top-0 hidden h-14 rounded-2xl bg-slate-50 ring-1 ring-border transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] lg:block"
          style={{ transform: `translateY(${active * ROW_REM}rem)` }}
        />
        {steps.map((s, i) => {
          const selected = i === active
          return (
            <button
              key={s.key}
              id={`${id}-tab-${i}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`${id}-panel`}
              tabIndex={selected ? 0 : -1}
              onClick={() => go(i)}
              className={cn(
                'relative z-10 flex shrink-0 items-center gap-3 rounded-full border px-3 py-2 text-left text-sm transition-colors outline-none focus-visible:ring-4 focus-visible:ring-primary/20 lg:h-14 lg:w-full lg:rounded-2xl lg:border-0 lg:px-2.5 lg:py-0',
                selected
                  ? 'border-slate-900 bg-slate-900 text-white lg:bg-transparent lg:text-slate-900'
                  : 'bg-card text-slate-600 hover:text-slate-900 lg:bg-transparent',
              )}
            >
              <span
                className={cn(
                  'grid size-6 shrink-0 place-items-center rounded-full font-mono text-[0.68rem] font-bold transition-colors duration-300 lg:ring-4 lg:ring-white',
                  selected
                    ? 'bg-white text-slate-900 lg:bg-primary lg:text-primary-foreground'
                    : i < active
                      ? 'bg-primary/15 text-primary'
                      : 'bg-muted text-muted-foreground',
                )}
              >
                {i + 1}
              </span>
              <span className="min-w-0 flex-1 truncate font-semibold">{s.short}</span>
              {s.who.includes(role) && (
                <span className="size-1.5 shrink-0 rounded-full bg-primary max-lg:hidden" title="You take part in this step" />
              )}
            </button>
          )
        })}
      </div>

      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${active}`} className="min-w-0">
        <div key={step.key} className="guide-fade relative overflow-hidden rounded-[2rem] border bg-card p-6 sm:p-8">
          <step.icon
            aria-hidden
            strokeWidth={1}
            className="pointer-events-none absolute -top-8 -right-8 size-44 text-primary/[0.06]"
          />
          <div className="relative flex flex-wrap items-center justify-between gap-3">
            <p className="eyebrow">
              Step {active + 1} of {steps.length}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {step.who.map((r) => (
                <span
                  key={r}
                  className={cn(
                    'rounded-full px-2.5 py-1 text-[0.7rem] font-semibold',
                    r === role ? 'bg-primary text-primary-foreground' : 'bg-muted text-slate-600',
                  )}
                >
                  {r === role ? `You · ${ROLE_LABELS[r]}` : ROLE_LABELS[r]}
                </span>
              ))}
            </div>
          </div>
          <h3 className="relative mt-5 flex items-center gap-3 text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
              <step.icon className="size-5" />
            </span>
            {step.title}
          </h3>
          <p className="relative mt-4 max-w-2xl text-[0.95rem]/7 text-slate-600">{step.summary}</p>
          <div className={cn('relative mt-8 grid gap-8', step.rules && 'md:grid-cols-2')}>
            <Points title="What is recorded" items={step.records} />
            {step.rules && <Points title="What the system checks" items={step.rules} checks />}
          </div>
          {extra?.(step)}
          <div className="relative mt-8 flex flex-wrap items-center justify-between gap-3 border-t pt-5">
            {link ? (
              <Link to={link.to} className="group inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                Open {link.label}
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
            ) : (
              <span className="text-xs text-muted-foreground">{step.where ? `Found in ${step.where.label}` : ''}</span>
            )}
            <div className="flex items-center gap-2">
              <RoundButton label="Previous step" disabled={active === 0} onClick={() => go(active - 1)}>
                <ChevronLeft className="size-4" />
              </RoundButton>
              <RoundButton label="Next step" disabled={active === steps.length - 1} onClick={() => go(active + 1)}>
                <ChevronRight className="size-4" />
              </RoundButton>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function Points({ title, items, checks }: { title: string; items: Array<string>; checks?: boolean }) {
  return (
    <div>
      <p className="eyebrow mb-2">{title}</p>
      <ul>
        {items.map((t, i) => (
          <li key={t} className="guide-fade flex gap-3 border-t py-2.5 text-sm/6 text-slate-700" style={delay(i + 2)}>
            {checks ? (
              <ShieldCheck className="mt-1 size-3.5 shrink-0 text-amber-600" />
            ) : (
              <span className="mt-2.5 size-1 shrink-0 rounded-full bg-primary" />
            )}
            {t}
          </li>
        ))}
      </ul>
    </div>
  )
}

function RoundButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-9 place-items-center rounded-full border bg-card text-slate-700 transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-sm disabled:pointer-events-none disabled:opacity-35"
    >
      {children}
    </button>
  )
}

function ClaimJourney() {
  return (
    <div className="relative mt-8 rounded-2xl bg-muted/60 p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="eyebrow">A claim’s journey</p>
        <p className="flex items-center gap-1.5 text-[0.68rem] text-muted-foreground">
          <span className="size-2 rounded-full border-2 border-primary bg-card" /> optional advice stage
        </p>
      </div>
      <ol className="relative">
        <span aria-hidden className="absolute top-2 bottom-2 left-[0.3rem] w-px bg-border" />
        {CLAIM_PATH.map((c, i) => (
          <li
            key={c.status}
            className="guide-fade relative grid grid-cols-[0.625rem_minmax(0,1fr)] items-baseline gap-x-4 py-1.5 sm:grid-cols-[0.625rem_11rem_minmax(0,1fr)]"
            style={delay(i + 3)}
          >
            <span
              className={cn(
                'relative size-2.5 translate-y-px self-center rounded-full ring-4 ring-muted',
                c.dot || 'border-2 border-primary bg-card',
              )}
            />
            <span className="text-xs font-bold text-slate-800">{CLAIM_STATUS_LABELS[c.status]}</span>
            <span className="col-start-2 text-[0.72rem] text-muted-foreground sm:col-start-3">{c.note}</span>
          </li>
        ))}
      </ol>
      <p className="mt-5 border-t pt-4 text-xs/5 text-muted-foreground">
        The Director (or an administrator) sets each status and can add a remark for the office being asked. A claim can
        instead be <b className="text-red-700">declined</b>, but only before any payment is made on it.
      </p>
    </div>
  )
}

// ---------------------------------------------------------------- worked example

const RATE = 10
const RECEIVED = 100_000
type Scene = {
  title: string
  who: string
  text: string
  delta?: { sign: '+' | '−'; usd: number }
  paid: number
  claim: { approved: number; paid: number } | null
  tranche: { amount: number; accepted: number; review: number } | null
}
const CLAIM = { approved: 20_000, paid: 15_000 }
const SCENES: Array<Scene> = [
  {
    title: 'Funds arrive',
    who: 'Accountant',
    text: 'Remittance 1 of USD 100,000 is recorded on the project, tied to the register rate 1 USD = 10 GHS.',
    delta: { sign: '+', usd: RECEIVED },
    paid: 0,
    claim: null,
    tranche: null,
  },
  {
    title: 'The PI asks',
    who: 'PI, then Director',
    text: 'The PI claims USD 20,000 for Phase 1 and the Director approves it. No money has moved yet.',
    paid: 0,
    claim: { approved: 20_000, paid: 0 },
    tranche: null,
  },
  {
    title: 'A tranche is paid',
    who: 'Accountant',
    text: 'USD 15,000 of the claim is paid to the PI from Remittance 1, converted at that remittance’s rate.',
    delta: { sign: '−', usd: 15_000 },
    paid: 15_000,
    claim: CLAIM,
    tranche: { amount: 15_000, accepted: 0, review: 0 },
  },
  {
    title: 'Receipts accepted',
    who: 'PI, then Accountant',
    text: 'The PI retires USD 9,000 on “Fieldwork” with receipts, and the accountant accepts them. That is now expenditure.',
    paid: 15_000,
    claim: CLAIM,
    tranche: { amount: 15_000, accepted: 9_000, review: 0 },
  },
  {
    title: 'More receipts in review',
    who: 'PI',
    text: 'USD 4,000 is retired on “Workshop” and waits for review. USD 2,000 of the tranche is still to be accounted for.',
    paid: 15_000,
    claim: CLAIM,
    tranche: { amount: 15_000, accepted: 9_000, review: 4_000 },
  },
]
const SCENE_MS = 3200

function Simulator() {
  const [i, setI] = useState(0)
  const [playing, setPlaying] = useState(false)
  const last = SCENES.length - 1
  useEffect(() => {
    if (!playing) return
    if (i >= last) {
      setPlaying(false)
      return
    }
    const t = window.setTimeout(() => setI((n) => n + 1), SCENE_MS)
    return () => window.clearTimeout(t)
  }, [playing, i, last])
  const pick = (k: number) => {
    setPlaying(false)
    setI(Math.max(0, Math.min(last, k)))
  }
  const toggle = () => {
    if (playing) return setPlaying(false)
    if (i >= last) setI(0)
    setPlaying(true)
  }
  const s = SCENES[i]!

  return (
    <div className="overflow-hidden rounded-[2rem] border bg-card">
      <div className="grid grid-cols-5 gap-1.5 px-6 pt-6 sm:px-8">
        {SCENES.map((sc, k) => (
          <button
            key={sc.title}
            type="button"
            onClick={() => pick(k)}
            aria-label={`Step ${k + 1}: ${sc.title}`}
            aria-current={k === i ? 'step' : undefined}
            className="group py-1 text-left outline-none"
          >
            <span className="block h-1 overflow-hidden rounded-full bg-muted">
              <span
                key={k === i ? `${i}-${playing}` : k}
                className={cn(
                  'block h-full rounded-full bg-primary transition-[width] duration-300',
                  k === i && playing && 'guide-progress',
                )}
                style={{ width: k <= i ? '100%' : '0%' }}
              />
            </span>
            <span
              className={cn(
                'mt-2 hidden truncate text-[0.7rem] font-semibold transition-colors sm:block',
                k === i ? 'text-slate-900' : 'text-muted-foreground group-hover:text-slate-700',
              )}
            >
              {sc.title}
            </span>
          </button>
        ))}
      </div>

      <div className="grid gap-8 p-6 sm:p-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-12">
        <div className="flex flex-col">
          <div key={i} className="guide-fade">
            <p className="eyebrow">
              Step {i + 1} of {SCENES.length} · {s.who}
            </p>
            <h3 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900">{s.title}</h3>
            <p className="mt-3 text-[0.95rem]/7 text-slate-600">{s.text}</p>
            {s.delta && (
              <div
                className={cn(
                  'guide-fade mt-5 inline-flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-2xl px-4 py-3 font-mono tabular-nums',
                  s.delta.sign === '+' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800',
                )}
                style={delay(2)}
              >
                <span className="text-lg font-bold">
                  {s.delta.sign} USD {fmt(s.delta.usd)}
                </span>
                <span className="text-xs font-semibold opacity-80">
                  {s.delta.sign} GHS {fmt(s.delta.usd * RATE)}
                </span>
              </div>
            )}
          </div>
          <div className="mt-auto flex items-center gap-2 pt-8">
            <RoundButton label="Previous step" disabled={i === 0} onClick={() => pick(i - 1)}>
              <ChevronLeft className="size-4" />
            </RoundButton>
            <button
              type="button"
              onClick={toggle}
              className="inline-flex items-center gap-2 rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:-translate-y-0.5 hover:bg-slate-800"
            >
              {playing ? <Pause className="size-4" /> : i >= last ? <RotateCcw className="size-4" /> : <Play className="size-4" />}
              {playing ? 'Pause' : i >= last ? 'Replay' : 'Play'}
            </button>
            <RoundButton label="Next step" disabled={i === last} onClick={() => pick(i + 1)}>
              <ChevronRight className="size-4" />
            </RoundButton>
          </div>
        </div>

        <div className="space-y-3">
          <Meter
            label="Remittance 1 · net balance"
            value={RECEIVED - s.paid}
            fill={(RECEIVED - s.paid) / RECEIVED}
            caption={s.paid ? `USD ${fmt(s.paid)} paid out in tranches` : 'Nothing paid out yet'}
          />
          <Meter
            label="Claim · still to pay"
            value={s.claim ? s.claim.approved - s.claim.paid : null}
            fill={s.claim ? s.claim.paid / s.claim.approved : 0}
            caption={
              s.claim ? `USD ${fmt(s.claim.paid)} of ${fmt(s.claim.approved)} paid` : 'No claim yet'
            }
          />
          <TrancheMeter t={s.tranche} />
        </div>
      </div>
    </div>
  )
}

function Amount({ value }: { value: number | null }) {
  const shown = useTween(value ?? 0)
  if (value == null) return <span className="font-mono text-lg font-bold text-slate-400">—</span>
  return (
    <span className="text-right font-mono tabular-nums">
      <span className="block text-lg font-bold text-slate-900">USD {fmt(shown)}</span>
      <span className="block text-[0.7rem] font-semibold text-slate-500">GHS {fmt(shown * RATE)}</span>
    </span>
  )
}

const BAR = 'h-full rounded-full transition-[width] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]'

function Meter({ label, value, fill, caption }: { label: string; value: number | null; fill: number; caption: string }) {
  return (
    <div className={cn('rounded-2xl border p-4 transition-opacity duration-500', value == null && 'opacity-50')}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-semibold text-muted-foreground">{label}</p>
        <Amount value={value} />
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
        <div className={cn(BAR, 'bg-primary')} style={{ width: `${fill * 100}%` }} />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{caption}</p>
    </div>
  )
}

function TrancheMeter({ t }: { t: Scene['tranche'] }) {
  const outstanding = t ? t.amount - t.accepted - t.review : null
  const share = (n: number) => (t ? `${(n / t.amount) * 100}%` : '0%')
  const legend: Array<[string, string, number]> = t
    ? [
        ['bg-emerald-600', 'Accepted', t.accepted],
        ['bg-amber-400', 'In review', t.review],
        ['bg-muted ring-1 ring-border', 'Not yet', outstanding ?? 0],
      ]
    : []
  return (
    <div className={cn('rounded-2xl border p-4 transition-opacity duration-500', !t && 'opacity-50')}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-semibold text-muted-foreground">Tranche 1 · still to account for</p>
        <Amount value={outstanding} />
      </div>
      <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-muted">
        <div className={cn(BAR, 'rounded-r-none bg-emerald-600')} style={{ width: share(t?.accepted ?? 0) }} />
        <div
          className={cn(BAR, 'rounded-none bg-amber-400', t?.accepted && t.review ? 'ml-0.5' : '')}
          style={{ width: share(t?.review ?? 0) }}
        />
      </div>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {t ? (
          legend.map(([swatch, name, n]) => (
            <span key={name} className="inline-flex items-center gap-1.5">
              <span className={cn('size-2 rounded-full', swatch)} />
              {name} <b className="font-mono font-semibold text-slate-700">{fmt(n)}</b>
            </span>
          ))
        ) : (
          <span>No tranche paid yet</span>
        )}
      </p>
    </div>
  )
}

// ---------------------------------------------------------------- questions

function Faq() {
  return (
    <div className="max-w-3xl divide-y border-y">
      {FAQ.map(([q, a]) => (
        <details key={q} className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-[0.95rem] font-semibold text-slate-900 transition-colors hover:text-primary [&::-webkit-details-marker]:hidden">
            {q}
            <span className="grid size-8 shrink-0 place-items-center rounded-full border transition duration-300 group-open:rotate-45 group-open:border-slate-900 group-open:bg-slate-900 group-open:text-white">
              <Plus className="size-4" />
            </span>
          </summary>
          <p className="guide-fade pr-14 pb-5 text-sm/7 text-muted-foreground">{a}</p>
        </details>
      ))}
    </div>
  )
}
