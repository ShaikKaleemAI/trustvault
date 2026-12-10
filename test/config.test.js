'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createApp } = require('../server/app');

const PW = 'Correct-Horse-9';
async function boot(opts) {
  const app = createApp(opts); await new Promise((r) => app.server.listen(0, r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (url, body, method = 'POST', cookie = '') => { const res = await fetch(base + url, { method, headers: { cookie, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: res.status, body: await res.json().catch(() => ({})), cookie: (res.headers.get('set-cookie') || '').split(';')[0] }; };
  return { ...app, call, close: () => new Promise((r) => app.server.close(r)) };
}

test('email OTP is OFF by default: sign-up is instant, no email is sent, config says so', async () => {
  const sent = []; const a = await boot({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'tv-cfg-')), mailer: { sendOtp: async (m) => sent.push(m) } });
  assert.deepEqual((await a.call('/api/config', null, 'GET')).body.otp, false);
  const r = await a.call('/api/auth/register', { name: 'Eve Adams', email: 'eve@x.com', password: PW, confirm: PW });
  assert.equal(r.status, 201); assert.equal(r.body.user.email, 'eve@x.com'); assert.equal(sent.length, 0);
  assert.equal((await a.call('/api/me', null, 'GET', r.cookie)).status, 200);
  assert.equal((await a.call('/api/auth/register', { name: 'Eve Again', email: 'eve@x.com', password: PW, confirm: PW })).status, 409);
  assert.equal((await a.call('/api/auth/login', { email: 'eve@x.com', password: PW })).status, 200);
  await a.close();
});

test('switching OTP off never strands an account that was created while it was on', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-cfg2-')), mailer = { sendOtp: async () => {} };
  const on = await boot({ dataDir: dir, requireEmailOtp: true, mailer });
  assert.equal((await on.call('/api/config', null, 'GET')).body.otp, true);
  assert.equal((await on.call('/api/auth/register', { name: 'Una Vale', email: 'una@x.com', password: PW, confirm: PW })).status, 202);   // pending, unverified
  await on.close();
  const off = await boot({ dataDir: dir, requireEmailOtp: false, mailer });
  assert.equal((await off.call('/api/auth/login', { email: 'una@x.com', password: PW })).status, 200);   // can sign in; the flag is repaired
  assert.equal(off.db.prepare('SELECT email_verified v FROM users WHERE email=?').get('una@x.com').v, 1);
  await off.close();
});

test('health and config endpoints are public, tiny and leak nothing sensitive', async () => {
  const a = await boot({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'tv-cfg3-')) });
  const h = await a.call('/api/health', null, 'GET'); assert.equal(h.status, 200); assert.equal(h.body.ok, true); assert.deepEqual(Object.keys(h.body).sort(), ['ok', 'persistent_volume']);
  const c = await a.call('/api/config', null, 'GET'); assert.deepEqual(Object.keys(c.body).sort(), ['otp', 'reset']);
  const res = await fetch(`http://127.0.0.1:${a.server.address().port}/api/health`); assert.match(res.headers.get('permissions-policy'), /camera=\(\)/);
  await a.close();
});
