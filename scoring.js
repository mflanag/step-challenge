// Scoring rules for the step challenge. Mirrored in supabase/schema.sql.
export const DAILY = [
  { key: 'workout',    label: 'Gym or home workout',        hint: 'Any workout counts',          pts: 10 },
  { key: 'reading',    label: 'Read or listen',             hint: '10 pages or 20 minutes',      pts: 5 },
  { key: 'water',      label: '72 oz of water',             hint: 'Total for the day',           pts: 5 },
  { key: 'meditation', label: 'Meditate before bed',        hint: '5 minutes',                   pts: 5 },
];
export const TIERS = [
  { min: 70000, pts: 20 },
  { min: 63000, pts: 18 },
  { min: 56000, pts: 16 },
  { min: 49000, pts: 14 },
];
export const PENALTY = -10;
export const MAX_DAILY = DAILY.reduce((a, d) => a + d.pts, 0);

export function stepPoints(steps) {
  if (steps == null || Number.isNaN(steps)) return 0;
  for (const t of TIERS) if (steps >= t.min) return t.pts;
  return PENALTY;
}
export function dailyPoints(flags) {
  if (!flags) return 0;
  return DAILY.reduce((a, d) => a + (flags[d.key] ? d.pts : 0), 0);
}
export function nextTier(steps) {
  const s = steps || 0;
  const up = [...TIERS].reverse().find(t => s < t.min);
  return up ? { ...up, remaining: up.min - s } : null;
}

// Dates are handled as local YYYY-MM-DD strings. Weeks start on Monday.
const p2 = n => String(n).padStart(2, '0');
export const fmt = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return fmt(d); };
export const today = () => fmt(new Date());
export function weekStart(s) {
  const d = parse(s); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow); return fmt(d);
}
