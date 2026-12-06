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
export const isMonday = s => (parse(s).getDay() + 6) % 7 === 0;

export function inChallengeDay(day, challenge) {
  if (!day) return false;
  if (challenge?.start_date && day < challenge.start_date) return false;
  if (challenge?.end_date && day > challenge.end_date) return false;
  return true;
}

export function inChallengeWeek(ws, challenge) {
  if (!ws || !isMonday(ws)) return false;
  if (challenge?.start_date && ws < challenge.start_date) return false;
  if (challenge?.end_date && addDays(ws, 6) > challenge.end_date) return false;
  return true;
}

export function isValidDay(day, challenge, now = today()) {
  return !!day && day <= now && inChallengeDay(day, challenge);
}

export function isValidWeek(ws, challenge, now = today()) {
  return !!ws && ws <= weekStart(now) && inChallengeWeek(ws, challenge);
}

export function sumEntries(daily = {}, weekly = {}, challenge = null) {
  let daily_points = 0, step_points = 0, weeks_logged = 0;
  for (const [day, flags] of Object.entries(daily)) {
    if (inChallengeDay(day, challenge)) daily_points += dailyPoints(flags);
  }
  for (const [ws, steps] of Object.entries(weekly)) {
    if (steps != null && inChallengeWeek(ws, challenge)) {
      step_points += stepPoints(steps);
      weeks_logged++;
    }
  }
  return { daily_points, step_points, weeks_logged, total: daily_points + step_points };
}

export function clampDay(day, challenge, now = today()) {
  const min = challenge?.start_date || null;
  const max = challenge?.end_date && challenge.end_date < now ? challenge.end_date : now;
  if (min && max < min) return min;
  if (day > max) return max;
  if (min && day < min) return min;
  return day;
}

export function firstChallengeWeek(challenge) {
  if (!challenge?.start_date) return null;
  let first = weekStart(challenge.start_date);
  if (first < challenge.start_date) first = addDays(first, 7);
  if (challenge.end_date && addDays(first, 6) > challenge.end_date) return null;
  return first;
}

export function challengeWeeks(challenge, now = today()) {
  const cur = weekStart(now);
  let maxMon = cur;
  if (challenge?.end_date) {
    let last = weekStart(challenge.end_date);
    if (addDays(last, 6) > challenge.end_date) last = addDays(last, -7);
    if (last < maxMon) maxMon = last;
  }
  if (!challenge?.start_date) {
    const out = [];
    for (let i = 0; i < 8; i++) out.push(addDays(maxMon, -7 * i));
    return out;
  }
  const first = firstChallengeWeek(challenge);
  if (!first || maxMon < first) return [];
  const out = [];
  for (let ws = maxMon; ws >= first; ws = addDays(ws, -7)) out.push(ws);
  return out;
}
