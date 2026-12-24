// Tout le chiffrement se fait ici, sur l'appareil (AES-GCM 256, ECDH P-256, HKDF).
const S = crypto.subtle, enc = new TextEncoder(), dec = new TextDecoder();
export const CHUNK = 4 * 1048576;
export const rand = (n) => crypto.getRandomValues(new Uint8Array(n));
export function b64(u) { u = new Uint8Array(u); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
export const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export const newId = () => b64(rand(16));
export const newKey = () => S.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);

async function seal(key, data, aad) {
  const iv = rand(12), ct = new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, key, data));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return out;
}
const open = (key, data, aad) => { data = new Uint8Array(data); return S.decrypt({ name: 'AES-GCM', iv: data.subarray(0, 12), additionalData: enc.encode(aad) }, key, data.subarray(12)); };

export const sealMeta = async (key, id, o) => b64(await seal(key, enc.encode(JSON.stringify(o)), `meta:${id}`));
export const openMeta = async (key, id, s) => JSON.parse(dec.decode(await open(key, unb64(s), `meta:${id}`)));
export const sealChunk = (key, id, n, total, data) => seal(key, data, `chunk:${id}:${n}:${total}`);
export const openChunk = (key, id, n, total, data) => open(key, data, `chunk:${id}:${n}:${total}`);

export async function newPair() {
  const k = await S.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  return { priv: k.privateKey, pub: b64(await S.exportKey('raw', k.publicKey)) };
}
async function kek(priv, pub, secret, id) {
  const p = await S.importKey('raw', unb64(pub), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const bits = await S.deriveBits({ name: 'ECDH', public: p }, priv, 256);
  const h = await S.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return S.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: secret, info: enc.encode(`relais:${id}`) }, h, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export const wrapKey = async (key, priv, pub, secret, id) => b64(await seal(await kek(priv, pub, secret, id), await S.exportKey('raw', key), 'key'));
export async function unwrapKey(wrapped, priv, pub, secret, id) {
  const raw = await open(await kek(priv, pub, secret, id), unb64(wrapped), 'key');
  return S.importKey('raw', raw, 'AES-GCM', true, ['encrypt', 'decrypt']);
}
const mac = (secret, use) => S.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, [use]);
export const prove = async (secret, pub) => b64(await S.sign('HMAC', await mac(secret, 'sign'), enc.encode(pub)));
export const verify = async (secret, pub, proof) => S.verify('HMAC', await mac(secret, 'verify'), unb64(proof), enc.encode(pub));
// Code à 3 chiffres : il dépend du QR code et des clés des DEUX appareils.
export async function shortCode(secret, inviterPub, joinerPub) {
  const d = await S.digest('SHA-256', enc.encode(`${b64(secret)}|${inviterPub}|${joinerPub}`));
  return String(new DataView(d).getUint32(0) % 1000).padStart(3, '0');
}
