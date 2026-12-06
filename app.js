import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { DAILY, MAX_DAILY, PENALTY, stepPoints, dailyPoints, nextTier, today, addDays, weekStart, parse, TIERS, isValidDay, isValidWeek, clampDay, firstChallengeWeek, challengeWeeks } from './scoring.js';

const live = !!(SUPABASE_URL && SUPABASE_ANON_KEY);
const { store } = await import(live ? './store-supabase.js' : './store-local.js');

// ---------- tiny helpers ----------
const $app = document.getElementById('app');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = n => Number(n).toLocaleString('en-US');
const sgn = n => (n > 0 ? '+' : '') + n;
const fmtShort = s => parse(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const mem = {};
const prefs = {
  get(k, d) { try { const v = localStorage.getItem('sc-' + k); return v == null ? (mem[k] ?? d) : JSON.parse(v); } catch { return mem[k] ?? d; } },
  set(k, v) { mem[k] = v; try { localStorage.setItem('sc-' + k, JSON.stringify(v)); } catch {} },
};
const ICON = {
  today: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16M9 15l2 2 4-4"/></svg>',
  steps: '<svg viewBox="0 0 24 24"><path d="M5 18c0-4 2-6 4-6s3 1 3 4-1 4-3 4-4-.5-4-2zM13 9c0-3 1.5-5 3.5-5S20 6 20 9s-2 5-3.5 5S13 12 13 9z"/></svg>',
  board: '<svg viewBox="0 0 24 24"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3"/></svg>',
  me: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.5-6 8-6s8 2 8 6"/></svg>',
};

const S = { invite: (new URLSearchParams(location.search).get('invite') || '').trim().toUpperCase(), authMode: null, pendingName: '', createStart: today(), createEnd: addDays(today(), 27), editModal: null, draft: {}, tab: 'today', day: today(), user: null, challenge: null, daily: {}, weekly: {}, board: null, mode: 'join', err: '', loading: false };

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
async function boot() {
  $app.innerHTML = '<main><div class="skel"></div><div class="skel"></div><div class="skel"></div></main>';
  try {
    const r = await store.init();
    if (r.signedOut) { S.stage = 'auth'; }
    else if (!r.challenge) { S.stage = 'join'; }
    else { S.challenge = r.challenge; S.user = r.name; S.stage = 'app'; await loadAll(); }
  } catch (e) { S.stage = 'auth'; S.err = e.message; }
  render(); scheduleReminder();
}
async function loadAll(refreshChallenge = false) {
  if (refreshChallenge) { const ch = await store.getChallenge(); if (ch) S.challenge = ch; }
  S.day = clampDay(S.day, S.challenge);
  [S.daily, S.weekly] = await Promise.all([store.getDaily(), store.getWeekly()]);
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
  let t = 0; for (let i = 0; i < 7; i++) t += dailyPoints(S.daily[addDays(ws, i)]); return t;
}
function viewToday() {
  const now = today();
  const minDay = S.challenge?.start_date || null;
  const maxDay = S.challenge?.end_date && S.challenge.end_date < now ? S.challenge.end_date : now;
  const notStarted = !!(minDay && now < minDay);
  const ended = !!(S.challenge?.end_date && now > S.challenge.end_date);
  S.day = clampDay(S.day, S.challenge, now);
  const canEdit = isValidDay(S.day, S.challenge, now);
  const prevDisabled = notStarted || !!(minDay && S.day <= minDay);
  const nextDisabled = notStarted || S.day >= maxDay;
  const saved = S.daily[S.day]; const f = S.draft[S.day] || saved || {}; const pts = dailyPoints(f);
  const dirty = !!S.draft[S.day] && DAILY.some(c => !!S.draft[S.day][c.key] !== !!(saved || {})[c.key]);
  const btn = !canEdit ? [notStarted ? 'Not open yet' : 'Outside challenge', 'disabled']
    : !saved ? ['Submit day', '']
    : dirty ? ['Update day', '']
    : ['Submitted ✓', 'disabled'];
  const d = parse(S.day); const isToday = S.day === now;
  const label = isToday ? 'Today' : S.day === addDays(now, -1) ? 'Yesterday' : d.toLocaleDateString('en-US', { weekday: 'long' });
  const ws = weekStart(S.day);
  const notice = notStarted
    ? `<div class="card notice" data-testid="challenge-notice">Starts <b>${fmtShort(minDay)}</b>. Daily logging opens once the challenge begins.</div>`
    : ended
    ? `<div class="card notice" data-testid="challenge-notice">Challenge ended <b>${fmtShort(S.challenge.end_date)}</b>. You can still update days within the challenge.</div>`
    : '';
  return `${notice}<div class="daynav">
    <button class="iconbtn" id="prev" aria-label="Previous day" ${prevDisabled ? 'disabled' : ''}>‹</button>
    <div class="t"><b>${label}</b><span class="muted">${d.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}</span></div>
    <button class="iconbtn" id="next" aria-label="Next day" ${nextDisabled ? 'disabled' : ''}>›</button></div>
  ${DAILY.map(c => `<button class="chal" data-key="${c.key}" aria-pressed="${!!f[c.key]}" ${canEdit ? '' : 'disabled'} data-testid="daily-${c.key}">
      <span class="box" aria-hidden="true">✓</span><span class="grow"><b>${c.label}</b><span class="muted">${c.hint}</span></span><span class="pts num">+${c.pts}</span></button>`).join('')}
  <div class="total"><span class="muted">Points for this day</span><b class="num" data-testid="day-total">${pts}<span class="muted" style="font-size:14px;font-weight:500"> / ${MAX_DAILY}</span></b></div>
  <button class="btn" id="submitDay" ${btn[1]} data-testid="btn-submit-day" style="margin:0 0 var(--s4)${btn[1] ? ';opacity:.6' : ''}">${btn[0]}</button>
  <div class="card"><div class="weekhead"><b>Week of ${parse(ws).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</b><span class="muted num">${weekDaysTotal(ws)} challenge pts</span></div>
    <div class="row" aria-label="Daily completion">${[0, 1, 2, 3, 4, 5, 6].map(i => {
      const dd = addDays(ws, i); const p = dailyPoints(S.daily[dd]); const valid = isValidDay(dd, S.challenge, now);
      return `<div class="grow" style="text-align:center"><div class="muted" style="font-size:11px${valid ? '' : ';opacity:.45'}">${'MTWTFSS'[i]}</div><div style="height:6px;border-radius:9px;margin-top:4px;background:${p ? 'var(--green-2)' : 'var(--line)'};opacity:${p ? .35 + .65 * p / MAX_DAILY : valid ? 1 : .35}"></div></div>`;
    }).join('')}</div></div>`;
}

function viewSteps() {
  const now = today();
  const cur = weekStart(now);
  const weeks = challengeWeeks(S.challenge, now);
  const topMin = TIERS[0].min;
  const lowMin = TIERS[TIERS.length - 1].min;
  const rows = weeks.length ? weeks.map(ws => {
    const v = S.weekly[ws]; const has = v != null; const p = has ? stepPoints(v) : null;
    const end = addDays(ws, 6); const fm = x => parse(x).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const nt = has ? nextTier(v) : null;
    return `<div class="card" data-week="${ws}"><div class="weekhead"><b>${ws === cur ? 'This week' : fm(ws) + ' – ' + fm(end)}</b>
      <span class="badge ${!has ? 'none' : p < 0 ? 'neg' : ''}" data-testid="steps-badge-${ws}">${has ? sgn(p) + ' pts' : 'Not entered'}</span></div>
      ${ws === cur ? `<div class="muted" style="margin-bottom:8px">${fm(ws)} – ${fm(end)}</div>` : ''}
      <div class="row"><input type="number" inputmode="numeric" min="0" max="500000" step="1" placeholder="Weekly total" value="${has ? v : ''}" aria-label="Steps for week of ${fm(ws)}" data-testid="steps-${ws}">
      <button class="btn sm" data-save="${ws}">Save</button></div>
      ${has ? `<div class="bar ${p < 0 ? 'low' : ''}" style="margin-top:12px"><i style="width:${Math.min(100, v * 100 / topMin)}%"></i></div>
      <div class="muted" style="margin-top:6px">${nt ? `${nf(nt.remaining)} more steps for +${nt.pts} pts` : 'Top tier reached'}</div>` : ''}</div>`;
  }).join('') : (() => {
    const first = firstChallengeWeek(S.challenge);
    const msg = first
      ? `First eligible week begins <b>${fmtShort(first)}</b>. Weekly steps open once that week starts.`
      : `No full Monday–Sunday weeks fall within this challenge's dates (${fmtShort(S.challenge.start_date)} – ${fmtShort(S.challenge.end_date)}).`;
    return `<div class="card" data-testid="steps-empty"><p class="muted" style="margin:0">${msg}</p></div>`;
  })();
  return `<div class="card" style="background:var(--tint);border-color:transparent"><b>Weekly step tiers</b>
    <div class="muted num" style="margin-top:6px">${TIERS.map(t => `${nf(t.min)}+ = ${t.pts}`).join(' · ')} · under ${nf(lowMin)} = ${PENALTY}</div></div>${rows}`;
}

function viewBoard() {
  if (!S.board) return '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
  const rows = [...S.board].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  let rank = 0, prev = null;
  return `<div class="weekhead"><h2 style="margin:0">Standings</h2><button class="btn alt sm" id="refresh" data-testid="btn-refresh">Refresh</button></div>
  ${rows.map((r, i) => { if (r.total !== prev) rank = i + 1; prev = r.total;
    return `<div class="rank p${rank} ${r.is_me ? 'me' : ''}" data-testid="rank-${i}"><span class="pos">${rank}</span>
    <div class="grow"><b>${esc(r.name)}${r.is_me ? ' (you)' : ''}</b><div class="sub num">${r.daily_points} daily · ${sgn(r.step_points)} steps · ${r.weeks_logged} wk logged</div></div>
    <span class="tot num">${r.total}</span></div>`; }).join('')}
  <p class="muted" style="margin-top:var(--s4)">Weeks only count once steps are entered, so a missing week never costs you -10 by itself.</p>`;
}

function viewMe() {
  const rem = prefs.get('remind', { on: false, time: '20:30' });
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  const range = S.challenge.start_date
    ? (S.challenge.end_date ? `${fmtShort(S.challenge.start_date)} – ${fmtShort(S.challenge.end_date)}` : `Started ${fmtShort(S.challenge.start_date)}`)
    : 'No dates set';
  return `<div class="card"><h2>${esc(S.user)}</h2><span class="muted">${esc(S.challenge.name)}</span>
    <label>Invite code (share the link below)</label><div class="code" data-testid="invite-code">${esc(S.challenge.code)}</div>
    <button class="btn alt" id="copy">Copy invite link</button></div>
  <div class="card"><h2>Challenge dates</h2>
    <div style="font-weight:700" data-testid="challenge-dates">${esc(range)}</div>
    <p class="muted" style="margin:8px 0 0;font-size:13px">Any member can edit the start and end dates for everyone. Scoring rules cannot be changed.</p>
    <button class="btn alt" id="editDates" data-testid="btn-edit-dates">Edit challenge dates</button></div>
  <div class="card"><h2>Daily reminder</h2>
    <div class="toggle"><span>Remind me to log my day</span><input type="checkbox" class="sw" id="remOn" ${rem.on ? 'checked' : ''} aria-label="Daily reminder" data-testid="toggle-reminder"></div>
    <label for="remTime">Time</label><input type="time" id="remTime" value="${rem.time}">
    <p class="muted" style="margin:12px 0 0">${perm === 'denied' ? 'Notifications are blocked for this app in iOS Settings.' :
      perm === 'unsupported' ? 'Add the app to your Home Screen first, then reopen it to enable reminders.' :
      'Reminders fire while the app is open or recently active. For a guaranteed alarm, also add an iOS Shortcuts or Reminders alert.'}</p></div>
  <button class="btn danger" id="leave" data-testid="btn-leave">${live ? 'Sign out' : 'Reset demo'}</button>`;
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

const TABS = [['today', 'Today'], ['steps', 'Steps'], ['board', 'Board'], ['me', 'Me']];
function render() {
  const keep = document.activeElement?.id;
  if (S.stage === 'auth') { $app.innerHTML = viewAuth(); bindAuth(); return; }
  if (S.stage === 'join') { $app.innerHTML = viewJoin(); bindJoin(); return; }
  const body = { today: viewToday, steps: viewSteps, board: viewBoard, me: viewMe }[S.tab]();
  const sub = S.challenge.name;
  $app.innerHTML = `${live ? '' : '<div class="demo">Demo mode: data stays on this device and the other players are samples.</div>'}
  <header class="top"><div><h1>${{ today: 'Daily challenges', steps: 'Weekly steps', board: 'Leaderboard', me: 'Profile' }[S.tab]}</h1><small>${esc(sub)}</small></div>
  <span class="pill num" data-testid="my-total">${myTotal()} pts</span></header>
  <main>${body}</main>
  <nav class="tabs" aria-label="Main">${TABS.map(([k, l]) => `<button data-tab="${k}" ${S.tab === k ? 'aria-current="page"' : ''} data-testid="tab-${k}">${ICON[k === 'me' ? 'me' : k]}${l}</button>`).join('')}</nav>${viewEditModal()}`;
  bindApp(); if (keep) document.getElementById(keep)?.focus?.();
}
function myTotal() {
  const d = Object.values(S.daily).reduce((a, f) => a + dailyPoints(f), 0);
  const w = Object.values(S.weekly).reduce((a, v) => a + stepPoints(v), 0);
  return d + w;
}

// ---------- bindings ----------
function bindAuth() {
  const form = document.getElementById('authForm'); const up = form.dataset.up === 'true';
  document.getElementById('switchMode').onclick = () => { S.authMode = up ? 'in' : 'up'; S.err = ''; render(); };
  form.onsubmit = e => { e.preventDefault();
    const code = up ? form.inv.value.trim().toUpperCase() : ''; const name = up ? form.nm.value.trim() : '';
    if (up) { S.invite = code; S.pendingName = name; }
    guard(async () => { const r = await store.signIn(form.em.value, form.pw.value, up, code, name);
      if (!r.challenge) S.stage = 'join'; else { S.challenge = r.challenge; S.user = r.name; S.stage = 'app'; await loadAll(); } }); };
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
        if (!startDate || !endDate) throw new Error('Start date and end date are required');
        if (endDate < startDate) throw new Error('End date must be on or after start date');
        S.challenge = await store.createChallenge(f.cn.value.trim(), name, startDate, endDate);
      } else {
        S.challenge = await store.joinChallenge(f.cc.value || 'DEMO42', name);
      }
      S.user = name; S.stage = 'app'; S.tab = S.mode === 'create' ? 'me' : 'today'; await loadAll();
    }); };
}
async function loadBoard() { S.board = await store.leaderboard(); render(); }
function bindApp() {
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; render(); window.scrollTo(0, 0); if (S.tab === 'board') guard(loadBoard); });
  if (S.tab === 'today') {
    document.getElementById('prev').onclick = () => { const d = addDays(S.day, -1); if (isValidDay(d, S.challenge)) { S.day = d; render(); } };
    document.getElementById('next').onclick = () => { const d = addDays(S.day, 1); if (isValidDay(d, S.challenge)) { S.day = d; render(); } };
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
  if (S.tab === 'steps') document.querySelectorAll('[data-save]').forEach(b => b.onclick = () => {
    const ws = b.dataset.save; const raw = document.querySelector(`[data-testid="steps-${ws}"]`).value.trim();
    guard(async () => {
      if (!isValidWeek(ws, S.challenge)) throw new Error('You can only log full weeks within the challenge up to this week.');
      if (raw === '') { await store.setWeekly(ws, null); delete S.weekly[ws]; toast('Cleared'); }
      else { const n = Math.round(Number(raw)); if (!(n >= 0 && n <= 500000)) throw new Error('Enter a step total between 0 and 500,000');
        await store.setWeekly(ws, n); S.weekly[ws] = n; toast('Saved: ' + sgn(stepPoints(n)) + ' pts'); }
    });
  });
  if (S.tab === 'board') document.getElementById('refresh')?.addEventListener('click', () => guard(loadBoard));
  if (S.tab === 'me') {
    const save = () => { prefs.set('remind', { on: document.getElementById('remOn').checked, time: document.getElementById('remTime').value || '20:30' }); };
    document.getElementById('remOn').onchange = async e => {
      if (e.target.checked && 'Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch {} }
      save(); render(); toast(e.target.checked ? 'Reminder on' : 'Reminder off');
    };
    document.getElementById('remTime').onchange = () => { save(); toast('Time saved'); };
    document.getElementById('copy').onclick = async () => { try { await navigator.clipboard.writeText(location.origin + location.pathname + '?invite=' + S.challenge.code); toast('Invite link copied'); } catch { toast('Long-press the code to copy'); } };
    document.getElementById('editDates').onclick = () => {
      const start = S.challenge.start_date || today();
      const end = S.challenge.end_date || addDays(start, 27);
      S.editModal = { step: 'edit', start, end, err: '' };
      render();
    };
    document.getElementById('leave').onclick = () => guard(async () => { await store.leave(); S.stage = live ? 'auth' : 'join'; S.challenge = null; S.editModal = null; S.daily = {}; S.weekly = {}; S.draft = {}; S.board = null; S.day = today(); S.tab = 'today'; });
  }
  if (S.editModal) {
    document.getElementById('modalBg').onclick = e => { if (e.target.id === 'modalBg') { S.editModal = null; render(); } };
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
        if (!start || !end) { S.editModal.err = 'Start date and end date are required'; render(); return; }
        if (end < start) { S.editModal.err = 'End date must be on or after start date'; render(); return; }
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
            S.day = clampDay(S.day, S.challenge);
            S.draft = {}; S.board = null; S.editModal = null;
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

// ---------- reminders (best effort; real background push needs a server) ----------
let lastFired = '';
function scheduleReminder() {
  setInterval(async () => {
    const r = prefs.get('remind', { on: false }); if (!r.on || S.stage !== 'app') return;
    const now = new Date(); const hm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    const key = today() + hm;
    if (hm < r.time || lastFired.startsWith(today()) || !isValidDay(today(), S.challenge) || dailyPoints(S.daily[today()]) >= MAX_DAILY) return;
    lastFired = key;
    if ('Notification' in window && Notification.permission === 'granted') {
      const reg = await navigator.serviceWorker?.getRegistration?.();
      const opts = { body: 'Log today\'s challenges before bed.', icon: 'icons/icon-192.png' };
      if (reg) reg.showNotification('Step Challenge', opts); else new Notification('Step Challenge', opts);
    } else toast('Reminder: log today\'s challenges');
  }, 30000);
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.editModal) { S.editModal = null; render(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.stage === 'app') loadAll(true).then(render).catch(() => {}); });

if ('serviceWorker' in navigator) { try { navigator.serviceWorker.register('sw.js').catch(() => {}); } catch {} }
boot();
