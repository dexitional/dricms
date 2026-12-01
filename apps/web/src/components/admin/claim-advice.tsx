// The advice trail of a claim: notes left when it was sent to an office
// (finance, grant or administration) and the advice each office gave, with a
// form for the office the claim is currently waiting on.
import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Loader2, MessageSquareText, Send } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@dric/ui'
import { api, errorMessage } from '#/lib/api-client'
import { dateTime } from '#/lib/format'
import { CLAIM_ADVICE_OFFICES, CLAIM_STATUS_LABELS, ROLE_LABELS } from '#/lib/labels'
import { Button } from '#/components/ui/button'
import { Card, CardBody, CardHeader } from '#/components/ui/card'
import { Textarea } from '#/components/ui/input'
import { StatusBadge } from './page'

type Row = Record<string, any>

export function adviceRemarkPlaceholder(status: string) {
  const office = CLAIM_ADVICE_OFFICES[status]
  return office ? `What should the ${office.office.toLowerCase()} look at and advise on?` : null
}

/** Banner for the reviewer whose advice the claim is waiting on. */
export function AdviceRequestBanner({ claim }: { claim: Row }) {
  const office = CLAIM_ADVICE_OFFICES[claim.status]
  if (!office || !claim.awaitingAdvice) return null
  const note = [...(claim.remarks as Array<Row>)].reverse().find((r) => r.kind === 'NOTE' && r.stage === claim.status)
  return (
    <div
      className={cn(
        'mb-4 flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm',
        claim.canAdvise ? 'border-primary/25 bg-primary-soft/60 text-primary' : 'bg-muted text-slate-700',
      )}
    >
      <MessageSquareText className="mt-0.5 size-4 shrink-0" />
      <div>
        <p className="font-semibold">
          {claim.canAdvise
            ? `The ${office.office.toLowerCase()}'s advice is requested on this claim.`
            : `Waiting for advice from the ${office.office.toLowerCase()} (${office.who}).`}
        </p>
        {note && <p className="mt-0.5 whitespace-pre-line">“{note.remark}” — {note.author ?? 'DRIC'}</p>}
        {claim.canAdvise && <p className="mt-0.5 text-xs opacity-80">Leave your advice in the panel below.</p>}
      </div>
    </div>
  )
}

export function AdvicePanel({ claim, onSaved }: { claim: Row; onSaved: () => void }) {
  const remarks = claim.remarks as Array<Row>
  const [text, setText] = useState('')
  const office = CLAIM_ADVICE_OFFICES[claim.status]
  const save = useMutation({
    mutationFn: () => api.post(`/claims/${claim.id}/remarks`, { remark: text }),
    onSuccess: () => {
      toast.success('Advice recorded')
      setText('')
      onSaved()
    },
    onError: (err) => toast.error(errorMessage(err)),
  })
  if (!remarks.length && !claim.canAdvise) return null

  return (
    <Card id="advice">
      <CardHeader
        title="Advice and remarks"
        description="Notes from status changes, and advice from the finance office, grant office and administration."
      />
      <CardBody className="space-y-4">
        {remarks.length === 0 ? (
          <p className="text-sm text-muted-foreground">No remarks yet.</p>
        ) : (
          <ol className="relative space-y-4 border-l border-dashed border-border-strong pl-5">
            {remarks.map((r) => (
              <li key={r.id} className="relative">
                <span
                  className={cn(
                    'absolute top-1.5 -left-[1.6rem] size-2.5 rounded-full ring-4 ring-white',
                    r.kind === 'ADVICE' ? 'bg-emerald-500' : 'bg-primary',
                  )}
                />
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <StatusBadge
                    status={r.stage}
                    label={CLAIM_STATUS_LABELS[r.stage as keyof typeof CLAIM_STATUS_LABELS] ?? r.stage}
                  />
                  <span className="font-medium text-slate-700">
                    {r.kind === 'ADVICE' ? 'Advice' : 'Note'} · {r.author ?? 'Former user'}
                    {r.authorRole ? ` (${ROLE_LABELS[r.authorRole as keyof typeof ROLE_LABELS] ?? r.authorRole})` : ''}
                  </span>
                  <span>{dateTime(r.createdAt)}</span>
                </div>
                <p
                  className={cn(
                    'mt-1.5 rounded-xl px-3 py-2 text-sm whitespace-pre-line',
                    r.kind === 'ADVICE' ? 'bg-emerald-50 text-emerald-950' : 'bg-muted text-slate-800',
                  )}
                >
                  {r.remark}
                </p>
              </li>
            ))}
          </ol>
        )}
        {claim.canAdvise && office && (
          <form
            className="space-y-2 rounded-2xl border border-dashed p-3"
            onSubmit={(e) => {
              e.preventDefault()
              if (text.trim()) save.mutate()
            }}
          >
            <p className="eyebrow">{office.office} advice</p>
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={4}
              placeholder={`Your advice to the Director as the ${office.office.toLowerCase()}…`}
            />
            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={save.isPending || !text.trim()}>
                {save.isPending ? <Loader2 className="animate-spin" /> : <Send />} Submit advice
              </Button>
            </div>
          </form>
        )}
      </CardBody>
    </Card>
  )
}
