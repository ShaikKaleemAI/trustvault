'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createApp } = require('../server/app');
const { createMailer } = require('../server/mailer');
const PwStrength = require('../public/strength.js');

let base, server, db; const jar = {}, mails = [];
const PW = 'Correct-Horse-9', NEW = 'Another-Strong-Pass-42';
test.before(async () => {
  ({ server, db } = createApp({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'tv-otp-')), requireEmailOtp: true, mailer: { sendOtp: async (m) => { mails.push(m); } } }));
  await new Promise((r) => server.listen(0, r)); base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());
async function call(who, url, body, method = 'POST') {
  const res = await fetch(base + url, { method, headers: { cookie: jar[who] || '', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get('set-cookie'); if (sc) jar[who] = sc.split(';')[0];
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
const codeFor = (email) => mails.filter((m) => m.to === email).pop()?.code;
const expire = (email) => db.prepare('UPDATE otp_codes SET created_at=?, expires_at=? WHERE email=?').run(new Date(Date.now() - 120000).toISOString(), new Date(Date.now() - 60000).toISOString(), email);
const unthrottle = (email) => db.prepare('UPDATE otp_codes SET created_at=? WHERE email=?').run(new Date(Date.now() - 120000).toISOString(), email);

test('password policy: weak, common, mismatched and name-based passwords are refused; strong ones pass', async () => {
  const bad = async (password, confirm = password) => (await call('p', '/api/auth/register', { name: 'Pat Lee', email: 'pat@x.com', password, confirm })).status;
  assert.equal(await bad('short1A!'.slice(0, 5)), 400);          // too short
  assert.equal(await bad('password123'), 400);                    // common
  assert.equal(await bad('abcd1234'), 400);                       // sequence
  assert.equal(await bad(PW, PW + 'x'), 400);                     // confirmation mismatch
  assert.equal(mails.length, 0);                                  // nothing was emailed for refused sign-ups
  assert.equal((await call('p', '/api/auth/register', { name: 'Pat Lee', email: 'pat@x.com', password: PW, confirm: PW })).status, 202);
  assert.ok(PwStrength.evaluate('Tr0ub4dor&3').score >= 3);
  assert.ok(PwStrength.evaluate('patrick-9Q7!x', { name: 'Patrick Lee' }).score < PwStrength.evaluate('zqmrtek-9Q7!x').score);   // using your own name lowers the score assert.equal(PwStrength.evaluate('').empty, true);
  assert.ok(PwStrength.evaluate('correct horse battery staple').score >= 3);
});

test('email OTP: no session before verifying; wrong codes are counted and lock; correct code signs in once', async () => {
  const email = 'pat@x.com', st = await call('p', '/api/me', null, 'GET'); assert.equal(st.status, 401);   // register gave no session
  const login = await call('p', '/api/auth/login', { email, password: PW }); assert.equal(login.status, 403); assert.equal(login.body.needs_verification, true);
  assert.equal(mails.at(-1).purpose, 'verify'); assert.match(codeFor(email), /^\d{6}$/);
  const right = codeFor(email), wrong = right === '000000' ? '111111' : '000000';
  const w = await call('p', '/api/auth/verify', { email, code: wrong }); assert.equal(w.status, 400); assert.match(w.body.error, /4 tries left/);
  assert.equal((await call('p', '/api/auth/verify', { email, code: 'abc' })).status, 400);
  const ok = await call('p', '/api/auth/verify', { email, code: right }); assert.equal(ok.status, 201); assert.equal(ok.body.user.email, email);
  assert.equal((await call('p', '/api/me', null, 'GET')).status, 200);
  assert.equal((await call('p2', '/api/auth/verify', { email, code: right })).status, 400);                 // single use / already verified
  assert.equal(db.prepare('SELECT COUNT(*) c FROM audit_log WHERE action=?').get('email_verified').c, 1);

  await call('q', '/api/auth/register', { name: 'Quinn Ray', email: 'quinn@x.com', password: PW, confirm: PW });
  const real = codeFor('quinn@x.com'), nope = real === '123456' ? '654321' : '123456';
  for (let i = 0; i < 5; i++) assert.equal((await call('q', '/api/auth/verify', { email: 'quinn@x.com', code: nope })).status, 400);
  const locked = await call('q', '/api/auth/verify', { email: 'quinn@x.com', code: real }); assert.equal(locked.status, 429);   // even the right code is dead after 5 misses
  const stored = db.prepare('SELECT code_hash FROM otp_codes WHERE email=?').get('quinn@x.com').code_hash; assert.ok(!stored.includes(real) || stored.length === 64);   // only a hash is stored
});

test('OTP: resend is throttled, expired codes are refused, a fresh code works', async () => {
  const email = 'quinn@x.com', before = mails.length;
  await call('q', '/api/auth/resend', { email }); assert.equal(mails.length, before);                       // inside the 60 s cooldown: no second email
  unthrottle(email); const r = await call('q', '/api/auth/resend', { email }); assert.equal(r.status, 200); assert.equal(mails.length, before + 1);
  expire(email); assert.match((await call('q', '/api/auth/verify', { email, code: codeFor(email) })).body.error, /expired/);
  unthrottle(email); await call('q', '/api/auth/resend', { email });
  assert.equal((await call('q', '/api/auth/verify', { email, code: codeFor(email) })).status, 201);
  const ghost = await call('g', '/api/auth/resend', { email: 'nobody@x.com' }); assert.equal(ghost.status, 200);   // no account enumeration
  assert.equal(mails.filter((m) => m.to === 'nobody@x.com').length, 0);
});

test('unverified accounts cannot receive shares; verified ones can', async () => {
  await call('u', '/api/auth/register', { name: 'Una Vale', email: 'una@x.com', password: PW, confirm: PW });
  const doc = await fetch(`${base}/api/documents?name=a.txt`, { method: 'POST', headers: { cookie: jar.p }, body: 'hi' }).then((r) => r.json());
  assert.equal((await call('p', `/api/documents/${doc.document.id}/shares`, { email: 'una@x.com', permission: 'view' }, 'PUT')).status, 404);
  await call('u', '/api/auth/verify', { email: 'una@x.com', code: codeFor('una@x.com') });
  assert.equal((await call('p', `/api/documents/${doc.document.id}/shares`, { email: 'una@x.com', permission: 'view' }, 'PUT')).status, 200);
});

test('password reset by email code: old password and sessions die, weak passwords refused', async () => {
  const email = 'pat@x.com';
  assert.equal((await call('x', '/api/auth/forgot', { email: 'nobody@x.com' })).status, 200);
  assert.equal(mails.filter((m) => m.to === 'nobody@x.com').length, 0);
  assert.equal((await call('x', '/api/auth/forgot', { email })).status, 200); assert.equal(mails.at(-1).purpose, 'reset');
  const code = codeFor(email);
  assert.equal((await call('x', '/api/auth/reset', { email, code, password: 'password123', confirm: 'password123' })).status, 400);   // weak: does not burn the code
  assert.equal((await call('x', '/api/auth/reset', { email, code, password: NEW, confirm: NEW + '!' })).status, 400);
  assert.equal((await call('x', '/api/auth/reset', { email, code, password: NEW, confirm: NEW })).status, 200);
  assert.equal((await call('p', '/api/me', null, 'GET')).status, 401);                                        // earlier session revoked
  assert.equal((await call('x', '/api/auth/login', { email, password: PW })).status, 401);
  assert.equal((await call('x', '/api/auth/login', { email, password: NEW })).status, 200);
  assert.equal((await call('x', '/api/auth/reset', { email, code, password: NEW, confirm: NEW })).status, 400);   // code is single-use
});

test('Brevo mailer: correct request shape; production without a key refuses to send', async () => {
  let seen; const fakeFetch = async (url, init) => { seen = { url, init }; return { ok: true, text: async () => '' }; };
  const m = createMailer({ apiKey: 'k_test', senderEmail: 'no-reply@example.com', senderName: 'TrustVault', fetchImpl: fakeFetch });
  await m.sendOtp({ to: 'a@b.com', name: '<b>Ann</b>', code: '123456', purpose: 'verify' });
  assert.equal(seen.url, 'https://api.brevo.com/v3/smtp/email'); assert.equal(seen.init.headers['api-key'], 'k_test');
  const body = JSON.parse(seen.init.body); assert.deepEqual(body.to, [{ email: 'a@b.com', name: '<b>Ann</b>' }]); assert.equal(body.sender.email, 'no-reply@example.com');
  assert.match(body.subject, /123456/); assert.ok(!body.htmlContent.includes('<b>Ann</b>'));                    // name is HTML-escaped in the email
  await assert.rejects(createMailer({ production: true }).sendOtp({ to: 'a@b.com', code: '1', purpose: 'verify' }), { code: 'EMAIL_NOT_CONFIGURED' });
  const failing = createMailer({ apiKey: 'k', senderEmail: 'a@b.com', log: { log() {}, error() {} }, fetchImpl: async () => ({ ok: false, status: 401, text: async () => 'bad key' }) });
  await assert.rejects(failing.sendOtp({ to: 'a@b.com', code: '1', purpose: 'verify' }), { code: 'EMAIL_FAILED' });
});
