import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import * as C from '../public/crypto.js';

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'relais-'));
Object.assign(process.env, { DATA_DIR: DATA, PORT: '0', HOST: '127.0.0.1', SETUP_CODE: 'code-de-test-123', MAX_FILE_MB: '9', QUOTA_MB: '12' });
let base, server, sweep;
before(async () => { ({ server, sweep } = await import('../server.js')); if (!server.listening) await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(DATA, { recursive: true, force: true }); setTimeout(() => process.exit(), 50).unref(); });

function client() {
  let jar = '';
  return async (method, p, data, headers = { 'X-Relais': '1' }) => {
    const r = await fetch(`${base}${p}`, { method, headers: { ...headers, cookie: jar }, body: data instanceof Uint8Array ? data : data && JSON.stringify(data) });
    const c = r.headers.get('set-cookie'); if (c) { jar = c.split(';')[0]; r.flags = c; }
    const b = Buffer.from(await r.arrayBuffer()); let j; try { j = JSON.parse(b); } catch { /* binaire */ }
    return { status: r.status, j, b, flags: r.flags, headers: r.headers };
  };
}
const space = async () => { const c = client(); const r = await c('POST', '/api/spaces', { code: 'code-de-test-123', name: 'PC HP', kind: 'pc' }); assert.equal(r.status, 200); return c; };
async function pair(pc, key) {
  const secret = C.rand(32), a = await C.newPair(), b = await C.newPair(), ph = client();
  const { id } = (await pc('POST', '/api/pairings', { pub: a.pub })).j, P = `/api/pairings/${id}`;
  const cl = (await ph('POST', `${P}/claim`, { pub: b.pub, proof: await C.prove(secret, b.pub), name: 'iPhone', kind: 'phone' })).j;
  return { secret, a, b, ph, P, id, cl, ok: async () => { assert.equal((await pc('POST', `${P}/decide`, { allow: true, wrapped: await C.wrapKey(key, a.priv, b.pub, secret, id) })).status, 200); return (await ph('POST', `${P}/poll`, { claim: cl.claim })).j; } };
}

test('créer un espace exige le bon code et l’en-tête', async () => {
  const c = client();
  assert.equal((await c('POST', '/api/spaces', { code: 'faux', name: 'x' })).status, 403);
  assert.equal((await c('POST', '/api/spaces', { code: 'code-de-test-123' }, {})).status, 403);
  assert.equal((await c('GET', '/api/state')).status, 401);
  const r = await c('POST', '/api/spaces', { code: 'code-de-test-123', name: 'PC' });
  assert.match(r.flags, /HttpOnly; SameSite=Strict/);
});
test('appairage : accord obligatoire, QR à usage unique, clé transmise', async () => {
  const pc = await space(), key = await C.newKey(), p = await pair(pc, key);
  assert.equal((await p.ph('POST', `${p.P}/poll`, { claim: p.cl.claim })).j.status, 'claimed');
  assert.equal((await p.ph('GET', '/api/state')).status, 401);
  const thief = client();
  assert.equal((await thief('POST', `${p.P}/claim`, { pub: p.b.pub, proof: 'abc' })).status, 409);
  assert.equal((await thief('POST', `${p.P}/poll`, { claim: 'faux' })).status, 403);
  assert.equal((await thief('POST', `${p.P}/decide`, { allow: true })).status, 401);
  assert.equal((await (await space())('POST', `${p.P}/decide`, { allow: true, wrapped: 'abc' })).status, 403);
  assert.equal(await C.shortCode(p.secret, p.a.pub, p.b.pub), await C.shortCode(p.secret, p.cl.pub, p.b.pub));
  const r = await p.ok(); assert.equal(r.status, 'approved');
  const k2 = await C.unwrapKey(r.wrapped, p.b.priv, p.cl.pub, p.secret, p.id);
  assert.equal(await C.openMeta(k2, 'x', await C.sealMeta(key, 'x', 'é')), 'é');
  await assert.rejects(C.unwrapKey(r.wrapped, p.b.priv, p.cl.pub, C.rand(32), p.id));
  assert.equal((await p.ph('GET', '/api/state')).j.devices.length, 2);
});
test('refus : pas d’accès', async () => {
  const pc = await space(), p = await pair(pc, await C.newKey());
  await pc('POST', `${p.P}/decide`, { allow: false });
  assert.equal((await p.ph('POST', `${p.P}/poll`, { claim: p.cl.claim })).j.status, 'denied');
  assert.equal((await p.ph('GET', '/api/state')).status, 401);
});
test('fichier chiffré en morceaux, illisible sur le disque, isolé entre espaces', async () => {
  const pc = await space(), key = await C.newKey(), id = C.newId(), I = `/api/items/${id}`;
  const data = new Uint8Array(C.CHUNK + 1000).fill(65), other = await space();
  assert.equal((await pc('POST', '/api/items', { id, size: data.length, meta: await C.sealMeta(key, id, { name: 'secret.txt' }) })).j.chunks, 2);
  assert.equal((await pc('GET', '/api/state')).j.items.length, 0);
  assert.equal((await pc('POST', `${I}/complete`)).status, 409);
  for (let n = 0; n < 2; n++) assert.equal((await pc('PUT', `${I}/chunks/${n}`, await C.sealChunk(key, id, n, 2, data.slice(n * C.CHUNK, (n + 1) * C.CHUNK)))).status, 200);
  assert.equal((await pc('PUT', `${I}/chunks/1`, new Uint8Array(5))).status, 400);
  assert.equal((await pc('POST', `${I}/complete`)).status, 200);
  assert.equal((await pc('PUT', `${I}/chunks/1`, new Uint8Array(1028))).status, 409);
  const out = []; for (let n = 0; n < 2; n++) out.push(Buffer.from(await C.openChunk(key, id, n, 2, (await pc('GET', `${I}/chunks/${n}`)).b)));
  assert.ok(Buffer.concat(out).equals(Buffer.from(data)));
  await assert.rejects(C.openChunk(key, id, 1, 2, (await pc('GET', `${I}/chunks/0`)).b));
  assert.ok(!fs.readFileSync(path.join(DATA, 'files', id, '0')).includes('AAAAAAAA'));
  for (const f of fs.readdirSync(DATA).filter((x) => x.startsWith('relais.db'))) assert.ok(!fs.readFileSync(path.join(DATA, f)).includes('secret.txt'));
  assert.equal((await other('GET', `${I}/chunks/0`)).status, 404);
  assert.equal((await other('DELETE', I)).status, 404);
  assert.equal((await pc('DELETE', I)).status, 200);
  assert.ok(!fs.existsSync(path.join(DATA, 'files', id)));
});
test('limites de taille et de place', async () => {
  const pc = await space(), mk = (size) => pc('POST', '/api/items', { id: C.newId(), size, meta: 'abc' });
  assert.equal((await mk(10 * 1048576)).status, 413);
  assert.equal((await mk(8 * 1048576)).status, 200);
  assert.equal((await mk(8 * 1048576)).status, 507);
  assert.equal((await mk(-1)).status, 400);
  assert.equal((await pc('POST', '/api/items', { id: '../../etc/passwd', size: 1, meta: 'abc' })).status, 400);
});
test('effacement automatique', async () => {
  const pc = await space(), id = C.newId();
  await pc('POST', '/api/items', { id, size: 0, meta: 'abc' });
  sweep(Date.now() + 6 * 864e5); assert.equal((await pc('GET', '/api/state')).j.items.length, 1);
  assert.equal((await pc('PUT', '/api/ttl', { days: 5 })).status, 400);
  await pc('PUT', '/api/ttl', { days: 1 });
  sweep(Date.now() + 2 * 864e5); assert.equal((await pc('GET', '/api/state')).j.items.length, 0);
});
test('déconnecter coupe l’accès ; le dernier appareil efface tout', async () => {
  const pc = await space(), p = await pair(pc, await C.newKey()); await p.ok();
  const st = (await pc('GET', '/api/state')).j, phone = st.devices.find((d) => d.kind === 'phone').id;
  assert.equal((await (await space())('DELETE', `/api/devices/${phone}`)).status, 404);
  await pc('DELETE', `/api/devices/${phone}`);
  assert.equal((await p.ph('GET', '/api/state')).status, 401);
  assert.equal((await p.ph('POST', `${p.P}/poll`, { claim: p.cl.claim })).status, 410);
  const id = C.newId(); await pc('POST', '/api/items', { id, size: 5, meta: 'abc' });
  await pc('DELETE', `/api/devices/${st.device}`);
  assert.ok(!fs.existsSync(path.join(DATA, 'files', id)));
});
test('fichiers statiques : en-têtes de sécurité, pas d’évasion', async () => {
  const c = client(), r = await c('GET', '/');
  assert.match(r.headers.get('content-security-policy'), /default-src 'none'/);
  for (const p of ['/../server.js', '/%2e%2e/server.js', '/data/setup-code']) assert.equal((await c('GET', p)).status, 404);
});
