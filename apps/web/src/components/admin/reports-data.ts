// Data hooks shared by the Finance reports page and its printouts.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, errorMessage } from '#/lib/api-client'
import { downloadStatementXlsx } from '#/lib/statement-xlsx'
import type { Statement } from '#/lib/statement-xlsx'

type Row = Record<string, any>

export function useExpenditure(projectId: number | undefined) {
  return useQuery({
    queryKey: ['reports', 'expenditure', projectId],
    queryFn: () => api.get<Row>(`/reports/projects/${projectId}/expenditure`),
    enabled: Boolean(projectId),
  })
}

export function useStatement(projectId: number | undefined) {
  return useQuery({
    queryKey: ['reports', 'statement', projectId],
    queryFn: () => api.get<Statement & Row>(`/reports/projects/${projectId}/statement`),
    enabled: Boolean(projectId),
  })
}

/** Exports the balance statement to Excel in DRIC's ledger layout. */
export function useStatementExport(projectId: number | undefined) {
  const statement = useStatement(projectId)
  const [busy, setBusy] = useState(false)
  const run = async () => {
    if (!statement.data) return
    setBusy(true)
    try {
      await downloadStatementXlsx(statement.data)
    } catch (err) {
      toast.error(`Couldn’t create the Excel file: ${errorMessage(err)}`)
    } finally {
      setBusy(false)
    }
  }
  return { run, busy, ready: Boolean(statement.data) }
}


/** 1,234.50 or (1,234.50) — the currency is in the column heading. */
export function figure(v: number) {
  const s = Math.abs(v).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return v < -0.004 ? `(${s})` : s
}

