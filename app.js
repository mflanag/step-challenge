import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { DAILY, MAX_DAILY, MAX_WEEKLY_STEPS, PENALTY, stepPoints, dailyPoints, nextTier, today, addDays, weekStart, parse, TIERS, inChallengeDay, inChallengeWeek, isValidDay, isValidWeek, clampDay, firstChallengeWeek, challengeWeeks, challengeMonths, challengeDailyWeeks, sumEntries, buildPointsSeries, validateChallengeDates } from './scoring.js';

const live = !!(SUPABASE_URL && SUPABASE_ANON_KEY);
const { store } = await import(live ? './store-supabase.js' : './store-local.js');

// ---------- tiny helpers ----------
const $app = document.getElementById('app');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = n => Number(n).toLocaleString('en-US');
const sgn = n => (n > 0 ? '+' : '') + n;
const fmtShort = s => parse(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const challengeRange = ch => ch?.start_date
  ? (ch.end_date ? `${fmtShort(ch.start_date)} – ${fmtShort(ch.end_date)}` : `Started ${fmtShort(ch.start_date)}`)
  : '';
const fmtK = n => n >= 1000 ? (n / 1000).toFixed(n % 1000 === 0 ? 0 : 1) + 'k' : String(n);
const HABIT_COLORS = { workout: '#14532d', reading: '#2e8b57', water: '#2563eb', meditation: '#ea580c' };
const LINE_COLORS = ['#14532d', '#ea580c', '#2563eb', '#9333ea', '#0d9488', '#dc2626', '#ca8a04', '#db2777', '#4f46e5', '#475569'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON_SUN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const localTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Los_Angeles'; } catch { return 'America/Los_Angeles'; } };
const defaultReminders = () => ({ daily_enabled: false, daily_time: '20:30', weekly_enabled: false, weekly_day: 0, weekly_time: '19:00', timezone: localTz() });
const ICON = {
  today: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16M9 15l2 2 4-4"/></svg>',
  steps: '<svg viewBox="0 0 24 24"><path d="M5 18c0-4 2-6 4-6s3 1 3 4-1 4-3 4-4-.5-4-2zM13 9c0-3 1.5-5 3.5-5S20 6 20 9s-2 5-3.5 5S13 12 13 9z"/></svg>',
  board: '<svg viewBox="0 0 24 24"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3"/></svg>',
  me: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.5-6 8-6s8 2 8 6"/></svg>',
};

const S = { invite: (new URLSearchParams(location.search).get('invite') || '').trim().toUpperCase(), authMode: null, pendingName: '', createStart: today(), createEnd: addDays(today(), 27), editModal: null, chalModal: null, memberView: null, prevWeeksOpen: null, draft: {}, stepDraft: {}, tab: 'today', day: today(), user: null, email: '', challenge: null, challenges: [], daily: {}, weekly: {}, reminders: defaultReminders(), board: null, history: null, focusUser: null, mode: 'join', err: '', loading: false };

function toast(msg) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 1600);
}
async function guard(fn) {
  try { S.err = ''; await fn(); } catch (e) { S.err = e.message || 'Something went wrong'; toast(S.err); }
  render();
}

// ---------- boot ----------
async function applyChallengeState(r) {
  S.challenge = r.challenge || null;
  S.challenges = r.challenges || (r.challenge ? [r.challenge] : []);
  if (r.name) S.user = r.name;
}
async function handlePendingInvite() {
  if (!S.invite || S.stage !== 'app') return;
  const code = S.invite;
  S.invite = '';
  const match = S.challenges.find(c => c.code?.toUpperCase() === code);
  if (match) {
    if (match.id !== S.challenge?.id) {
      const r = await store.selectChallenge(match.id);
      await applyChallengeState(r);
      await loadAll();
    }
    return;
  }
  S.tab = 'me';
  S.chalModal = { type: 'join', name: S.user || S.pendingName || '', code, err: '', saving: false };
}
async function boot() {
  $app.innerHTML = '<main><div class="skel"></div><div class="skel"></div><div class="skel"></div></main>';
  try {
    const r = await store.init();
    if (r.signedOut) { S.stage = 'auth'; }
    else if (!r.challenge) { S.email = r.email || ''; S.challenges = []; S.stage = 'join'; }
    else {
      await applyChallengeState(r);
      S.email = r.email || '';
      S.stage = 'app';
      await loadAll();
      await handlePendingInvite();
    }
  } catch (e) { S.stage = 'auth'; S.err = e.message; }
  render();
}
async function loadAll(refreshChallenge = false) {
  if (refreshChallenge) {
    const r = await store.listChallenges();
    await applyChallengeState(r);
    if (!S.challenge) { S.stage = 'join'; return; }
  }
  S.day = clampDay(S.day, S.challenge);
  [S.daily, S.weekly, S.reminders] = await Promise.all([
    store.getDaily(),
    store.getWeekly(),
    store.getReminders().catch(() => S.reminders),
  ]);
}

// ---------- views ----------
function viewAuth() {
  const up = (S.authMode || (S.invite ? 'up' : 'in')) === 'up';
  return `<div class="hero"><h1>Step Challenge</h1><p class="muted">${up ? (S.invite ? 'You have been invited. Create your account to join.' : 'Accounts are invite-only. Enter the invite code a friend sent you.') : 'Sign in to see the leaderboard.'}</p></div>
  <main style="padding-top:0"><form id="authForm" class="card" data-up="${up}">
    ${up ? `<label for="inv">Invite code</label><input id="inv" type="text" maxlength="40" autocapitalize="characters" value="${esc(S.invite)}" required data-testid="input-invite">
    <label for="nm">Your name</label><input id="nm" type="text" maxlength="24" autocomplete="given-name" value="${esc(S.pendingName)}" required data-testid="input-signup-name">` : ''}
    <label for="em">Email</label><input id="em" type="email" autocomplete="email" required>
    <label for="pw">Password</label><input id="pw" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" minlength="6" required>
    ${S.err ? `<div class="err" role="alert">${esc(S.err)}</div>` : ''}
    <button class="btn" data-testid="btn-auth-submit">${up ? 'Create account' : 'Sign in'}</button>
    <button class="btn alt" type="button" id="switchMode" data-testid="btn-auth-switch">${up ? 'I already have an account' : 'I have an invite code'}</button>
  </form></main>`;
}
function viewJoin() {
  const create = S.mode === 'create';
  return `${live ? '' : '<div class="demo">Demo mode: data stays on this device and the other players are samples.</div>'}
  <div class="hero"><h1>Step Challenge</h1><p class="muted">Join your friends with an invite code, or start a new challenge.</p></div>
  <main style="padding-top:0"><div class="seg" role="group" aria-label="Join or create">
    <button data-mode="join" aria-pressed="${!create}" data-testid="seg-join">Join</button>
    <button data-mode="create" aria-pressed="${create}" data-testid="seg-create">Create</button></div>
  <form id="joinForm" class="card">
    <label for="dn">Your name</label><input id="dn" type="text" maxlength="24" autocomplete="given-name" value="${esc(S.pendingName)}" required data-testid="input-name">
    ${create ? `<label for="cn">Challenge name</label><input id="cn" type="text" maxlength="40" value="Friends Step Challenge" required>
    <div class="grid2">
      <div><label for="sd">Start date</label><input id="sd" type="date" value="${esc(S.createStart)}" required data-testid="input-start-date"></div>
      <div><label for="ed">End date</label><input id="ed" type="date" value="${esc(S.createEnd)}" min="${esc(S.createStart)}" required data-testid="input-end-date"></div>
    </div>`
             : `<label for="cc">Invite code</label><input id="cc" type="text" maxlength="12" autocapitalize="characters" value="${esc(S.invite)}" ${live ? 'required' : 'placeholder="Any code works in demo"'} data-testid="input-code">`}
    ${S.err ? `<div class="err" role="alert">${esc(S.err)}</div>` : ''}
    <button class="btn" data-testid="btn-continue">${create ? 'Create challenge' : 'Join challenge'}</button>
  </form>${live ? '<button class="btn alt" id="signout">Sign out</button>' : ''}</main>`;
}

function weekDaysTotal(ws) {
  let t = 0;
  for (let i = 0; i < 7; i++) {
    const dd = addDays(ws, i);
    if (inChallengeDay(dd, S.challenge)) t += dailyPoints(S.daily[dd]);
  }
  return t;
}
function viewToday() {
  const now = today();
  const minDay = S.challenge?.start_date || null;
  const maxDay = S.challenge?.end_date && S.challenge.end_date < now ? S.challenge.end_date : now;
  const notStarted = !!(minDay && now < minDay);
  const ended = !!(S.challenge?.end_date && now > S.challenge.end_date);
  S.day = clampDay(S.day, S.challenge, now);
  const canEdit = isValidDay(S.day, S.challenge, now);
  const ws = weekStart(S.day);
  const prevWeekDisabled = notStarted || !!(minDay && ws <= weekStart(minDay));
  const nextWeekDisabled = notStarted || ws >= weekStart(maxDay);
  const saved = S.daily[S.day]; const f = S.draft[S.day] || saved || {}; const pts = dailyPoints(f);
  const dirty = !!S.draft[S.day] && DAILY.some(c => !!S.draft[S.day][c.key] !== !!(saved || {})[c.key]);
  const btn = !canEdit ? [notStarted ? 'Not open yet' : 'Outside challenge', 'disabled']
    : !saved ? ['Submit day', '']
    : dirty ? ['Update day', '']
    : ['Submitted ✓', 'disabled'];
  const d = parse(S.day); const isToday = S.day === now;
  const label = isToday ? 'Today' : S.day === addDays(now, -1) ? 'Yesterday' : d.toLocaleDateString('en-US', { weekday: 'long' });
  const fm = x => parse(x).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const weekLabel = ws === weekStart(now) ? `This week · ${fm(ws)} – ${fm(addDays(ws, 6))}` : `${fm(ws)} – ${fm(addDays(ws, 6))}`;
  const notice = notStarted
    ? `<div class="card notice" data-testid="challenge-notice">Starts <b>${fmtShort(minDay)}</b>. Daily logging opens once the challenge begins.</div>`
    : ended
    ? `<div class="card notice" data-testid="challenge-notice">Challenge ended <b>${fmtShort(S.challenge.end_date)}</b>. You can still update days within the challenge.</div>`
    : '';
  return `${notice}<div class="daynav">
    <button class="iconbtn" id="prevWeek" aria-label="Previous week" data-testid="btn-prev-week" ${prevWeekDisabled ? 'disabled' : ''}>‹</button>
    <div class="t"><b>${label}, ${fm(S.day)}</b><span class="muted">${weekLabel}</span></div>
    <button class="iconbtn" id="nextWeek" aria-label="Next week" data-testid="btn-next-week" ${nextWeekDisabled ? 'disabled' : ''}>›</button></div>
  <div class="daycircles" role="group" aria-label="Days of the week">${MON_SUN.map((abbr, i) => {
    const dd = addDays(ws, i);
    const valid = isValidDay(dd, S.challenge, now);
    const selected = dd === S.day;
    const done = inChallengeDay(dd, S.challenge) && dailyPoints(S.daily[dd]) > 0;
    const isNow = dd === now;
    return `<button type="button" class="daydot${selected ? ' sel' : ''}${done ? ' done' : ''}${isNow ? ' now' : ''}" data-day="${dd}" ${valid ? '' : 'disabled'} aria-pressed="${selected}" aria-label="${abbr}, ${fm(dd)}" data-testid="day-${dd}">${abbr}</button>`;
  }).join('')}</div>
  ${DAILY.map(c => `<button class="chal" data-key="${c.key}" aria-pressed="${!!f[c.key]}" ${canEdit ? '' : 'disabled'} data-testid="daily-${c.key}">
      <span class="box" aria-hidden="true">✓</span><span class="grow"><b>${c.label}</b><span class="muted">${c.hint}</span></span><span class="pts num">+${c.pts}</span></button>`).join('')}
  <div class="total"><span class="muted">Points for this day</span><b class="num" data-testid="day-total">${pts}<span class="muted" style="font-size:14px;font-weight:500"> / ${MAX_DAILY}</span></b></div>
  <button class="btn" id="submitDay" ${btn[1]} data-testid="btn-submit-day" style="margin:0 0 var(--s4)${btn[1] ? ';opacity:.6' : ''}">${btn[0]}</button>
  <div class="card"><div class="weekhead"><b>Week of ${parse(ws).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</b><span class="muted num">${weekDaysTotal(ws)} challenge pts</span></div>
    <div class="row" aria-label="Daily completion">${[0, 1, 2, 3, 4, 5, 6].map(i => {
      const dd = addDays(ws, i); const inRange = inChallengeDay(dd, S.challenge); const p = inRange ? dailyPoints(S.daily[dd]) : 0; const valid = isValidDay(dd, S.challenge, now);
      return `<div class="grow" style="text-align:center"><div class="muted" style="font-size:11px${valid ? '' : ';opacity:.45'}">${'MTWTFSS'[i]}</div><div style="height:6px;border-radius:9px;margin-top:4px;background:${p ? 'var(--green-2)' : 'var(--line)'};opacity:${p ? .35 + .65 * p / MAX_DAILY : valid ? 1 : .35}"></div></div>`;
    }).join('')}</div></div>`;
}

function stepBtnState(ws, raw) {
  const saved = S.weekly[ws];
  const has = saved != null;
  const trimmed = String(raw ?? '').trim();
  if (!has) return ['Submit', ''];
  if (trimmed !== String(saved)) return ['Update', ''];
  return ['Submitted ✓', 'disabled'];
}

function viewSteps() {
  const now = today();
  const cur = weekStart(now);
  const weeks = challengeWeeks(S.challenge, now);
  const topMin = TIERS[0].min;
  const lowMin = TIERS[TIERS.length - 1].min;
  const renderWeekCard = ws => {
    const v = S.weekly[ws]; const has = v != null; const p = has ? stepPoints(v) : null;
    const raw = S.stepDraft[ws] !== undefined ? S.stepDraft[ws] : (has ? String(v) : '');
    const btn = stepBtnState(ws, raw);
    const end = addDays(ws, 6); const fm = x => parse(x).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const nt = has ? nextTier(v) : null;
    return `<div class="card" data-week="${ws}"><div class="weekhead"><b>${ws === cur ? 'This week' : fm(ws) + ' – ' + fm(end)}</b>
      <span class="badge ${!has ? 'none' : p < 0 ? 'neg' : ''}" data-testid="steps-badge-${ws}">${has ? sgn(p) + ' pts' : 'Not entered'}</span></div>
      ${ws === cur ? `<div class="muted" style="margin-bottom:8px">${fm(ws)} – ${fm(end)}</div>` : ''}
      <div class="row"><input type="number" inputmode="numeric" min="0" max="${MAX_WEEKLY_STEPS}" step="1" placeholder="Weekly total" value="${esc(raw)}" aria-label="Steps for week of ${fm(ws)}" data-testid="steps-${ws}">
      <button class="btn sm" data-save="${ws}" ${btn[1]} style="${btn[1] ? 'opacity:.6' : ''}">${btn[0]}</button></div>
      ${has ? `<div class="bar ${p < 0 ? 'low' : ''}" style="margin-top:12px"><i style="width:${Math.min(100, v * 100 / topMin)}%"></i></div>
      <div class="muted" style="margin-top:6px">${nt ? `${nf(nt.remaining)} more steps for +${nt.pts} pts` : 'Top tier reached'}</div>` : ''}</div>`;
  };
  let rows = '';
  if (!weeks.length) {
    const first = firstChallengeWeek(S.challenge);
    const rangeTxt = challengeRange(S.challenge);
    const msg = first
      ? `First eligible week begins <b>${fmtShort(first)}</b>. Weekly steps open once that week starts.`
      : `No full Monday–Sunday weeks fall within this challenge's dates${rangeTxt ? ` (${esc(rangeTxt)})` : ''}.`;
    rows = `<div class="card" data-testid="steps-empty"><p class="muted" style="margin:0">${msg}</p></div>`;
  } else {
    const hasCur = weeks[0] === cur;
    const prevWeeks = hasCur ? weeks.slice(1) : weeks;
    const curHtml = hasCur ? renderWeekCard(cur) : '';
    let prevHtml = '';
    if (prevWeeks.length) {
      const open = S.prevWeeksOpen === null ? !hasCur : S.prevWeeksOpen;
      const unlogged = prevWeeks.filter(ws => S.weekly[ws] == null).length;
      const sub = `${prevWeeks.length} ${prevWeeks.length === 1 ? 'week' : 'weeks'} · ${unlogged ? `${unlogged} not entered` : 'all logged'}`;
      prevHtml = `<button type="button" class="collapse-btn" id="togglePrevWeeks" aria-expanded="${open}" data-testid="btn-prev-weeks">
        <span class="grow"><b>Previous weeks</b><span class="muted" style="display:block;font-size:13px">${sub}</span></span>
        <span class="chev${open ? ' open' : ''}" aria-hidden="true">›</span>
      </button>${open ? `<div class="prev-weeks" data-testid="prev-weeks-list">${prevWeeks.map(renderWeekCard).join('')}</div>` : ''}`;
    }
    rows = curHtml + prevHtml;
  }
  const asc = [...TIERS].reverse();
  const segColors = ['#e05a47', '#86c598', '#4fa36b', '#1f7a43', '#14532d'];
  const segs = [
    { top: `<${fmtK(lowMin)}`, pts: PENALTY, neg: true, color: segColors[0], aria: `Under ${nf(lowMin)} steps: ${PENALTY} points` },
    ...asc.map((t, i) => ({
      top: `${fmtK(t.min)}${i === asc.length - 1 ? '+' : ''}`,
      pts: t.pts,
      neg: false,
      color: segColors[Math.min(i + 1, segColors.length - 1)],
      aria: `${nf(t.min)}+ steps: +${t.pts} points`,
    })),
  ];
  const dailyRange = `${fmtK(Math.round(lowMin / 7))}–${fmtK(Math.round(topMin / 7))} / day`;
  const tierCard = `<div class="card tier-card" data-testid="step-tiers">
    <div class="weekhead" style="margin-bottom:var(--s3)"><b>Weekly step tiers</b><span class="muted num" style="font-size:12px">${dailyRange}</span></div>
    <div class="tier-scale" style="grid-template-columns:repeat(${segs.length},1fr)" role="list" aria-label="Weekly step scoring tiers">
      ${segs.map(s => `<div class="tier-seg" role="listitem" aria-label="${esc(s.aria)}">
        <span class="tier-lbl num">${esc(s.top)}</span>
        <span class="tier-bar" style="background:${s.color}"></span>
        <span class="tier-pts num${s.neg ? ' neg' : ''}">${sgn(s.pts)}</span>
      </div>`).join('')}
    </div>
  </div>`;
  return `${tierCard}${rows}`;
}

function fmtMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

function renderDailyPie(daily, m) {
  const now = today();
  const scope = m.dailyScope || 'all';
  const months = challengeMonths(S.challenge, now);
  const weeks = challengeDailyWeeks(S.challenge, now);
  const selMonth = months.includes(m.dailyMonth) ? m.dailyMonth : (months[0] || null);
  const selWeek = weeks.includes(m.dailyWeek) ? m.dailyWeek : (weeks[0] || null);
  m.dailyMonth = selMonth;
  m.dailyWeek = selWeek;

  const fm = x => parse(x).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const curWs = weekStart(now);
  const matchesScope = day => {
    if (!inChallengeDay(day, S.challenge)) return false;
    if (scope === 'month') return !!selMonth && day.startsWith(selMonth + '-');
    if (scope === 'week') return !!selWeek && day >= selWeek && day <= addDays(selWeek, 6);
    return true;
  };

  const counts = Object.fromEntries(DAILY.map(h => [h.key, 0]));
  for (const [day, flags] of Object.entries(daily || {})) {
    if (!flags || !matchesScope(day)) continue;
    for (const h of DAILY) if (flags[h.key]) counts[h.key]++;
  }
  const items = DAILY.map(h => ({
    ...h,
    count: counts[h.key],
    totalPts: counts[h.key] * h.pts,
    color: HABIT_COLORS[h.key] || '#14532d',
  }));
  const totalPts = items.reduce((a, x) => a + x.totalPts, 0);
  const nonZero = items.filter(x => x.totalPts > 0);

  let svgBody = '';
  if (totalPts === 0) {
    svgBody = `<circle cx="110" cy="110" r="94" fill="var(--line)"/>
      <circle cx="110" cy="110" r="56" fill="var(--surface)"/>
      <text x="110" y="110" text-anchor="middle" dominant-baseline="central" fill="var(--muted)" font-size="15" font-weight="700">0 pts</text>`;
  } else if (nonZero.length === 1) {
    const only = nonZero[0];
    svgBody = `<circle cx="110" cy="110" r="94" fill="${only.color}"/>
      <text x="110" y="110" text-anchor="middle" dominant-baseline="central" fill="#fff" font-size="18" font-weight="700">${only.totalPts} pts</text>`;
  } else {
    const cx = 110, cy = 110, r = 94;
    let angle = -Math.PI / 2;
    const slices = [];
    const labels = [];
    for (const item of nonZero) {
      const frac = item.totalPts / totalPts;
      const sweep = frac * Math.PI * 2;
      const end = angle + sweep;
      const x1 = cx + r * Math.cos(angle), y1 = cy + r * Math.sin(angle);
      const x2 = cx + r * Math.cos(end), y2 = cy + r * Math.sin(end);
      const largeArc = sweep > Math.PI ? 1 : 0;
      slices.push(`<path d="M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z" fill="${item.color}" stroke="#fffdf7" stroke-width="2"><title>${esc(item.label)}: ${item.totalPts} pts</title></path>`);
      if (frac >= 0.065) {
        const mid = angle + sweep / 2;
        const lr = r * 0.62;
        const lx = cx + lr * Math.cos(mid), ly = cy + lr * Math.sin(mid);
        const text = frac >= 0.14 ? `${item.totalPts} pts` : `${item.totalPts}`;
        labels.push(`<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" dominant-baseline="central" fill="#fff" font-size="13" font-weight="700">${text}</text>`);
      }
      angle = end;
    }
    svgBody = slices.join('') + labels.join('');
  }

  const legend = items.map(item => {
    const pct = totalPts ? Math.round((item.totalPts / totalPts) * 100) : 0;
    return `<div class="legend-row">
      <span class="swatch" style="background:${item.color}"></span>
      <span class="grow"><b>${esc(item.label)}</b><span class="muted"> · ${item.count} ${item.count === 1 ? 'day' : 'days'}${totalPts ? ` (${pct}%)` : ''}</span></span>
      <span class="num" style="font-weight:700">${item.totalPts} pts</span>
    </div>`;
  }).join('');

  let picker = '';
  if (scope === 'month') {
    if (months.length) {
      const idx = months.indexOf(selMonth);
      picker = `<div class="period-nav">
        <button type="button" class="iconbtn sm-icon" id="dailyPeriodOlder" aria-label="Previous month" ${idx >= months.length - 1 ? 'disabled' : ''}>‹</button>
        <select id="dailyPeriodSelect" aria-label="Select month" data-testid="select-daily-month">${months.map(ym => `<option value="${ym}" ${ym === selMonth ? 'selected' : ''}>${esc(fmtMonth(ym))}</option>`).join('')}</select>
        <button type="button" class="iconbtn sm-icon" id="dailyPeriodNewer" aria-label="Next month" ${idx <= 0 ? 'disabled' : ''}>›</button>
      </div>`;
    } else {
      picker = '<div class="muted" style="font-size:13px;margin-bottom:var(--s2)">Challenge has not started yet.</div>';
    }
  } else if (scope === 'week') {
    if (weeks.length) {
      const idx = weeks.indexOf(selWeek);
      picker = `<div class="period-nav">
        <button type="button" class="iconbtn sm-icon" id="dailyPeriodOlder" aria-label="Previous week" ${idx >= weeks.length - 1 ? 'disabled' : ''}>‹</button>
        <select id="dailyPeriodSelect" aria-label="Select week" data-testid="select-daily-week">${weeks.map(ws => `<option value="${ws}" ${ws === selWeek ? 'selected' : ''}>${esc(fm(ws) + ' – ' + fm(addDays(ws, 6)) + (ws === curWs ? ' (This week)' : ''))}</option>`).join('')}</select>
        <button type="button" class="iconbtn sm-icon" id="dailyPeriodNewer" aria-label="Next week" ${idx <= 0 ? 'disabled' : ''}>›</button>
      </div>`;
    } else {
      picker = '<div class="muted" style="font-size:13px;margin-bottom:var(--s2)">Challenge has not started yet.</div>';
    }
  }

  return `<div class="card" data-testid="member-daily-pie">
    <div class="weekhead"><h2 style="margin:0">Daily challenges</h2><span class="muted num">${totalPts} pts</span></div>
    <div class="seg seg3" role="group" aria-label="Daily challenge timeframe">
      <button type="button" data-dscope="all" aria-pressed="${scope === 'all'}" data-testid="dscope-all">All</button>
      <button type="button" data-dscope="month" aria-pressed="${scope === 'month'}" data-testid="dscope-month">Month</button>
      <button type="button" data-dscope="week" aria-pressed="${scope === 'week'}" data-testid="dscope-week">Week</button>
    </div>
    ${picker}
    <div class="pie-wrap"><svg viewBox="0 0 220 220" class="pie-svg" role="img" aria-label="Daily challenge points pie chart">${svgBody}</svg></div>
    <div class="legend">${legend}</div>
  </div>`;
}

function renderStepsBar(weekly) {
  const now = today();
  const baseWeeks = challengeWeeks(S.challenge, now);
  const weekSet = new Set(baseWeeks);
  for (const [ws, steps] of Object.entries(weekly || {})) {
    if (steps != null && inChallengeWeek(ws, S.challenge)) weekSet.add(ws);
  }
  const weeks = [...weekSet].sort();
  if (!weeks.length) {
    return `<div class="card" data-testid="member-steps-bar">
      <h2 style="margin:0 0 var(--s2)">Weekly steps over time</h2>
      <p class="muted" style="margin:0">No eligible challenge weeks yet.</p>
    </div>`;
  }

  const lowGoal = TIERS[TIERS.length - 1].min;
  const topGoal = TIERS[0].min;
  const maxLogged = Math.max(0, ...weeks.map(ws => weekly?.[ws] || 0));
  const maxVal = Math.max(topGoal + 5000, Math.ceil((maxLogged * 1.15) / 5000) * 5000);

  const padL = 38, padR = 12, padT = 24, padB = 42, plotH = 148;
  const H = padT + plotH + padB;
  const colW = 58;
  const W = Math.max(320, padL + padR + weeks.length * colW);
  const stepW = (W - padL - padR) / weeks.length;
  const barW = Math.min(34, Math.max(18, Math.floor(stepW - 14)));
  const yOf = v => padT + plotH - (v / maxVal) * plotH;
  const yBase = padT + plotH;
  const yLow = yOf(lowGoal);
  const yTop = yOf(topGoal);

  const refs = `
    <line x1="${padL}" y1="${yBase}" x2="${W - padR}" y2="${yBase}" stroke="var(--line)" stroke-width="1.5"/>
    <text x="${padL - 6}" y="${yBase}" text-anchor="end" dominant-baseline="central" fill="var(--muted)" font-size="10">0</text>
    <line x1="${padL}" y1="${yLow.toFixed(1)}" x2="${W - padR}" y2="${yLow.toFixed(1)}" stroke="var(--orange)" stroke-width="1" stroke-dasharray="4 3" opacity=".65"/>
    <text x="${padL - 6}" y="${yLow.toFixed(1)}" text-anchor="end" dominant-baseline="central" fill="var(--orange)" font-size="10" font-weight="700">${fmtK(lowGoal)}</text>
    <line x1="${padL}" y1="${yTop.toFixed(1)}" x2="${W - padR}" y2="${yTop.toFixed(1)}" stroke="var(--green-2)" stroke-width="1" stroke-dasharray="4 3" opacity=".65"/>
    <text x="${padL - 6}" y="${yTop.toFixed(1)}" text-anchor="end" dominant-baseline="central" fill="var(--green)" font-size="10" font-weight="700">${fmtK(topGoal)}</text>
  `;

  const bars = weeks.map((ws, i) => {
    const v = weekly?.[ws];
    const has = v != null;
    const cx = padL + i * stepW + stepW / 2;
    const x = cx - barW / 2;
    const lbl = parse(ws).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    if (!has) {
      return `
        <rect x="${x.toFixed(1)}" y="${yBase - 4}" width="${barW}" height="4" rx="2" fill="var(--line)"/>
        <text x="${cx.toFixed(1)}" y="${yBase - 10}" text-anchor="middle" fill="var(--muted)" font-size="11">—</text>
        <text x="${cx.toFixed(1)}" y="${yBase + 15}" text-anchor="middle" fill="var(--muted)" font-size="11">${esc(lbl)}</text>
        <text x="${cx.toFixed(1)}" y="${yBase + 30}" text-anchor="middle" fill="var(--muted)" font-size="10">none</text>
      `;
    }
    const pts = stepPoints(v);
    const bh = Math.max(5, (v / maxVal) * plotH);
    const by = yBase - bh;
    const fill = pts >= 0 ? 'var(--green-2)' : 'var(--orange)';
    const ptsColor = pts >= 0 ? 'var(--green)' : 'var(--neg)';
    return `
      <rect x="${x.toFixed(1)}" y="${by.toFixed(1)}" width="${barW}" height="${bh.toFixed(1)}" rx="6" fill="${fill}"><title>Week of ${esc(lbl)}: ${nf(v)} steps (${sgn(pts)} pts)</title></rect>
      <text x="${cx.toFixed(1)}" y="${(by - 6).toFixed(1)}" text-anchor="middle" fill="var(--ink)" font-size="11" font-weight="700">${fmtK(v)}</text>
      <text x="${cx.toFixed(1)}" y="${yBase + 15}" text-anchor="middle" fill="var(--muted)" font-size="11">${esc(lbl)}</text>
      <text x="${cx.toFixed(1)}" y="${yBase + 30}" text-anchor="middle" fill="${ptsColor}" font-size="10" font-weight="700">${sgn(pts)} pts</text>
    `;
  }).join('');

  return `<div class="card" data-testid="member-steps-bar">
    <div class="weekhead"><h2 style="margin:0">Weekly steps over time</h2><span class="muted">${weeks.length} ${weeks.length === 1 ? 'week' : 'weeks'}</span></div>
    <div class="chart-scroll"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="bar-svg" style="min-width:${W}px" role="img" aria-label="Weekly steps bar chart">${refs}${bars}</svg></div>
    <div class="chart-key">
      <span><i class="swatch" style="background:var(--green-2)"></i>${fmtK(lowGoal)}+ steps</span>
      <span><i class="swatch" style="background:var(--orange)"></i>Under ${fmtK(lowGoal)} (${PENALTY} pts)</span>
    </div>
  </div>`;
}

function viewMemberDetail() {
  const m = S.memberView;
  const topBar = `<div class="weekhead" style="margin-bottom:var(--s3)">
    <button class="btn alt sm" id="backBoard" data-testid="btn-back-board">← Standings</button>
    <button class="btn alt sm" id="refreshMember" data-testid="btn-refresh-member">Refresh</button>
  </div>`;
  if (m.loading) {
    return `${topBar}<div class="card"><h2>${esc(m.name)}${m.is_me ? ' (you)' : ''}</h2><div class="skel"></div><div class="skel"></div></div>`;
  }
  const totals = sumEntries(m.daily, m.weekly, S.challenge);
  let daysLogged = 0;
  for (const [day, flags] of Object.entries(m.daily || {})) {
    if (inChallengeDay(day, S.challenge) && dailyPoints(flags) > 0) daysLogged++;
  }
  let totalSteps = 0;
  for (const [ws, steps] of Object.entries(m.weekly || {})) {
    if (steps != null && inChallengeWeek(ws, S.challenge)) totalSteps += steps;
  }
  const avgSteps = totals.weeks_logged ? Math.round(totalSteps / totals.weeks_logged) : 0;

  const range = challengeRange(S.challenge);
  return `${topBar}
  <div class="card" data-testid="member-summary">
    <div class="row" style="margin-bottom:var(--s3)">
      <span class="pos-lg p${m.rank}">#${m.rank}</span>
      <div class="grow"><h2 style="margin:0">${esc(m.name)}${m.is_me ? ' (you)' : ''}</h2><span class="muted">${esc(range || S.challenge.name)}</span></div>
      <span class="tot-lg num">${totals.total}<small> pts</small></span>
    </div>
    <div class="stats3">
      <div class="stat"><span class="muted">Daily</span><b class="num">${totals.daily_points} pts</b><small class="muted">${daysLogged} ${daysLogged === 1 ? 'day' : 'days'}</small></div>
      <div class="stat"><span class="muted">Steps</span><b class="num">${sgn(totals.step_points)} pts</b><small class="muted">${totals.weeks_logged} ${totals.weeks_logged === 1 ? 'week' : 'weeks'}</small></div>
      <div class="stat"><span class="muted">Avg / wk</span><b class="num">${totals.weeks_logged ? fmtK(avgSteps) : '—'}</b><small class="muted">${totals.weeks_logged ? nf(totalSteps) + ' total' : 'none yet'}</small></div>
    </div>
  </div>
  ${renderDailyPie(m.daily, m)}
  ${renderStepsBar(m.weekly)}`;
}

function renderPointsRace(rows) {
  if (!S.history) return '';
  const { days, series } = buildPointsSeries(rows, S.history.daily, S.history.weekly, S.challenge);
  if (!days.length) {
    return `<div class="card" style="margin-top:var(--s4)" data-testid="board-race-chart">
      <h2 style="margin:0 0 var(--s2)">Points over time</h2>
      <p class="muted" style="margin:0">Lead chart will appear once the challenge starts.</p>
    </div>`;
  }

  const allVals = series.flatMap(s => s.points);
  const rawMin = Math.min(0, ...allVals);
  const rawMax = Math.max(25, ...allVals);
  const span = Math.max(25, rawMax - rawMin);
  const step = span <= 50 ? 10 : span <= 150 ? 25 : span <= 400 ? 50 : span <= 1000 ? 100 : Math.ceil(span / 4 / 100) * 100;
  const minVal = Math.floor(rawMin / step) * step;
  const maxVal = Math.ceil(rawMax / step) * step;
  const rangeVal = Math.max(1, maxVal - minVal);

  const W = 360, H = 212, padL = 38, padR = 14, padT = 14, padB = 28;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const xOf = i => days.length === 1 ? padL + plotW / 2 : padL + (i / (days.length - 1)) * plotW;
  const yOf = v => padT + plotH - ((v - minVal) / rangeVal) * plotH;

  const yTicks = [];
  for (let v = minVal; v <= maxVal; v += step) yTicks.push(v);
  if (yTicks.length > 6) {
    const keep = [yTicks[0], yTicks[Math.floor(yTicks.length / 3)], yTicks[Math.floor((2 * yTicks.length) / 3)], yTicks[yTicks.length - 1]];
    yTicks.splice(0, yTicks.length, ...new Set(keep));
  }

  const grid = yTicks.map(v => {
    const y = yOf(v).toFixed(1);
    const isZero = v === 0;
    return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="${isZero ? 'var(--muted)' : 'var(--line)'}" stroke-width="${isZero ? '1.2' : '1'}" ${isZero ? 'opacity=".5"' : 'stroke-dasharray="3 3"'}/>
      <text x="${padL - 6}" y="${y}" text-anchor="end" dominant-baseline="central" fill="var(--muted)" font-size="10">${v}</text>`;
  }).join('');

  const fm = x => parse(x).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const xIdxs = days.length <= 4
    ? days.map((_, i) => i)
    : [...new Set([0, Math.round((days.length - 1) / 3), Math.round(((days.length - 1) * 2) / 3), days.length - 1])];
  const xLabels = xIdxs.map((i, idx) => {
    const anchor = days.length === 1 ? 'middle' : idx === 0 ? 'start' : idx === xIdxs.length - 1 ? 'end' : 'middle';
    return `<text x="${xOf(i).toFixed(1)}" y="${H - 8}" text-anchor="${anchor}" fill="var(--muted)" font-size="10">${esc(fm(days[i]))}</text>`;
  }).join('');

  const focus = S.focusUser && series.some(s => s.user_id === S.focusUser) ? S.focusUser : null;
  const ordered = [...series.map((s, idx) => ({ ...s, color: LINE_COLORS[idx % LINE_COLORS.length] }))];
  if (focus) ordered.sort((a, b) => (a.user_id === focus ? 1 : b.user_id === focus ? -1 : 0));

  const lines = ordered.map(s => {
    const active = !focus || s.user_id === focus;
    const sw = s.user_id === focus ? 3.2 : s.is_me ? 2.5 : 2;
    const op = active ? 1 : 0.18;
    const lastIdx = s.points.length - 1;
    const lastVal = s.points[lastIdx];
    const ptsAttr = s.points.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(' ');
    const lineEl = days.length > 1
      ? `<polyline fill="none" stroke="${s.color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}" points="${ptsAttr}"><title>${esc(s.name)}: ${lastVal} pts</title></polyline>`
      : '';
    const dotEl = `<circle cx="${xOf(lastIdx).toFixed(1)}" cy="${yOf(lastVal).toFixed(1)}" r="${s.user_id === focus ? 4.5 : 3.2}" fill="${s.color}" opacity="${op}"><title>${esc(s.name)}: ${lastVal} pts</title></circle>`;
    return lineEl + dotEl;
  }).join('');

  const chips = series.map((s, idx) => {
    const color = LINE_COLORS[idx % LINE_COLORS.length];
    const isFocused = focus === s.user_id;
    const dimmed = focus && !isFocused;
    return `<button type="button" class="race-chip${isFocused ? ' sel' : ''}${dimmed ? ' dim' : ''}" data-focus-user="${esc(s.user_id)}" aria-pressed="${isFocused}">
      <span class="swatch" style="background:${color}"></span>
      <span>${esc(s.name)}${s.is_me ? ' (you)' : ''}</span>
    </button>`;
  }).join('');

  return `<div class="card" style="margin-top:var(--s4)" data-testid="board-race-chart">
    <div class="weekhead"><h2 style="margin:0">Points over time</h2><span class="muted" style="font-size:12px">${days.length} ${days.length === 1 ? 'day' : 'days'}</span></div>
    <svg viewBox="0 0 ${W} ${H}" class="race-svg" role="img" aria-label="Cumulative points by day for each player">${grid}${xLabels}${lines}</svg>
    <div class="race-legend">${chips}</div>
    <p class="muted" style="margin:8px 0 0;font-size:12px">Tap a player below the chart to highlight their line.</p>
  </div>`;
}

function viewBoard() {
  if (S.memberView) return viewMemberDetail();
  if (!S.board) return '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
  const rows = [...S.board].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const range = challengeRange(S.challenge);
  let rank = 0, prev = null;
  return `<div class="weekhead" style="align-items:center"><div><h2 style="margin:0">Standings</h2>${range ? `<div class="muted" style="font-size:13px" data-testid="board-dates">${esc(range)}</div>` : ''}</div><button class="btn alt sm" id="refresh" data-testid="btn-refresh">Refresh</button></div>
  ${rows.map((r, i) => { if (r.total !== prev) rank = i + 1; prev = r.total;
    return `<button type="button" class="rank p${rank} ${r.is_me ? 'me' : ''}" data-member="${esc(r.user_id)}" data-rank="${rank}" data-testid="rank-${i}"><span class="pos">${rank}</span>
    <div class="grow"><b>${esc(r.name)}${r.is_me ? ' (you)' : ''}</b><div class="sub num">${r.daily_points} daily · ${sgn(r.step_points)} steps · ${r.weeks_logged} wk logged</div></div>
    <span class="tot num">${r.total}</span><span class="chev" aria-hidden="true">›</span></button>`; }).join('')}
  <p class="muted" style="margin-top:var(--s3)">Tap any player above to view their daily breakdown and step history.</p>
  ${renderPointsRace(rows)}`;
}

function viewMe() {
  const rem = S.reminders || defaultReminders();
  const tz = rem.timezone || localTz();
  const range = challengeRange(S.challenge) || 'No dates set';
  const list = S.challenges.length ? S.challenges : [S.challenge];
  return `<div class="card">
    <h2 style="margin-bottom:4px">${esc(S.challenge.name)}</h2>
    <div class="muted" style="font-size:13px" data-testid="challenge-dates">${esc(range)} · Playing as <b>${esc(S.user)}</b></div>
    <label>Invite code (share the link below)</label><div class="code" data-testid="invite-code">${esc(S.challenge.code)}</div>
    <button class="btn alt" id="copy">Copy invite link</button>
    <div class="grid2" style="margin-top:var(--s2)">
      <button class="btn alt" id="editDates" style="margin-top:0" data-testid="btn-edit-dates">Edit dates</button>
      <button class="btn danger" id="leaveChal" style="margin-top:0" data-testid="btn-leave-challenge">Leave</button>
    </div>
  </div>
  <div class="card" data-testid="card-challenges">
    <h2>My challenges</h2>
    <div class="chal-list">${list.map(c => {
      const active = c.id === S.challenge.id;
      const cr = challengeRange(c);
      return `<button type="button" class="chal-item${active ? ' active' : ''}" data-switch="${esc(c.id)}" ${active ? 'aria-current="true"' : ''} data-testid="switch-${esc(c.id)}">
        <span class="grow"><b>${esc(c.name)}</b>${cr ? `<span class="muted" style="display:block;font-size:12px">${esc(cr)}</span>` : ''}</span>
        ${active ? '<span class="badge">Active</span>' : '<span class="muted" style="font-size:13px;font-weight:700">Switch ›</span>'}
      </button>`;
    }).join('')}</div>
    <div class="grid2" style="margin-top:var(--s3)">
      <button class="btn alt" id="openJoinChal" style="margin-top:0" data-testid="btn-open-join">Join challenge</button>
      <button class="btn" id="openCreateChal" style="margin-top:0" data-testid="btn-open-create">Create new</button>
    </div>
  </div>
  <div class="card" data-testid="card-reminders"><h2>Email reminders</h2>
    ${S.email ? `<div class="muted" style="margin-bottom:var(--s2);font-size:13px">For <b>${esc(S.challenge.name)}</b> · Sent to <b>${esc(S.email)}</b></div>` : ''}
    <div class="toggle"><span>Daily challenge reminder</span><input type="checkbox" class="sw" id="remDailyOn" ${rem.daily_enabled ? 'checked' : ''} aria-label="Daily email reminder" data-testid="toggle-daily-reminder"></div>
    ${rem.daily_enabled ? `<label for="remDailyTime">Daily time</label><input type="time" id="remDailyTime" value="${esc(rem.daily_time)}" data-testid="input-daily-time">` : ''}
    <hr class="sep">
    <div class="toggle"><span>Weekly steps reminder</span><input type="checkbox" class="sw" id="remWeeklyOn" ${rem.weekly_enabled ? 'checked' : ''} aria-label="Weekly email reminder" data-testid="toggle-weekly-reminder"></div>
    ${rem.weekly_enabled ? `<div class="grid2">
      <div><label for="remWeeklyDay">Day</label><select id="remWeeklyDay" data-testid="select-weekly-day">${WEEKDAYS.map((d, i) => `<option value="${i}" ${Number(rem.weekly_day) === i ? 'selected' : ''}>${d}</option>`).join('')}</select></div>
      <div><label for="remWeeklyTime">Time</label><input type="time" id="remWeeklyTime" value="${esc(rem.weekly_time)}" data-testid="input-weekly-time"></div>
    </div>` : ''}
    <p class="muted" style="margin:12px 0 0;font-size:13px">${live
      ? `Timezone: ${esc(tz)}. Checked on the hour — sends one reminder at the first hourly check on or after your chosen time, and skips if you've already logged or are outside the challenge dates.`
      : 'Demo mode saves reminder preferences locally; real emails are sent in live mode.'}</p></div>
  <button class="btn danger" id="leave" data-testid="btn-leave">${live ? 'Sign out' : 'Reset demo'}</button>`;
}

function viewChalModal() {
  const m = S.chalModal;
  if (!m) return '';
  if (m.type === 'leave') {
    return `<div class="modal-bg" id="chalModalBg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="chalModalTitle" data-testid="modal-leave-challenge">
      <h2 id="chalModalTitle">Leave challenge?</h2>
      <div class="warn">You are about to leave <b>${esc(S.challenge.name)}</b>.</div>
      <p class="muted" style="margin:0;font-size:14px">You'll be removed from its leaderboard and your email reminders for this challenge will stop. Your logged entries stay saved if you ever rejoin with code <b>${esc(S.challenge.code)}</b>.</p>
      ${m.err ? `<div class="err" role="alert">${esc(m.err)}</div>` : ''}
      <div class="modal-actions">
        <button class="btn alt" type="button" id="chalModalCancel" ${m.saving ? 'disabled' : ''} data-testid="btn-leave-cancel">Cancel</button>
        <button class="btn danger-solid" type="button" id="chalLeaveConfirm" ${m.saving ? 'disabled' : ''} data-testid="btn-leave-confirm">${m.saving ? 'Leaving…' : 'Yes, leave'}</button>
      </div></div></div>`;
  }
  if (m.type === 'join') {
    return `<div class="modal-bg" id="chalModalBg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="chalModalTitle" data-testid="modal-join-challenge">
      <h2 id="chalModalTitle">Join a challenge</h2>
      <form id="modalJoinForm">
        <label for="mjName">Your name</label><input id="mjName" type="text" maxlength="24" autocomplete="given-name" value="${esc(m.name)}" required data-testid="input-modal-join-name">
        <label for="mjCode">Invite code</label><input id="mjCode" type="text" maxlength="12" autocapitalize="characters" value="${esc(m.code)}" ${live ? 'required' : 'placeholder="Any code works in demo"'} data-testid="input-modal-join-code">
        ${m.err ? `<div class="err" role="alert">${esc(m.err)}</div>` : ''}
        <div class="modal-actions">
          <button class="btn alt" type="button" id="chalModalCancel" ${m.saving ? 'disabled' : ''}>Cancel</button>
          <button class="btn" type="submit" ${m.saving ? 'disabled' : ''} data-testid="btn-modal-join-submit">${m.saving ? 'Joining…' : 'Join'}</button>
        </div>
      </form></div></div>`;
  }
  return `<div class="modal-bg" id="chalModalBg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="chalModalTitle" data-testid="modal-create-challenge">
    <h2 id="chalModalTitle">Create a challenge</h2>
    <form id="modalCreateForm">
      <label for="mcName">Your name</label><input id="mcName" type="text" maxlength="24" autocomplete="given-name" value="${esc(m.name)}" required data-testid="input-modal-create-name">
      <label for="mcTitle">Challenge name</label><input id="mcTitle" type="text" maxlength="40" value="${esc(m.title)}" required data-testid="input-modal-create-title">
      <div class="grid2">
        <div><label for="mcStart">Start date</label><input id="mcStart" type="date" value="${esc(m.start)}" required data-testid="input-modal-create-start"></div>
        <div><label for="mcEnd">End date</label><input id="mcEnd" type="date" value="${esc(m.end)}" min="${esc(m.start)}" required data-testid="input-modal-create-end"></div>
      </div>
      ${m.err ? `<div class="err" role="alert">${esc(m.err)}</div>` : ''}
      <div class="modal-actions">
        <button class="btn alt" type="button" id="chalModalCancel" ${m.saving ? 'disabled' : ''}>Cancel</button>
        <button class="btn" type="submit" ${m.saving ? 'disabled' : ''} data-testid="btn-modal-create-submit">${m.saving ? 'Creating…' : 'Create'}</button>
      </div>
    </form></div></div>`;
}

function viewEditModal() {
  const m = S.editModal;
  if (!m) return '';
  if (m.step === 'confirm') {
    const oldRange = S.challenge.start_date
      ? (S.challenge.end_date ? `${fmtShort(S.challenge.start_date)} – ${fmtShort(S.challenge.end_date)}` : `Started ${fmtShort(S.challenge.start_date)}`)
      : 'Not set';
    const newRange = `${fmtShort(m.start)} – ${fmtShort(m.end)}`;
    return `<div class="modal-bg" id="modalBg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="modalTitle" data-testid="modal-confirm-dates">
      <h2 id="modalTitle">Confirm challenge edit</h2>
      <div class="warn">This will update <b>${esc(S.challenge.name)}</b> for everyone in the challenge.</div>
      <div class="card" style="background:var(--bg);margin-bottom:var(--s3)">
        <div class="muted" style="font-size:12px">Current dates</div>
        <div style="font-weight:700;margin-bottom:8px">${esc(oldRange)}</div>
        <div class="muted" style="font-size:12px">New dates</div>
        <div style="font-weight:700;color:var(--green)">${esc(newRange)}</div>
      </div>
      <p class="muted" style="margin:0;font-size:13px">Members can only add or update entries within these dates (up to today). Points and scoring rules stay unchanged.</p>
      ${m.err ? `<div class="err" role="alert">${esc(m.err)}</div>` : ''}
      <div class="modal-actions">
        <button class="btn alt" type="button" id="modalBack" ${m.saving ? 'disabled' : ''} data-testid="btn-modal-back">Go back</button>
        <button class="btn warn-btn" type="button" id="modalConfirm" ${m.saving ? 'disabled' : ''} data-testid="btn-modal-confirm">${m.saving ? 'Updating…' : 'Yes, update dates'}</button>
      </div></div></div>`;
  }
  return `<div class="modal-bg" id="modalBg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="modalTitle" data-testid="modal-edit-dates">
    <h2 id="modalTitle">Edit challenge dates</h2>
    <div class="warn">You are editing the shared challenge dates for everyone in <b>${esc(S.challenge.name)}</b>. Points cannot be changed.</div>
    <form id="editDatesForm">
      <div class="grid2">
        <div><label for="esd">Start date</label><input id="esd" type="date" value="${esc(m.start)}" required data-testid="input-edit-start"></div>
        <div><label for="eed">End date</label><input id="eed" type="date" value="${esc(m.end)}" min="${esc(m.start)}" required data-testid="input-edit-end"></div>
      </div>
      ${m.err ? `<div class="err" role="alert">${esc(m.err)}</div>` : ''}
      <div class="modal-actions">
        <button class="btn alt" type="button" id="modalCancel" data-testid="btn-modal-cancel">Cancel</button>
        <button class="btn" type="submit" data-testid="btn-modal-next">Continue</button>
      </div>
    </form></div></div>`;
}

const TABS = [['today', 'Daily Challenges'], ['steps', 'Steps'], ['board', 'Leaderboard'], ['me', 'Me']];
function render() {
  const keep = document.activeElement?.id;
  if (S.stage === 'auth') { $app.innerHTML = viewAuth(); bindAuth(); return; }
  if (S.stage === 'join') { $app.innerHTML = viewJoin(); bindJoin(); return; }
  const body = { today: viewToday, steps: viewSteps, board: viewBoard, me: viewMe }[S.tab]();
  const sub = S.challenge.name;
  $app.innerHTML = `${live ? '' : '<div class="demo">Demo mode: data stays on this device and the other players are samples.</div>'}
  <header class="top"><div><h1>${{ today: 'Daily challenges', steps: 'Weekly steps', board: 'Leaderboard', me: 'Profile' }[S.tab]}</h1><small>${esc(sub)}</small></div>
  <button type="button" class="pill num" id="myTotalBtn" aria-label="View your leaderboard breakdown" data-testid="my-total">${myTotal()} pts <span aria-hidden="true">›</span></button></header>
  <main>${body}</main>
  <nav class="tabs" aria-label="Main">${TABS.map(([k, l]) => `<button data-tab="${k}" ${S.tab === k ? 'aria-current="page"' : ''} data-testid="tab-${k}">${ICON[k === 'me' ? 'me' : k]}${l}</button>`).join('')}</nav>${viewEditModal()}${viewChalModal()}`;
  bindApp(); if (keep) document.getElementById(keep)?.focus?.();
}
function myTotal() {
  return sumEntries(S.daily, S.weekly, S.challenge).total;
}

// ---------- bindings ----------
function bindAuth() {
  const form = document.getElementById('authForm'); const up = form.dataset.up === 'true';
  document.getElementById('switchMode').onclick = () => { S.authMode = up ? 'in' : 'up'; S.err = ''; render(); };
  form.onsubmit = e => { e.preventDefault();
    const code = up ? form.inv.value.trim().toUpperCase() : ''; const name = up ? form.nm.value.trim() : '';
    if (up) { S.invite = code; S.pendingName = name; }
    guard(async () => { const r = await store.signIn(form.em.value, form.pw.value, up, code, name);
      S.email = r.email || form.em.value.trim();
      if (!r.challenge) { S.challenges = []; S.stage = 'join'; }
      else { await applyChallengeState(r); S.stage = 'app'; await loadAll(); await handlePendingInvite(); } }); };
}
function bindJoin() {
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { S.mode = b.dataset.mode; S.err = ''; render(); });
  document.getElementById('signout')?.addEventListener('click', () => guard(async () => { await store.leave(); S.stage = 'auth'; }));
  const sd = document.getElementById('sd'), ed = document.getElementById('ed');
  if (sd && ed) {
    sd.onchange = () => {
      S.createStart = sd.value;
      ed.min = sd.value;
      if (ed.value && sd.value && ed.value < sd.value) { ed.value = sd.value; S.createEnd = sd.value; }
    };
    ed.onchange = () => { S.createEnd = ed.value; };
  }
  document.getElementById('joinForm').onsubmit = e => { e.preventDefault(); const f = e.target; const name = f.dn.value.trim();
    S.pendingName = name;
    guard(async () => {
      if (S.mode === 'create') {
        const startDate = f.sd.value, endDate = f.ed.value;
        S.createStart = startDate; S.createEnd = endDate;
        const dateErr = validateChallengeDates(startDate, endDate);
        if (dateErr) throw new Error(dateErr);
        await store.createChallenge(f.cn.value.trim(), name, startDate, endDate);
      } else {
        await store.joinChallenge(f.cc.value || 'DEMO42', name);
      }
      const list = await store.listChallenges();
      await applyChallengeState(list);
      S.user = name; S.invite = ''; S.stage = 'app'; S.tab = S.mode === 'create' ? 'me' : 'today'; await loadAll();
    }); };
}
async function loadBoard() {
  [S.board, S.history] = await Promise.all([store.leaderboard(), store.getChallengeHistory()]);
  render();
}
async function openMember(userId, rank) {
  const row = S.board?.find(r => r.user_id === userId);
  if (!row) return;
  const keepScope = S.memberView?.user_id === userId
    ? { dailyScope: S.memberView.dailyScope, dailyMonth: S.memberView.dailyMonth, dailyWeek: S.memberView.dailyWeek }
    : { dailyScope: 'all', dailyMonth: null, dailyWeek: null };
  S.memberView = { user_id: userId, name: row.name, rank, is_me: row.is_me, loading: true, daily: null, weekly: null, ...keepScope };
  render(); window.scrollTo(0, 0);
  try {
    const detail = await store.getMemberDetail(userId);
    if (S.memberView?.user_id === userId) {
      S.memberView = { ...S.memberView, loading: false, ...detail };
    }
  } catch (e) {
    S.memberView = null;
    toast(e.message || 'Could not load player dashboard');
  }
  render();
}
let myDetailSeq = 0;
async function openMyDetails() {
  const keepScope = S.memberView?.is_me
    ? { dailyScope: S.memberView.dailyScope, dailyMonth: S.memberView.dailyMonth, dailyWeek: S.memberView.dailyWeek }
    : { dailyScope: 'all', dailyMonth: null, dailyWeek: null };
  const token = ++myDetailSeq;
  S.tab = 'board';
  S.memberView = { user_id: S.memberView?.is_me ? S.memberView.user_id : null, name: S.user || 'You', rank: null, is_me: true, loading: true, daily: null, weekly: null, ...keepScope };
  render(); window.scrollTo(0, 0);
  try {
    [S.board, S.history] = await Promise.all([store.leaderboard(), store.getChallengeHistory()]);
    if (token !== myDetailSeq || S.tab !== 'board' || !S.memberView?.is_me) {
      if (S.tab === 'board' && !S.memberView) render();
      return;
    }
    const rows = [...S.board].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
    let rank = 0, prev = null, myRow = null, myRank = 1;
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].total !== prev) rank = i + 1;
      prev = rows[i].total;
      if (rows[i].is_me) { myRow = rows[i]; myRank = rank; break; }
    }
    if (!myRow) { S.memberView = null; render(); return; }
    await openMember(myRow.user_id, myRank);
  } catch (e) {
    if (token === myDetailSeq) { S.memberView = null; toast(e.message || 'Could not load player dashboard'); render(); }
  }
}
function bindApp() {
  const myTotalBtn = document.getElementById('myTotalBtn');
  if (myTotalBtn) myTotalBtn.onclick = () => openMyDetails();
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
    const next = b.dataset.tab;
    S.memberView = null;
    S.tab = next;
    render(); window.scrollTo(0, 0);
    if (S.tab === 'board') guard(loadBoard);
  });
  if (S.tab === 'today') {
    document.getElementById('prevWeek').onclick = () => {
      const target = clampDay(addDays(S.day, -7), S.challenge);
      if (isValidDay(target, S.challenge) && weekStart(target) < weekStart(S.day)) { S.day = target; render(); }
    };
    document.getElementById('nextWeek').onclick = () => {
      const target = clampDay(addDays(S.day, 7), S.challenge);
      if (isValidDay(target, S.challenge) && weekStart(target) > weekStart(S.day)) { S.day = target; render(); }
    };
    document.querySelectorAll('[data-day]').forEach(b => b.onclick = () => {
      const dd = b.dataset.day;
      if (isValidDay(dd, S.challenge)) { S.day = dd; render(); }
    });
    document.querySelectorAll('[data-key]').forEach(b => b.onclick = () => {
      const day = S.day; if (!isValidDay(day, S.challenge)) return;
      const f = { ...(S.draft[day] || S.daily[day] || {}) }; f[b.dataset.key] = !f[b.dataset.key];
      S.draft[day] = f; render();
    });
    document.getElementById('submitDay').onclick = () => {
      const day = S.day; const f = S.draft[day] || S.daily[day] || {};
      guard(async () => {
        if (!isValidDay(day, S.challenge)) throw new Error('You can only log days within the challenge up to today.');
        await store.setDaily(day, f); S.daily[day] = f; delete S.draft[day]; toast('Day submitted: ' + dailyPoints(f) + ' pts');
      });
    };
  }
  if (S.tab === 'steps') {
    document.getElementById('togglePrevWeeks')?.addEventListener('click', () => {
      const hasCur = challengeWeeks(S.challenge)[0] === weekStart(today());
      const curOpen = S.prevWeeksOpen === null ? !hasCur : S.prevWeeksOpen;
      S.prevWeeksOpen = !curOpen;
      render();
    });
    document.querySelectorAll('[data-save]').forEach(b => {
      const ws = b.dataset.save;
      const inp = document.querySelector(`[data-testid="steps-${ws}"]`);
      const syncBtn = () => {
        const [label, dis] = stepBtnState(ws, inp.value);
        b.textContent = label;
        b.disabled = !!dis;
        b.style.opacity = dis ? '.6' : '';
      };
      inp.oninput = () => {
        const saved = S.weekly[ws];
        const v = inp.value;
        if ((saved == null && v === '') || (saved != null && v.trim() === String(saved))) delete S.stepDraft[ws];
        else S.stepDraft[ws] = v;
        syncBtn();
      };
      inp.onkeydown = e => { if (e.key === 'Enter' && !b.disabled) { e.preventDefault(); b.click(); } };
      b.onclick = () => {
        const raw = inp.value.trim();
        guard(async () => {
          if (!isValidWeek(ws, S.challenge)) throw new Error('You can only log full weeks within the challenge up to this week.');
          if (raw === '') {
            if (S.weekly[ws] == null) throw new Error('Enter a weekly step total first.');
            await store.setWeekly(ws, null); delete S.weekly[ws]; delete S.stepDraft[ws]; toast('Cleared');
          } else {
            const n = Math.round(Number(raw));
            if (!(n >= 0 && n <= MAX_WEEKLY_STEPS)) throw new Error(`Enter a step total between 0 and ${nf(MAX_WEEKLY_STEPS)}`);
            await store.setWeekly(ws, n); S.weekly[ws] = n; delete S.stepDraft[ws]; toast('Steps submitted: ' + sgn(stepPoints(n)) + ' pts');
          }
        });
      };
    });
  }
  if (S.tab === 'board') {
    document.getElementById('refresh')?.addEventListener('click', () => guard(loadBoard));
    document.getElementById('backBoard')?.addEventListener('click', () => { S.memberView = null; render(); window.scrollTo(0, 0); });
    document.getElementById('refreshMember')?.addEventListener('click', () => { if (S.memberView) openMember(S.memberView.user_id, S.memberView.rank); });
    document.querySelectorAll('[data-member]').forEach(b => b.onclick = () => openMember(b.dataset.member, Number(b.dataset.rank)));
    document.querySelectorAll('[data-focus-user]').forEach(b => b.onclick = () => {
      const uid = b.dataset.focusUser;
      S.focusUser = S.focusUser === uid ? null : uid;
      render();
    });
    if (S.memberView && !S.memberView.loading) {
      document.querySelectorAll('[data-dscope]').forEach(b => b.onclick = () => {
        S.memberView.dailyScope = b.dataset.dscope;
        render();
      });
      const sel = document.getElementById('dailyPeriodSelect');
      if (sel) {
        const list = S.memberView.dailyScope === 'month' ? challengeMonths(S.challenge) : challengeDailyWeeks(S.challenge);
        const setVal = v => {
          if (S.memberView.dailyScope === 'month') S.memberView.dailyMonth = v;
          else S.memberView.dailyWeek = v;
          render();
        };
        sel.onchange = () => setVal(sel.value);
        document.getElementById('dailyPeriodOlder')?.addEventListener('click', () => {
          const i = list.indexOf(sel.value);
          if (i >= 0 && i < list.length - 1) setVal(list[i + 1]);
        });
        document.getElementById('dailyPeriodNewer')?.addEventListener('click', () => {
          const i = list.indexOf(sel.value);
          if (i > 0) setVal(list[i - 1]);
        });
      }
    }
  }
  if (S.tab === 'me') {
    const saveRem = (patch, msg) => {
      const prev = S.reminders;
      const next = { ...prev, ...patch, timezone: localTz() };
      const seq = ++remSeq;
      S.reminders = next;
      render();
      (async () => {
        try {
          const saved = await store.setReminders(next);
          if (seq === remSeq) { S.reminders = saved; toast(msg); render(); }
        } catch (e) {
          if (seq === remSeq) { S.reminders = prev; toast(e.message || 'Could not save reminder settings'); render(); }
        }
      })();
    };
    document.getElementById('remDailyOn').onchange = e => saveRem({ daily_enabled: e.target.checked }, e.target.checked ? 'Daily email reminder on' : 'Daily email reminder off');
    document.getElementById('remDailyTime')?.addEventListener('change', e => saveRem({ daily_time: e.target.value || '20:30' }, 'Daily reminder time saved'));
    document.getElementById('remWeeklyOn').onchange = e => saveRem({ weekly_enabled: e.target.checked }, e.target.checked ? 'Weekly email reminder on' : 'Weekly email reminder off');
    document.getElementById('remWeeklyDay')?.addEventListener('change', e => saveRem({ weekly_day: Number(e.target.value) }, 'Weekly reminder day saved'));
    document.getElementById('remWeeklyTime')?.addEventListener('change', e => saveRem({ weekly_time: e.target.value || '19:00' }, 'Weekly reminder time saved'));
    document.getElementById('copy').onclick = async () => { try { await navigator.clipboard.writeText(location.origin + location.pathname + '?invite=' + S.challenge.code); toast('Invite link copied'); } catch { toast('Long-press the code to copy'); } };
    document.getElementById('editDates').onclick = () => {
      const start = S.challenge.start_date || today();
      const end = S.challenge.end_date || addDays(start, 27);
      S.editModal = { step: 'edit', start, end, err: '' };
      render();
    };
    document.getElementById('leaveChal').onclick = () => {
      S.chalModal = { type: 'leave', err: '', saving: false };
      render();
    };
    document.getElementById('openJoinChal').onclick = () => {
      S.chalModal = { type: 'join', name: S.user || S.pendingName || '', code: '', err: '', saving: false };
      render();
    };
    document.getElementById('openCreateChal').onclick = () => {
      S.chalModal = { type: 'create', name: S.user || S.pendingName || '', title: 'Friends Step Challenge', start: today(), end: addDays(today(), 27), err: '', saving: false };
      render();
    };
    document.querySelectorAll('[data-switch]').forEach(b => b.onclick = () => {
      const targetId = b.dataset.switch;
      if (targetId === S.challenge?.id) return;
      guard(async () => {
        const r = await store.selectChallenge(targetId);
        await applyChallengeState(r);
        S.draft = {}; S.stepDraft = {}; S.board = null; S.history = null; S.focusUser = null; S.memberView = null; S.prevWeeksOpen = null; S.day = today();
        await loadAll();
        toast('Switched to ' + S.challenge.name);
      });
    });
    document.getElementById('leave').onclick = () => guard(async () => { await store.leave(); S.stage = live ? 'auth' : 'join'; S.challenge = null; S.challenges = []; S.email = ''; S.reminders = defaultReminders(); S.editModal = null; S.chalModal = null; S.memberView = null; S.prevWeeksOpen = null; S.daily = {}; S.weekly = {}; S.draft = {}; S.stepDraft = {}; S.board = null; S.history = null; S.focusUser = null; S.day = today(); S.tab = 'today'; });
  }
  if (S.chalModal) {
    document.getElementById('chalModalBg').onclick = e => { if (e.target.id === 'chalModalBg' && !S.chalModal.saving) { S.chalModal = null; render(); } };
    document.getElementById('chalModalCancel')?.addEventListener('click', () => { if (!S.chalModal.saving) { S.chalModal = null; render(); } });
    if (S.chalModal.type === 'leave') {
      document.getElementById('chalLeaveConfirm').onclick = () => {
        if (S.chalModal.saving) return;
        const oldId = S.challenge.id, oldName = S.challenge.name;
        S.pendingName = S.user || S.pendingName;
        S.chalModal.saving = true; S.chalModal.err = ''; render();
        (async () => {
          try {
            const r = await store.leaveChallenge(oldId);
            await applyChallengeState(r);
            S.chalModal = null; S.draft = {}; S.stepDraft = {}; S.board = null; S.history = null; S.focusUser = null; S.memberView = null; S.prevWeeksOpen = null; S.day = today();
            if (S.challenge) {
              await loadAll();
            } else {
              S.daily = {}; S.weekly = {}; S.reminders = defaultReminders(); S.stage = 'join';
            }
            toast('Left ' + oldName);
          } catch (e) {
            if (S.chalModal) { S.chalModal.saving = false; S.chalModal.err = e.message || 'Could not leave challenge'; }
            toast(e.message || 'Could not leave challenge');
          }
          render();
        })();
      };
    } else if (S.chalModal.type === 'join') {
      const form = document.getElementById('modalJoinForm');
      form.onsubmit = e => {
        e.preventDefault();
        if (S.chalModal.saving) return;
        const name = form.mjName.value.trim();
        const code = (form.mjCode.value || (live ? '' : 'DEMO42')).trim().toUpperCase();
        S.chalModal.name = name; S.chalModal.code = code;
        if (!name) { S.chalModal.err = 'Enter your display name'; render(); return; }
        if (live && !code) { S.chalModal.err = 'Enter an invite code'; render(); return; }
        S.chalModal.saving = true; S.chalModal.err = ''; render();
        (async () => {
          try {
            await store.joinChallenge(code, name);
            const r = await store.listChallenges();
            await applyChallengeState(r);
            S.chalModal = null; S.draft = {}; S.stepDraft = {}; S.board = null; S.history = null; S.focusUser = null; S.memberView = null; S.prevWeeksOpen = null; S.day = today(); S.tab = 'today';
            await loadAll();
            toast('Joined ' + S.challenge.name);
          } catch (e) {
            if (S.chalModal) { S.chalModal.saving = false; S.chalModal.err = e.message || 'Could not join challenge'; }
            toast(e.message || 'Could not join challenge');
          }
          render();
        })();
      };
    } else if (S.chalModal.type === 'create') {
      const form = document.getElementById('modalCreateForm');
      const sd = document.getElementById('mcStart'), ed = document.getElementById('mcEnd');
      sd.onchange = () => {
        S.chalModal.start = sd.value;
        ed.min = sd.value;
        if (ed.value && sd.value && ed.value < sd.value) { ed.value = sd.value; S.chalModal.end = sd.value; }
      };
      ed.onchange = () => { S.chalModal.end = ed.value; };
      form.onsubmit = e => {
        e.preventDefault();
        if (S.chalModal.saving) return;
        const name = form.mcName.value.trim();
        const title = form.mcTitle.value.trim();
        const start = sd.value, end = ed.value;
        S.chalModal.name = name; S.chalModal.title = title; S.chalModal.start = start; S.chalModal.end = end;
        const dateErr = validateChallengeDates(start, end);
        if (dateErr) { S.chalModal.err = dateErr; render(); return; }
        S.chalModal.saving = true; S.chalModal.err = ''; render();
        (async () => {
          try {
            await store.createChallenge(title, name, start, end);
            const r = await store.listChallenges();
            await applyChallengeState(r);
            S.chalModal = null; S.draft = {}; S.stepDraft = {}; S.board = null; S.history = null; S.focusUser = null; S.memberView = null; S.prevWeeksOpen = null; S.day = today(); S.tab = 'me';
            await loadAll();
            toast('Challenge created');
          } catch (e) {
            if (S.chalModal) { S.chalModal.saving = false; S.chalModal.err = e.message || 'Could not create challenge'; }
            toast(e.message || 'Could not create challenge');
          }
          render();
        })();
      };
    }
  }
  if (S.editModal) {
    document.getElementById('modalBg').onclick = e => { if (e.target.id === 'modalBg' && !S.editModal.saving) { S.editModal = null; render(); } };
    if (S.editModal.step === 'edit') {
      const esd = document.getElementById('esd'), eed = document.getElementById('eed');
      esd.onchange = () => {
        S.editModal.start = esd.value;
        eed.min = esd.value;
        if (eed.value && esd.value && eed.value < esd.value) { eed.value = esd.value; S.editModal.end = esd.value; }
      };
      eed.onchange = () => { S.editModal.end = eed.value; };
      document.getElementById('modalCancel').onclick = () => { S.editModal = null; render(); };
      document.getElementById('editDatesForm').onsubmit = e => {
        e.preventDefault();
        const start = esd.value, end = eed.value;
        S.editModal.start = start; S.editModal.end = end;
        const dateErr = validateChallengeDates(start, end);
        if (dateErr) { S.editModal.err = dateErr; render(); return; }
        if (start === S.challenge.start_date && end === S.challenge.end_date) { S.editModal.err = 'Choose a different start or end date.'; render(); return; }
        S.editModal = { step: 'confirm', start, end, err: '' };
        render();
      };
    } else {
      document.getElementById('modalBack').onclick = () => { if (!S.editModal.saving) { S.editModal = { ...S.editModal, step: 'edit', err: '' }; render(); } };
      document.getElementById('modalConfirm').onclick = () => {
        if (S.editModal.saving) return;
        const { start, end } = S.editModal;
        S.editModal.saving = true; S.editModal.err = ''; render();
        (async () => {
          try {
            S.challenge = await store.updateChallengeDates(start, end);
            S.challenges = S.challenges.map(c => c.id === S.challenge.id ? { ...c, ...S.challenge } : c);
            S.day = clampDay(S.day, S.challenge);
            S.draft = {}; S.stepDraft = {}; S.board = null; S.history = null; S.focusUser = null; S.memberView = null; S.prevWeeksOpen = null; S.editModal = null;
            toast('Challenge dates updated');
          } catch (e) {
            if (S.editModal) { S.editModal.saving = false; S.editModal.err = e.message || 'Could not update dates'; }
            toast(e.message || 'Could not update dates');
          }
          render();
        })();
      };
    }
  }
}

let remSeq = 0;
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (S.editModal && !S.editModal.saving) { S.editModal = null; render(); }
  else if (S.chalModal && !S.chalModal.saving) { S.chalModal = null; render(); }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden || S.stage !== 'app') return;
  const tag = document.activeElement?.tagName;
  if (S.editModal || S.chalModal || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  loadAll(true).then(() => {
    render();
    if (S.tab === 'board' && !S.memberView) loadBoard().catch(() => {});
  }).catch(() => {});
});

if ('serviceWorker' in navigator) { try { navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {}); } catch {} }
boot();
