'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createApp } = require('../server/app');

let base, server, db, verifyChain; const jar = {}, mails = [];
const PW = 'Correct-Horse-9';
test.before(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-'));
  ({ server, db, verifyChain } = createApp({ dataDir: dir, adminEmails: ['admin@x.com'], registerLimit: 10, mailer: { sendOtp: async (m) => { mails.push(m); } } }));
  await new Promise((r) => server.listen(0, r)); base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

async function call(who, method, url, body, raw) {
  const headers = { cookie: jar[who] || '' }; if (body && !raw) headers['content-type'] = 'application/json';
  const res = await fetch(base + url, { method, headers, body: raw ? body : body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get('set-cookie'); if (sc) jar[who] = sc.split(';')[0];
  const type = res.headers.get('content-type') || '';
  return { status: res.status, body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
}
// Registration is two steps now: register (sends a code) then verify (opens the session).
const reg = async (who, email = `${who}@x.com`) => {
  const r = await call(who, 'POST', '/api/auth/register', { name: who, email, password: PW, confirm: PW }); if (r.status !== 202) return r;
  return call(who, 'POST', '/api/auth/verify', { email, code: mails.filter((m) => m.to === email).pop().code });
};
const upload = (who, name = 'a.pdf', content = 'SECRET-BYTES') => call(who, 'POST', `/api/documents?name=${encodeURIComponent(name)}`, content, true);
const audits = (docId) => db.prepare('SELECT action FROM audit_log WHERE document_id=? ORDER BY id').all(docId).map((r) => r.action);

test('accounts: register, login, bad password, protected routes', async () => {
  for (const w of ['owner', 'alice', 'bob', 'mallory', 'admin']) assert.equal((await reg(w)).status, 201);
  assert.equal((await reg('owner')).status, 409);
  assert.equal((await call('x', 'GET', '/api/documents')).status, 401);
  assert.equal((await call('x', 'POST', '/api/auth/login', { email: 'owner@x.com', password: 'nope' })).status, 401);
  assert.equal((await call('owner', 'POST', '/api/auth/login', { email: 'owner@x.com', password: PW })).status, 200);
  assert.equal(db.prepare("SELECT pw_hash FROM users WHERE email='owner@x.com'").get().pw_hash.startsWith('scrypt$'), true);
});

test('G1: private by default; guessing ids, direct API calls refused', async () => {
  const up = await upload('owner'); assert.equal(up.status, 201); const id = up.body.document.id;
  for (const who of ['alice', 'mallory']) {
    for (const u of [`/api/documents/${id}`, `/api/documents/${id}/view`, `/api/documents/${id}/download`]) assert.equal((await call(who, 'GET', u)).status, 404, u);
    assert.deepEqual((await call(who, 'GET', '/api/documents')).body.shared, []);
  }
  assert.equal((await call('x', 'GET', `/api/documents/${id}/download`)).status, 401);   // no session
  assert.equal((await call('mallory', 'GET', '/api/documents/..%2F..%2Fetc%2Fpasswd')).status, 404);
});

test('G3 + G4: view cannot download; non-owners cannot share/revoke/delete', async () => {
  const id = (await upload('owner', 'b.pdf')).body.document.id;
  assert.equal((await call('owner', 'PUT', `/api/documents/${id}/shares`, { email: 'alice@x.com', permission: 'view' })).status, 200);
  assert.equal((await call('alice', 'GET', `/api/documents/${id}/view`)).status, 200);
  assert.equal((await call('alice', 'GET', `/api/documents/${id}/download`)).status, 403);
  assert.equal((await call('alice', 'GET', `/api/documents/${id}`)).body.document.shares, undefined);   // recipients hidden from recipients
  const aliceId = db.prepare("SELECT id FROM users WHERE email='alice@x.com'").get().id;
  assert.equal((await call('alice', 'PUT', `/api/documents/${id}/shares`, { email: 'bob@x.com', permission: 'download' })).status, 403);
  assert.equal((await call('alice', 'DELETE', `/api/documents/${id}/shares/${aliceId}`)).status, 403);
  assert.equal((await call('alice', 'DELETE', `/api/documents/${id}`)).status, 403);
  for (const m of [['PUT', 'shares', { email: 'mallory@x.com', permission: 'download' }], ['DELETE', '']]) assert.equal((await call('mallory', m[0], `/api/documents/${id}${m[1] && '/' + m[1]}`, m[2])).status, 404);
  await call('owner', 'PUT', `/api/documents/${id}/shares`, { email: 'alice@x.com', permission: 'download' });
  const dl = await call('alice', 'GET', `/api/documents/${id}/download`); assert.equal(dl.status, 200); assert.equal(dl.body.toString(), 'SECRET-BYTES');
});

test('G2: revoke is immediate on every path', async () => {
  const id = (await upload('owner', 'c.pdf')).body.document.id;
  await call('owner', 'PUT', `/api/documents/${id}/shares`, { email: 'bob@x.com', permission: 'download' });
  assert.equal((await call('bob', 'GET', `/api/documents/${id}/download`)).status, 200);
  const bobId = db.prepare("SELECT id FROM users WHERE email='bob@x.com'").get().id;
  assert.equal((await call('owner', 'DELETE', `/api/documents/${id}/shares/${bobId}`)).status, 200);
  for (const u of [`/api/documents/${id}`, `/api/documents/${id}/view`, `/api/documents/${id}/download`]) assert.equal((await call('bob', 'GET', u)).status, 404, u);
  assert.deepEqual((await call('bob', 'GET', '/api/documents')).body.shared.filter((d) => d.id === id), []);
});

test('admin may govern sharing but cannot read content; delete is owner/admin only', async () => {
  const id = (await upload('owner', 'd.pdf')).body.document.id;
  assert.equal((await call('admin', 'GET', `/api/documents/${id}/view`)).status, 403);
  assert.equal((await call('admin', 'PUT', `/api/documents/${id}/shares`, { email: 'bob@x.com', permission: 'view' })).status, 200);
  assert.equal((await call('admin', 'DELETE', `/api/documents/${id}`)).status, 200);
  assert.equal((await call('owner', 'GET', `/api/documents/${id}`)).status, 404);
  assert.deepEqual(audits(id), ['upload', 'share', 'delete']);   // history survives deletion
});

test('G5: exactly one entry per action; append-only; tamper-evident', async () => {
  const id = (await upload('owner', 'e.txt', 'hello')).body.document.id;
  await call('owner', 'PUT', `/api/documents/${id}/shares`, { email: 'alice@x.com', permission: 'download' });
  await call('alice', 'GET', `/api/documents/${id}/view`); await call('alice', 'GET', `/api/documents/${id}/download`);
  await call('alice', 'GET', `/api/documents/${id}/download`);
  await call('mallory', 'GET', `/api/documents/${id}/download`);   // refused: must not write an entry
  const aliceId = db.prepare("SELECT id FROM users WHERE email='alice@x.com'").get().id;
  await call('owner', 'DELETE', `/api/documents/${id}/shares/${aliceId}`);
  assert.deepEqual(audits(id), ['upload', 'share', 'view', 'download', 'download', 'revoke']);
  const trail = (await call('owner', 'GET', `/api/audit?document_id=${id}`)).body.entries; assert.equal(trail.length, 6);
  assert.deepEqual((await call('mallory', 'GET', `/api/audit?document_id=${id}`)).body.entries, []);
  assert.throws(() => db.prepare("UPDATE audit_log SET action='x'").run(), /append-only/);
  assert.throws(() => db.prepare('DELETE FROM audit_log').run(), /append-only/);
  assert.equal(verifyChain().ok, true);
  // simulate an attacker with raw DB access dropping the trigger and editing a row
  db.exec('DROP TRIGGER audit_no_update'); db.exec("UPDATE audit_log SET actor_name='forged' WHERE id=(SELECT MAX(id)-2 FROM audit_log)");
  assert.equal(verifyChain().ok, false);
  assert.equal((await call('owner', 'GET', '/api/audit/verify')).body.ok, false);
});

test('uploads: size limit and session logout', async () => {
  assert.equal((await upload('owner', 'big.bin', Buffer.alloc(26 * 1024 * 1024))).status, 413);
  assert.equal((await call('alice', 'POST', '/api/auth/logout')).status, 200);
  assert.equal((await call('alice', 'GET', '/api/me')).status, 401);
});

test('hardening: CSRF origin check, safe file headers, bounded audit noise, registration limit', async () => {
  const evil = await fetch(base + '/api/auth/logout', { method: 'POST', headers: { cookie: jar.owner, origin: 'https://evil.example' } });
  assert.equal(evil.status, 403);
  assert.equal((await call('owner', 'GET', '/api/me')).status, 200);   // session untouched by the forged request

  const id = (await upload('owner', 'page.html', '<script>alert(1)</script>')).body.document.id;   // html is viewable as SOURCE TEXT, never rendered
  const vw = await fetch(`${base}/api/documents/${id}/view`, { headers: { cookie: jar.owner } });
  assert.equal(vw.status, 200); assert.match(vw.headers.get('content-type'), /^text\/plain/); assert.equal(vw.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(await vw.text(), '<script>alert(1)</script>');
  const dl = await fetch(`${base}/api/documents/${id}/download`, { headers: { cookie: jar.owner } });
  assert.equal(dl.headers.get('content-type'), 'application/octet-stream');
  assert.match(dl.headers.get('content-disposition'), /^attachment/);
  assert.equal(dl.headers.get('x-content-type-options'), 'nosniff');
  assert.match(dl.headers.get('content-security-policy'), /sandbox/);
  await dl.arrayBuffer();

  const before = db.prepare("SELECT COUNT(*) c FROM audit_log WHERE action='login_failed'").get().c;
  for (let i = 0; i < 8; i++) await call('z', 'POST', '/api/auth/login', { email: 'bob@x.com', password: 'wrong' + i });
  for (let i = 0; i < 20; i++) await call('z', 'POST', '/api/auth/login', { email: `ghost${i}@x.com`, password: 'x' });
  const after = db.prepare("SELECT COUNT(*) c FROM audit_log WHERE action='login_failed'").get().c;
  assert.ok(after - before <= 2, `failed logins wrote ${after - before} entries`);   // unknown emails write none; real account writes at most 2
  assert.equal((await call('z', 'POST', '/api/auth/login', { email: 'bob@x.com', password: PW })).status, 429);   // locked out even with the right password

  let last; for (let i = 0; i < 12; i++) last = await call('r' + i, 'POST', '/api/auth/register', { name: 'n', email: `r${i}@x.com`, password: PW, confirm: PW });
  assert.equal(last.status, 429);
});

test('UI strings are escaped: hostile file name is stored verbatim and served as data', async () => {
  const name = '<img src=x onerror=alert(1)>.txt';
  const up = await upload('owner', name); assert.equal(up.status, 201); assert.equal(up.body.document.name, name);
  const list = (await call('owner', 'GET', '/api/documents')).body.owned.map((d) => d.name); assert.ok(list.includes(name));
});
