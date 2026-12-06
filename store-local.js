// Demo store: everything lives on this device, with a few sample friends so the leaderboard has life.
import { today, addDays, weekStart, isValidDay, isValidWeek, challengeWeeks, sumEntries } from './scoring.js';

let mem = null;
const KEY = 'step-challenge-demo-v1';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return mem; } };
const write = v => { mem = v; try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} };

function seed(name, challengeName = 'Friends Step Challenge', startDate = addDays(weekStart(today()), -14), endDate = addDays(weekStart(today()), 13)) {
  const challenge = { id: 'demo', name: challengeName, code: 'DEMO42', start_date: startDate, end_date: endDate };
  const friends = ['Jordan', 'Priya', 'Sam', 'Alex'];
  const people = { me: { name, daily: {}, weekly: {} } };
  let r = 7; const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
  const weeks = challengeWeeks(challenge).filter(ws => ws < weekStart(today())).slice(0, 2);
  friends.forEach((f, i) => {
    const p = { name: f, daily: {}, weekly: {} };
    for (const ws of weeks) p.weekly[ws] = Math.round((46000 + rnd() * 30000) / 100) * 100;
    for (let d = 1; d <= 14; d++) {
      const day = addDays(today(), -d);
      if (isValidDay(day, challenge)) {
        p.daily[day] = { workout: rnd() < .5 + i * .05, reading: rnd() < .6, water: rnd() < .55, meditation: rnd() < .4 };
      }
    }
    people['f' + i] = p;
  });
  return { challenge, people };
}

const defaultReminders = () => ({
  daily_enabled: false,
  daily_time: '20:30',
  weekly_enabled: false,
  weekly_day: 0,
  weekly_time: '19:00',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Los_Angeles',
});

export const store = {
  mode: 'demo',
  needsAuth: false,
  async init() {
    const s = read(); if (s) mem = s;
    return s ? { challenge: s.challenge, name: s.people.me.name, email: 'demo@example.com' } : { challenge: null };
  },
  async createChallenge(name, displayName, startDate, endDate) {
    if (!startDate || !endDate) throw new Error('Start date and end date are required');
    if (endDate < startDate) throw new Error('End date must be on or after start date');
    write(seed(displayName, name, startDate, endDate));
    return read().challenge;
  },
  async joinChallenge(_code, displayName) { write(seed(displayName)); return read().challenge; },
  async getChallenge() { return read()?.challenge ?? null; },
  async updateChallengeDates(startDate, endDate) {
    if (!startDate || !endDate) throw new Error('Start date and end date are required');
    if (endDate < startDate) throw new Error('End date must be on or after start date');
    const s = read();
    s.challenge = { ...s.challenge, start_date: startDate, end_date: endDate };
    write(s);
    return s.challenge;
  },
  async getDaily(from, to) {
    const out = {}; const d = read().people.me.daily;
    for (const k in d) if ((!from || k >= from) && (!to || k <= to)) out[k] = d[k];
    return out;
  },
  async setDaily(day, flags) {
    const s = read();
    if (!isValidDay(day, s.challenge)) throw new Error('That day is outside the challenge or in the future.');
    s.people.me.daily[day] = flags; write(s);
  },
  async getWeekly() { return { ...read().people.me.weekly }; },
  async setWeekly(week, steps) {
    const s = read();
    if (steps == null) delete s.people.me.weekly[week];
    else {
      if (!isValidWeek(week, s.challenge)) throw new Error('That week is outside the challenge or in the future.');
      s.people.me.weekly[week] = steps;
    }
    write(s);
  },
  async leaderboard() {
    const s = read();
    return Object.entries(s.people).map(([id, p]) => {
      const totals = sumEntries(p.daily, p.weekly, s.challenge);
      return { user_id: id, name: p.name, ...totals, is_me: id === 'me' };
    });
  },
  async getMemberDetail(userId) {
    const p = read()?.people?.[userId];
    if (!p) throw new Error('Member not found');
    return { daily: { ...p.daily }, weekly: { ...p.weekly } };
  },
  async getReminders() {
    const s = read();
    return { ...defaultReminders(), ...(s?.reminders || {}) };
  },
  async setReminders(r) {
    const s = read();
    s.reminders = {
      ...defaultReminders(),
      daily_enabled: !!r.daily_enabled,
      daily_time: r.daily_time || '20:30',
      weekly_enabled: !!r.weekly_enabled,
      weekly_day: Number(r.weekly_day ?? 0),
      weekly_time: r.weekly_time || '19:00',
      timezone: r.timezone || defaultReminders().timezone,
    };
    write(s);
    return { ...s.reminders };
  },
  async leave() { write(null); mem = null; try { localStorage.removeItem(KEY); } catch {} },
};
