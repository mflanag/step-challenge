// Demo store: everything lives on this device, with a few sample friends so the leaderboard has life.
import { dailyPoints, stepPoints, today, addDays, weekStart } from './scoring.js';

let mem = null;
const KEY = 'step-challenge-demo-v1';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return mem; } };
const write = v => { mem = v; try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} };

function seed(name) {
  const friends = ['Jordan', 'Priya', 'Sam', 'Alex'];
  const people = { me: { name, daily: {}, weekly: {} } };
  let r = 7; const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
  friends.forEach((f, i) => {
    const p = { name: f, daily: {}, weekly: {} };
    const ws = weekStart(today());
    for (let k = 1; k <= 2; k++) p.weekly[addDays(ws, -7 * k)] = Math.round((46000 + rnd() * 30000) / 100) * 100;
    for (let d = 1; d <= 14; d++) {
      const day = addDays(today(), -d);
      p.daily[day] = { workout: rnd() < .5 + i * .05, reading: rnd() < .6, water: rnd() < .55, meditation: rnd() < .4 };
    }
    people['f' + i] = p;
  });
  return { challenge: { id: 'demo', name: 'Friends Step Challenge', code: 'DEMO42' }, people };
}

export const store = {
  mode: 'demo',
  needsAuth: false,
  async init() {
    const s = read(); if (s) mem = s;
    return s ? { challenge: s.challenge, name: s.people.me.name } : { challenge: null };
  },
  async createChallenge(_name, displayName) { write(seed(displayName)); return read().challenge; },
  async joinChallenge(_code, displayName) { write(seed(displayName)); return read().challenge; },
  async getDaily(from, to) {
    const out = {}; const d = read().people.me.daily;
    for (const k in d) if (k >= from && k <= to) out[k] = d[k];
    return out;
  },
  async setDaily(day, flags) { const s = read(); s.people.me.daily[day] = flags; write(s); },
  async getWeekly() { return { ...read().people.me.weekly }; },
  async setWeekly(week, steps) {
    const s = read(); if (steps == null) delete s.people.me.weekly[week]; else s.people.me.weekly[week] = steps; write(s);
  },
  async leaderboard() {
    const s = read();
    return Object.entries(s.people).map(([id, p]) => {
      const dp = Object.values(p.daily).reduce((a, f) => a + dailyPoints(f), 0);
      const ws = Object.values(p.weekly);
      const sp = ws.reduce((a, v) => a + stepPoints(v), 0);
      return { user_id: id, name: p.name, daily_points: dp, step_points: sp, weeks_logged: ws.length, total: dp + sp, is_me: id === 'me' };
    });
  },
  async leave() { write(null); mem = null; try { localStorage.removeItem(KEY); } catch {} },
};
