import { pathToFileURL } from 'node:url';
import { addDays, weekStart, parse, inChallengeDay, inChallengeWeek } from '../scoring.js';

const DOW_MAP = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function localNow(date = new Date(), timeZone = 'America/Los_Angeles') {
  let tz = timeZone || 'America/Los_Angeles';
  let fmt;
  try {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      hourCycle: 'h23',
    });
  } catch {
    tz = 'America/Los_Angeles';
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      hourCycle: 'h23',
    });
  }
  const parts = Object.fromEntries(fmt.formatToParts(date).map(p => [p.type, p.value]));
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return {
    dateStr: `${parts.year}-${parts.month}-${parts.day}`,
    timeStr: `${hour}:${parts.minute}`,
    dow: DOW_MAP[parts.weekday] ?? 0,
    timeZone: tz,
  };
}

export function shouldSendDaily(pref, challenge, nowParts, hasLoggedToday) {
  if (!pref?.daily_enabled || !challenge) return false;
  if (pref.last_daily_sent === nowParts.dateStr) return false;
  if (nowParts.timeStr < (pref.daily_time || '20:30')) return false;
  if (!inChallengeDay(nowParts.dateStr, challenge)) return false;
  return !hasLoggedToday;
}

export function targetWeeklyReminderWeek(pref, challenge, nowParts, loggedWeeksSet) {
  if (!pref?.weekly_enabled || !challenge) return null;
  if (nowParts.dow !== Number(pref.weekly_day ?? 0)) return null;
  if (nowParts.timeStr < (pref.weekly_time || '19:00')) return null;
  if (pref.last_weekly_sent === nowParts.dateStr) return null;

  const curWeek = weekStart(nowParts.dateStr);
  const prevWeek = addDays(curWeek, -7);

  // On Monday, prioritize reminding about the week that just finished yesterday if unlogged.
  if (nowParts.dow === 1 && inChallengeWeek(prevWeek, challenge) && !loggedWeeksSet.has(prevWeek)) {
    return prevWeek;
  }
  if (inChallengeWeek(curWeek, challenge) && !loggedWeeksSet.has(curWeek)) {
    return curWeek;
  }
  return null;
}

export function buildSupabaseHeaders(serviceRoleKey) {
  // Supabase's new sb_secret_... keys are not JWTs and must only be sent in the apikey header.
  // Legacy service_role JWT keys (eyJ...) require both apikey and Authorization: Bearer.
  return {
    apikey: serviceRoleKey,
    'Content-Type': 'application/json',
    ...(serviceRoleKey.startsWith('sb_secret_') ? {} : { Authorization: `Bearer ${serviceRoleKey}` }),
  };
}

const fmtShort = s => parse(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const sanitizeLog = msg => String(msg || '').replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[redacted-email]');

function makeClient(supabaseUrl, serviceRoleKey) {
  const base = supabaseUrl.replace(/\/$/, '');
  const headers = buildSupabaseHeaders(serviceRoleKey);
  return {
    async rest(path, opts = {}) {
      const res = await fetch(`${base}/rest/v1/${path}`, {
        ...opts,
        headers: { ...headers, ...(opts.headers || {}) },
      });
      if (!res.ok) throw new Error(`Supabase REST ${path.split('?')[0]} (${res.status}): ${sanitizeLog(await res.text())}`);
      return res.status === 204 ? null : res.json();
    },
    async authUser(userId) {
      const res = await fetch(`${base}/auth/v1/admin/users/${encodeURIComponent(userId)}`, { headers });
      if (!res.ok) throw new Error(`Supabase Auth lookup failed (${res.status})`);
      return res.json();
    },
  };
}

function buildDailyEmail(name, challengeName, dateStr, appUrl) {
  const label = fmtShort(dateStr);
  const subject = `Daily reminder: log your challenges for ${label}`;
  const text = `Hi ${name},\n\nDon't forget to log today's daily challenges (${label}) for ${challengeName}.\n\nOpen Step Challenge: ${appUrl}\n\nYou can adjust or turn off email reminders anytime in the Me tab.`;
  const html = `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:480px;color:#14231a;line-height:1.5">
    <h2 style="color:#14532d;margin:0 0 12px">Daily Challenge Reminder</h2>
    <p>Hi ${esc(name)},</p>
    <p>Don't forget to log your daily challenges for <b>${esc(label)}</b> in <b>${esc(challengeName)}</b>.</p>
    <p style="margin:20px 0"><a href="${esc(appUrl)}" style="display:inline-block;background:#14532d;color:#fefce8;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:700">Log today's challenges</a></p>
    <p style="color:#66705f;font-size:13px">Manage or turn off email reminders in the Me tab.</p>
  </div>`;
  return { subject, text, html };
}

function buildWeeklyEmail(name, challengeName, weekStartStr, appUrl) {
  const range = `${fmtShort(weekStartStr)} – ${fmtShort(addDays(weekStartStr, 6))}`;
  const subject = `Weekly reminder: enter your steps for ${range}`;
  const text = `Hi ${name},\n\nTime to log your weekly step total for ${range} in ${challengeName}.\n\nOpen Step Challenge: ${appUrl}\n\nYou can adjust or turn off email reminders anytime in the Me tab.`;
  const html = `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:480px;color:#14231a;line-height:1.5">
    <h2 style="color:#14532d;margin:0 0 12px">Weekly Steps Reminder</h2>
    <p>Hi ${esc(name)},</p>
    <p>Don't forget to enter your weekly step total for <b>${esc(range)}</b> in <b>${esc(challengeName)}</b>.</p>
    <p style="margin:20px 0"><a href="${esc(appUrl)}" style="display:inline-block;background:#14532d;color:#fefce8;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:700">Enter weekly steps</a></p>
    <p style="color:#66705f;font-size:13px">Manage or turn off email reminders in the Me tab.</p>
  </div>`;
  return { subject, text, html };
}

export async function run() {
  const dryRun = process.argv.includes('--dry-run');
  const supabaseUrl = (process.env.SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const gmailUser = (process.env.GMAIL_USER || '').trim();
  const gmailPass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  const appUrl = (process.env.APP_URL || '').trim() || 'https://mflanag.github.io/step-challenge/';

  const missing = [];
  if (!supabaseUrl) missing.push('SUPABASE_URL');
  if (!serviceKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  if (!dryRun && !gmailUser) missing.push('GMAIL_USER');
  if (!dryRun && !gmailPass) missing.push('GMAIL_APP_PASSWORD');
  if (missing.length) {
    console.log(`::warning::Skipping email reminders because required secrets/variables are not configured: ${missing.join(', ')}`);
    return;
  }

  let mailer = null;
  async function sendEmail({ to, subject, text, html }) {
    if (dryRun) {
      console.log(`[dry-run] Would send email: "${subject}"`);
      return;
    }
    if (!mailer) {
      const { default: nodemailer } = await import('nodemailer');
      mailer = nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        auth: { user: gmailUser, pass: gmailPass },
      });
    }
    await mailer.sendMail({
      from: `Step Challenge <${gmailUser}>`,
      to,
      subject,
      text,
      html,
    });
  }

  const sb = makeClient(supabaseUrl, serviceKey);
  const prefs = await sb.rest('reminder_prefs?or=(daily_enabled.eq.true,weekly_enabled.eq.true)&select=*,challenges(id,name,start_date,end_date)');

  const now = new Date();
  const emailCache = new Map();
  let dailySent = 0, weeklySent = 0, errors = 0;

  async function getUserEmail(userId) {
    if (!emailCache.has(userId)) {
      const u = await sb.authUser(userId);
      emailCache.set(userId, u?.email || '');
    }
    return emailCache.get(userId);
  }

  for (const pref of prefs || []) {
    const ch = pref.challenges;
    if (!ch) continue;
    const tag = `user ${pref.user_id.slice(0, 8)} in "${ch.name}"`;
    const nowParts = localNow(now, pref.timezone);

    const dailyReasons = [];
    if (!pref.daily_enabled) dailyReasons.push('disabled');
    else {
      if (pref.last_daily_sent === nowParts.dateStr) dailyReasons.push(`already sent ${pref.last_daily_sent}`);
      if (nowParts.timeStr < (pref.daily_time || '20:30')) dailyReasons.push(`time ${nowParts.timeStr} < ${pref.daily_time || '20:30'}`);
      if (!inChallengeDay(nowParts.dateStr, ch)) dailyReasons.push(`outside ${ch.start_date}..${ch.end_date || 'open'}`);
    }
    const dailyCandidate = dailyReasons.length === 0;

    const weeklyReasons = [];
    if (!pref.weekly_enabled) weeklyReasons.push('disabled');
    else {
      if (nowParts.dow !== Number(pref.weekly_day ?? 0)) weeklyReasons.push(`dow ${nowParts.dow} != ${pref.weekly_day}`);
      if (nowParts.timeStr < (pref.weekly_time || '19:00')) weeklyReasons.push(`time ${nowParts.timeStr} < ${pref.weekly_time || '19:00'}`);
      if (pref.last_weekly_sent === nowParts.dateStr) weeklyReasons.push(`already sent ${pref.last_weekly_sent}`);
    }
    const weeklyCandidate = weeklyReasons.length === 0;

    if (!dailyCandidate && !weeklyCandidate) {
      console.log(`Skipping ${tag} (${nowParts.dateStr} ${nowParts.timeStr} ${nowParts.timeZone}) — daily: ${dailyReasons.join(', ')}; weekly: ${weeklyReasons.join(', ')}.`);
      continue;
    }

    try {
      const [memberRows, to] = await Promise.all([
        sb.rest(`members?challenge_id=eq.${encodeURIComponent(pref.challenge_id)}&user_id=eq.${encodeURIComponent(pref.user_id)}&select=name&limit=1`),
        getUserEmail(pref.user_id),
      ]);
      if (!memberRows?.length) {
        console.log(`Skipping ${tag}: no longer a member.`);
        continue;
      }
      const name = memberRows[0].name || 'there';
      if (!to) continue;

      if (dailyCandidate) {
        const dRows = await sb.rest(
          `daily_entries?challenge_id=eq.${encodeURIComponent(pref.challenge_id)}&user_id=eq.${encodeURIComponent(pref.user_id)}&day=eq.${encodeURIComponent(nowParts.dateStr)}&select=day&limit=1`
        );
        if (shouldSendDaily(pref, ch, nowParts, dRows.length > 0)) {
          const msg = buildDailyEmail(name, ch.name, nowParts.dateStr, appUrl);
          await sendEmail({ to, ...msg });
          if (!dryRun) {
            await sb.rest(
              `reminder_prefs?challenge_id=eq.${encodeURIComponent(pref.challenge_id)}&user_id=eq.${encodeURIComponent(pref.user_id)}`,
              { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ last_daily_sent: nowParts.dateStr }) }
            );
          }
          console.log(`Sent daily email to ${tag} for ${nowParts.dateStr}.`);
          dailySent++;
        } else {
          console.log(`Skipping daily for ${tag}: already logged ${nowParts.dateStr}.`);
        }
      }

      if (weeklyCandidate) {
        const wRows = await sb.rest(
          `weekly_steps?challenge_id=eq.${encodeURIComponent(pref.challenge_id)}&user_id=eq.${encodeURIComponent(pref.user_id)}&select=week_start`
        );
        const loggedWeeks = new Set((wRows || []).map(r => r.week_start));
        const targetWeek = targetWeeklyReminderWeek(pref, ch, nowParts, loggedWeeks);
        if (targetWeek) {
          const msg = buildWeeklyEmail(name, ch.name, targetWeek, appUrl);
          await sendEmail({ to, ...msg });
          if (!dryRun) {
            await sb.rest(
              `reminder_prefs?challenge_id=eq.${encodeURIComponent(pref.challenge_id)}&user_id=eq.${encodeURIComponent(pref.user_id)}`,
              { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ last_weekly_sent: nowParts.dateStr }) }
            );
          }
          console.log(`Sent weekly email to ${tag} for week of ${targetWeek}.`);
          weeklySent++;
        } else {
          console.log(`Skipping weekly for ${tag}: week already logged or outside challenge.`);
        }
      }
    } catch (e) {
      errors++;
      console.error(`Error processing ${tag}:`, sanitizeLog(e.message));
    }
  }

  console.log(`Checked ${(prefs || []).length} reminder preference(s); sent ${dailySent} daily and ${weeklySent} weekly email(s).`);
  if (errors > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch(e => { console.error(sanitizeLog(e?.message || e)); process.exitCode = 1; });
}
