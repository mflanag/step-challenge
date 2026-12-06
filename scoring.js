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
export const MAX_WEEKLY_STEPS = 200000;
export const MAX_CHALLENGE_DAYS = 731;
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

export function validateChallengeDates(startDate, endDate) {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!startDate || !endDate || !re.test(startDate) || !re.test(endDate)) {
    return 'Start date and end date are required';
  }
  const sy = Number(startDate.slice(0, 4)), ey = Number(endDate.slice(0, 4));
  if (sy < 2020 || ey > 2100) return 'Dates must be between 2020 and 2100';
  if (endDate < startDate) return 'End date must be on or after start date';
  const days = Math.round((parse(endDate) - parse(startDate)) / 86400000);
  if (days > MAX_CHALLENGE_DAYS) return 'Challenge duration cannot exceed 2 years';
  return null;
}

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
  for (let ws = maxMon; ws >= first && out.length < 110; ws = addDays(ws, -7)) out.push(ws);
  return out;
}

export function challengeMonths(challenge, now = today()) {
  const start = challenge?.start_date || addDays(now, -60);
  const end = challenge?.end_date && challenge.end_date < now ? challenge.end_date : now;
  if (start > end) return [];
  let [y, m] = start.split('-').map(Number);
  const [ey, em] = end.split('-').map(Number);
  const out = [];
  while ((y < ey || (y === ey && m <= em)) && out.length < 36) {
    out.push(`${y}-${p2(m)}`);
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return out.reverse();
}

export function challengeDailyWeeks(challenge, now = today()) {
  const start = challenge?.start_date || addDays(now, -60);
  const end = challenge?.end_date && challenge.end_date < now ? challenge.end_date : now;
  if (start > end) return [];
  const firstMon = weekStart(start);
  const lastMon = weekStart(end);
  const out = [];
  for (let ws = lastMon; ws >= firstMon && out.length < 110; ws = addDays(ws, -7)) out.push(ws);
  return out;
}

export function buildPointsSeries(members, dailyRows = [], weeklyRows = [], challenge = null, now = today()) {
  const start = challenge?.start_date || addDays(now, -13);
  const end = challenge?.end_date && challenge.end_date < now ? challenge.end_date : now;
  if (start > end) return { days: [], series: [] };

  const days = [];
  for (let d = start; d <= end && days.length <= MAX_CHALLENGE_DAYS; d = addDays(d, 1)) days.push(d);
  const dayIdx = new Map(days.map((d, i) => [d, i]));

  const deltas = new Map(members.map(m => [m.user_id, new Array(days.length).fill(0)]));

  for (const r of dailyRows) {
    const arr = deltas.get(r.user_id);
    if (!arr || !inChallengeDay(r.day, challenge)) continue;
    const i = dayIdx.get(r.day);
    if (i != null) arr[i] += dailyPoints(r);
  }

  for (const r of weeklyRows) {
    const arr = deltas.get(r.user_id);
    if (!arr || r.steps == null || !inChallengeWeek(r.week_start, challenge)) continue;
    if (r.week_start > end) continue;
    const sun = addDays(r.week_start, 6);
    const targetDay = sun <= end ? sun : end;
    const i = dayIdx.get(targetDay);
    if (i != null) arr[i] += stepPoints(r.steps);
  }

  const series = members.map(m => {
    const arr = deltas.get(m.user_id) || [];
    const points = [];
    let acc = 0;
    for (let i = 0; i < days.length; i++) {
      acc += arr[i] || 0;
      points.push(acc);
    }
    return { user_id: m.user_id, name: m.name, is_me: !!m.is_me, points };
  });

  return { days, series };
}
