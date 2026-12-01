import type {
  ActivityStatus,
  ClaimStatus,
  ProjectStatus,
  ProjectType,
  RequestStatus,
  RetirementStatus,
  UserRole,
} from '@dric/db'

export const ROLE_LABELS: Record<UserRole, string> = {
  administrator: 'Administrator',
  director: 'Director',
  accountant: 'Accountant',
  grant_officer: 'Grant officer',
  // Stored as `clerk`; shown as Assistant Administrator.
  clerk: 'Assistant Administrator',
  investigator: 'Investigator',
}

export const PROJECT_TYPE_LABELS: Record<ProjectType, string> = {
  PROJECT: 'Research project',
  CONSULTANCY: 'Consultancy',
}

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  ONGOING: 'Ongoing',
  COMPLETED: 'Completed',
  CLOSED: 'Closed out',
  SUSPENDED: 'Suspended',
}

export const ACTIVITY_STATUS_LABELS: Record<ActivityStatus, string> = {
  PLANNED: 'Planned',
  ONGOING: 'Ongoing',
  COMPLETED: 'Completed',
}

export const CLAIM_STATUS_LABELS: Record<ClaimStatus, string> = {
  PENDING: 'Pending',
  PROCESSING: 'Processing',
  FINANCE_ADVICE: 'Finance office advice',
  GRANT_ADVICE: 'Grant office advice',
  ADMIN_ADVICE: 'Administration advice',
  APPROVED: 'Approved',
  DECLINED: 'Declined',
}

/** Which office is asked, and who answers, at each advice stage. */
export const CLAIM_ADVICE_OFFICES: Record<string, { office: string; who: string }> = {
  FINANCE_ADVICE: { office: 'Finance office', who: 'the accountant' },
  GRANT_ADVICE: { office: 'Grant office', who: 'the grant officer' },
  ADMIN_ADVICE: { office: 'Administration', who: 'the administrator' },
}

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  SUBMITTED: 'Submitted',
  RECEIVED: 'Received at DRIC',
  UNDER_REVIEW: 'Under review',
  APPROVED: 'Approved',
  DECLINED: 'Declined',
}

/** Review state of one retirement line. */
export const RETIREMENT_STATUS_LABELS: Record<RetirementStatus, string> = {
  SUBMITTED: 'Awaiting review',
  ACCEPTED: 'Accepted',
  REJECTED: 'Rejected',
}

/** How far a tranche has been retired (server/api/lib/ledger.ts). */
export const RETIREMENT_STATE_LABELS: Record<string, string> = {
  UNRETIRED: 'Not retired',
  PARTIAL: 'Partly retired',
  RETIRED: 'Retired',
}

export type Tone = 'neutral' | 'info' | 'warning' | 'success' | 'danger' | 'brand'

export const STATUS_TONES: Record<string, Tone> = {
  ONGOING: 'info',
  COMPLETED: 'success',
  CLOSED: 'neutral',
  SUSPENDED: 'danger',
  PLANNED: 'neutral',
  PENDING: 'warning',
  PROCESSING: 'info',
  FINANCE_ADVICE: 'brand',
  GRANT_ADVICE: 'brand',
  ADMIN_ADVICE: 'brand',
  APPROVED: 'success',
  DECLINED: 'danger',
  SUBMITTED: 'warning',
  RECEIVED: 'info',
  UNDER_REVIEW: 'brand',
  ACCEPTED: 'success',
  REJECTED: 'danger',
  UNRETIRED: 'danger',
  PARTIAL: 'warning',
  RETIRED: 'success',
}

export const TITLES = ['Prof.', 'Assoc. Prof.', 'Dr.', 'Mr.', 'Mrs.', 'Ms.', 'Rev.', 'Hon.']
