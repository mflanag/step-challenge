// Demo store: everything lives on this device, with a few sample friends so the leaderboard has life.
import { MAX_WEEKLY_STEPS, today, addDays, weekStart, isValidDay, isValidWeek, challengeWeeks, sumEntries } from './scoring.js';

let mem = null;
const KEY = 'step-challenge-demo-v1';
const defaultReminders = () => ({
  daily_enabled: false,
  daily_time: '20:30',
  weekly_enabled: false,
  weekly_day: 0,
  weekly_time: '19:00',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Los_Angeles',
});

function normalize(raw) {
  if (!raw) return null;
  if (raw.items) return raw;
  // Migrate legacy single-challenge demo storage
  const id = raw.challenge?.id || 'demo';
  return {
    activeId: id,
    order: [id],
    items: {
      [id]: {
        challenge: raw.challenge,
        people: raw.people,
        reminders: raw.reminders || defaultReminders(),
        left: false,
      },
    },
  };
}

const read = () => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    return normalize(raw ?? mem);
  } catch {
    return normalize(mem);
  }
};
const write = v => { mem = v; try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch {} };

function seedItem(name, challengeName = 'Friends Step Challenge', startDate = addDays(weekStart(today()), -14), endDate = addDays(weekStart(today()), 13), code = null) {
  const id = 'demo-' + Math.random().toString(36).slice(2, 8);
  const invite = (code || ('DEMO' + Math.floor(10 + Math.random() * 90))).trim().toUpperCase();
  const challenge = { id, name: challengeName, code: invite, start_date: startDate, end_date: endDate };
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
  return { challenge, people, reminders: defaultReminders(), left: false };
}

function summarize(s) {
  if (!s) return { challenge: null, challenges: [], name: '' };
  const activeIds = s.order.filter(id => s.items[id] && !s.items[id].left);
  const challenges = activeIds.map(id => ({ ...s.items[id].challenge, display_name: s.items[id].people.me.name }));
  const curId = activeIds.includes(s.activeId) ? s.activeId : (activeIds[0] || null);
  s.activeId = curId;
  const cur = curId ? s.items[curId] : null;
  return {
    challenge: cur ? { ...cur.challenge, display_name: cur.people.me.name } : null,
    challenges,
    name: cur ? cur.people.me.name : '',
  };
}

function activeItem(s) {
  if (!s || !s.activeId || !s.items[s.activeId]) throw new Error('No active challenge');
  return s.items[s.activeId];
}

export const store = {
  mode: 'demo',
  needsAuth: false,
  async init() {
    const s = read(); if (s) mem = s;
    const sum = summarize(s);
    return { ...sum, email: 'demo@example.com' };
  },
  async createChallenge(name, displayName, startDate, endDate) {
    if (!startDate || !endDate) throw new Error('Start date and end date are required');
    if (endDate < startDate) throw new Error('End date must be on or after start date');
    const s = read() || { activeId: null, order: [], items: {} };
    const item = seedItem(displayName, name, startDate, endDate);
    s.items[item.challenge.id] = item;
    s.order.unshift(item.challenge.id);
    s.activeId = item.challenge.id;
    write(s);
    return { ...item.challenge, display_name: displayName };
  },
  async joinChallenge(code, displayName) {
    const clean = (code || 'DEMO42').trim().toUpperCase();
    const s = read() || { activeId: null, order: [], items: {} };
    const existingId = s.order.find(id => s.items[id]?.challenge?.code === clean);
    if (existingId) {
      const item = s.items[existingId];
      item.left = false;
      item.people.me.name = displayName;
      s.activeId = existingId;
      write(s);
      return { ...item.challenge, display_name: displayName };
    }
    const item = seedItem(displayName, 'Friends Step Challenge', addDays(weekStart(today()), -14), addDays(weekStart(today()), 13), clean);
    s.items[item.challenge.id] = item;
    s.order.unshift(item.challenge.id);
    s.activeId = item.challenge.id;
    write(s);
    return { ...item.challenge, display_name: displayName };
  },
  async listChallenges() {
    const s = read();
    const sum = summarize(s);
    if (s) write(s);
    return sum;
  },
  async selectChallenge(challengeId) {
    const s = read();
    if (!s || !s.items[challengeId] || s.items[challengeId].left) throw new Error('Challenge not found');
    s.activeId = challengeId;
    write(s);
    return summarize(s);
  },
  async leaveChallenge(challengeId) {
    const s = read();
    const id = challengeId || s?.activeId;
    if (!s || !id || !s.items[id] || s.items[id].left) throw new Error('You are not a member of this challenge');
    s.items[id].left = true;
    s.items[id].reminders = defaultReminders();
    if (s.activeId === id) s.activeId = null;
    const sum = summarize(s);
    write(s);
    return sum;
  },
  async getChallenge() { return summarize(read()).challenge; },
  async updateChallengeDates(startDate, endDate) {
    if (!startDate || !endDate) throw new Error('Start date and end date are required');
    if (endDate < startDate) throw new Error('End date must be on or after start date');
    const s = read();
    const item = activeItem(s);
    item.challenge = { ...item.challenge, start_date: startDate, end_date: endDate };
    write(s);
    return { ...item.challenge, display_name: item.people.me.name };
  },
  async getDaily(from, to) {
    const out = {}; const d = activeItem(read()).people.me.daily;
    for (const k in d) if ((!from || k >= from) && (!to || k <= to)) out[k] = d[k];
    return out;
  },
  async setDaily(day, flags) {
    const s = read();
    const item = activeItem(s);
    if (!isValidDay(day, item.challenge)) throw new Error('That day is outside the challenge or in the future.');
    item.people.me.daily[day] = flags; write(s);
  },
  async getWeekly() { return { ...activeItem(read()).people.me.weekly }; },
  async setWeekly(week, steps) {
    const s = read();
    const item = activeItem(s);
    if (steps == null) delete item.people.me.weekly[week];
    else {
      if (!isValidWeek(week, item.challenge)) throw new Error('That week is outside the challenge or in the future.');
      if (!(steps >= 0 && steps <= MAX_WEEKLY_STEPS)) throw new Error(`Enter a step total between 0 and ${MAX_WEEKLY_STEPS.toLocaleString('en-US')}`);
      item.people.me.weekly[week] = steps;
    }
    write(s);
  },
  async leaderboard() {
    const item = activeItem(read());
    return Object.entries(item.people).map(([id, p]) => {
      const totals = sumEntries(p.daily, p.weekly, item.challenge);
      return { user_id: id, name: p.name, ...totals, is_me: id === 'me' };
    });
  },
  async getChallengeHistory() {
    const item = activeItem(read());
    const daily = [], weekly = [];
    for (const [user_id, p] of Object.entries(item.people)) {
      for (const [day, f] of Object.entries(p.daily || {})) daily.push({ user_id, day, ...f });
      for (const [week_start, steps] of Object.entries(p.weekly || {})) {
        if (steps != null) weekly.push({ user_id, week_start, steps });
      }
    }
    return { daily, weekly };
  },
  async getMemberDetail(userId) {
    const p = activeItem(read()).people?.[userId];
    if (!p) throw new Error('Member not found');
    return { daily: { ...p.daily }, weekly: { ...p.weekly } };
  },
  async getReminders() {
    return { ...defaultReminders(), ...(activeItem(read()).reminders || {}) };
  },
  async setReminders(r) {
    const s = read();
    const item = activeItem(s);
    item.reminders = {
      ...defaultReminders(),
      daily_enabled: !!r.daily_enabled,
      daily_time: r.daily_time || '20:30',
      weekly_enabled: !!r.weekly_enabled,
      weekly_day: Number(r.weekly_day ?? 0),
      weekly_time: r.weekly_time || '19:00',
      timezone: r.timezone || defaultReminders().timezone,
    };
    write(s);
    return { ...item.reminders };
  },
  async leave() { write(null); mem = null; },
};
