'use strict';
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const MAX_UPLOAD = 25 * 1024 * 1024, SESSION_MS = 8 * 3600 * 1000;
const PREVIEW = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8', csv: 'text/plain; charset=utf-8', log: 'text/plain; charset=utf-8' };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const extOf = (n) => (n.includes('.') ? n.split('.').pop().toLowerCase() : '');

function hashPw(pw) { const salt = crypto.randomBytes(16); return `scrypt$${salt.toString('hex')}$${crypto.scryptSync(pw, salt, 64).toString('hex')}`; }
const DUMMY = hashPw('timing-equaliser');
function checkPw(pw, stored) {
  const [, salt, h] = stored.split('$'); const got = crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 64);
  return crypto.timingSafeEqual(got, Buffer.from(h, 'hex'));
}

function createApp({ dataDir, adminEmails = [], secureCookie = false, trustProxy = false }) {
  fs.mkdirSync(path.join(dataDir, 'uploads'), { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'trustvault.db'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  migrate();
  const q = (sql) => db.prepare(sql);
  const admins = new Set(adminEmails.map((e) => e.trim().toLowerCase()).filter(Boolean));

  function migrate() {
    db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT)');
    const dir = path.join(__dirname, '..', 'migrations');
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
      if (db.prepare('SELECT 1 FROM schema_migrations WHERE name=?').get(f)) continue;
      db.exec('BEGIN'); try { db.exec(fs.readFileSync(path.join(dir, f), 'utf8')); db.prepare('INSERT INTO schema_migrations VALUES (?,?)').run(f, now()); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
    }
  }
  function tx(fn) { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }

  // ---- audit: written inside the same transaction as the action it records ----
  const auditFields = (e, prev, ts) => JSON.stringify([prev, ts, e.actor_id ?? null, e.actor_name ?? null, e.action, e.document_id ?? null, e.document_name ?? null, e.owner_id ?? null, e.target_id ?? null, e.target_name ?? null, e.detail ?? null]);
  function audit(e) {
    const last = q('SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1').get(); const prev = last ? last.hash : 'GENESIS'; const ts = now();
    q('INSERT INTO audit_log (ts,actor_id,actor_name,action,document_id,document_name,owner_id,target_id,target_name,detail,prev_hash,hash) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(ts, e.actor_id ?? null, e.actor_name ?? null, e.action, e.document_id ?? null, e.document_name ?? null, e.owner_id ?? null, e.target_id ?? null, e.target_name ?? null, e.detail ?? null, prev, sha(auditFields(e, prev, ts)));
  }
  function verifyChain() {
    let prev = 'GENESIS', n = 0;
    for (const r of q('SELECT * FROM audit_log ORDER BY id').all()) {
      if (r.prev_hash !== prev || sha(auditFields(r, r.prev_hash, r.ts)) !== r.hash) return { ok: false, count: n, brokenAt: r.id };
      prev = r.hash; n++;
    }
    return { ok: true, count: n };
  }

  // ---- helpers ----
  const fails = new Map(), regs = new Map();
  // Behind a proxy every request shares the proxy's address, so rate limits would hit everyone at once. Take the rightmost X-Forwarded-For hop (appended by our own proxy, not spoofable by the client).
  const clientIp = (req) => (trustProxy && req.headers['x-forwarded-for'] ? String(req.headers['x-forwarded-for']).split(',').pop().trim() : req.socket.remoteAddress);
  const send = (res, code, obj, headers = {}) => { const b = JSON.stringify(obj); res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }); res.end(b); };
  const err = (res, code, message) => send(res, code, { error: message });
  const readJson = (req) => new Promise((ok, no) => { let b = '', n = 0; req.on('data', (c) => { n += c.length; if (n > 65536) { no(Object.assign(new Error('Too large'), { code: 413 })); req.destroy(); } else b += c; }); req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch { no(Object.assign(new Error('Invalid JSON'), { code: 400 })); } }); req.on('error', no); });
  const cookie = (req, n) => (req.headers.cookie || '').split(/;\s*/).map((c) => c.split('=')).find((p) => p[0] === n)?.[1];
  const setCookie = (v, maxAge) => `tv_sid=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secureCookie ? '; Secure' : ''}`;
  const pub = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role });

  function sessionUser(req) {
    const t = cookie(req, 'tv_sid'); if (!t) return null;
    const row = q('SELECT s.token_hash, s.expires_at, u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?').get(sha(t));
    if (!row) return null;
    if (row.expires_at < now()) { q('DELETE FROM sessions WHERE token_hash=?').run(row.token_hash); return null; }
    return row;
  }
  // The single authorisation decision point. Everything reads grants live from the DB.
  function access(user, id) {
    const d = q('SELECT d.*, u.name AS owner_name FROM documents d JOIN users u ON u.id=d.owner_id WHERE d.id=? AND d.deleted_at IS NULL').get(String(id));
    if (!d) return null;
    if (d.owner_id === user.id) return { doc: d, level: 'owner', manage: true, view: true, download: true };
    const s = q('SELECT permission FROM shares WHERE document_id=? AND user_id=?').get(d.id, user.id);
    if (s) return { doc: d, level: s.permission, manage: false, view: true, download: s.permission === 'download' };
    if (user.role === 'admin') return { doc: d, level: 'admin', manage: true, view: false, download: false }; // admins govern sharing, they do not read content
    return null;
  }
  const docJson = (a, withShares) => ({
    id: a.doc.id, name: a.doc.name, size: a.doc.size, mime: a.doc.mime, created_at: a.doc.created_at,
    owner: { id: a.doc.owner_id, name: a.doc.owner_name }, my_access: a.level, can_view: a.view, can_download: a.download, can_manage: a.manage,
    previewable: !!PREVIEW[extOf(a.doc.name)],
    ...(withShares && a.manage ? { shares: q('SELECT s.user_id, u.name, u.email, s.permission, s.granted_at FROM shares s JOIN users u ON u.id=s.user_id WHERE s.document_id=? ORDER BY s.granted_at').all(a.doc.id) } : {}),
  });
  const cleanName = (n) => String(n || '').replace(/[\x00-\x1f\x7f\\/]/g, '').trim().slice(0, 150);

  // ---- handlers ----
  async function handleApi(req, res, url) {
    const m = req.method, p = url.pathname;
    if (m !== 'GET' && m !== 'HEAD') { const o = req.headers.origin; if (o && new URL(o).host !== req.headers.host) return err(res, 403, 'Cross-origin request refused'); }
    let r;
    if (m === 'POST' && p === '/api/auth/register') {
      const rk = clientIp(req), rr = (regs.get(rk) || []).filter((t) => Date.now() - t < 3600000);
      if (rr.length >= 10) return err(res, 429, 'Too many accounts created from this network. Try again later.');
      rr.push(Date.now()); regs.set(rk, rr);
      const b = await readJson(req); const name = cleanName(b.name), email = String(b.email || '').trim().toLowerCase(), pw = String(b.password || '');
      if (!name) return err(res, 400, 'Enter your full name');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) return err(res, 400, 'Enter a valid email address');
      if (pw.length < 8 || pw.length > 200) return err(res, 400, 'Password must be at least 8 characters');
      if (q('SELECT 1 FROM users WHERE email=?').get(email)) return err(res, 409, 'An account with this email already exists');
      const u = { id: uid(), name, email, role: admins.has(email) ? 'admin' : 'user' };
      q('INSERT INTO users VALUES (?,?,?,?,?,?)').run(u.id, name, email, hashPw(pw), u.role, now());
      return startSession(req, res, u, 201);
    }
    if (m === 'POST' && p === '/api/auth/login') {
      const b = await readJson(req); const email = String(b.email || '').trim().toLowerCase(), key = `${clientIp(req)}|${email}`;
      const f = fails.get(key); if (f && f.n >= 5 && Date.now() - f.t < 15 * 60000) return err(res, 429, 'Too many attempts. Try again in a few minutes.');
      const u = q('SELECT * FROM users WHERE email=?').get(email);
      const ok = checkPw(String(b.password || ''), u ? u.pw_hash : DUMMY) && u;
      if (!ok) { const n = (f && Date.now() - f.t < 15 * 60000 ? f.n : 0) + 1; fails.set(key, { n, t: Date.now() }); if (u && (n === 1 || n === 5)) tx(() => audit({ actor_id: u.id, actor_name: u.name, action: 'login_failed', detail: n === 5 ? 'account locked for 15 minutes' : 'incorrect password' })); return err(res, 401, 'Incorrect email or password'); }
      fails.delete(key);
      return startSession(req, res, u, 200);
    }
    const user = sessionUser(req);
    if (!user) return err(res, 401, 'Your session has expired');
    if (m === 'POST' && p === '/api/auth/logout') { q('DELETE FROM sessions WHERE token_hash=?').run(user.token_hash); return send(res, 200, { ok: true }, { 'Set-Cookie': setCookie('', 0) }); }
    if (m === 'GET' && p === '/api/me') return send(res, 200, { user: pub(user) });
    if (m === 'GET' && p === '/api/documents') {
      const owned = q('SELECT d.*, u.name AS owner_name FROM documents d JOIN users u ON u.id=d.owner_id WHERE d.owner_id=? AND d.deleted_at IS NULL ORDER BY d.created_at DESC').all(user.id)
        .map((d) => docJson({ doc: d, level: 'owner', manage: true, view: true, download: true }, true));
      const shared = q('SELECT d.*, u.name AS owner_name, s.permission FROM shares s JOIN documents d ON d.id=s.document_id JOIN users u ON u.id=d.owner_id WHERE s.user_id=? AND d.deleted_at IS NULL ORDER BY s.granted_at DESC').all(user.id)
        .map((d) => docJson({ doc: d, level: d.permission, manage: false, view: true, download: d.permission === 'download' }, false));
      return send(res, 200, { owned, shared });
    }
    if (m === 'POST' && p === '/api/documents') return upload(req, res, url, user);
    if (m === 'GET' && p === '/api/audit') {
      const lim = Math.min(Number(url.searchParams.get('limit')) || 100, 500), docId = url.searchParams.get('document_id');
      const scope = user.role === 'admin' ? '1=1' : '(owner_id = ? OR (actor_id = ? AND document_id IS NULL))';
      const args = user.role === 'admin' ? [] : [user.id, user.id];
      let sql = `SELECT id,ts,actor_id,actor_name,action,document_id,document_name,target_id,target_name,detail FROM audit_log WHERE ${scope}`;
      if (docId) { sql += ' AND document_id = ?'; args.push(docId); }
      return send(res, 200, { entries: q(sql + ' ORDER BY id DESC LIMIT ?').all(...args, lim) });
    }
    if (m === 'GET' && p === '/api/audit/verify') return send(res, 200, verifyChain());
    const mm = p.match(/^\/api\/documents\/([\w-]{1,64})(?:\/(view|download|shares)(?:\/([\w-]{1,64}))?)?$/);
    if (!mm) return err(res, 404, 'Not found');
    const [, id, sub, target] = mm;
    const a = access(user, id);
    if (!a) return err(res, 404, 'This document is unavailable');   // same answer for "missing" and "not yours"
    if (m === 'GET' && !sub) return send(res, 200, { document: docJson(a, true) });
    if (m === 'GET' && (sub === 'view' || sub === 'download')) return serveFile(req, res, user, a, sub);
    if (!a.manage) return err(res, 403, 'Only the owner can change sharing or delete this document');
    if (m === 'DELETE' && !sub) {
      tx(() => { q('DELETE FROM shares WHERE document_id=?').run(a.doc.id); q('UPDATE documents SET deleted_at=? WHERE id=?').run(now(), a.doc.id); audit({ actor_id: user.id, actor_name: user.name, action: 'delete', document_id: a.doc.id, document_name: a.doc.name, owner_id: a.doc.owner_id }); });
      fs.rm(path.join(dataDir, 'uploads', a.doc.storage_key), () => {});
      return send(res, 200, { ok: true });
    }
    if (m === 'PUT' && sub === 'shares' && !target) {
      const b = await readJson(req), email = String(b.email || '').trim().toLowerCase(), perm = b.permission;
      if (perm !== 'view' && perm !== 'download') return err(res, 400, 'Permission must be view or download');
      const t = q('SELECT * FROM users WHERE email=?').get(email);
      if (!t) return err(res, 404, 'No TrustVault account uses that email');
      if (t.id === a.doc.owner_id) return err(res, 400, 'The owner already has full access');
      tx(() => {
        const prev = q('SELECT permission FROM shares WHERE document_id=? AND user_id=?').get(a.doc.id, t.id);
        q('INSERT INTO shares VALUES (?,?,?,?) ON CONFLICT(document_id,user_id) DO UPDATE SET permission=excluded.permission').run(a.doc.id, t.id, perm, now());
        audit({ actor_id: user.id, actor_name: user.name, action: 'share', document_id: a.doc.id, document_name: a.doc.name, owner_id: a.doc.owner_id, target_id: t.id, target_name: t.name, detail: prev ? `${prev.permission}->${perm}` : perm });
      });
      return send(res, 200, { document: docJson(access(user, id), true) });
    }
    if (m === 'DELETE' && sub === 'shares' && target) {
      const t = q('SELECT * FROM users WHERE id=?').get(target);
      const had = t && q('SELECT 1 FROM shares WHERE document_id=? AND user_id=?').get(a.doc.id, target);
      if (!had) return err(res, 404, 'That person does not have access');
      tx(() => { q('DELETE FROM shares WHERE document_id=? AND user_id=?').run(a.doc.id, target); audit({ actor_id: user.id, actor_name: user.name, action: 'revoke', document_id: a.doc.id, document_name: a.doc.name, owner_id: a.doc.owner_id, target_id: t.id, target_name: t.name }); });
      return send(res, 200, { document: docJson(access(user, id), true) });
    }
    return err(res, 405, 'Method not allowed');
  }

  function startSession(req, res, u, code) {
    const token = crypto.randomBytes(32).toString('base64url');
    tx(() => { q('INSERT INTO sessions VALUES (?,?,?,?)').run(sha(token), u.id, now(), new Date(Date.now() + SESSION_MS).toISOString()); audit({ actor_id: u.id, actor_name: u.name, action: 'login' }); });
    q('DELETE FROM sessions WHERE expires_at < ?').run(now());
    send(res, code, { user: pub(u) }, { 'Set-Cookie': setCookie(token, SESSION_MS / 1000) });
  }

  function serveFile(req, res, user, a, mode) {
    const ext = extOf(a.doc.name);
    if (mode === 'download' && !a.download) return err(res, 403, 'You have view-only access to this document');
    if (mode === 'view' && !a.view) return err(res, 403, 'You cannot open this document');
    if (mode === 'view' && !PREVIEW[ext]) return err(res, 415, 'No preview is available for this file type');
    const file = path.join(dataDir, 'uploads', a.doc.storage_key);
    if (!fs.existsSync(file)) return err(res, 410, 'The stored file is missing');
    tx(() => audit({ actor_id: user.id, actor_name: user.name, action: mode, document_id: a.doc.id, document_name: a.doc.name, owner_id: a.doc.owner_id }));
    const fn = encodeURIComponent(a.doc.name);
    res.writeHead(200, {
      'Content-Type': mode === 'view' ? PREVIEW[ext] : 'application/octet-stream', 'Content-Length': a.doc.size,
      'Content-Disposition': `${mode === 'view' ? 'inline' : 'attachment'}; filename*=UTF-8''${fn}`,
      'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:",
    });
    fs.createReadStream(file).pipe(res);
  }

  function upload(req, res, url, user) {
    const name = cleanName(url.searchParams.get('name')); if (!name) return err(res, 400, 'A file name is required');
    const len = Number(req.headers['content-length']); if (!len) return err(res, 411, 'Empty or unsized upload'); if (len > MAX_UPLOAD) return err(res, 413, 'Files can be up to 25 MB');
    const key = uid(), tmp = path.join(dataDir, 'uploads', key + '.part'), final = path.join(dataDir, 'uploads', key);
    const out = fs.createWriteStream(tmp), h = crypto.createHash('sha256'); let size = 0, bad = false;
    const fail = (c, m) => { if (bad) return; bad = true; out.destroy(); fs.rm(tmp, () => {}); if (!res.headersSent) err(res, c, m); };
    req.on('data', (c) => { size += c.length; if (size > MAX_UPLOAD) { fail(413, 'Files can be up to 25 MB'); req.destroy(); } else h.update(c); });
    req.on('error', () => fail(400, 'Upload interrupted')); req.on('aborted', () => fail(400, 'Upload interrupted'));
    req.pipe(out);
    out.on('finish', () => {
      if (bad) return;
      const id = uid(), ext = extOf(name);
      try {
        tx(() => {
          q('INSERT INTO documents (id,owner_id,name,mime,size,sha256,storage_key,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id, user.id, name, PREVIEW[ext] || 'application/octet-stream', size, h.digest('hex'), key, now());
          audit({ actor_id: user.id, actor_name: user.name, action: 'upload', document_id: id, document_name: name, owner_id: user.id });
          fs.renameSync(tmp, final);
        });
      } catch { fs.rm(tmp, () => {}); fs.rm(final, () => {}); return err(res, 500, 'Could not save the file'); }
      send(res, 201, { document: docJson(access(user, id), true) });
    });
    out.on('error', () => fail(500, 'Could not save the file'));
  }

  // ---- static files ----
  const PUB = path.join(__dirname, '..', 'public');
  const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', png: 'image/png', json: 'application/json', webmanifest: 'application/manifest+json', ico: 'image/x-icon' };
  function serveStatic(req, res, url) {
    let rel = decodeURIComponent(url.pathname); if (rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(PUB, rel));
    if (!file.startsWith(PUB + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { rel = '/index.html'; return serveStaticFile(res, path.join(PUB, 'index.html'), 'html', false); }
    serveStaticFile(res, file, extOf(file), rel.startsWith('/assets/'));
  }
  function serveStaticFile(res, file, ext, longCache) {
    res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': longCache ? 'public, max-age=86400' : 'no-cache' });
    const st = fs.createReadStream(file); st.on('error', () => res.destroy()); st.pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-src blob:; object-src blob:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    if (secureCookie) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') return err(res, 405, 'Method not allowed');
      serveStatic(req, res, url);
    } catch (e) { if (!res.headersSent) err(res, e.code === 413 || e.code === 400 ? e.code : 500, e.code ? e.message : 'Something went wrong'); else res.destroy(); if (!e.code) console.error(e); }
  });
  return { server, db, verifyChain };
}
module.exports = { createApp };
