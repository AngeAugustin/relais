// Relais : serveur sans dépendance. Il ne voit que du contenu déjà chiffré par les appareils.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const env = process.env;
const PORT = Number(env.PORT ?? 3000);
const DATA = path.resolve(env.DATA_DIR || path.join(ROOT, 'data'));
const MAX_FILE = Number(env.MAX_FILE_MB || 500) * 1048576;
const QUOTA = Number(env.QUOTA_MB || 2048) * 1048576;
const CHUNK = 4 * 1048576, OVERHEAD = 28; // IV (12) + sceau AES-GCM (16)
const MAX_META = 1048576;
const PAIR_MS = 120_000, DAY = 86_400_000, STALE_MS = 3_600_000;

fs.mkdirSync(path.join(DATA, 'files'), { recursive: true, mode: 0o700 });
const db = new DatabaseSync(path.join(DATA, 'relais.db'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;
CREATE TABLE IF NOT EXISTS spaces(id TEXT PRIMARY KEY, ttl INTEGER NOT NULL DEFAULT 7, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY, space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL, kind TEXT NOT NULL, token TEXT UNIQUE, seen INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS items(id TEXT PRIMARY KEY, space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  device TEXT NOT NULL, meta TEXT NOT NULL, size INTEGER NOT NULL, chunks INTEGER NOT NULL, ready INTEGER NOT NULL,
  created INTEGER NOT NULL, touched INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS items_space ON items(space, created);`);
const q = (sql) => db.prepare(sql);

const rid = () => crypto.randomBytes(16).toString('base64url');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const same = (a, b) => crypto.timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));

// Le code d'installation empêche un inconnu de créer un espace sur ton serveur.
let SETUP = env.SETUP_CODE || '';
if (SETUP && SETUP.length < 12) { console.error('SETUP_CODE doit contenir au moins 12 caractères.'); process.exit(1); }
if (!SETUP) {
  const f = path.join(DATA, 'setup-code');
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(12).toString('hex').match(/.{6}/g).join('-'), { mode: 0o600 });
  SETUP = fs.readFileSync(f, 'utf8').trim();
  console.log(`Code d'installation : ${SETUP}`);
}

class Fail extends Error { constructor(status, code) { super(code); this.status = status; } }
const need = (ok, status, code) => { if (!ok) throw new Fail(status, code); };
const isId = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{22}$/.test(s);
const isB64 = (s, max) => typeof s === 'string' && s.length > 0 && s.length <= max && /^[A-Za-z0-9_-]+$/.test(s);

async function body(req, max) {
  need(Number(req.headers['content-length'] || 0) <= max, 413, 'too_large');
  const parts = []; let n = 0;
  for await (const c of req) { n += c.length; need(n <= max, 413, 'too_large'); parts.push(c); }
  return Buffer.concat(parts);
}
async function json(req, max = 65536) {
  let v; try { v = JSON.parse((await body(req, max)).toString('utf8')); } catch (e) { if (e instanceof Fail) throw e; }
  need(v && typeof v === 'object' && !Array.isArray(v), 400, 'bad_request');
  return v;
}

const isLocal = (req) => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '');
function cookie(req, res, token) {
  res.setHeader('Set-Cookie', `relais=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token ? 34_560_000 : 0}${isLocal(req) ? '' : '; Secure'}`);
}
function auth(req) {
  const t = /(?:^|;\s*)relais=([A-Za-z0-9_-]{43})/.exec(req.headers.cookie || '')?.[1];
  const d = t && q('SELECT * FROM devices WHERE token=?').get(sha(t));
  need(d, 401, 'unauthorized');
  if (Date.now() - d.seen > 15_000) q('UPDATE devices SET seen=? WHERE id=?').run(Date.now(), d.id);
  return { ...d, raw: t };
}
function newDevice(space, name, kind) {
  const id = rid(), token = crypto.randomBytes(32).toString('base64url'), now = Date.now();
  q('INSERT INTO devices VALUES(?,?,?,?,?,?,?)').run(id, space, name, kind, sha(token), now, now);
  return { id, token };
}
const cleanName = (s) => (typeof s === 'string' ? s.replace(/[\p{C}]/gu, '').trim().slice(0, 40) : '') || 'Appareil';
const cleanKind = (s) => (s === 'phone' ? 'phone' : 'pc');

// Temps réel : flux SSE, une liste de connexions par appareil.
const live = new Map();
const push = (dev, event, data = {}) => { for (const r of live.get(dev) || []) r.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
const tell = (space) => { for (const d of q('SELECT id FROM devices WHERE space=?').all(space)) push(d.id, 'change'); };
const hangUp = (dev) => { push(dev, 'revoked'); for (const r of live.get(dev) || []) r.end(); live.delete(dev); };
setInterval(() => { for (const s of live.values()) for (const r of s) r.write(': ping\n\n'); }, 25_000).unref();

const pairs = new Map();
const dir = (id) => path.join(DATA, 'files', id);
function drop(id) { q('DELETE FROM items WHERE id=?').run(id); fs.rmSync(dir(id), { recursive: true, force: true }); }
export function sweep(now = Date.now()) {
  const old = q(`SELECT i.id, i.space FROM items i JOIN spaces s ON s.id=i.space
    WHERE i.created < ? - s.ttl*${DAY} OR (i.ready=0 AND i.touched < ?)`).all(now, now - STALE_MS);
  for (const i of old) drop(i.id);
  for (const s of new Set(old.map((i) => i.space))) tell(s);
  for (const [k, p] of pairs) if (p.expires < now) pairs.delete(k);
}
sweep(); setInterval(sweep, 60_000).unref();

// Au plus 20 échecs par minute sur le code d'installation.
let bad = { n: 0, t: 0 };
function guard() { if (Date.now() - bad.t > 60_000) bad = { n: 0, t: Date.now() }; need(bad.n < 20, 429, 'slow_down'); }

const own = (d, id) => { const i = isId(id) && q('SELECT * FROM items WHERE id=? AND space=?').get(id, d.space); need(i, 404, 'not_found'); return i; };
const pairOf = (id) => { const p = pairs.get(id); need(p && p.expires > Date.now(), 410, 'expired'); return p; };

const routes = {
  'POST /api/spaces': async (req, res) => {
    guard();
    const b = await json(req);
    if (typeof b.code !== 'string' || !same(b.code.trim(), SETUP)) { bad.n++; throw new Fail(403, 'bad_code'); }
    const id = rid();
    q('INSERT INTO spaces(id,created) VALUES(?,?)').run(id, Date.now());
    const d = newDevice(id, cleanName(b.name), cleanKind(b.kind));
    cookie(req, res, d.token);
    return { space: id, device: d.id };
  },
  'GET /api/state': (req, res) => {
    const d = auth(req);
    cookie(req, res, d.raw);
    return {
      space: d.space, device: d.id, ttl: q('SELECT ttl FROM spaces WHERE id=?').get(d.space).ttl, maxFile: MAX_FILE,
      devices: q('SELECT id,name,kind,seen FROM devices WHERE space=? ORDER BY created').all(d.space).map((x) => ({ ...x, online: live.has(x.id) })),
      items: q('SELECT id,device,meta,size,chunks,created FROM items WHERE space=? AND ready=1 ORDER BY created DESC, rowid DESC').all(d.space),
    };
  },
  'GET /api/events': (req, res) => {
    const d = auth(req);
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    res.write('retry: 2000\n\n');
    const first = !live.has(d.id);
    if (first) live.set(d.id, new Set());
    live.get(d.id).add(res);
    if (first) tell(d.space);
    // Une demande arrivée pendant une coupure est renvoyée à la reconnexion.
    for (const [id, p] of pairs) if (p.by === d.id && p.status === 'claimed') push(d.id, 'pairing', { id, pub: p.joiner, proof: p.proof, name: p.name, kind: p.kind });
    res.on('close', () => {
      const s = live.get(d.id); if (!s) return;
      s.delete(res);
      if (!s.size) { live.delete(d.id); q('UPDATE devices SET seen=? WHERE id=?').run(Date.now(), d.id); tell(d.space); }
    });
    return undefined;
  },
  'POST /api/pairings': async (req) => {
    const d = auth(req), b = await json(req);
    need(isB64(b.pub, 200), 400, 'bad_request');
    for (const [k, p] of pairs) if (p.by === d.id && p.status !== 'approved') pairs.delete(k);
    const id = rid(), expires = Date.now() + PAIR_MS;
    pairs.set(id, { by: d.id, space: d.space, pub: b.pub, status: 'open', expires });
    return { id, ms: PAIR_MS };
  },
  'POST /api/pairings/:id/claim': async (req, res, id) => {
    const p = pairOf(id), b = await json(req);
    need(p.status === 'open', 409, 'used');
    need(isB64(b.pub, 200) && isB64(b.proof, 100), 400, 'bad_request');
    const claim = crypto.randomBytes(32).toString('base64url');
    Object.assign(p, { status: 'claimed', claim, joiner: b.pub, proof: b.proof, expires: Date.now() + PAIR_MS, name: cleanName(b.name), kind: cleanKind(b.kind) });
    push(p.by, 'pairing', { id, pub: b.pub, proof: b.proof, name: p.name, kind: p.kind });
    return { claim, pub: p.pub };
  },
  'POST /api/pairings/:id/poll': async (req, res, id) => {
    const p = pairOf(id), b = await json(req);
    need(p.claim && typeof b.claim === 'string' && same(b.claim, p.claim), 403, 'forbidden');
    if (p.status !== 'approved') return { status: p.status };
    if (!q('SELECT 1 FROM devices WHERE id=?').get(p.device)) { pairs.delete(id); throw new Fail(410, 'expired'); }
    cookie(req, res, p.token);
    return { status: 'approved', wrapped: p.wrapped, space: p.space };
  },
  'POST /api/pairings/:id/cancel': async (req, res, id) => {
    const p = pairOf(id), b = await json(req);
    need(p.claim && typeof b.claim === 'string' && same(b.claim, p.claim) && p.status !== 'approved', 403, 'forbidden');
    pairs.delete(id); push(p.by, 'pairing-cancelled', { id });
    return {};
  },
  'POST /api/pairings/:id/decide': async (req, res, id) => {
    const d = auth(req), p = pairOf(id), b = await json(req);
    need(p.by === d.id && p.status === 'claimed', 403, 'forbidden');
    if (b.allow !== true) { p.status = 'denied'; return {}; }
    need(isB64(b.wrapped, 400), 400, 'bad_request');
    const n = newDevice(d.space, p.name, p.kind);
    Object.assign(p, { status: 'approved', wrapped: b.wrapped, device: n.id, token: n.token });
    tell(d.space);
    return {};
  },
  'POST /api/items': async (req) => {
    const d = auth(req), b = await json(req, MAX_META + 2048);
    need(isId(b.id) && isB64(b.meta, MAX_META) && Number.isSafeInteger(b.size) && b.size >= 0, 400, 'bad_request');
    need(b.size <= MAX_FILE, 413, 'too_large');
    const used = q('SELECT COALESCE(SUM(size+LENGTH(meta)),0) n FROM items WHERE space=?').get(d.space).n;
    need(used + b.size + b.meta.length <= QUOTA, 507, 'full');
    need(!q('SELECT 1 FROM items WHERE id=?').get(b.id), 409, 'exists');
    const chunks = Math.ceil(b.size / CHUNK), now = Date.now();
    if (chunks) fs.mkdirSync(dir(b.id), { mode: 0o700 });
    q('INSERT INTO items VALUES(?,?,?,?,?,?,?,?,?)').run(b.id, d.space, d.id, b.meta, b.size, chunks, chunks ? 0 : 1, now, now);
    if (!chunks) tell(d.space);
    return { chunks };
  },
  'PUT /api/items/:id/chunks/:n': async (req, res, id, ns) => {
    const d = auth(req), i = own(d, id), n = Number(ns);
    need(!i.ready && i.device === d.id && n < i.chunks, 409, 'conflict');
    const want = (n === i.chunks - 1 ? i.size - n * CHUNK : CHUNK) + OVERHEAD;
    const data = await body(req, want);
    need(data.length === want, 400, 'bad_size');
    own(d, id); // supprimé pendant l'envoi ?
    const f = path.join(dir(id), String(n));
    await fs.promises.writeFile(f + '.part', data, { mode: 0o600 });
    await fs.promises.rename(f + '.part', f);
    q('UPDATE items SET touched=? WHERE id=?').run(Date.now(), id);
    return {};
  },
  'POST /api/items/:id/complete': (req, res, id) => {
    const d = auth(req), i = own(d, id);
    need(i.device === d.id, 403, 'forbidden');
    if (i.ready) return {};
    for (let n = 0; n < i.chunks; n++) need(fs.existsSync(path.join(dir(id), String(n))), 409, 'incomplete');
    q('UPDATE items SET ready=1, created=? WHERE id=?').run(Date.now(), id);
    tell(d.space);
    return {};
  },
  'GET /api/items/:id/chunks/:n': async (req, res, id, n) => {
    const i = own(auth(req), id);
    need(i.ready && Number(n) < i.chunks, 404, 'not_found');
    const data = await fs.promises.readFile(path.join(dir(id), String(Number(n))));
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': data.length, 'Cache-Control': 'no-store' });
    res.end(data);
    return undefined;
  },
  'DELETE /api/items/:id': (req, res, id) => { const d = auth(req); own(d, id); drop(id); tell(d.space); return {}; },
  'DELETE /api/items': (req) => {
    const d = auth(req);
    for (const i of q('SELECT id FROM items WHERE space=?').all(d.space)) drop(i.id);
    tell(d.space); return {};
  },
  'PUT /api/ttl': async (req) => {
    const d = auth(req), b = await json(req);
    need([1, 7, 30].includes(b.days), 400, 'bad_request');
    q('UPDATE spaces SET ttl=? WHERE id=?').run(b.days, d.space);
    sweep(); tell(d.space); return {};
  },
  'DELETE /api/devices/:id': (req, res, id) => {
    const d = auth(req);
    need(isId(id) && q('SELECT 1 FROM devices WHERE id=? AND space=?').get(id, d.space), 404, 'not_found');
    q('DELETE FROM devices WHERE id=?').run(id);
    for (const [k, p] of pairs) if (p.by === id || p.device === id) pairs.delete(k);
    hangUp(id);
    if (id === d.id) cookie(req, res, '');
    if (!q('SELECT 1 FROM devices WHERE space=?').get(d.space)) { // plus personne : plus aucune clé, on efface tout
      for (const i of q('SELECT id FROM items WHERE space=?').all(d.space)) drop(i.id);
      q('DELETE FROM spaces WHERE id=?').run(d.space);
    }
    tell(d.space); return {};
  },
};
const table = Object.entries(routes).map(([k, fn]) => {
  const [m, p] = k.split(' ');
  return { m, fn, re: new RegExp('^' + p.replace(/:id/g, '([A-Za-z0-9_-]{22})').replace(/:n/g, '(\\d{1,6})') + '$') };
});

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
const files = new Map(fs.readdirSync(PUBLIC, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => {
  const f = path.join(e.parentPath, e.name), data = fs.readFileSync(f);
  return ['/' + path.relative(PUBLIC, f).split(path.sep).join('/'), { data, type: MIME[path.extname(f)] || 'application/octet-stream', etag: `"${sha(data).slice(0, 20)}"` }];
}));
files.set('/', files.get('/index.html'));

export const server = http.createServer(async (req, res) => {
  const H = {
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; media-src 'self' blob:; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin',
  };
  if (!isLocal(req)) H['Strict-Transport-Security'] = 'max-age=31536000';
  for (const k in H) res.setHeader(k, H[k]);
  try {
    const p = (req.url || '/').split('?')[0];
    if (p === '/healthz') { res.end('ok'); return; }
    if (!p.startsWith('/api/')) {
      const f = files.get(p);
      need(f && (req.method === 'GET' || req.method === 'HEAD'), 404, 'not_found');
      res.setHeader('ETag', f.etag); res.setHeader('Cache-Control', 'no-cache');
      if (req.headers['if-none-match'] === f.etag) { res.writeHead(304); res.end(); return; }
      res.writeHead(200, { 'Content-Type': f.type, 'Content-Length': f.data.length });
      res.end(req.method === 'HEAD' ? undefined : f.data); return;
    }
    // Un autre site ne peut pas ajouter cet en-tête sans autorisation CORS, que ce serveur ne donne jamais.
    if (req.method !== 'GET') need(req.headers['x-relais'] === '1', 403, 'forbidden');
    for (const r of table) {
      const m = r.m === req.method && r.re.exec(p);
      if (!m) continue;
      const out = await r.fn(req, res, ...m.slice(1));
      if (out !== undefined) { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(out)); }
      return;
    }
    throw new Fail(404, 'not_found');
  } catch (e) {
    if (res.headersSent || res.destroyed) { res.destroy(); return; }
    const known = e instanceof Fail;
    if (!known && e?.code !== 'ECONNRESET') console.error(e);
    res.writeHead(known ? e.status : 500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(req.complete ? {} : { Connection: 'close' }) });
    res.end(JSON.stringify({ error: known ? e.message : 'server_error' }));
  }
});
server.requestTimeout = 600_000;
server.listen(PORT, env.HOST || '0.0.0.0', () => console.log(`Relais écoute sur le port ${server.address().port}`));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { for (const x of live.values()) for (const r of x) r.end(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); });
