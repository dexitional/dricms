// One colour per remittance section in the Expenditure tab, its printout and
// its Excel export, so "Remittance 2" looks the same everywhere. Soft tints
// for the rows, a stronger shade for the remittance and net-balance rows, and
// an accent for the number badge and the section's left edge.
export type SectionColor = { name: string; header: string; body: string; accent: string }

export const SECTION_COLORS: Array<SectionColor> = [
  { name: 'emerald', header: '#D1FAE5', body: '#ECFDF5', accent: '#059669' },
  { name: 'sky', header: '#E0F2FE', body: '#F0F9FF', accent: '#0284C7' },
  { name: 'amber', header: '#FEF3C7', body: '#FFFBEB', accent: '#D97706' },
  { name: 'violet', header: '#EDE9FE', body: '#F5F3FF', accent: '#7C3AED' },
  { name: 'rose', header: '#FFE4E6', body: '#FFF1F2', accent: '#E11D48' },
  { name: 'teal', header: '#CCFBF1', body: '#F0FDFA', accent: '#0D9488' },
  { name: 'indigo', header: '#E0E7FF', body: '#EEF2FF', accent: '#4F46E5' },
  { name: 'lime', header: '#ECFCCB', body: '#F7FEE7', accent: '#65A30D' },
]

/** Tranches not tied to a remittance. */
export const UNALLOCATED_COLOR: SectionColor = { name: 'slate', header: '#F1F5F9', body: '#F8FAFC', accent: '#64748B' }

export const sectionColor = (index: number) => SECTION_COLORS[index % SECTION_COLORS.length]!

/** "#D1FAE5" → "FFD1FAE5" for Excel fills. */
export const argb = (hex: string) => `FF${hex.replace('#', '').toUpperCase()}`
