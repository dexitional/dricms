// Soft colour pairs for initials badges and highlighted rows. Classes are
// written out in full so Tailwind keeps them.

/** Background + text for an initials badge; light enough for dark letters. */
const INITIAL_TINTS = [
  'bg-sky-100 text-sky-700',
  'bg-emerald-100 text-emerald-700',
  'bg-amber-100 text-amber-800',
  'bg-violet-100 text-violet-700',
  'bg-rose-100 text-rose-700',
  'bg-teal-100 text-teal-700',
  'bg-indigo-100 text-indigo-700',
  'bg-orange-100 text-orange-700',
] as const

/**
 * The tint for a record's initials. Pass the record's id as `seed` so the same
 * record always gets the same colour on every page, and records next to each
 * other differ; without it the colour comes from the name.
 */
export function initialsTint(name: string, seed?: number | string | null) {
  // A record id gives neighbouring records different colours; names may clash.
  const id = Number(seed)
  if (seed != null && Number.isInteger(id) && id > 0) return INITIAL_TINTS[(id - 1) % INITIAL_TINTS.length]!
  let hash = 0
  for (const ch of name.trim().toLowerCase()) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return INITIAL_TINTS[hash % INITIAL_TINTS.length]!
}

/** Very light row backgrounds, one per row, for the first few rows of a list. */
export const ROW_TINTS = [
  'bg-sky-50/80 hover:bg-sky-100/60',
  'bg-emerald-50/80 hover:bg-emerald-100/60',
  'bg-amber-50/80 hover:bg-amber-100/60',
  'bg-violet-50/80 hover:bg-violet-100/60',
  'bg-rose-50/80 hover:bg-rose-100/60',
] as const
