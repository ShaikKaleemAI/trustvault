'use strict';
/* TrustVault client. Every decision shown here is re-checked by the server; hiding a button is only UX. */
class Raw { constructor(s) { this.s = s; } }
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const val = (v) => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(val).join('') : v == null || v === false ? '' : esc(v));
const html = (st, ...v) => new Raw(st.reduce((o, s, i) => o + s + (i < v.length ? val(v[i]) : ''), ''));
const $ = (s) => document.querySelector(s);
const ic = (n, c = '') => html`<img class="ic ${c}" src="/assets/UI-Controls/${n}.png" alt="">`;
const initials = (n) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const fmtSize = (b) => (b < 1024 ? b + ' B' : b < 1048576 ? Math.round(b / 1024) + ' KB' : (b / 1048576).toFixed(1) + ' MB');
const fmtDay = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtTime = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

const S = { user: null, owned: [], shared: [], q: '', doc: null, trail: null, verify: null, expired: false, loaded: false, uploads: [] };
let types = { extensions: {}, fallback: 'Icons/Fallback/file.png' }, tok = 0, poll;
fetch('/assets/File-Types/file-types.json').then((r) => r.json()).then((j) => { types = j; });
function iconFor(name) {
  const parts = name.toLowerCase().split('.').slice(1);
  for (let i = 0; i < parts.length; i++) { const k = parts.slice(i).join('.'); if (types.extensions[k]) return '/assets/File-Types/' + types.extensions[k].split('/').map(encodeURIComponent).join('/'); }
  return '/assets/File-Types/' + types.fallback;
}
const fileImg = (n, c = 'ficon') => html`<img class="${c}" src="${iconFor(n)}" alt="">`;

async function api(method, url, body) {
  let res;
  try { res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' }); }
  catch { throw Object.assign(new Error('You appear to be offline'), { status: 0 }); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && S.user && !url.includes('/auth/')) { S.user = null; S.expired = true; go('/expired'); }
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong'), { status: res.status, data });
  return data;
}
const toast = (m, bad) => { const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.innerHTML = html`${ic(bad ? 'close' : 'success')}<span>${m}</span>`.s; $('#toasts').append(t); setTimeout(() => t.remove(), 3500); };
const go = (p) => { if (location.hash === '#' + p) route(); else location.hash = p; };
const modal = (inner) => { $('#overlay').innerHTML = html`<div class="scrim" data-act="scrim"><div class="modal" role="dialog" aria-modal="true">${inner}</div></div>`.s; $('#overlay .modal button, #overlay .modal input')?.focus(); };
const closeOverlay = () => { $('#overlay').innerHTML = ''; };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeOverlay(); });

/* ---------- data ---------- */
async function loadDocs() { const d = await api('GET', '/api/documents'); S.owned = d.owned; S.shared = d.shared; S.loaded = true; }
const match = (d) => !S.q || d.name.toLowerCase().includes(S.q.toLowerCase());

/* ---------- views ---------- */
const logo = html`<a class="logo" href="#/files"><img src="/assets/Brand/folded-file-192.png" alt="">TrustVault</a>`;
/* ---------- auth ---------- */
const PW = window.PwStrength;
const ART = { signin: 'sign-in-document', register: 'registration-documents', verify: 'session-lock', forgot: 'session-lock', reset: 'session-lock' };
const POINTS = [['Private by default', 'Only people you add can open a file.'], ['Exact permissions', 'View-only or download — change or revoke any time.'], ['A trail you can trust', 'Every open, download and share is logged.']];
const eyeBtn = html`<button type="button" class="eyebtn" data-act="eye" aria-label="Show password" aria-pressed="false">${ic('view')}</button>`;
const pwField = (id, name, label, ph, ac) => html`<div class="field"><label for="${id}">${label}</label><div class="pw"><input class="input" id="${id}" name="${name}" type="password" autocomplete="${ac}" placeholder="${ph}" required>${eyeBtn}</div></div>`;
const meterBox = html`<div class="meter" id="meter" data-s="0" data-n="0"><div class="segs" aria-hidden="true"><i></i><i></i><i></i><i></i></div><p class="mlabel" id="mlabel" aria-live="polite">Use 8+ characters with a mix of letters, numbers and symbols</p><p class="mtip" id="mtip"></p></div>`;
const matchBox = html`<p class="match" id="match" aria-live="polite"></p>`;
const emailField = (v = '') => html`<div class="field"><label for="email">Email</label><input class="input" id="email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="Enter your email" value="${v}" required></div>`;
const otpBoxes = html`<div class="otp" id="otp" role="group" aria-label="6-digit code">${[0, 1, 2, 3, 4, 5].map((i) => html`<input class="otp-d" inputmode="numeric" pattern="[0-9]*" maxlength="${i ? 1 : 6}" autocomplete="${i ? 'off' : 'one-time-code'}" aria-label="Digit ${i + 1}">`)}</div>`;
const submitBtn = (label) => html`<button class="btn block lg" type="submit"><span class="lbl">${label}</span><span class="dots" aria-hidden="true"></span></button>`;
function authLayout(mode, inner) {
  const hero = mode === 'signin' || mode === 'register';
  return html`<main class="auth"><section class="auth-main"><a class="logo auth-logo" href="#/signin"><img src="/assets/Brand/folded-file-192.png" alt="">TrustVault</a>
  <div class="auth-card">${hero ? html`<img class="auth-art-m" src="/assets/Artwork/${ART[mode]}.webp" alt="">` : ''}${inner}</div>
  <p class="auth-foot">${ic('lock', 'sm')}Private by default. Every access is logged.</p></section>
  <aside class="auth-art" aria-hidden="true"><img src="/assets/Artwork/${ART[mode]}.webp" alt=""><h2>Share documents. Prove who opened them.</h2><ul class="points">${POINTS.map(([t, d]) => html`<li>${ic('success', 'sm')}<div><b>${t}</b><span>${d}</span></div></li>`)}</ul></aside></main>`;
}
function authView(mode) {
  const pend = S.pending || {};
  const resendLine = html`<p class="alt resend" id="resend"></p>`;
  if (mode === 'register') return authLayout(mode, html`<form class="auth-form" data-form="register" novalidate><h1>Create account</h1><p class="lead">Free, private, and ready in a minute.</p>
    <div class="field"><label for="name">Full name</label><input class="input" id="name" name="name" autocomplete="name" placeholder="Enter your full name" required></div>
    ${emailField()}${pwField('pw', 'password', 'Password', 'Create a password (8+ characters)', 'new-password')}${meterBox}
    ${pwField('pw2', 'confirm', 'Confirm password', 'Re-enter your password', 'new-password')}${matchBox}
    <p class="err" id="formerr" role="alert"></p>${submitBtn('Create account')}
    <p class="alt">Already have an account? <a href="#/signin">Sign in</a></p></form>`);
  if (mode === 'verify') return authLayout(mode, html`<form class="auth-form" data-form="verify" novalidate><h1>Check your email</h1>
    <p class="lead">We sent a 6-digit code to <b class="brk">${pend.email}</b>. It expires in 10 minutes.</p>${otpBoxes}
    <p class="err center" id="formerr" role="alert"></p>${submitBtn('Verify email')}${resendLine}
    <p class="alt"><button type="button" class="link" data-act="changeemail">Wrong email? Start over</button></p></form>`);
  if (mode === 'forgot') return authLayout(mode, html`<form class="auth-form" data-form="forgot" novalidate><h1>Forgot password?</h1><p class="lead">Enter your email and we’ll send a code to reset it.</p>
    ${emailField(pend.email || '')}<p class="err" id="formerr" role="alert"></p>${submitBtn('Send reset code')}<p class="alt"><a href="#/signin">Back to sign in</a></p></form>`);
  if (mode === 'reset') return authLayout(mode, html`<form class="auth-form" data-form="reset" novalidate><h1>Reset password</h1>
    <p class="lead">If an account exists for <b class="brk">${pend.email}</b>, we’ve emailed a 6-digit code. Check Spam or Promotions too. No account yet? <a href="#/register">Create one</a>.</p>${otpBoxes}
    <div style="height:18px"></div>${pwField('pw', 'password', 'New password', 'Create a new password', 'new-password')}${meterBox}${pwField('pw2', 'confirm', 'Confirm new password', 'Re-enter your new password', 'new-password')}${matchBox}
    <p class="err" id="formerr" role="alert"></p>${submitBtn('Update password')}${resendLine}<p class="alt"><a href="#/signin">Back to sign in</a></p></form>`);
  return authLayout('signin', html`<form class="auth-form" data-form="signin" novalidate><h1>Sign in</h1><p class="lead">Welcome back. Your documents are waiting.</p>
    ${emailField()}${pwField('pw', 'password', 'Password', 'Enter your password', 'current-password')}
    ${S.cfg?.reset ? html`<div class="rowline"><a href="#/forgot">Forgot password?</a></div>` : ''}
    <p class="err" id="formerr" role="alert"></p>${submitBtn('Sign in')}
    <p class="alt">Don’t have an account? <a href="#/register">Create account</a></p></form>`);
}
const AUTH_ROUTES = { '/signin': 'signin', '/register': 'register', '/verify': 'verify', '/forgot': 'forgot', '/reset': 'reset' };
function setPending(email, purpose, secs) { S.pending = { email, purpose, resendAt: Date.now() + (secs || 60) * 1000 }; try { sessionStorage.setItem('tv_pending', JSON.stringify(S.pending)); } catch {} }
function clearPending() { S.pending = null; try { sessionStorage.removeItem('tv_pending'); } catch {} }
try { S.pending = JSON.parse(sessionStorage.getItem('tv_pending') || 'null'); } catch { S.pending = null; }
function updateMeter() {
  const pw = $('#pw'), m = $('#meter'); if (!pw || !m) return;
  const r = PW.evaluate(pw.value, { name: $('#name')?.value, email: $('#email')?.value || S.pending?.email });
  m.dataset.s = r.score; m.dataset.n = r.empty ? 0 : Math.max(1, r.score);
  $('#mlabel').textContent = r.empty ? 'Use 8+ characters with a mix of letters, numbers and symbols' : `${r.label}${r.ok ? '' : ' — not accepted yet'}`;
  $('#mtip').textContent = r.empty ? '' : (r.tips[0] || 'Nice — that’s a strong password');
  updateMatch();
}
function updateMatch() {
  const a = $('#pw')?.value, b = $('#pw2')?.value, el = $('#match'); if (!el) return;
  if (!b) { el.textContent = ''; el.className = 'match'; return; }
  const ok = a === b; el.className = 'match ' + (ok ? 'ok' : 'no'); el.textContent = ok ? '✓ Passwords match' : 'Passwords don’t match yet';
}
const otpEls = () => [...document.querySelectorAll('.otp-d')], otpValue = () => otpEls().map((i) => i.value).join('');
function otpFill(from, digits) { const els = otpEls(); [...digits].slice(0, 6 - from).forEach((d, k) => { els[from + k].value = d; }); els[Math.min(5, from + digits.length)].focus(); if (otpValue().length === 6) els[0].form.requestSubmit(); }
function tickResend() {
  clearInterval(poll); const el = $('#resend'); if (!el) return;
  const draw = () => { const left = Math.ceil(((S.pending?.resendAt || 0) - Date.now()) / 1000); const e = $('#resend'); if (!e) return clearInterval(poll);
    e.innerHTML = left > 0 ? html`Didn’t get it? Resend in <b>${left}s</b>`.s : html`Didn’t get it? <button type="button" class="link" data-act="resend">Resend code</button>`.s; };
  draw(); poll = setInterval(draw, 1000);
}
function shell(active, content, opts = {}) {
  const nav = [['files', 'My documents', 'folder'], ['shared', 'Shared with me', 'shared'], ['activity', 'Activity', 'activity']];
  return html`<div class="shell"><header class="top">${logo}
  <div class="search"><img src="/assets/UI-Controls/search.png" class="ic" alt=""><input class="input" data-search placeholder="Search files" aria-label="Search files" value="${S.q}"></div>
  <button class="acct" data-act="acctmenu" aria-label="Account menu"><span class="av">${initials(S.user.name)}</span><span class="dn">${S.user.name}</span>${ic('expand', 'sm')}</button></header>
  <nav class="side" aria-label="Main">${nav.map(([k, l, i]) => html`<a href="#/${k}" class="${active === k ? 'on' : ''}">${ic(i)}${l}</a>`)}</nav>
  <main class="main" id="main">${content}</main>
  <nav class="tabbar" aria-label="Main">${[['files', 'Library', 'folder', ['files', 'shared']], ['activity', 'Activity', 'activity', ['activity']], ['account', 'Account', 'account', ['account']]].map(([k, l, i, a]) => html`<a href="#/${k}" class="${a.includes(active) ? 'on' : ''}">${ic(i)}${l}</a>`)}</nav></div>`;
}
const state = (art, title, msg, btns = '') => html`<div class="state"><img src="/assets/Artwork/${art}.webp" alt=""><h1>${title}</h1><p>${msg}</p>${btns}</div>`;
const skeleton = html`<div class="state"><div class="spin" role="status" aria-label="Loading"></div></div>`;

function libraryHead(which) {
  return html`<div class="head"><h1>${which === 'files' ? 'My documents' : 'Shared with me'}</h1><button class="btn" data-act="upload">${ic('upload')}Upload file</button></div>
  <div class="tabs"><a href="#/files" class="${which === 'files' ? 'on' : ''}">My documents</a><a href="#/shared" class="${which === 'shared' ? 'on' : ''}">Shared with me</a></div>
  <div class="search mobile-search"><img src="/assets/UI-Controls/search.png" class="ic" alt=""><input class="input" data-search placeholder="Search files" aria-label="Search files" value="${S.q}"></div><div id="list">${listView(which)}</div>`;
}
const rowSkel = html`<div class="list" aria-busy="true">${[0, 1, 2, 3].map(() => html`<div class="row skel"><i class="sk sq"></i><div><i class="sk ln1"></i><i class="sk ln2"></i></div><span></span><span></span></div>`)}</div>`;
function listView(which) {
  if (!S.loaded) return rowSkel;
  const items = (which === 'files' ? S.owned : S.shared).filter(match);
  if (!items.length) {
    if (S.q) return html`<div class="empty"><h2>No matches</h2><p>Nothing named “${S.q}”.</p></div>`;
    return which === 'files'
      ? html`<div class="empty"><img src="/assets/Artwork/empty-folder.webp" alt=""><h2>No documents yet</h2><p>Files you upload stay private until you share them.</p><button class="btn" data-act="upload">${ic('upload')}Upload file</button></div>`
      : html`<div class="empty"><img src="/assets/Artwork/file-stack.webp" alt=""><h2>Nothing shared with you yet</h2><p>When a colleague shares a document, it appears here.</p></div>`;
  }
  const head = which === 'files' ? html`<div class="lhead"><span></span><span>Name</span><span>Shared with</span><span></span></div>` : html`<div class="lhead"><span></span><span>Name</span><span>Owner · access</span><span></span></div>`;
  return html`${head}<div class="list" role="list">${items.map((d, i) => html`<div class="row" role="listitem" tabindex="0" style="animation-delay:${Math.min(i, 8) * 30}ms" data-act="open" data-id="${d.id}" data-shared="${which === 'shared' ? 1 : ''}">
    ${fileImg(d.name)}<div style="min-width:0"><div class="nm">${d.name}</div><div class="sub">${fmtSize(d.size)}${which === 'shared' ? html` · ${d.owner.name} · ${d.my_access === 'download' ? 'Can download' : 'Can view'}` : ''}</div></div>
    <div class="chips">${which === 'files' ? (d.shares.length ? d.shares.slice(0, 2).map((s) => html`<span class="chip">${ic('account', 'sm')}${s.name} · ${s.permission === 'download' ? 'Can download' : 'Can view'}</span>`) : html`<span class="chip grey">${ic('lock', 'sm')}Private</span>`) : html`<span class="sub">${d.owner.name}</span><span class="chip">${d.my_access === 'download' ? 'Can download' : 'Can view'}</span>`}${which === 'files' && d.shares.length > 2 ? html`<span class="chip grey">+${d.shares.length - 2}</span>` : ''}</div>
    ${which === 'files' ? html`<button class="iconbtn flat" data-act="rowmenu" data-id="${d.id}" aria-label="More actions for ${d.name}">${ic('more')}</button>` : html`<span></span>`}</div>`)}</div>`;
}
const permLabel = (p) => (p === 'download' ? 'Can download' : 'Can view');
function docView(d, tab) {
  const own = d.can_manage;
  return html`<div class="crumb"><a href="#/files">Files</a>›<span>${d.name}</span></div>
  <div class="dochead">${fileImg(d.name)}<div class="grow"><h1>${d.name}</h1><div class="sub">${d.name.includes('.') ? d.name.split('.').pop().toUpperCase() : 'File'} · ${fmtSize(d.size)} · Uploaded ${fmtDay(d.created_at)}</div></div>
  <div class="acts">${d.can_view && d.previewable ? html`<a class="btn ghost" href="#/read/${d.id}">${ic('view')}Open</a>` : ''}${d.can_download ? html`<button class="iconbtn" data-act="download" data-id="${d.id}" aria-label="Download">${ic('download')}</button>` : ''}${own ? html`<button class="btn" data-act="focusshare">${ic('add-colleague')}Share</button><button class="iconbtn" data-act="delete" data-id="${d.id}" aria-label="Delete document">${ic('delete')}</button>` : ''}</div></div>
  <div class="dtabs"><a href="#/doc/${d.id}" class="${tab === 'people' ? 'on' : ''}">People</a><a href="#/doc/${d.id}/activity" class="${tab === 'activity' ? 'on' : ''}">Activity</a></div>
  ${tab === 'people' ? html`
  <form class="addrow" data-form="share" data-id="${d.id}"><input class="input" id="shareemail" name="email" type="email" placeholder="Add colleague email" aria-label="Colleague email" required>
  <select class="input" name="permission" aria-label="Permission"><option value="view">Can view</option><option value="download">Can download</option></select><button class="btn" type="submit">Add</button></form><p class="err" id="formerr" role="alert"></p>
  <div class="person"><span class="av">${initials(d.owner.name)}</span><div class="grow"><div class="nm">${d.owner.name}</div></div><span class="chip grey">Owner</span><span style="width:40px"></span></div>
  ${(d.shares || []).map((s) => html`<div class="person"><span class="av">${initials(s.name)}</span><div class="grow"><div class="nm">${s.name}</div><div class="sub">${s.email}</div></div><span class="chip">${permLabel(s.permission)}</span>
  <button class="iconbtn flat" data-act="personmenu" data-id="${d.id}" data-uid="${s.user_id}" data-perm="${s.permission}" aria-label="Actions for ${s.name}">${ic('more')}</button></div>`)}
  ${(d.shares || []).length ? '' : html`<p class="sub" style="padding:14px 0">Only you can see this document. Add a colleague to share it.</p>`}`
  : trailView(S.trail, true)}`;
}
const describe = (e) => {
  const t = e.target_name; const who = e.actor_name || 'Someone'; const doc = e.document_name;
  switch (e.action) {
    case 'upload': return html`<b>${who}</b> uploaded ${doc}`;
    case 'share': return html`<b>${who}</b> granted ${t} ${e.detail && e.detail.includes('->') ? 'a change to ' + e.detail.split('->')[1] : e.detail} access${doc ? html` to ${doc}` : ''}`;
    case 'revoke': return html`<b>${who}</b> removed ${t}’s access${doc ? html` to ${doc}` : ''}`;
    case 'view': return html`<b>${who}</b> viewed ${doc || 'the document'}`;
    case 'download': return html`<b>${who}</b> downloaded ${doc || 'the document'}`;
    case 'delete': return html`<b>${who}</b> deleted ${doc}`;
    case 'login': return html`<b>${who}</b> signed in`;
    case 'settings_changed': return html`<b>${who}</b> changed a setting: ${e.detail}`;
    case 'admin_granted': return html`<b>${who}</b> was made an admin (${e.detail})`;
    case 'email_verified': return html`<b>${who}</b> verified their email`;
    case 'password_reset': return html`<b>${who}</b> reset their password`;
    case 'login_failed': return html`Failed sign-in attempt (${e.detail})`;
    default: return html`<b>${who}</b> ${e.action}`;
  }
};
const evIcon = { upload: 'upload', share: 'add-colleague', revoke: 'close', view: 'view', download: 'download', delete: 'delete', login: 'account', login_failed: 'lock', settings_changed: 'account', admin_granted: 'account', email_verified: 'success', password_reset: 'lock' };
function trailView(t, compact) {
  if (!t) return skeleton;
  if (!t.length) return html`<div class="empty"><img src="/assets/Artwork/file-stack.webp" alt=""><h2>No activity yet</h2></div>`;
  let day = '';
  return html`${t.map((e) => { const d = fmtDay(e.ts), h = d !== day ? html`<div class="day">${d}</div>` : ''; day = d; return html`${h}<div class="ev">${ic(evIcon[e.action] || 'activity')}<div class="grow">${describe(e)}${compact || !e.document_name || e.action === 'upload' ? '' : ''}</div><time>${fmtTime(e.ts)}</time></div>`; })}`;
}
function activityView() {
  const v = S.verify;
  return html`<div class="head"><h1>Activity</h1>${v ? html`<span class="verify ${v.ok ? '' : 'bad'}">${ic(v.ok ? 'success' : 'lock', 'sm')}${v.ok ? `Audit trail verified · ${v.count} entries` : `Tampering detected at entry #${v.brokenAt}`}</span>` : ''}</div><p class="sub" style="margin-bottom:8px">Append-only record of security-relevant actions on your documents.</p>${trailView(S.trail)}`;
}
function accountView() {
  const st = S.settings, on = st?.email_otp;
  const panel = S.user.role === 'admin' && st ? html`<section class="setting" aria-labelledby="sethead"><div class="row2"><div><h2 id="sethead">Sign-up verification</h2>
    <span class="modebadge ${on ? 'live' : 'test'}">${on ? 'Verified mode · email code required' : 'Testing mode · instant sign-up'}</span></div>
    <button class="switch" role="switch" aria-checked="${on ? 'true' : 'false'}" aria-label="Require an email code at sign-up" data-act="toggleotp" ${!on && !st.email_configured ? 'disabled' : ''}></button></div>
    <p class="sub" style="margin-top:10px">${on ? 'New accounts must enter a 6-digit code sent to their email before they can sign in. Existing accounts are not affected.' : 'Anyone can create an account straight away, with no email step. Use this while people are testing the app.'}</p>
    <p class="sub">Email delivery: <b>${st.email_configured ? 'ready' : 'not set up on this server'}</b>${st.changed_by ? ` · last changed by ${st.changed_by}` : ''}. Changes are recorded in the audit log.</p></section>` : '';
  return html`<div class="head"><h1>Account</h1></div><div class="person"><span class="av" style="width:56px;height:56px;font-size:18px">${initials(S.user.name)}</span><div class="grow"><div class="nm">${S.user.name}</div><div class="sub">${S.user.email}${S.user.role === 'admin' ? ' · Admin' : ''}</div></div></div>
  ${panel}
  <p style="margin-top:24px"><button class="btn ghost block" data-act="logout">${ic('sign-out')}Sign out</button></p>`;
}

/* ---------- reader ---------- */
let blobUrl = null, zoom = 1, pdfDoc = null, pdfTask = null, pdfZoom = 1; const pageCache = new Map(), PDFJS = '/vendor/pdfjs/';
const CODE_MAX = 400000, CODE_LINES = 8000;
const releasePdf = () => { if (pdfTask) { Promise.resolve(pdfTask.destroy()).catch(() => {}); pdfTask = null; } pdfDoc = null; pageCache.clear(); };
async function readerView(id) {
  const my = ++tok; let d;
  $('#app').innerHTML = html`<div class="reader"><div class="rbar"><button class="iconbtn flat" data-act="back" aria-label="Back">${ic('back')}</button><h2>Loading…</h2></div><div class="stage">${skeleton}</div></div>`.s;
  try { d = (await api('GET', `/api/documents/${encodeURIComponent(id)}`)).document; } catch (e) { return my === tok && unavailable(e.status === 404); }
  if (my !== tok) return;
  const draw = (body, extra = '', cls = '') => { $('#app').innerHTML = html`<div class="reader"><div class="rbar"><button class="iconbtn flat" data-act="back" aria-label="Back">${ic('back')}</button><h2>${d.name}</h2>
   ${extra}${d.can_download ? html`<button class="btn sm dl" data-act="download" data-id="${d.id}" aria-label="Download">${ic('download')}<span>Download</span></button>` : ''}</div>
   <div class="banner">${ic(d.can_download ? 'download' : 'lock', 'sm')}${d.can_download ? 'You can view and download this document.' : 'View only. Downloading is not available for this document.'}</div><div class="stage ${cls}" id="stage">${body}</div></div>`.s; };
  if (!d.can_view) return unavailable(true);
  if (!d.previewable) return draw(state('file-stack', 'No preview available', d.can_download ? 'This file type can’t be previewed. You can download the original.' : 'This file type can’t be previewed.'));
  draw(skeleton);
  try {
    const res = await fetch(`/api/documents/${encodeURIComponent(id)}/view`, { credentials: 'same-origin' });
    if (my !== tok) return;
    if (res.status === 401) { S.user = null; S.expired = true; return go('/expired'); }
    if (!res.ok) return unavailable(res.status === 404 || res.status === 403);
    const ext = d.name.split('.').pop().toLowerCase(), ct = res.headers.get('content-type') || '';
    zoom = 1; pdfZoom = 1;
    if (ct.startsWith('text/')) {
      let txt = await res.text(), cut = false; if (my !== tok) return;
      if (txt.length > CODE_MAX) { txt = txt.slice(0, CODE_MAX); cut = true; }
      let lines = txt.replace(/\r\n?/g, '\n').split('\n'); if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop(); if (lines.length > CODE_LINES) { lines = lines.slice(0, CODE_LINES); cut = true; }
      const src = ['html', 'htm', 'xhtml', 'svg'].includes(ext);
      draw(html`<div class="code"><div class="codebar"><b>${ext.toUpperCase()}</b><span>${lines.length.toLocaleString()} lines${src ? ' · source view, never executed' : ''}${cut ? ' · showing the first part only' : ''}</span></div><pre><code>${lines.map((l) => html`<span class="ln">${l}</span>`)}</code></pre></div>`, '', 'codestage');
      return;
    }
    if (ct === 'application/pdf') return await showPdf(await res.arrayBuffer(), my, draw);
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    blobUrl = URL.createObjectURL(await res.blob());
    draw(html`<img class="doc" id="docimg" src="${blobUrl}" alt="${d.name}">`, html`<button class="iconbtn" data-act="zoom" data-d="-0.25" aria-label="Zoom out">${ic('zoom-out')}</button><button class="iconbtn" data-act="zoom" data-d="0.25" aria-label="Zoom in">${ic('zoom-in')}</button>`);
  } catch { if (my === tok) draw(state('session-lock', 'Couldn’t load the document', 'Check your connection and try again.', html`<button class="btn" data-act="retry">${ic('retry')}Try again</button>`)); }
}
/* PDFs are painted onto canvases by the bundled pdf.js. No <iframe>/<object>, so nothing can be "blocked", and a view-only reader never gets a browser download button. */
async function showPdf(buf, my, draw) {
  // Try the modern pdf.js first; if this phone's browser is too old for it (or it fails to load), retry with the legacy build that ships its own polyfills.
  let doc, task, lastErr;
  for (const base of [PDFJS, '/vendor/pdfjs-legacy/']) {
    task = null;
    try {
      const pdfjs = await import(base + 'pdf.min.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
      task = pdfjs.getDocument({ data: new Uint8Array(buf.slice(0)), wasmUrl: PDFJS + 'wasm/', cMapUrl: PDFJS + 'cmaps/', cMapPacked: true, standardFontDataUrl: PDFJS + 'standard_fonts/', iccUrl: PDFJS + 'iccs/', isEvalSupported: false, enableXfa: false });
      doc = await task.promise; break;
    } catch (e) {
      lastErr = e; if (task) Promise.resolve(task.destroy()).catch(() => {}); doc = null;
      if (e && (e.name === 'PasswordException' || e.name === 'InvalidPDFException')) break;   // a genuinely bad or locked file: the other build can't help
    }
  }
  if (!doc) {
    if (my !== tok) return;
    const e = lastErr || {}, locked = e.name === 'PasswordException', bad = e.name === 'InvalidPDFException';
    const detail = `${e.name || 'Error'}: ${String(e.message || e).slice(0, 140)}`;
    return draw(state('session-lock', locked ? 'Password-protected PDF' : 'Couldn’t display this PDF', locked ? 'Encrypted PDFs can’t be previewed here.' : bad ? 'This file doesn’t look like a valid PDF.' : 'Your browser couldn’t draw this file. Try updating Chrome, or open it from another browser.',
      html`<code class="errdetail">${detail}</code>`));
  }
  if (my !== tok) { Promise.resolve(task.destroy()).catch(() => {}); return; }
  releasePdf(); pdfDoc = doc; pdfTask = task;
  draw(html`<div class="pdf" id="pdf">${Array.from({ length: doc.numPages }, (_, i) => html`<div class="pg" data-n="${i + 1}"><span class="pgspin"></span></div>`)}</div>`,
    html`<span class="pgno" id="pgno" aria-live="polite">1 / ${doc.numPages}</span><button class="iconbtn" data-act="pdfzoom" data-d="-0.25" aria-label="Zoom out">${ic('zoom-out')}</button><button class="iconbtn" data-act="pdfzoom" data-d="0.25" aria-label="Zoom in">${ic('zoom-in')}</button>`, 'pdfstage');
  let raf = 0; $('#stage').addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(renderVisible); }, { passive: true });
  layoutPdf();
}
const getPg = (n) => { if (!pageCache.has(n)) pageCache.set(n, pdfDoc.getPage(n)); return pageCache.get(n); };
const pdfWidth = () => { const st = $('#stage'); return Math.max(240, Math.min(st.clientWidth - (innerWidth < 820 ? 20 : 48), 900)) * pdfZoom; };
async function layoutPdf() {
  const st = $('#stage'); if (!st || !pdfDoc) return;
  const doc = pdfDoc, w = pdfWidth(), ratio = st.scrollHeight ? st.scrollTop / st.scrollHeight : 0, v = (await getPg(1)).getViewport({ scale: 1 });
  if (doc !== pdfDoc) return;
  document.querySelectorAll('.pg').forEach((el) => { el.style.width = w + 'px'; el.style.height = w * (+el.dataset.ar || v.height / v.width) + 'px'; });
  st.scrollTop = ratio * st.scrollHeight; renderVisible();
}
async function renderPdfPage(el) {
  const w = pdfWidth(); if (el.dataset.w === String(Math.round(w)) || el.dataset.busy) return; el.dataset.busy = 1;
  const doc = pdfDoc;
  try {
    const page = await getPg(+el.dataset.n); if (doc !== pdfDoc) return;
    const v1 = page.getViewport({ scale: 1 }); let s = (w / v1.width) * Math.min(devicePixelRatio || 1, 2);
    if (v1.width * s * v1.height * s > 16e6) s = Math.sqrt(16e6 / (v1.width * v1.height));   // keep phones from running out of canvas memory
    const vp = page.getViewport({ scale: s }), c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    await page.render({ canvasContext: c.getContext('2d', { alpha: false }), viewport: vp, canvas: c }).promise;
    if (doc !== pdfDoc) return;
    el.dataset.ar = v1.height / v1.width; el.style.width = w + 'px'; el.style.height = w * (v1.height / v1.width) + 'px';
    el.querySelector('canvas')?.remove(); el.append(c); el.dataset.w = Math.round(w); el.classList.add('ready');
  } catch { /* leave the placeholder; scrolling again retries */ }
  finally { delete el.dataset.busy; if (doc === pdfDoc && el.dataset.w !== String(Math.round(pdfWidth()))) setTimeout(renderVisible, 30); }
}
function renderVisible() {
  const st = $('#stage'); if (!st || !pdfDoc) return; const sr = st.getBoundingClientRect(), h = st.clientHeight; let cur = 1;
  document.querySelectorAll('.pg').forEach((el) => {
    const r = el.getBoundingClientRect(), y = r.top - sr.top;
    if (y < h * 1.8 && y + r.height > -h * 0.8) renderPdfPage(el);
    else if ((y > h * 4 || y + r.height < -h * 3) && el.dataset.w) { el.querySelector('canvas')?.remove(); delete el.dataset.w; el.classList.remove('ready'); }
    if (y < h * 0.4) cur = +el.dataset.n;
  });
  const pn = $('#pgno'); if (pn) pn.textContent = `${cur} / ${pdfDoc.numPages}`;
}
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (pdfDoc) layoutPdf(); }, 150); });
function unavailable(revoked) {
  $('#app').innerHTML = html`<div class="reader"><div class="rbar"><button class="iconbtn flat" data-act="back" aria-label="Back">${ic('back')}</button><h2>Document</h2></div><div class="stage" style="background:#fff">${state('session-lock', 'Document unavailable', revoked ? 'This document is no longer shared with you, or it was deleted.' : 'This document couldn’t be opened.', html`<a class="btn" href="#/files">Back to library</a>`)}</div></div>`.s;
}
async function download(id) {
  try {
    const res = await fetch(`/api/documents/${encodeURIComponent(id)}/download`, { credentials: 'same-origin' });
    if (!res.ok) { const j = await res.json().catch(() => ({})); if (res.status === 401) { S.user = null; S.expired = true; return go('/expired'); } return toast(res.status === 404 ? 'This document is no longer available' : j.error || 'Download failed', true); }
    const cd = res.headers.get('content-disposition') || '', name = decodeURIComponent((cd.match(/filename\*=UTF-8''(.+)$/) || [])[1] || 'document');
    const a = document.createElement('a'); a.href = URL.createObjectURL(await res.blob()); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  } catch { toast('Download failed. Check your connection.', true); }
}

/* ---------- upload ---------- */
function uploadDialog() {
  modal(html`<div class="mh"><h2>Upload file</h2><button class="iconbtn flat" data-act="close" aria-label="Close">${ic('close')}</button></div>
  <div class="drop" id="drop" data-act="choose" tabindex="0" role="button"><img src="/assets/Icons/upload.png" alt=""><b>Choose file</b><span class="sub">or drag it here · up to 25 MB</span></div>
  <div id="uplist"></div><div class="mf" style="margin-top:18px"><button class="btn ghost" data-act="close">Cancel</button></div>`);
}
const picker = document.createElement('input'); picker.type = 'file'; picker.multiple = true; picker.hidden = true; document.body.append(picker);
picker.addEventListener('change', () => { [...picker.files].forEach(startUpload); picker.value = ''; });
function startUpload(file) {
  if (!$('#uplist')) uploadDialog();
  const u = { file, id: Math.random().toString(36).slice(2), pct: 0, err: null };
  if (file.size > 25 * 1048576) u.err = 'Files can be up to 25 MB'; if (!file.size) u.err = 'This file is empty';
  S.uploads.push(u); drawUploads(); if (!u.err) sendUpload(u);
}
function sendUpload(u) {
  u.err = null; u.pct = 0; drawUploads();
  const x = new XMLHttpRequest(); x.open('POST', '/api/documents?name=' + encodeURIComponent(u.file.name)); x.withCredentials = true;
  x.upload.onprogress = (e) => { u.pct = e.loaded / e.total; drawUploads(); };
  x.onload = async () => {
    if (x.status === 201) { u.done = true; drawUploads(); toast('Uploaded ' + u.file.name); await loadDocs().catch(() => {}); S.uploads = S.uploads.filter((v) => !v.done); if (!S.uploads.length) { closeOverlay(); } if (/^\/(files|shared)?$/.test(path())) route(); }
    else if (x.status === 401) { S.user = null; S.expired = true; closeOverlay(); go('/expired'); }
    else { try { u.err = JSON.parse(x.responseText).error; } catch { u.err = 'Upload interrupted'; } drawUploads(); }
  };
  x.onerror = x.onabort = () => { u.err = 'Upload interrupted'; drawUploads(); };
  x.send(u.file);
}
function drawUploads() {
  const el = $('#uplist'); if (!el) return;
  el.innerHTML = S.uploads.map((u) => html`<div class="up ${u.err ? 'bad' : ''}">${fileImg(u.file.name, 'ficon')}<div class="grow"><div class="nm">${u.file.name}</div>${u.err ? html`<div class="sub" style="color:var(--red)">${ic('close', 'sm')} ${u.err}</div>` : html`<div class="sub">${fmtSize(u.file.size)}</div><div class="bar"><i style="width:${Math.round(u.pct * 100)}%"></i></div>`}</div>
  ${u.err && u.file.size && u.file.size <= 25 * 1048576 ? html`<button class="btn sm" data-act="retryup" data-id="${u.id}">Retry upload</button>` : ''}</div>`).map(val).join('');
  el.querySelectorAll('.ficon').forEach((i) => { i.style.width = '36px'; });
}

/* ---------- menus ---------- */
function openMenu(btn, items) {
  closeOverlay();
  const wide = innerWidth >= 820, r = btn.getBoundingClientRect();
  $('#overlay').innerHTML = html`<div class="scrim menu-s" data-act="scrim" style="${wide ? 'background:transparent;place-items:start' : ''}"><div class="menu" role="menu" style="top:${r.bottom + 6}px;left:${Math.max(8, Math.min(innerWidth - 240, r.right - 230))}px">${items.map((i) => html`<button role="menuitem" class="${i.danger ? 'dng' : ''}" data-act="${i.act}" ${raw(Object.entries(i.data || {}).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' '))}>${ic(i.icon)}<span>${i.label}${i.sub ? html`<small>${i.sub}</small>` : ''}</span></button>`)}</div></div>`.s;
}
const raw = (s) => new Raw(s);
function confirmRemove(docId, uid) {
  const p = S.doc.shares.find((s) => s.user_id === uid); if (!p) return;
  modal(html`<div class="mh"><h2>Remove access?</h2><button class="iconbtn flat" data-act="close" aria-label="Close">${ic('close')}</button></div><p>Remove <b>${p.name}</b>’s access to <b>${S.doc.name}</b>?</p>
  <div class="mf"><button class="btn ghost" data-act="close">Keep access</button><button class="btn" data-act="doremove" data-id="${docId}" data-uid="${uid}">Remove access</button></div>`);
}
function confirmDelete(docId) {
  const d = (S.doc && S.doc.id === docId ? S.doc : S.owned.find((x) => x.id === docId)); if (!d) return;
  modal(html`<div class="mh"><h2>Delete document?</h2><button class="iconbtn flat" data-act="close" aria-label="Close">${ic('close')}</button></div><p>The document will be permanently deleted. Its activity history will be kept.</p>
  <div class="mf"><button class="btn ghost" data-act="close">Keep document</button><button class="btn" data-act="dodelete" data-id="${docId}">Delete document</button></div>`);
}

/* ---------- router ---------- */
const path = () => location.hash.slice(1) || '/';
async function route() {
  const p = path(), my = ++tok; clearInterval(poll); if (blobUrl && !p.startsWith('/read/')) { URL.revokeObjectURL(blobUrl); blobUrl = null; } if (!p.startsWith('/read/')) releasePdf();
  const root = $('#app');
  if (!S.cfg) S.cfg = await api('GET', '/api/config').catch(() => ({ otp: false, reset: false }));
  if (!S.user && !S.expired && !S.checked) { try { S.user = (await api('GET', '/api/me')).user; } catch {} S.checked = true; if (my !== tok) return; }
  if (p === '/expired' || (S.expired && !S.user && !AUTH_ROUTES[p])) {
    root.innerHTML = html`<div class="state" style="min-height:100%">${state('session-lock', 'Your session has expired', 'For your security, please sign in again.', html`<a class="btn" href="#/signin" data-act="resetexp">Sign in again</a>`)}</div>`.s; return;
  }
  if (!S.user) {
    let mode = AUTH_ROUTES[p] || 'signin';
    if ((mode === 'verify' || mode === 'reset') && !S.pending?.email) mode = 'signin';
    if (p !== '/' + mode) history.replaceState(null, '', '#/' + mode);
    root.innerHTML = authView(mode).s; scrollTo(0, 0);
    if (mode === 'verify' || mode === 'reset') { tickResend(); otpEls()[0]?.focus(); } else if (mode === 'forgot') $('#email')?.focus();
    return;
  }
  if (AUTH_ROUTES[p] || p === '/') return go('/files');
  let m;
  if ((m = p.match(/^\/read\/([\w-]+)$/))) return readerView(m[1]);
  if (p === '/files' || p === '/shared') {
    const w = p.slice(1); root.innerHTML = shell(w, libraryHead(w)).s; bindSearch();
    loadDocs().then(() => { if (my === tok) { const l = $('#list'); if (l) l.innerHTML = listView(w).s; } }).catch(() => {});
    poll = setInterval(() => { if (!document.hidden && !$('#overlay').firstChild) loadDocs().then(() => { const l = $('#list'); if (l && my === tok) l.innerHTML = listView(w).s; }).catch(() => {}); }, 15000);
    return;
  }
  if (p === '/account') {
    root.innerHTML = shell('account', accountView()).s;
    if (S.user.role === 'admin') api('GET', '/api/admin/settings').then((s) => { S.settings = s; if (my === tok && $('#main')) $('#main').innerHTML = accountView().s; }).catch(() => {});
    return;
  }
  if (p === '/activity') {
    S.trail = null; S.verify = null; root.innerHTML = shell('activity', activityView()).s; bindSearch();
    const [t, v] = await Promise.all([api('GET', '/api/audit?limit=200').catch(() => null), api('GET', '/api/audit/verify').catch(() => null)]);
    if (my === tok) { S.trail = t ? t.entries : []; S.verify = v; $('#main').innerHTML = activityView().s; } return;
  }
  if ((m = p.match(/^\/doc\/([\w-]+)(\/activity)?$/))) {
    const id = m[1], tab = m[2] ? 'activity' : 'people'; S.trail = null;
    root.innerHTML = shell('files', skeleton).s; bindSearch();
    try {
      if (!S.doc || S.doc.id !== id || S.doc._stale) S.doc = (await api('GET', `/api/documents/${encodeURIComponent(id)}`)).document;
      if (my !== tok) return;
      if (!S.doc.can_manage) return go('/read/' + id);
      $('#main').innerHTML = docView(S.doc, tab).s;
      if (tab === 'activity') { const t = await api('GET', `/api/audit?document_id=${encodeURIComponent(id)}&limit=200`); if (my === tok) { S.trail = t.entries; $('#main').innerHTML = docView(S.doc, tab).s; } }
    } catch (e) { if (my === tok) $('#main').innerHTML = state('session-lock', 'Document unavailable', 'This document is no longer available to you.', html`<a class="btn" href="#/files">Back to library</a>`).s; }
    return;
  }
  go('/files');
}
function bindSearch() { document.querySelectorAll('[data-search]').forEach((i) => i.addEventListener('input', () => { S.q = i.value; const l = $('#list'); if (l) l.innerHTML = listView(path() === '/shared' ? 'shared' : 'files').s; })); }
async function refreshDoc(id) { S.doc = (await api('GET', `/api/documents/${encodeURIComponent(id)}`)).document; $('#main').innerHTML = docView(S.doc, 'people').s; loadDocs().catch(() => {}); }

/* ---------- events ---------- */
const A = {
  scrim: (el, e) => { if (e.target === el) closeOverlay(); }, close: () => { closeOverlay(); S.uploads = S.uploads.filter((u) => !u.done && !u.err); },
  eye: (el) => { const i = el.previousElementSibling, show = i.type === 'password'; i.type = show ? 'text' : 'password'; el.classList.toggle('on', show); el.setAttribute('aria-pressed', show); el.setAttribute('aria-label', show ? 'Hide password' : 'Show password'); },
  resend: async (el) => { const p = S.pending; if (!p || Date.now() < p.resendAt) return; el.disabled = true; try { await api('POST', p.purpose === 'reset' ? '/api/auth/forgot' : '/api/auth/resend', { email: p.email }); setPending(p.email, p.purpose, 60); toast('A new code is on its way'); otpEls().forEach((x) => { x.value = ''; }); otpEls()[0]?.focus(); } catch (e) { toast(e.message, true); } tickResend(); },
  changeemail: () => { const reset = S.pending?.purpose === 'reset'; clearPending(); go(reset ? '/forgot' : '/register'); },
  toggleotp: async (el) => { const next = !S.settings.email_otp; el.disabled = true; try { S.settings = await api('PUT', '/api/admin/settings', { email_otp: next }); toast(next ? 'Verified mode on: new accounts need an email code' : 'Testing mode on: instant sign-up'); } catch (ex) { toast(ex.message, true); } $('#main').innerHTML = accountView().s; },
  pdfzoom: (el) => { pdfZoom = Math.min(3, Math.max(0.5, pdfZoom + Number(el.dataset.d))); layoutPdf(); },
  upload: () => { S.uploads = []; uploadDialog(); }, choose: () => picker.click(), retryup: (el) => { const u = S.uploads.find((x) => x.id === el.dataset.id); if (u) sendUpload(u); },
  open: (el) => go((el.dataset.shared ? '/read/' : '/doc/') + el.dataset.id),
  back: () => { if (history.length > 1) history.back(); else go('/files'); }, retry: () => route(),
  zoom: (el) => { zoom = Math.min(3, Math.max(0.5, zoom + Number(el.dataset.d))); const i = $('#docimg'); if (i) i.style.transform = `scale(${zoom})`; },
  download: (el) => download(el.dataset.id),
  focusshare: () => $('#shareemail')?.focus(),
  acctmenu: (el) => openMenu(el, [{ label: S.user.name, sub: S.user.email, icon: 'account', act: 'close' }, { label: 'Sign out', icon: 'sign-out', act: 'logout' }]),
  rowmenu: (el, e) => { e.stopPropagation(); const id = el.dataset.id; openMenu(el, [{ label: 'Manage access', icon: 'add-colleague', act: 'gomanage', data: { id } }, { label: 'Activity', icon: 'activity', act: 'goactivity', data: { id } }, { label: 'Open', icon: 'view', act: 'goread', data: { id } }, { label: 'Download', icon: 'download', act: 'download', data: { id } }, { label: 'Delete', icon: 'delete', act: 'delete', data: { id }, danger: true }]); },
  gomanage: (el) => { closeOverlay(); go('/doc/' + el.dataset.id); }, goactivity: (el) => { closeOverlay(); go('/doc/' + el.dataset.id + '/activity'); }, goread: (el) => { closeOverlay(); go('/read/' + el.dataset.id); },
  personmenu: (el) => { const { id, uid, perm } = el.dataset; openMenu(el, [{ label: 'Can view', sub: 'Open preview', icon: 'view', act: 'setperm', data: { id, uid, p: 'view' } }, { label: 'Can download', sub: 'Open and save original', icon: 'download', act: 'setperm', data: { id, uid, p: 'download' } }, { label: 'Remove access', icon: 'delete', act: 'askremove', data: { id, uid }, danger: true }].filter((i) => i.data.p !== perm)); },
  askremove: (el) => { closeOverlay(); confirmRemove(el.dataset.id, el.dataset.uid); },
  setperm: async (el) => { closeOverlay(); const p = S.doc.shares.find((s) => s.user_id === el.dataset.uid); try { await api('PUT', `/api/documents/${el.dataset.id}/shares`, { email: p.email, permission: el.dataset.p }); await refreshDoc(el.dataset.id); toast('Access updated'); } catch (e) { toast(e.message, true); } },
  doremove: async (el) => { try { await api('DELETE', `/api/documents/${el.dataset.id}/shares/${el.dataset.uid}`); closeOverlay(); await refreshDoc(el.dataset.id); toast('Access removed'); } catch (e) { closeOverlay(); toast(e.message, true); } },
  delete: (el) => { closeOverlay(); confirmDelete(el.dataset.id); },
  dodelete: async (el) => { try { await api('DELETE', `/api/documents/${el.dataset.id}`); closeOverlay(); S.doc = null; await loadDocs().catch(() => {}); toast('Document deleted'); go('/files'); } catch (e) { closeOverlay(); toast(e.message, true); } },
  logout: async () => { closeOverlay(); try { await api('POST', '/api/auth/logout'); } catch {} Object.assign(S, { user: null, owned: [], shared: [], doc: null, loaded: false, expired: false, q: '' }); go('/signin'); },
  resetexp: () => { S.expired = false; },
};
document.addEventListener('click', (e) => { const el = e.target.closest('[data-act]'); if (el && A[el.dataset.act]) { if (el.tagName === 'A' && el.dataset.act !== 'resetexp') e.preventDefault(); A[el.dataset.act](el, e); } });
document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.row,.drop')) { e.preventDefault(); e.target.click(); } });
document.addEventListener('submit', async (e) => {
  const f = e.target.closest('[data-form]'); if (!f) return; e.preventDefault();
  const kind = f.dataset.form, data = Object.fromEntries(new FormData(f)), err = $('#formerr'), btn = f.querySelector('[type=submit]');
  if (btn.disabled) return; err.textContent = '';
  const fail = (msg, focus) => { err.textContent = msg; err.classList.remove('shake'); void err.offsetWidth; err.classList.add('shake'); (typeof focus === 'string' ? $(focus) : focus)?.focus(); };
  if (kind === 'verify' || kind === 'reset') { data.email = S.pending?.email; data.code = otpValue(); if (!/^\d{6}$/.test(data.code)) return fail('Enter the 6-digit code', otpEls()[otpValue().length] || otpEls()[5]); }
  if (kind === 'register' && !String(data.name || '').trim()) return fail('Enter your full name', '#name');
  if (kind === 'register' || kind === 'forgot' || kind === 'signin') { data.email = String(data.email || '').trim(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(data.email)) return fail('Enter a valid email address', '#email'); }
  if (kind === 'register' || kind === 'reset') {
    const r = PW.evaluate(data.password, { name: data.name, email: data.email });
    if (!r.ok) return fail(PW.problem(data.password, { name: data.name, email: data.email }), '#pw');
    if (data.password !== data.confirm) return fail('The two passwords don’t match', '#pw2');
  }
  btn.disabled = true; btn.classList.add('busy');
  try {
    if (kind === 'share') {
      const r = await api('PUT', `/api/documents/${f.dataset.id}/shares`, data); S.doc = r.document; $('#main').innerHTML = docView(S.doc, 'people').s; toast('Access granted'); loadDocs().catch(() => {});
    } else if (kind === 'register') {
      const r = await api('POST', '/api/auth/register', data);
      if (r.verify) { setPending(r.email, 'verify', r.resend_in); go('/verify'); } else { S.user = r.user; S.expired = false; S.loaded = false; toast('Account created. Welcome to TrustVault!'); go('/files'); }
    } else if (kind === 'signin') {
      try { S.user = (await api('POST', '/api/auth/login', data)).user; S.expired = false; S.loaded = false; go('/files'); }
      catch (ex) { if (ex.data?.needs_verification) { setPending(ex.data.email || data.email, 'verify', 60); go('/verify'); toast('Verify your email to continue'); } else throw ex; }
    } else if (kind === 'verify') {
      S.user = (await api('POST', '/api/auth/verify', data)).user; clearPending(); S.expired = false; S.loaded = false; toast('Email verified. Welcome to TrustVault!'); go('/files');
    } else if (kind === 'forgot') {
      await api('POST', '/api/auth/forgot', data); setPending(data.email, 'reset', 60); go('/reset');
    } else if (kind === 'reset') {
      await api('POST', '/api/auth/reset', data); clearPending(); toast('Password updated. Please sign in.'); go('/signin');
    }
  } catch (ex) {
    fail(ex.message); if (kind === 'verify' || kind === 'reset') { if (ex.status === 400 && /code/i.test(ex.message)) { otpEls().forEach((x) => { x.value = ''; }); otpEls()[0]?.focus(); } }
  } finally { btn.disabled = false; btn.classList.remove('busy'); }
});
document.addEventListener('input', (e) => {
  const t = e.target; const fe = $('#formerr'); if (fe && fe.textContent && t.closest?.('[data-form]')) fe.textContent = '';
  if (t.classList.contains('otp-d')) { const d = t.value.replace(/\D/g, ''); t.value = ''; if (d) otpFill(otpEls().indexOf(t), d); return; }
  if (t.id === 'pw' || t.id === 'name' || t.id === 'email') updateMeter(); else if (t.id === 'pw2') updateMatch();
});
document.addEventListener('keydown', (e) => {
  const t = e.target; if (!t.classList?.contains('otp-d')) return; const els = otpEls(), i = els.indexOf(t);
  if (e.key === 'Backspace' && !t.value && i > 0) { e.preventDefault(); els[i - 1].value = ''; els[i - 1].focus(); }
  else if (e.key === 'ArrowLeft' && i > 0) { e.preventDefault(); els[i - 1].focus(); } else if (e.key === 'ArrowRight' && i < 5) { e.preventDefault(); els[i + 1].focus(); }
});
document.addEventListener('paste', (e) => { const t = e.target; if (!t.classList?.contains('otp-d')) return; e.preventDefault(); const d = (e.clipboardData?.getData('text') || '').replace(/\D/g, ''); if (d) otpFill(d.length >= 6 ? 0 : otpEls().indexOf(t), d.slice(0, 6)); });
const dz = () => $('#drop') || $('.main');
document.addEventListener('dragover', (e) => { if (S.user && path().match(/^\/(files)?$/)) { e.preventDefault(); $('#drop')?.classList.add('over'); } });
document.addEventListener('dragleave', () => $('#drop')?.classList.remove('over'));
document.addEventListener('drop', (e) => { if (S.user && e.dataTransfer?.files.length && path().match(/^\/(files)?$/)) { e.preventDefault(); [...e.dataTransfer.files].forEach(startUpload); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.user && /^\/(files|shared)$/.test(path()) && !$('#overlay').firstChild) loadDocs().then(() => { const l = $('#list'); if (l) l.innerHTML = listView(path().slice(1)).s; }).catch(() => {}); });
window.addEventListener('hashchange', route);
route();
