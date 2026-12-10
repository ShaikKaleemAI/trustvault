'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createApp } = require('../server/app');
const { createMailer } = require('../server/mailer');

const PW = 'Correct-Horse-9';
async function boot(opts) {
  const mails = [], app = createApp({ mailer: { configured: true, sendOtp: async (m) => { mails.push(m); } }, ...opts });
  await new Promise((r) => app.server.listen(0, r)); const base = `http://127.0.0.1:${app.server.address().port}`;
  const jar = {};
  const call = async (who, method, url, body) => { const res = await fetch(base + url, { method, headers: { cookie: jar[who] || '', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); const sc = res.headers.get('set-cookie'); if (sc) jar[who] = sc.split(';')[0]; return { status: res.status, body: await res.json().catch(() => ({})) }; };
  const signup = (who, email) => call(who, 'POST', '/api/auth/register', { name: who + ' Person', email, password: PW, confirm: PW });
  return { ...app, mails, call, signup, close: () => new Promise((r) => app.server.close(r)) };
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tv-set-'));

test('only admins can read or change the sign-up verification setting', async () => {
  const a = await boot({ dataDir: tmp(), adminEmails: ['boss@x.com'] });
  assert.equal((await a.call('anon', 'GET', '/api/admin/settings')).status, 401);
  await a.signup('user', 'user@x.com');
  assert.equal((await a.call('user', 'GET', '/api/admin/settings')).status, 403);
  assert.equal((await a.call('user', 'PUT', '/api/admin/settings', { email_otp: true })).status, 403);
  assert.equal((await a.call('anon', 'GET', '/api/config')).body.otp, false);   // still testing mode: the refused request changed nothing
  await a.signup('boss', 'boss@x.com');
  assert.equal((await a.call('boss', 'GET', '/api/admin/settings')).body.email_otp, false);
  assert.equal((await a.call('boss', 'PUT', '/api/admin/settings', { email_otp: 'yes' })).status, 400);
  await a.close();
});

test('the toggle really switches sign-up between testing mode and verified mode, and is audited once per change', async () => {
  const a = await boot({ dataDir: tmp(), adminEmails: ['boss@x.com'] });
  await a.signup('boss', 'boss@x.com');
  assert.equal((await a.signup('t1', 't1@x.com')).status, 201);                                   // testing mode: instant
  const on = await a.call('boss', 'PUT', '/api/admin/settings', { email_otp: true }); assert.equal(on.status, 200); assert.equal(on.body.email_otp, true); assert.equal(on.body.changed_by, 'boss Person');
  assert.equal((await a.call('anon', 'GET', '/api/config')).body.otp, true);
  assert.equal((await a.signup('t2', 't2@x.com')).status, 202); assert.equal(a.mails.length, 1);   // verified mode: code required
  assert.equal((await a.call('t2', 'GET', '/api/me')).status, 401);                                // no session until the code is entered
  await a.call('boss', 'PUT', '/api/admin/settings', { email_otp: true });                          // no change: no audit entry
  assert.equal((await a.call('boss', 'PUT', '/api/admin/settings', { email_otp: false })).body.email_otp, false);
  assert.equal((await a.signup('t3', 't3@x.com')).status, 201);                                   // back to instant
  const rows = a.db.prepare("SELECT detail FROM audit_log WHERE action='settings_changed' ORDER BY id").all().map((r) => r.detail);
  assert.deepEqual(rows, ['email verification off -> on', 'email verification on -> off']);
  assert.equal(a.verifyChain().ok, true);
  await a.close();
});

test('an admin choice survives a restart and overrides the environment default', async () => {
  const dir = tmp(), one = await boot({ dataDir: dir, adminEmails: ['boss@x.com'] });
  await one.signup('boss', 'boss@x.com'); await one.call('boss', 'PUT', '/api/admin/settings', { email_otp: true }); await one.close();
  const two = await boot({ dataDir: dir, requireEmailOtp: false });
  assert.equal((await two.call('anon', 'GET', '/api/config')).body.otp, true);
  await two.close();
});

test('verified mode cannot be switched on where email delivery is not configured', async () => {
  const a = await boot({ dataDir: tmp(), adminEmails: ['boss@x.com'], secureCookie: true, mailer: createMailer({ production: true }) });
  await a.signup('boss', 'boss@x.com');
  const r = await a.call('boss', 'PUT', '/api/admin/settings', { email_otp: true });
  assert.equal(r.status, 409); assert.match(r.body.error, /not set up/);
  assert.equal((await a.call('boss', 'GET', '/api/admin/settings')).body.email_configured, false);
  await a.close();
});

test('adding an email to ADMIN_EMAILS makes an existing account an admin at next login, with an audit entry', async () => {
  const dir = tmp(), one = await boot({ dataDir: dir });
  await one.signup('kal', 'kal@x.com'); assert.equal((await one.call('kal', 'GET', '/api/me')).body.user.role, 'user'); await one.close();
  const two = await boot({ dataDir: dir, adminEmails: ['kal@x.com'] });
  assert.equal((await two.call('kal', 'POST', '/api/auth/login', { email: 'kal@x.com', password: PW })).status, 200);
  assert.equal((await two.call('kal', 'GET', '/api/me')).body.user.role, 'admin');
  assert.equal(two.db.prepare("SELECT COUNT(*) c FROM audit_log WHERE action='admin_granted'").get().c, 1);
  await two.close();
});
