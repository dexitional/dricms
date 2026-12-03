// Setup import (administrators only): set the system up from an Excel
// workbook of funders, projects, phases, activities, remittances and the
// expenditure to date. The workbook is read in the browser
// (lib/setup-xlsx.ts), checked by the API without saving (dry run), and
// saved in one go once it has no problems (server/api/modules/setup.ts).
import { useRef, useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileUp,
  Loader2,
  Lock,
  RotateCcw,
  Sheet as SheetIcon,
  Upload,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@dric/ui'
import { api, errorMessage } from '#/lib/api-client'
import { fileSize, money } from '#/lib/format'
import { LOCAL_CURRENCY } from '#/lib/funds'
import { SETUP_SHEETS } from '#/lib/setup-sheets'
import type { SetupIssue, SetupPayload, SetupResult } from '#/lib/setup-sheets'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Card, CardBody, CardHeader } from '#/components/ui/card'
import { EmptyState, PageHeader } from '#/components/admin/page'
import { useConfirm } from '#/components/admin/confirm'
import { useCan } from '#/components/admin/session'

export const Route = createFileRoute('/admin/setup')({ component: SetupPage })

const STEPS = [
  { title: 'Download the sample', text: 'A workbook with one sheet per record type, sample rows and a guide to every column.' },
  { title: 'Fill in your records', text: 'Replace the sample rows. Rows refer to each other by funder name, project Ref and phase number.' },
  { title: 'Upload and check', text: 'Every row is checked against the workbook and the system. Nothing is saved yet.' },
  { title: 'Import', text: 'Once there are no problems, everything is saved together, or nothing is.' },
]

type Checked = {
  file: File
  sheets: SetupPayload['sheets']
  readIssues: Array<SetupIssue>
  rowCounts: Partial<Record<string, number>>
  result: SetupResult | null
}

function SetupPage() {
  const allowed = useCan('setup', 'manage')
  const qc = useQueryClient()
  const { confirm, dialog } = useConfirm()
  const [busy, setBusy] = useState<'sample' | 'template' | 'read' | null>(null)
  const [checked, setChecked] = useState<Checked | null>(null)
  const [done, setDone] = useState<SetupResult | null>(null)

  if (!allowed) {
    return (
      <Card>
        <EmptyState icon={Lock} title="Administrators only" description="Setting the system up from Excel is limited to administrators." />
      </Card>
    )
  }

  async function download(withSamples: boolean) {
    setBusy(withSamples ? 'sample' : 'template')
    try {
      const { downloadSetupWorkbook } = await import('#/lib/setup-xlsx')
      await downloadSetupWorkbook({ withSamples })
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function check(file: File) {
    if (!/\.xlsx$/i.test(file.name)) {
      toast.error('Upload an Excel workbook (.xlsx).')
      return
    }
    setBusy('read')
    setDone(null)
    try {
      const { readSetupWorkbook } = await import('#/lib/setup-xlsx')
      const parsed = await readSetupWorkbook(file)
      const blocking = parsed.issues.length > 0
      const result = blocking
        ? null
        : await api.post<SetupResult>('/setup/import', { dryRun: true, fileName: file.name, sheets: parsed.payload })
      setChecked({ file, sheets: parsed.payload, readIssues: parsed.issues, rowCounts: parsed.rowCounts, result })
    } catch (err) {
      toast.error(`Could not read ${file.name}: ${errorMessage(err)}`)
      setChecked(null)
    } finally {
      setBusy(null)
    }
  }

  function runImport() {
    if (!checked?.result) return
    const n = checked.result.counts
    confirm({
      title: 'Import this workbook?',
      description: `This saves ${n.projects} project${n.projects === 1 ? '' : 's'}, ${n.phases} phases, ${n.activities} activities, ${n.remittances} remittances and ${n.expenditure.lines} expenditure lines. Imported money records can only be undone one by one.`,
      confirmLabel: 'Import',
      onConfirm: async () => {
        try {
          const res = await api.post<SetupResult>('/setup/import', {
            dryRun: false,
            fileName: checked.file.name,
            sheets: checked.sheets,
          })
          if (!res.imported) {
            setChecked({ ...checked, result: res })
            toast.error('Something changed since the check. Fix the problems listed and try again.')
            return
          }
          await qc.invalidateQueries()
          setDone(res)
          setChecked(null)
          toast.success('Workbook imported')
        } catch (err) {
          toast.error(errorMessage(err))
        }
      },
    })
  }

  return (
    <>
      <PageHeader
        eyebrow="System"
        title="Setup import"
        description="Set the system up from Excel: funders, projects with their phases and activities, the money received from funders, and what has been spent so far. Each project's balance sheet starts from these figures."
        actions={
          <>
            <Button variant="outline" onClick={() => void download(false)} disabled={busy !== null}>
              {busy === 'template' ? <Loader2 className="animate-spin" /> : <FileSpreadsheet />} Blank template
            </Button>
            <Button onClick={() => void download(true)} disabled={busy !== null}>
              {busy === 'sample' ? <Loader2 className="animate-spin" /> : <Download />} Download sample
            </Button>
          </>
        }
      />

      <ol className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-3 rounded-2xl border border-border bg-card p-4">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-slate-900 via-primary to-sky-600 text-xs font-bold text-white shadow-md ring-4 shadow-primary/20 ring-primary/10">
              {i + 1}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900">{s.title}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{s.text}</p>
            </div>
          </li>
        ))}
      </ol>

      {done ? (
        <Imported result={done} onAgain={() => setDone(null)} />
      ) : (
        <Card className="mb-6 overflow-hidden">
          <CardHeader
            title="Upload a workbook"
            description="The file is read in your browser and checked before anything is saved."
            action={
              checked && (
                <Button variant="ghost" size="sm" onClick={() => setChecked(null)}>
                  <RotateCcw /> Start over
                </Button>
              )
            }
          />
          <CardBody className="space-y-5">
            <DropZone busy={busy === 'read'} file={checked?.file ?? null} onFile={(f) => void check(f)} />
            {checked && <Results checked={checked} onImport={runImport} onRecheck={() => void check(checked.file)} />}
          </CardBody>
        </Card>
      )}

      <SheetsGuide />
      {dialog}
    </>
  )
}

function DropZone({ busy, file, onFile }: { busy: boolean; file: File | null; onFile: (f: File) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        const f = e.dataTransfer.files[0]
        if (f) onFile(f)
      }}
      className={cn(
        'relative flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors',
        over ? 'border-primary bg-primary-soft' : 'border-border-strong bg-slate-50/60 hover:bg-slate-50',
      )}
    >
      <div className="grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
        {busy ? <Loader2 className="size-5 animate-spin" /> : <FileUp className="size-5" />}
      </div>
      {busy ? (
        <p className="text-sm font-semibold text-slate-800">Reading and checking {file?.name ?? 'the workbook'}…</p>
      ) : file ? (
        <p className="text-sm text-slate-700">
          <span className="font-semibold text-slate-900">{file.name}</span> · {fileSize(file.size)}
        </p>
      ) : (
        <div>
          <p className="text-sm font-semibold text-slate-900">Drop the workbook here</p>
          <p className="mt-0.5 text-xs text-muted-foreground">Excel .xlsx, laid out like the sample</p>
        </div>
      )}
      <Button variant="outline" size="sm" onClick={() => input.current?.click()} disabled={busy}>
        <Upload /> {file ? 'Choose another file' : 'Choose file'}
      </Button>
      <input
        ref={input}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) onFile(f)
        }}
      />
    </div>
  )
}

function Results({ checked, onImport, onRecheck }: { checked: Checked; onImport: () => void; onRecheck: () => void }) {
  const { result, readIssues } = checked
  const errors = [...readIssues, ...(result?.errors ?? [])]
  const warnings = result?.warnings ?? []
  const ready = !!result && errors.length === 0
  return (
    <div className="space-y-5">
      <div
        className={cn(
          'flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3',
          ready ? 'border-emerald-200 bg-success-soft' : 'border-red-200 bg-secondary-soft',
        )}
      >
        {ready ? (
          <CheckCircle2 className="size-5 shrink-0 text-emerald-600" />
        ) : (
          <XCircle className="size-5 shrink-0 text-secondary-foreground" />
        )}
        <div className="min-w-0 flex-1">
          <p className={cn('text-sm font-bold', ready ? 'text-emerald-800' : 'text-secondary-foreground')}>
            {ready
              ? 'Ready to import'
              : `${errors.length} problem${errors.length === 1 ? '' : 's'} to fix before importing`}
          </p>
          <p className="text-xs text-slate-600">
            {ready
              ? warnings.length
                ? `Look over the ${warnings.length} note${warnings.length === 1 ? '' : 's'} below, then import.`
                : 'Every row checks out.'
              : 'Correct them in the workbook, save it and upload it again.'}
          </p>
        </div>
        {!ready && (
          <Button variant="outline" size="sm" onClick={onRecheck}>
            <RotateCcw /> Check again
          </Button>
        )}
        {ready && (
          <Button onClick={onImport}>
            Import <ArrowRight />
          </Button>
        )}
      </div>

      {result && <Counts result={result} />}
      {errors.length > 0 && <IssueList tone="error" title="Problems" issues={errors} />}
      {warnings.length > 0 && <IssueList tone="warning" title="Notes" issues={warnings} />}
      {result && result.projects.length > 0 && <Balances result={result} />}
    </div>
  )
}

function Counts({ result }: { result: SetupResult }) {
  const n = result.counts
  const tiles = [
    { label: 'Funders', value: n.funders.created, sub: n.funders.reused ? `${n.funders.reused} already in the system` : 'new' },
    { label: 'Projects', value: n.projects, sub: 'new' },
    { label: 'Phases', value: n.phases, sub: 'new' },
    { label: 'Activities', value: n.activities, sub: 'new' },
    { label: 'Remittances', value: n.remittances, sub: n.rates ? `${n.rates} new GHS rate${n.rates === 1 ? '' : 's'}` : 'received' },
    {
      label: 'Expenditure',
      value: n.expenditure.lines,
      sub: n.expenditure.lines ? `${n.expenditure.claims} claims · ${n.expenditure.tranches} tranches` : 'lines',
    },
  ]
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-3 xl:grid-cols-6">
      {tiles.map((t) => (
        <div key={t.label} className="bg-card px-4 py-3">
          <p className="eyebrow">{t.label}</p>
          <p className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 tabular-nums">{t.value}</p>
          <p className="truncate text-[0.7rem] text-muted-foreground">{t.sub}</p>
        </div>
      ))}
    </div>
  )
}

function IssueList({ tone, title, issues }: { tone: 'error' | 'warning'; title: string; issues: Array<SetupIssue> }) {
  const Icon = tone === 'error' ? XCircle : AlertTriangle
  return (
    <div className="overflow-hidden rounded-2xl border border-border">
      <div
        className={cn(
          'flex items-center gap-2 border-b border-border px-4 py-2.5 text-sm font-bold',
          tone === 'error' ? 'bg-secondary-soft text-secondary-foreground' : 'bg-warning-soft text-amber-800',
        )}
      >
        <Icon className="size-4" /> {title} <span className="font-mono text-xs font-semibold opacity-70">{issues.length}</span>
      </div>
      <ul className="max-h-80 divide-y divide-border overflow-y-auto">
        {issues.map((issue, i) => (
          <li key={i} className="flex items-baseline gap-3 px-4 py-2 text-sm">
            <span className="w-32 shrink-0 font-mono text-[0.72rem] font-semibold text-slate-500 max-sm:w-24">
              {issue.sheet}
              {issue.row != null && <span className="text-slate-400"> · row {issue.row}</span>}
            </span>
            <span className="min-w-0 text-slate-700">{issue.message}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Balances({ result, done = false }: { result: SetupResult; done?: boolean }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border">
      <div className="border-b border-border px-4 py-3">
        <p className="text-sm font-bold text-slate-900">Project balances</p>
        <p className="text-xs text-muted-foreground">
          In each project’s currency. Balance = received − paid out, {done ? 'after the import' : 'once imported'}.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-border bg-slate-50/70 text-left text-[0.7rem] font-semibold tracking-wide text-muted-foreground uppercase">
              <th className="px-4 py-2">Project</th>
              <th className="px-3 py-2 text-right">Phases</th>
              <th className="px-3 py-2 text-right">Activities</th>
              <th className="px-3 py-2 text-right">Received</th>
              <th className="px-3 py-2 text-right">Expended</th>
              <th className="px-4 py-2 text-right">Balance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {result.projects.map((p) => (
              <tr key={`${p.isNew}-${p.ref}`}>
                <td className="px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-primary-soft px-1.5 py-0.5 font-mono text-[0.7rem] font-bold text-primary">
                      {p.code ?? p.ref}
                    </span>
                    {!p.isNew && <Badge tone="neutral">Existing</Badge>}
                  </div>
                  {done && p.id ? (
                    <Link
                      to="/admin/projects/$projectId"
                      params={{ projectId: String(p.id) }}
                      className="mt-1 block font-medium text-slate-900 hover:text-primary hover:underline"
                    >
                      {p.title}
                    </Link>
                  ) : (
                    <p className="mt-1 font-medium text-slate-900">{p.title}</p>
                  )}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">{p.phases}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{p.activities}</td>
                <td className="px-3 py-2.5 text-right">
                  <span className="font-mono text-[0.8rem] tabular-nums">{money(p.received, p.currency)}</span>
                  {p.currency !== LOCAL_CURRENCY && p.receivedGhs != null && p.received > 0 && (
                    <span className="block font-mono text-[0.7rem] text-muted-foreground">
                      ≈ {money(p.receivedGhs, LOCAL_CURRENCY)}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2.5 text-right font-mono text-[0.8rem] tabular-nums">{money(p.expended, p.currency)}</td>
                <td className="px-4 py-2.5 text-right">
                  <span
                    className={cn(
                      'font-mono text-[0.8rem] font-bold tabular-nums',
                      p.closingBalance < 0 ? 'text-secondary-foreground' : 'text-slate-900',
                    )}
                  >
                    {money(p.closingBalance, p.currency)}
                  </span>
                  {!p.isNew && (
                    <span className="block text-[0.7rem] text-muted-foreground">
                      from {money(p.openingBalance, p.currency)}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Imported({ result, onAgain }: { result: SetupResult; onAgain: () => void }) {
  return (
    <Card className="mb-6 overflow-hidden">
      <div className="flex flex-wrap items-center gap-4 border-b border-emerald-200 bg-success-soft px-5 py-4">
        <div className="grid size-10 place-items-center rounded-full bg-emerald-600 text-white shadow-md shadow-emerald-600/25">
          <CheckCircle2 className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-bold text-emerald-900">Workbook imported</p>
          <p className="text-xs text-emerald-800/80">
            Everything was saved. Expenditure is on each project’s Funds &amp; balance tab and in the finance reports.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link to="/admin/reports">Finance reports</Link>
          </Button>
          <Button variant="outline" onClick={onAgain}>
            <Upload /> Import another
          </Button>
        </div>
      </div>
      <CardBody className="space-y-5">
        <Counts result={result} />
        {result.projects.length > 0 && <Balances result={result} done />}
      </CardBody>
    </Card>
  )
}

function SheetsGuide() {
  return (
    <section>
      <div className="mb-3 flex items-end justify-between gap-4">
        <div>
          <h2 className="text-lg font-extrabold tracking-tight text-slate-900">What goes in each sheet</h2>
          <p className="text-sm text-muted-foreground">
            Every sheet is optional. Highlighted columns are required; hover a column for what to enter.
          </p>
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {SETUP_SHEETS.map((sheet, i) => (
          <Card key={sheet.key} className="flex flex-col">
            <div className="flex items-start gap-3 px-5 pt-5">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
                <SheetIcon className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="eyebrow">Sheet {i + 1}</p>
                <h3 className="font-bold text-slate-900">{sheet.name}</h3>
              </div>
            </div>
            <p className="px-5 pt-2 text-xs leading-relaxed text-muted-foreground">{sheet.description}</p>
            <ul className="mt-auto flex flex-wrap gap-1.5 px-5 pt-4 pb-5">
              {sheet.columns.map((col) => (
                <li
                  key={col.key}
                  title={col.hint}
                  className={cn(
                    'rounded-md px-2 py-0.5 text-[0.7rem] font-semibold',
                    col.required ? 'bg-primary text-white' : 'bg-slate-100 text-slate-600',
                  )}
                >
                  {col.header}
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </section>
  )
}
