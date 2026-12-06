// Live store backed by Supabase. Everyone sees the same leaderboard; row-level security means
// you can only write your own entries.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { validateChallengeDates } from './scoring.js';

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
let uid = null, cid = null;
const ACTIVE_KEY = 'sc-active-cid';
const getSavedCid = () => { try { return localStorage.getItem(ACTIVE_KEY); } catch { return null; } };
const setSavedCid = id => { try { if (id) localStorage.setItem(ACTIVE_KEY, id); else localStorage.removeItem(ACTIVE_KEY); } catch {} };

async function myChallenges(preferredId = null) {
  const { data, error } = await sb
    .from('members')
    .select('name, joined_at, challenges(id, name, code, start_date, end_date)')
    .eq('user_id', uid)
    .order('joined_at', { ascending: false });
  if (error) throw error;
  const challenges = (data || [])
    .filter(r => r.challenges)
    .map(r => ({ ...r.challenges, display_name: r.name }));
  const want = preferredId || cid || getSavedCid();
  const active = challenges.find(c => c.id === want) || challenges[0] || null;
  cid = active?.id ?? null;
  setSavedCid(cid);
  return { challenge: active, challenges, name: active?.display_name || '' };
}
const check = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
const defaultReminders = () => ({
  daily_enabled: false,
  daily_time: '20:30',
  weekly_enabled: false,
  weekly_day: 0,
  weekly_time: '19:00',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Los_Angeles',
});

export const store = {
  mode: 'live',
  needsAuth: true,
  async init() {
    const { data } = await sb.auth.getSession();
    if (!data.session) return { signedOut: true };
    uid = data.session.user.id;
    const r = await myChallenges();
    return { ...r, email: data.session.user.email || '' };
  },
  async signIn(email, password, create, inviteCode, name) {
    if (create) {
      const res = await sb.auth.signUp({ email, password, options: { data: { invite_code: inviteCode } } });
      if (res.error) throw new Error(/database error|invite/i.test(res.error.message) ? 'That invite code is not valid.' : res.error.message);
      if (!res.data.session) throw new Error('Check your email to confirm the account, then sign in.');
      try { await sb.rpc('join_challenge', { p_code: inviteCode, p_display_name: name }); } catch {}
    } else {
      const res = await sb.auth.signInWithPassword({ email, password });
      if (res.error) throw new Error(res.error.message);
    }
    return this.init();
  },
  async createChallenge(name, displayName, startDate, endDate) {
    const err = validateChallengeDates(startDate, endDate);
    if (err) throw new Error(err);
    const row = check(await sb.rpc('create_challenge', {
      p_name: name,
      p_display_name: displayName,
      p_start_date: startDate,
      p_end_date: endDate,
    }));
    cid = row.id; setSavedCid(cid); return row;
  },
  async joinChallenge(code, displayName) {
    const row = check(await sb.rpc('join_challenge', { p_code: code.trim().toUpperCase(), p_display_name: displayName }));
    cid = row.id; setSavedCid(cid); return row;
  },
  async listChallenges() {
    return myChallenges();
  },
  async selectChallenge(challengeId) {
    return myChallenges(challengeId);
  },
  async leaveChallenge(challengeId = cid) {
    check(await sb.rpc('leave_challenge', { p_challenge: challengeId }));
    if (cid === challengeId) { cid = null; setSavedCid(null); }
    return myChallenges();
  },
  async getChallenge() {
    const r = await myChallenges();
    return r.challenge;
  },
  async updateChallengeDates(startDate, endDate) {
    const err = validateChallengeDates(startDate, endDate);
    if (err) throw new Error(err);
    return check(await sb.rpc('update_challenge_dates', {
      p_challenge: cid,
      p_start_date: startDate,
      p_end_date: endDate,
    }));
  },
  async getDaily(from, to) {
    let q = sb.from('daily_entries').select('*').eq('challenge_id', cid).eq('user_id', uid);
    if (from) q = q.gte('day', from);
    if (to) q = q.lte('day', to);
    const rows = check(await q);
    return Object.fromEntries(rows.map(r => [r.day, r]));
  },
  async setDaily(day, f) {
    check(await sb.from('daily_entries').upsert({ challenge_id: cid, user_id: uid, day, workout: !!f.workout, reading: !!f.reading, water: !!f.water, meditation: !!f.meditation }));
  },
  async getWeekly() {
    const rows = check(await sb.from('weekly_steps').select('*').eq('challenge_id', cid).eq('user_id', uid));
    return Object.fromEntries(rows.map(r => [r.week_start, r.steps]));
  },
  async setWeekly(week, steps) {
    if (steps == null) check(await sb.from('weekly_steps').delete().eq('challenge_id', cid).eq('user_id', uid).eq('week_start', week));
    else check(await sb.from('weekly_steps').upsert({ challenge_id: cid, user_id: uid, week_start: week, steps }));
  },
  async leaderboard() {
    const rows = check(await sb.rpc('leaderboard', { p_challenge: cid }));
    return rows.map(r => ({ ...r, is_me: r.user_id === uid }));
  },
  async getChallengeHistory() {
    async function fetchAll(buildQuery) {
      const PAGE = 1000, out = [];
      for (let from = 0; from < 50000; from += PAGE) {
        const rows = check(await buildQuery().range(from, from + PAGE - 1));
        out.push(...rows);
        if (rows.length < PAGE) break;
      }
      return out;
    }
    const [daily, weekly] = await Promise.all([
      fetchAll(() => sb.from('daily_entries').select('user_id, day, workout, reading, water, meditation').eq('challenge_id', cid).order('day').order('user_id')),
      fetchAll(() => sb.from('weekly_steps').select('user_id, week_start, steps').eq('challenge_id', cid).order('week_start').order('user_id')),
    ]);
    return { daily, weekly };
  },
  async getMemberDetail(userId) {
    const [dRes, wRes] = await Promise.all([
      sb.from('daily_entries').select('*').eq('challenge_id', cid).eq('user_id', userId),
      sb.from('weekly_steps').select('*').eq('challenge_id', cid).eq('user_id', userId),
    ]);
    const dRows = check(dRes);
    const wRows = check(wRes);
    return {
      daily: Object.fromEntries(dRows.map(r => [r.day, r])),
      weekly: Object.fromEntries(wRows.map(r => [r.week_start, r.steps])),
    };
  },
  async getReminders() {
    const rows = check(await sb.from('reminder_prefs').select('*').eq('challenge_id', cid).eq('user_id', uid).limit(1));
    return rows && rows[0] ? { ...defaultReminders(), ...rows[0] } : defaultReminders();
  },
  async setReminders(r) {
    const row = {
      challenge_id: cid,
      user_id: uid,
      daily_enabled: !!r.daily_enabled,
      daily_time: r.daily_time || '20:30',
      weekly_enabled: !!r.weekly_enabled,
      weekly_day: Number(r.weekly_day ?? 0),
      weekly_time: r.weekly_time || '19:00',
      timezone: r.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Los_Angeles',
      updated_at: new Date().toISOString(),
    };
    const data = check(await sb.from('reminder_prefs').upsert(row).select().single());
    return { ...defaultReminders(), ...data };
  },
  async leave() { await sb.auth.signOut(); uid = cid = null; setSavedCid(null); },
};
