// "How it works": a guide to the system for every role. It follows a grant
// from the funder's record to project, phases and activities, then the money:
// remittances in, claims (tranche requests), payments out, and retirement with
// receipts per activity. The rules quoted here are the ones the API enforces
// (server/api/modules/*.ts); keep them in step when those change.
import { Link, createFileRoute } from '@tanstack/react-router'
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowRight,
  Banknote,
  BookOpen,
  Building2,
  ChartNoAxesCombined,
  CheckCircle2,
  ClipboardCheck,
  FolderKanban,
  HandCoins,
  Landmark,
  Layers,
  ListChecks,
  ReceiptText,
  ShieldCheck,
} from 'lucide-react'
import { cn } from '@dric/ui'
import type { UserRole } from '@dric/db'
import { CLAIM_STATUS_LABELS, ROLE_LABELS } from '#/lib/labels'
import { can } from '#/lib/permissions'
import type { Module } from '#/lib/permissions'
import { Card, CardBody, CardHeader } from '#/components/ui/card'
import { Badge } from '#/components/ui/badge'
import { PageHeader, StatusBadge } from '#/components/admin/page'
import { useUser } from '#/components/admin/session'

export const Route = createFileRoute('/admin/guide')({
  head: () => ({ meta: [{ title: 'How it works · DRIC Grants' }] }),
  component: GuidePage,
})

type Icon = typeof BookOpen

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
  icon: Icon
  title: string
  who: Array<UserRole>
  where?: { to: string; label: string; module: Module }
  summary: string
  records: Array<string>
  rules?: Array<string>
}

const SETUP: Array<Step> = [
  {
    icon: Building2,
    title: 'Record the funder',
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
    icon: FolderKanban,
    title: 'Create the project',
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
    icon: Layers,
    title: 'Break it into phases',
    who: ['clerk', 'administrator'],
    where: { to: '/admin/projects', label: 'Project › Phases tab', module: 'projects' },
    summary:
      'A phase is a numbered stage of the project with its own budget. Claims are always made against one phase.',
    records: ['Phase number, title and description', 'Budget, and start and end dates', 'Phase report when it closes'],
    rules: ['Whatever a phase did not spend is carried forward as the next phase’s balance brought forward.'],
  },
  {
    icon: ListChecks,
    title: 'Plan the activities',
    who: ['investigator', 'clerk', 'administrator'],
    where: { to: '/admin/projects', label: 'Project › Phase › Activities', module: 'activities' },
    summary:
      'Activities are the work a phase pays for: fieldwork, workshops, data collection. They are what retirement receipts are charged to, so spending can be reported per activity.',
    records: [
      'Title, description and subjects',
      'Budgeted amount and currency',
      'Location, dates and status (planned, ongoing, completed)',
      'Personnel involved and the activity report',
    ],
    rules: ['An activity with receipts retired against it cannot be deleted.'],
  },
]

const MONEY: Array<Step & { stage: string }> = [
  {
    stage: '0',
    icon: ArrowLeftRight,
    title: 'Keep the exchange-rate register',
    who: ['accountant', 'administrator'],
    where: { to: '/admin/rates', label: 'Exchange rates', module: 'rates' },
    summary:
      'A dated list of rates, for example 1 USD = 12.13 GHS on 2 Dec 2026. Rates can be prefilled from Bank of Ghana and saved with their source.',
    records: ['Base and quote currency', 'Rate and the date it takes effect', 'Source (e.g. Bank of Ghana, bank advice)'],
    rules: ['A rate a remittance is tied to cannot be changed or deleted, so past conversions never move.'],
  },
  {
    stage: '1',
    icon: Landmark,
    title: 'Funds come in: the remittance',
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
    stage: '2',
    icon: HandCoins,
    title: 'The PI asks for money: the claim',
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
    stage: '3',
    icon: Banknote,
    title: 'DRIC pays a tranche',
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
    stage: '4',
    icon: ReceiptText,
    title: 'The PI retires the tranche',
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
    stage: '5',
    icon: ChartNoAxesCombined,
    title: 'Report on it',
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

const CLAIM_PATH: Array<{ status: keyof typeof CLAIM_STATUS_LABELS; note: string }> = [
  { status: 'PENDING', note: 'Submitted by the PI; still editable.' },
  { status: 'PROCESSING', note: 'Received and under review at DRIC.' },
  { status: 'FINANCE_ADVICE', note: 'Optional: the accountant reviews and leaves advice.' },
  { status: 'GRANT_ADVICE', note: 'Optional: the grant officer reviews and leaves advice.' },
  { status: 'ADMIN_ADVICE', note: 'Optional: the administration leaves advice.' },
  { status: 'APPROVED', note: 'Director’s decision recorded; it can now be paid.' },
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

// ---------------------------------------------------------------- page

function GuidePage() {
  const user = useUser()
  const role = user.role
  return (
    <>
      <PageHeader
        eyebrow="Guide"
        title="How DRIC Grants works"
        description="From a funder’s record to a project’s phases and activities, and how the money moves: received from the funder, requested by the principal investigator, paid in tranches, and retired with receipts for the activities it paid for."
        meta={
          <Badge tone="brand" dot={false}>
            You are signed in as {ROLE_LABELS[role]}: steps you take are marked “You”.
          </Badge>
        }
      />

      <nav aria-label="On this page" className="no-scrollbar mb-6 flex gap-2 overflow-x-auto">
        {[
          ['#roles', 'Who does what'],
          ['#setup', 'Setting up a grant'],
          ['#money', 'How the money moves'],
          ['#example', 'Worked example'],
          ['#faq', 'Questions'],
        ].map(([href, label]) => (
          <a
            key={href}
            href={href}
            className="shrink-0 rounded-full border bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:border-border-strong hover:text-primary"
          >
            {label}
          </a>
        ))}
      </nav>

      <div className="space-y-10">
        <Overview />

        <Section id="roles" icon={ShieldCheck} title="Who does what" lead="Six roles share the work. Each sees only what its job needs.">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {ROLES.map((r) => (
              <div
                key={r.role}
                className={cn(
                  'rounded-2xl border bg-card p-4',
                  r.role === role && 'border-primary/40 ring-2 ring-primary/15',
                )}
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-slate-900">{ROLE_LABELS[r.role]}</p>
                  {r.role === role && <Badge tone="brand">You</Badge>}
                </div>
                <p className="text-sm leading-relaxed text-muted-foreground">{r.does}</p>
              </div>
            ))}
          </div>
        </Section>

        <Section
          id="setup"
          icon={FolderKanban}
          title="Part 1 · Setting up a grant"
          lead="Funder → project → phases → activities. Each level hangs off the one before it."
        >
          <Hierarchy />
          <ol className="mt-5 space-y-4">
            {SETUP.map((s, i) => (
              <StepCard key={s.title} step={s} number={String(i + 1)} role={role} />
            ))}
          </ol>
        </Section>

        <Section
          id="money"
          icon={Banknote}
          title="Part 2 · How the money moves"
          lead="Money comes in from the funder as remittances, goes out to the PI as tranches against approved claims, and is accounted for with receipts charged to activities."
        >
          <MoneyFlow />
          <ol className="mt-5 space-y-4">
            {MONEY.map((s) => (
              <StepCard key={s.title} step={s} number={s.stage} role={role}>
                {s.stage === '2' && <ClaimPath />}
              </StepCard>
            ))}
          </ol>
        </Section>

        <Section
          id="example"
          icon={ClipboardCheck}
          title="Worked example"
          lead="A USD project, followed from one remittance to the receipts. GHS is at the remittance’s rate, 1 USD = 10 GHS."
        >
          <Example />
        </Section>

        <Section id="faq" icon={BookOpen} title="Questions people ask">
          <div className="grid gap-3 md:grid-cols-2">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group rounded-2xl border bg-card p-4 open:shadow-sm">
                <summary className="cursor-pointer list-none text-sm font-semibold text-slate-800 marker:hidden">
                  <span className="flex items-start justify-between gap-3">
                    {q}
                    <ArrowDown className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                  </span>
                </summary>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{a}</p>
              </details>
            ))}
          </div>
        </Section>
      </div>
    </>
  )
}

// ---------------------------------------------------------------- pieces

function Section({
  id,
  icon: Icon,
  title,
  lead,
  children,
}: {
  id: string
  icon: Icon
  title: string
  lead?: string
  children: React.ReactNode
}) {
  return (
    <section id={id} className="scroll-mt-6">
      <div className="mb-4 flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
          <Icon className="size-4" />
        </span>
        <div>
          <h2 className="text-lg font-extrabold tracking-tight text-slate-900">{title}</h2>
          {lead && <p className="mt-0.5 max-w-3xl text-sm text-muted-foreground">{lead}</p>}
        </div>
      </div>
      {children}
    </section>
  )
}

/** The whole system on one card: setup on the left, money on the right. */
function Overview() {
  return (
    <Card>
      <CardHeader title="The system at a glance" description="What is recorded, and how each record leads to the next" />
      <CardBody className="grid gap-6 lg:grid-cols-2">
        <div>
          <p className="eyebrow mb-3">The grant</p>
          <Chain
            items={[
              { icon: Building2, label: 'Funder', sub: 'who pays' },
              { icon: FolderKanban, label: 'Project', sub: 'the award' },
              { icon: Layers, label: 'Phases', sub: 'budgeted stages' },
              { icon: ListChecks, label: 'Activities', sub: 'the work' },
            ]}
          />
        </div>
        <div>
          <p className="eyebrow mb-3">The money</p>
          <Chain
            tone="money"
            items={[
              { icon: Landmark, label: 'Remittance', sub: 'funds in' },
              { icon: HandCoins, label: 'Claim', sub: 'PI asks' },
              { icon: Banknote, label: 'Payment', sub: 'tranche out' },
              { icon: ReceiptText, label: 'Retirement', sub: 'receipts' },
            ]}
          />
        </div>
        <p className="rounded-xl bg-muted px-4 py-3 text-sm leading-relaxed text-slate-700 lg:col-span-2">
          The two chains meet twice: a <b>claim</b> is made against a <b>phase</b>, and each <b>retirement</b> receipt is
          charged to an <b>activity</b> of that phase. That is how the system reports what was spent, on what, and from
          which remittance.
        </p>
      </CardBody>
    </Card>
  )
}

function Chain({
  items,
  tone = 'grant',
}: {
  items: Array<{ icon: Icon; label: string; sub: string }>
  tone?: 'grant' | 'money'
}) {
  return (
    <ol className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
      {items.map((it, i) => (
        <li key={it.label} className="flex flex-1 flex-col items-center gap-2 sm:flex-row sm:items-stretch">
          <div
            className={cn(
              'flex w-full flex-1 items-center gap-3 rounded-xl border px-3 py-2.5 sm:flex-col sm:gap-1.5 sm:py-3 sm:text-center',
              tone === 'grant' ? 'bg-primary-soft/50' : 'bg-success-soft/60',
            )}
          >
            <it.icon className={cn('size-5 shrink-0', tone === 'grant' ? 'text-primary' : 'text-emerald-700')} />
            <span>
              <span className="block text-sm font-bold text-slate-900">{it.label}</span>
              <span className="block text-xs text-muted-foreground">{it.sub}</span>
            </span>
          </div>
          {i < items.length - 1 && (
            <>
              <ArrowDown className="size-4 shrink-0 text-muted-foreground sm:hidden" />
              <ArrowRight className="hidden size-4 shrink-0 self-center text-muted-foreground sm:block" />
            </>
          )}
        </li>
      ))}
    </ol>
  )
}

/** One funder, many projects; one project, many phases; one phase, many activities. */
function Hierarchy() {
  const Node = ({ icon: I, label, sub, className }: { icon: Icon; label: string; sub: string; className?: string }) => (
    <div className={cn('flex items-center gap-2.5 rounded-xl border bg-card px-3 py-2', className)}>
      <I className="size-4 shrink-0 text-primary" />
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold text-slate-800">{label}</span>
        <span className="block truncate text-xs text-muted-foreground">{sub}</span>
      </span>
    </div>
  )
  return (
    <Card>
      <CardBody className="space-y-2 text-sm">
        <Node icon={Building2} label="Funder" sub="e.g. a foundation; has many projects" className="max-w-sm" />
        <div className="ml-4 space-y-2 border-l-2 border-dashed pl-4">
          <Node icon={FolderKanban} label="Project" sub="award, currency, PI and team" className="max-w-sm" />
          <div className="ml-4 space-y-2 border-l-2 border-dashed pl-4">
            <Node icon={Layers} label="Phase 1" sub="budget; claims are made here" className="max-w-sm" />
            <div className="ml-4 grid max-w-xl gap-2 border-l-2 border-dashed pl-4 sm:grid-cols-2">
              <Node icon={ListChecks} label="Activity: fieldwork" sub="receipts charged here" />
              <Node icon={ListChecks} label="Activity: workshop" sub="receipts charged here" />
            </div>
            <Node icon={Layers} label="Phase 2" sub="balance brought forward from Phase 1" className="max-w-sm" />
          </div>
        </div>
      </CardBody>
    </Card>
  )
}

/** Funder → remittance → (claim) → payment → retirement, with who acts at each hop. */
function MoneyFlow() {
  const hops: Array<{ icon: Icon; label: string; who: string; detail: string }> = [
    { icon: Building2, label: 'Funder', who: 'transfers', detail: 'money for the project' },
    { icon: Landmark, label: 'Remittance', who: 'Accountant records', detail: 'amount and GHS rate' },
    { icon: HandCoins, label: 'Claim', who: 'PI requests', detail: 'for a phase; Director approves' },
    { icon: Banknote, label: 'Payment', who: 'Accountant pays', detail: 'tranche from a remittance' },
    { icon: ReceiptText, label: 'Retirement', who: 'PI submits receipts', detail: 'per activity; accountant reviews' },
  ]
  return (
    <Card>
      <CardBody>
        <ol className="grid gap-2 sm:grid-cols-5">
          {hops.map((h, i) => (
            <li key={h.label} className="relative">
              <div className="h-full rounded-xl border bg-success-soft/40 p-3 sm:text-center">
                <div className="flex items-center gap-2 sm:flex-col sm:gap-1.5">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-white text-emerald-700 shadow-xs">
                    <h.icon className="size-4" />
                  </span>
                  <span className="text-sm font-bold text-slate-900">{h.label}</span>
                </div>
                <p className="mt-1.5 text-xs font-semibold text-slate-700">{h.who}</p>
                <p className="text-xs text-muted-foreground">{h.detail}</p>
              </div>
              {i < hops.length - 1 && (
                <ArrowRight className="absolute top-1/2 -right-2.5 z-10 hidden size-4 -translate-y-1/2 rounded-full bg-white text-muted-foreground sm:block" />
              )}
            </li>
          ))}
        </ol>
        <div className="mt-4 grid gap-2 text-xs sm:grid-cols-3">
          <Balance label="Remittance net balance" formula="received − tranches paid from it" />
          <Balance label="Claim outstanding" formula="amount approved − tranches paid on it" />
          <Balance label="Tranche not yet accounted for" formula="tranche − accepted receipts" />
        </div>
      </CardBody>
    </Card>
  )
}

function Balance({ label, formula }: { label: string; formula: string }) {
  return (
    <div className="rounded-xl bg-muted px-3 py-2.5">
      <p className="font-semibold text-slate-800">{label}</p>
      <p className="font-mono text-[0.7rem] text-muted-foreground">= {formula}</p>
    </div>
  )
}

function ClaimPath() {
  return (
    <div className="mt-4 rounded-xl border bg-muted/50 p-3.5">
      <p className="eyebrow mb-2.5">A claim’s journey</p>
      <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {CLAIM_PATH.map((c, i) => (
          <li key={c.status} className="flex items-start gap-2.5 rounded-lg bg-card px-3 py-2">
            <span className="mt-0.5 font-mono text-[0.7rem] font-semibold text-muted-foreground">{i + 1}</span>
            <span className="min-w-0">
              <StatusBadge status={c.status} label={CLAIM_STATUS_LABELS[c.status]} />
              <span className="mt-1 block text-xs text-muted-foreground">{c.note}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-2.5 text-xs text-muted-foreground">
        The Director (or an administrator) sets each status and can add a remark saying what the office should look at.
        A claim can instead be <StatusBadge status="DECLINED" label={CLAIM_STATUS_LABELS.DECLINED} />, but only before
        any payment is made on it.
      </p>
    </div>
  )
}

function StepCard({
  step,
  number,
  role,
  children,
}: {
  step: Step
  number: string
  role: UserRole
  children?: React.ReactNode
}) {
  const mine = step.who.includes(role)
  const link = step.where && can(role, step.where.module) ? step.where : null
  return (
    <li>
      <Card className={cn(mine && 'border-primary/40 ring-2 ring-primary/10')}>
        <div className="flex flex-col gap-4 p-5 md:flex-row">
          <div className="flex items-start gap-3 md:w-72 md:shrink-0">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-sm font-extrabold text-primary-foreground">
              {number}
            </span>
            <div className="min-w-0">
              <h3 className="flex items-center gap-2 font-bold text-slate-900">
                <step.icon className="size-4 shrink-0 text-primary" />
                {step.title}
              </h3>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {step.who.map((r) => (
                  <Badge key={r} tone={r === role ? 'brand' : 'neutral'} dot={false}>
                    {r === role ? `You (${ROLE_LABELS[r]})` : ROLE_LABELS[r]}
                  </Badge>
                ))}
              </div>
              {link && (
                <Link
                  to={link.to}
                  className="mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  Open {link.label} <ArrowRight className="size-3" />
                </Link>
              )}
              {!link && step.where && (
                <p className="mt-2.5 text-xs text-muted-foreground">In {step.where.label}</p>
              )}
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm leading-relaxed text-slate-700">{step.summary}</p>
            <div className={cn('mt-3 grid gap-4', step.rules && 'lg:grid-cols-2')}>
              <div>
                <p className="eyebrow mb-1.5">What is recorded</p>
                <ul className="space-y-1">
                  {step.records.map((r) => (
                    <li key={r} className="flex gap-2 text-sm text-slate-600">
                      <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-600" />
                      {r}
                    </li>
                  ))}
                </ul>
              </div>
              {step.rules && (
                <div>
                  <p className="eyebrow mb-1.5">Rules the system checks</p>
                  <ul className="space-y-1">
                    {step.rules.map((r) => (
                      <li key={r} className="flex gap-2 text-sm text-slate-600">
                        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
                        {r}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            {children}
          </div>
        </div>
      </Card>
    </li>
  )
}

/** The worked example, as a running ledger. All figures are illustrative. */
function Example() {
  const rows: Array<{ step: string; what: string; usd: string; ghs: string; after: string; tone?: string }> = [
    {
      step: '1',
      what: 'Remittance 1 received from the funder (1 USD = 10 GHS)',
      usd: '+ 100,000.00',
      ghs: '+ 1,000,000.00',
      after: 'Remittance 1 net balance: USD 100,000 (GHS 1,000,000)',
      tone: 'text-emerald-700',
    },
    {
      step: '2',
      what: 'PI claims USD 20,000 for Phase 1; Director approves',
      usd: '—',
      ghs: '—',
      after: 'Claim outstanding: USD 20,000. No money moves yet.',
    },
    {
      step: '3',
      what: 'Tranche 1 of the claim paid from Remittance 1',
      usd: '− 15,000.00',
      ghs: '− 150,000.00',
      after: 'Remittance 1: USD 85,000 left · Claim outstanding: USD 5,000',
      tone: 'text-rose-700',
    },
    {
      step: '4',
      what: 'PI retires USD 9,000 on “Fieldwork” (accepted)',
      usd: '9,000.00',
      ghs: '90,000.00',
      after: 'Expended on Fieldwork: USD 9,000 (GHS 90,000)',
    },
    {
      step: '5',
      what: 'PI retires USD 4,000 on “Workshop” (awaiting review)',
      usd: '4,000.00',
      ghs: '40,000.00',
      after: 'Tranche 1 is Partly retired; USD 2,000 not yet accounted for',
    },
  ]
  return (
    <Card>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-sm">
          <thead>
            <tr className="border-b bg-muted/60 text-left text-xs text-muted-foreground">
              <th className="px-4 py-2.5 font-semibold">#</th>
              <th className="px-4 py-2.5 font-semibold">What happens</th>
              <th className="px-4 py-2.5 text-right font-semibold">USD</th>
              <th className="px-4 py-2.5 text-right font-semibold">GHS</th>
              <th className="px-4 py-2.5 font-semibold">Position afterwards</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.step} className="align-top">
                <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{r.step}</td>
                <td className="px-4 py-3 text-slate-800">{r.what}</td>
                <td className={cn('px-4 py-3 text-right font-mono font-semibold whitespace-nowrap tabular-nums', r.tone)}>
                  {r.usd}
                </td>
                <td className={cn('px-4 py-3 text-right font-mono font-semibold whitespace-nowrap tabular-nums', r.tone)}>
                  {r.ghs}
                </td>
                <td className="px-4 py-3 text-xs text-muted-foreground">{r.after}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid gap-3 border-t p-4 text-sm sm:grid-cols-3">
        <Outcome label="Remittance 1 net balance" value="USD 85,000" sub="GHS 850,000 · free for the next tranche" />
        <Outcome label="Claim still to pay" value="USD 5,000" sub="a second tranche can pay it" />
        <Outcome label="Tranche 1 retirement" value="USD 9,000 accepted" sub="USD 4,000 in review · USD 2,000 outstanding" />
      </div>
    </Card>
  )
}

function Outcome({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl bg-muted px-3.5 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-mono text-base font-bold text-slate-900 tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{sub}</p>
    </div>
  )
}

