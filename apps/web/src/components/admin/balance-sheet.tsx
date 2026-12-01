// A project's balance sheet data (GET /api/projects/:id/ledger): funder
// remittances in, tranche payments out, the running balance and its GHS
// equivalents. Read by the project page's summary cards; the per-remittance
// view lives on the Expenditure tab (remittance-expenditure.tsx).
import { useQuery } from '@tanstack/react-query'
import { api } from '#/lib/api-client'

type Row = Record<string, any>

export function useLedger(projectId: string, enabled = true) {
  return useQuery({
    queryKey: ['projects', projectId, 'ledger'],
    queryFn: () => api.get<Row>(`/projects/${projectId}/ledger`),
    enabled,
  })
}
