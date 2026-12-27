import * as C from './crypto.js';

/* ---------- petits outils ---------- */
const $app = document.getElementById('app'), $toast = document.getElementById('toast');
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return e;
}
const I = { plus: 'M12 5v14M5 12h14', up: 'M12 19V5M5.5 11.5L12 5l6.5 6.5', down: 'M12 4v12M6 11l6 6 6-6M5 21h14', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3', img: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4', file: 'M6 3h8l4 4v14H6zM14 3v4h4', cam: 'M3 8h4l2-3h6l2 3h4v11H3zM12 16.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4', x: 'M6 6l12 12M18 6L6 18', set: 'M4 8h9M17 8h3M4 16h3M11 16h9M15 5.5v5M9 13.5v5', back: 'M15 5l-7 7 7 7', ok: 'M5 12.5l4.5 4.5L19 7.5', text: 'M5 6h14M12 6v13', link: 'M14 5h5v5M19 5l-9 9M18 14v5H5V6h5' };
const NS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs, ...kids) { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); e.append(...kids); return e; }
const ic = (k, s = 20) => svg('svg', { width: s, height: s, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, svg('path', { d: I[k] }));
const mark = (w, a = '#17452F') => svg('svg', { width: w, viewBox: '0 0 34 26', 'aria-hidden': 'true' }, svg('rect', { width: 24, height: 18, rx: 5, fill: a }), svg('rect', { x: 18, y: 6, width: 14, height: 20, rx: 5, fill: '#EF9A68' }));
const logo = (light) => h('div', { class: 'logo' }, mark(34, light ? '#fff' : undefined), 'Relais');
const btn = (label, onclick, cls = '', icon, more = {}) => h('button', { type: 'button', class: `btn ${cls}`, onclick, ...more }, icon && ic(icon), label);
const round = (icon, label, onclick, cls = '') => h('button', { type: 'button', class: `round ${cls}`, 'aria-label': label, title: label, onclick }, ic(icon));
const safe = () => h('div', { class: 'safe' }, ic('lock'), 'Contenu chiffré. Seuls tes appareils peuvent le lire.');
const corners = () => [1, 2, 3, 4].map(() => h('i'));
const laptop = (x) => h('div', { class: 'laptop' }, h('div', {}, x)), mobile = (x) => h('div', { class: 'mobile' }, x);
let toastT;
function toast(m) { $toast.textContent = m; $toast.className = 'on'; clearTimeout(toastT); toastT = setTimeout(() => { $toast.className = ''; }, 3200); }

const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const PHONE = IOS || /Android/.test(navigator.userAgent);
const INSTALLED = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const NAME = /iPad/.test(navigator.userAgent) || (IOS && !/iPhone|iPod/.test(navigator.userAgent)) ? 'iPad' : IOS ? 'iPhone' : PHONE ? 'Android' : 'Mon PC';
const KIND = PHONE ? 'phone' : 'pc';
const small = matchMedia('(max-width: 720px)');

const size = (n) => n < 1000 ? `${n} o` : n < 1e6 ? `${Math.round(n / 1e3)} Ko` : n < 1e9 ? `${(n / 1e6).toLocaleString('fr', { maximumFractionDigits: 1 })} Mo` : `${(n / 1e9).toLocaleString('fr', { maximumFractionDigits: 1 })} Go`;
function ago(t) {
  const m = Math.floor((Date.now() - t) / 60000);
  if (m < 1) return 'À l’instant'; if (m < 60) return `Il y a ${m} min`; if (m < 1440) return `Il y a ${Math.floor(m / 60)} h`;
  const d = Math.floor(m / 1440); return d === 1 ? 'Hier' : `Il y a ${d} jours`;
}
const ext = (n) => (/\.([a-z0-9]{1,4})$/i.exec(n)?.[1] || 'doc').toUpperCase();
const url = (t) => { t = t.trim(); if (/\s/.test(t) || !/^https?:\/\//i.test(t)) return null; try { return new URL(t).href; } catch { return null; } };

/* ---------- serveur et clé locale ---------- */
class ApiError extends Error { constructor(s, c) { super(c); this.status = s; this.code = c; } }
async function api(method, path, data, signal) {
  let r; const bin = data instanceof Uint8Array;
  try {
    r = await fetch(`/api${path}`, { method, signal, headers: { 'X-Relais': '1', ...(data && !bin ? { 'Content-Type': 'application/json' } : {}) }, body: data && !bin ? JSON.stringify(data) : data });
  } catch (e) { if (e.name === 'AbortError') throw e; throw new ApiError(0, 'offline'); }
  if (!r.ok) throw new ApiError(r.status, (await r.json().catch(() => ({}))).error || 'server_error');
  return /octet-stream/.test(r.headers.get('content-type') || '') ? r.arrayBuffer() : r.json();
}
const WHY = { offline: 'Connexion impossible. Vérifie ton réseau.', bad_code: 'Ce code d’installation n’est pas le bon.', slow_down: 'Trop d’essais. Patiente une minute.', expired: 'Ce QR code a expiré. Affiches-en un nouveau.', used: 'Ce QR code a déjà servi. Affiches-en un nouveau.', too_large: 'C’est trop lourd pour être partagé.', full: 'L’espace est plein. Supprime quelques éléments.', not_found: 'Cet élément n’existe plus.' };
const why = (e) => WHY[e.code] || 'Quelque chose n’a pas marché. Réessaie.';
const idb = () => new Promise((ok, no) => { const r = indexedDB.open('relais', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function store(mode, fn) { const d = await idb(); return new Promise((ok, no) => { const t = d.transaction('k', mode), r = fn(t.objectStore('k')); t.oncomplete = () => { d.close(); ok(r.result); }; t.onerror = () => no(t.error); }); }
const saveKey = (space, key) => store('readwrite', (s) => s.put({ space, key }, 'main'));
const loadKey = () => store('readonly', (s) => s.get('main'));
const dropKey = () => store('readwrite', (s) => s.delete('main'));

/* ---------- état ---------- */
let S = null, key = null, items = [], es = null, view = '', leave = () => {}, refresh = () => {}, pairing = null;
let filter = 'all', draft = '', picked = [], sending = null;
const cache = new Map();
function show(name, node, { update = () => {}, exit = () => {} } = {}) { leave(); view = name; leave = exit; refresh = update; $app.replaceChildren(node); scrollTo(0, 0); }
const devName = (id) => id === S.device ? (KIND === 'pc' ? 'Ce PC' : `Cet ${NAME}`) : S.devices.find((d) => d.id === id)?.name || 'Ancien appareil';
const others = () => S.devices.filter((d) => d.id !== S.device);
const target = () => others().length === 1 ? others()[0].name : 'tes appareils';

let loading = null, again = false;
async function load() { // une seule lecture à la fois ; une demande reçue entre-temps en relance une
  if (loading) { again = true; return loading; }
  loading = (async () => { do { again = false; await pull(); } while (again); })().finally(() => { loading = null; });
  return loading;
}
async function pull() {
  const s = await api('GET', '/state'), k = key;
  if (!k) return;
  const list = await Promise.all(s.items.map(async (i) => {
    if (!cache.has(i.id)) cache.set(i.id, await C.openMeta(k, i.id, i.meta).catch(() => ({ type: 'text', text: 'Élément illisible' })));
    return { ...i, ...cache.get(i.id), size: i.size };
  }));
  const ids = new Set(s.items.map((i) => i.id)); for (const id of cache.keys()) if (!ids.has(id)) cache.delete(id);
  S = s; items = list; refresh();
}
const reload = () => load().catch((e) => { if (e.status === 401) lost('Cet appareil n’est plus relié à l’espace.'); });
function listen() {
  es?.close(); es = new EventSource('/api/events');
  es.addEventListener('change', reload); es.addEventListener('open', reload);
  es.addEventListener('revoked', () => lost('Cet appareil a été déconnecté.'));
  es.addEventListener('pairing', (e) => asked(JSON.parse(e.data)));
  es.addEventListener('pairing-cancelled', (e) => { if (pairing?.id === JSON.parse(e.data).id) { toast('Demande annulée sur l’autre appareil.'); invite(); } });
}
async function lost(message) {
  es?.close(); es = null; S = null; key = null; items = []; pairing = null; cache.clear(); picked = []; draft = '';
  sending?.stop.abort(); document.querySelectorAll('dialog').forEach((d) => d.remove());
  await dropKey().catch(() => {}); start(message);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && S) { if (!es || es.readyState === 2) listen(); reload(); } });
small.addEventListener('change', () => { if (view === 'space') space(); });
setInterval(() => { if (S && view === 'space' && !document.hidden) refresh(); }, 60000);

/* ---------- démarrage ---------- */
function start(message) { return KIND === 'phone' ? scan(message) : setup(message); }
async function enter(k, spaceId) {
  key = k; await saveKey(spaceId, k); navigator.storage?.persist?.().catch(() => {});
  await load(); listen();
}
async function boot() {
  const token = /^#p=([\w-]+\.[\w-]+)$/.exec(location.hash)?.[1];
  if (location.hash) history.replaceState(null, '', '/');
  if (!window.isSecureContext || !crypto.subtle) return blocked();
  const saved = await loadKey().catch(() => null);
  if (saved) {
    try {
      key = saved.key; await load();
      if (S.space !== saved.space) throw new ApiError(401, 'unauthorized');
      listen(); return S.devices.length < 2 && KIND === 'pc' ? invite() : space();
    } catch (e) {
      if (e.status !== 401) return retry();
      key = null; S = null; await dropKey();
      if (!token) return start('Cet appareil n’est plus relié à l’espace.');
    }
  }
  if (IOS && !INSTALLED && !sessionStorage.getItem('safari')) return install(token);
  return token ? join(token) : start();
}
const retry = () => show('retry', h('div', { class: 'ph' }, logo(), h('div', { class: 'stack push' }, h('h1', {}, 'Relais ne répond pas'), h('p', { class: 'mut' }, 'Vérifie ta connexion, puis réessaie. Tes éléments ne sont pas perdus.'), btn('Réessayer', () => location.reload()))));
const blocked = () => show('blocked', h('div', { class: 'ph' }, logo(), h('div', { class: 'stack push' }, h('h1', {}, 'Une adresse sécurisée est nécessaire'), h('p', { class: 'mut' }, 'Le chiffrement et la caméra ne marchent qu’avec une adresse qui commence par https://.'))));
function install(token) {
  show('install', h('div', { class: 'ph' }, logo(), h('div', { class: 'stack full push' },
    h('h1', {}, `Installe Relais sur ton ${NAME}`),
    h('ol', { class: 'steps' }, h('li', {}, h('b', {}, 'Touche Partager'), h('span', {}, 'Le carré avec une flèche vers le haut, dans Safari.')), h('li', {}, h('b', {}, 'Choisis « Sur l’écran d’accueil »'), h('span', {}, 'Puis touche Ajouter.')), h('li', {}, h('b', {}, 'Ouvre Relais depuis son icône'), h('span', {}, 'Et scanne le QR code affiché sur ton PC.'))),
    btn('Continuer dans Safari', () => { sessionStorage.setItem('safari', '1'); token ? join(token) : start(); }, 'pale'))));
}

/* ---------- première connexion du PC ---------- */
function setup(message) {
  const err = h('p', { class: 'err', role: 'alert' }, message || '');
  const code = h('input', { type: 'password', id: 'code', autocomplete: 'off', required: true });
  const name = h('input', { type: 'text', id: 'name', maxlength: 40, value: NAME });
  const go = btn('Créer mon espace', null, '', null, { type: 'submit' });
  const form = h('form', { class: 'stack full', onsubmit: async (e) => {
    e.preventDefault(); err.textContent = ''; go.disabled = true;
    try {
      const k = await C.newKey(), r = await api('POST', '/spaces', { code: code.value, name: name.value, kind: KIND });
      await enter(k, r.space); invite();
    } catch (x) { err.textContent = why(x); go.disabled = false; }
  } }, h('label', { class: 'f', for: 'code' }, 'Code d’installation', code), h('p', { class: 'mut' }, 'Celui choisi en mettant Relais en ligne. Il n’est demandé qu’ici.'), h('label', { class: 'f', for: 'name' }, 'Nom de cet appareil', name), err, go);
  show('setup', h('div', { class: 'page' }, h('div', { class: 'split' },
    h('div', { class: 'l' }, logo(), h('div', { class: 'stack full' }, h('h1', {}, 'Crée ton espace privé.'), form, btn('J’ai un lien d’invitation', () => scan(), 'soft')), safe()),
    h('div', { class: 'r' }, h('div', { class: 'duo' }, laptop(mark(130)), mobile(mark(54)))))));
}

/* ---------- inviter un appareil (QR code) ---------- */
async function invite() {
  pairing = null;
  const secret = C.rand(32), me = await C.newPair(); let r;
  try { r = await api('POST', '/pairings', { pub: me.pub }); } catch (e) { if (e.status === 401) return lost('Cet appareil n’est plus relié.'); toast(why(e)); if (view !== 'invite') space(); return; }
  pairing = { id: r.id, secret, ...me };
  const link = `${location.origin}/#p=${r.id}.${C.b64(secret)}`, q = qrcode(0, 'M'); q.addData(link); q.make();
  const n = q.getModuleCount(); let d = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  const box = h('div', { class: 'qr' }, svg('svg', { viewBox: `0 0 ${n} ${n}`, 'shape-rendering': 'crispEdges', role: 'img', 'aria-label': 'QR code de connexion' }, svg('path', { d, fill: '#1C2420' })));
  const left = h('span', { role: 'timer' }), act = btn('Nouveau code', invite, 'mid'), end = Date.now() + r.ms; act.hidden = true;
  const tick = () => { const s = Math.max(0, Math.ceil((end - Date.now()) / 1000)); left.textContent = s ? `Code valable encore ${s >= 60 ? `${Math.floor(s / 60)} min ` : ''}${s % 60} s` : 'Ce code a expiré'; if (!s) { act.hidden = false; box.classList.add('off'); clearInterval(t); } };
  const t = setInterval(tick, 500); tick();
  const li = (a, b) => h('li', {}, h('b', {}, a), h('span', {}, b));
  const local = /^(localhost|127\.)/.test(location.hostname);
  show('invite', h('div', { class: 'page' }, h('div', { class: 'split' },
    h('div', { class: 'l' }, h('div', { class: 'between' }, logo(), btn(others().length ? 'Retour' : 'Plus tard', () => space(), 'soft small')),
      h('div', {}, h('h1', {}, 'Scanne, et tes appareils sont reliés.'), h('ol', { class: 'steps' }, li('Ouvre Relais sur ton iPhone', 'La première fois, scanne avec l’appareil photo pour l’installer.'), li('Vise le code', 'Garde le téléphone à une trentaine de centimètres.'), li('Valide sur cet écran', 'Aucun appareil n’entre sans ton accord.')),
        local && h('p', { class: 'err' }, 'Adresse locale : ton téléphone ne pourra pas l’ouvrir. Ouvre Relais avec son adresse en https.')), safe()),
    h('div', { class: 'r dark' }, h('div', { class: 'frame' }, corners(), box), h('div', { class: 'row' }, left, act, btn('Copier le lien', () => copy(link), 'mid small'))))),
  { exit: () => clearInterval(t) });
}
async function asked(p) {
  const me = pairing; if (!me || me.id !== p.id || me.seen) return; me.seen = true;
  if (!await C.verify(me.secret, p.pub, p.proof).catch(() => false)) { toast('Demande invalide refusée.'); api('POST', `/pairings/${p.id}/decide`, { allow: false }).catch(() => {}); return invite(); }
  const code = await C.shortCode(me.secret, me.pub, p.pub);
  const decide = async (allow) => {
    yes.disabled = no.disabled = true;
    try {
      await api('POST', `/pairings/${p.id}/decide`, allow ? { allow, wrapped: await C.wrapKey(key, me.priv, p.pub, me.secret, p.id) } : { allow });
      pairing = null; if (allow) { await reload(); if (S) space(); toast(`${p.name} est relié.`); } else space();
    } catch (e) { toast(why(e)); invite(); }
  };
  const yes = btn(`Autoriser ${p.name}`, () => decide(true), '', 'ok'), no = btn('Refuser', () => decide(false), 'soft');
  show('approve', h('div', { class: 'page' }, h('div', { class: 'split' },
    h('div', { class: 'l' }, logo(), h('div', { class: 'stack' }, h('h1', {}, `${p.name} veut rejoindre ton espace.`), h('p', { class: 'mut' }, 'Le même code doit s’afficher sur les deux écrans. S’il est différent, refuse.'), h('div', { class: 'row' }, yes, no)), safe()),
    h('div', { class: 'r' }, h('div', { class: 'duo' }, laptop(code), mobile(code))))));
}

/* ---------- rejoindre (téléphone) ---------- */
function readLink(t) { return /#p=([\w-]{22}\.[\w-]{43})$/.exec(String(t).trim())?.[1]; }
function scan(message) {
  const video = h('video', { playsinline: true, muted: true, 'aria-label': 'Image de la caméra' }); video.muted = true;
  const note = h('p', { class: message ? 'err' : 'mut', role: 'status' }, message || 'La connexion se lance dès que le code est reconnu.');
  const input = h('input', { type: 'url', id: 'lien', placeholder: 'https://…', autocomplete: 'off' });
  const form = h('form', { class: 'stack full', hidden: true, onsubmit: (e) => { e.preventDefault(); const t = readLink(input.value); if (t) join(t); else { note.className = 'err'; note.textContent = 'Ce lien n’est pas une invitation Relais.'; } } }, h('label', { class: 'f', for: 'lien' }, 'Lien d’invitation', input), btn('Rejoindre', null, '', null, { type: 'submit' }));
  const other = btn('Coller un lien à la place', () => { form.hidden = false; other.hidden = true; input.focus(); }, 'pale');
  const camBtn = btn('Activer la caméra', () => cam(), '', 'cam'); camBtn.hidden = true;
  let stream, stop = false;
  const cam = async () => {
    camBtn.hidden = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
      if (stop) return stream.getTracks().forEach((t) => t.stop());
      video.srcObject = stream; await video.play();
      if (!window.jsQR) await new Promise((ok, no) => document.head.append(h('script', { src: '/vendor/jsqr.js', onload: ok, onerror: no })));
      const cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true });
      const look = () => {
        if (stop) return;
        if (video.videoWidth) {
          const s = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight)); cv.width = video.videoWidth * s; cv.height = video.videoHeight * s;
          g.drawImage(video, 0, 0, cv.width, cv.height);
          const r = window.jsQR(g.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, { inversionAttempts: 'dontInvert' });
          if (r?.data) {
            const t = readLink(r.data);
            if (t && r.data.startsWith(`${location.origin}/`)) return join(t);
            note.className = 'err'; note.textContent = 'Ce QR code ne vient pas de ton Relais.';
          }
        }
        setTimeout(look, 120);
      };
      look();
    } catch { if (!stop) { camBtn.hidden = false; note.className = 'err'; note.textContent = 'La caméra n’est pas disponible. Autorise-la, ou colle le lien.'; } }
  };
  show('scan', h('div', { class: 'ph scan' }, logo(true), h('div', { class: 'view' }, video, h('div', { class: 'frame' }, corners())), h('div', { class: 'under' }, h('h1', {}, 'Vise le code affiché sur ton PC'), note, camBtn, other, form)), { exit: () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); } });
  cam();
}
async function join(token) {
  const [id, sec] = token.split('.'); let stop = false;
  show('join', h('div', { class: 'ph' }, logo(), h('p', { class: 'push' }, 'Connexion…')), { exit: () => { stop = true; } });
  const live = () => !stop;
  try {
    const secret = C.unb64(sec), me = await C.newPair();
    const c = await api('POST', `/pairings/${id}/claim`, { pub: me.pub, proof: await C.prove(secret, me.pub), name: NAME, kind: KIND });
    if (!live()) return;
    const code = await C.shortCode(secret, c.pub, me.pub);
    stop = false;
    show('join', h('div', { class: 'ph' }, logo(), h('div', { class: 'code push' }, code), h('div', { class: 'stack full push' }, h('h1', {}, 'Le même code sur l’autre écran ?'), h('p', {}, 'Si oui, touche « Autoriser » là-bas pour terminer.'), h('p', { class: 'mut', role: 'status' }, 'En attente de ton accord…'),
      btn('Annuler', () => { api('POST', `/pairings/${id}/cancel`, { claim: c.claim }).catch(() => {}); start(); }, 'pale'))), { exit: () => { stop = true; } });
    stop = false;
    while (!stop) {
      await new Promise((r) => setTimeout(r, 1000)); if (stop) return;
      let r; try { r = await api('POST', `/pairings/${id}/poll`, { claim: c.claim }); } catch (e) { if (e.code === 'offline') continue; throw e; }
      if (stop) return;
      if (r.status === 'denied') return start('La demande a été refusée.');
      if (r.status === 'approved') { await enter(await C.unwrapKey(r.wrapped, me.priv, c.pub, secret, id), r.space); space(); return toast('C’est relié.'); }
    }
  } catch (e) { if (!stop) start(why(e)); }
}

/* ---------- actions sur les éléments ---------- */
async function copy(t) {
  try { await navigator.clipboard.writeText(t); toast('Copié.'); } catch { toast('Copie refusée par le navigateur.'); }
}
async function sendText(t) {
  const id = C.newId();
  await api('POST', '/items', { id, size: 0, meta: await C.sealMeta(key, id, { type: 'text', text: t }) }); await reload();
}
async function thumb(file) {
  if (!/^image\/(jpeg|png|webp|gif|heic|heif)$/.test(file.type) || file.size > 40e6) return undefined;
  try {
    const b = await createImageBitmap(file, { imageOrientation: 'from-image' }), s = Math.min(1, 560 / Math.max(b.width, b.height)), c = document.createElement('canvas');
    c.width = Math.max(1, b.width * s); c.height = Math.max(1, b.height * s); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height); b.close();
    const u = c.toDataURL('image/jpeg', 0.72); return u.length < 3e5 ? u : undefined;
  } catch { return undefined; }
}
async function tries(fn, signal) { for (let n = 0; ; n++) try { return await fn(); } catch (e) { if (signal?.aborted || n >= 4 || !(e.status === 0 || e.status >= 500 && e.status !== 507)) throw e; await new Promise((r) => setTimeout(r, 600 * 2 ** n)); } }
async function sendFile(file, th, signal, progress) {
  const id = C.newId(), n = Math.ceil(file.size / C.CHUNK);
  await api('POST', '/items', { id, size: file.size, meta: await C.sealMeta(key, id, { type: 'file', name: file.name || 'Fichier', mime: file.type, thumb: th }) }, signal);
  try {
    for (let i = 0; i < n; i++) {
      const data = await C.sealChunk(key, id, i, n, await file.slice(i * C.CHUNK, (i + 1) * C.CHUNK).arrayBuffer());
      await tries(() => api('PUT', `/items/${id}/chunks/${i}`, data, signal), signal); progress(Math.min(file.size, (i + 1) * C.CHUNK));
    }
    if (n) await tries(() => api('POST', `/items/${id}/complete`, undefined, signal), signal);
  } catch (e) { api('DELETE', `/items/${id}`).catch(() => {}); throw e; }
}
async function sendAll(files) { // un envoi à la fois ; les fichiers ajoutés entre-temps rejoignent la file
  files = [...files]; const max = S.maxFile;
  if (files.some((f) => f.size > max)) { toast(`Limite : ${size(max)} par fichier.`); files = files.filter((f) => f.size <= max); }
  if (!files.length) return false;
  if (sending) { sending.queue.push(...files); return true; }
  const job = sending = { queue: files, stop: new AbortController(), file: null, thumb: null, pct: 0 };
  let ok = true, lock = null;
  try { lock = await navigator.wakeLock?.request('screen'); } catch { /* facultatif */ }
  const warn = (e) => e.preventDefault(); addEventListener('beforeunload', warn);
  try {
    while (job.queue.length) {
      job.file = job.queue[0]; job.pct = 0; job.thumb = await thumb(job.file); refresh();
      await sendFile(job.file, job.thumb, job.stop.signal, (n) => { job.pct = Math.round(n / job.file.size * 100); refresh(); });
      job.queue.shift();
    }
  } catch (e) { ok = false; if (S) toast(job.stop.signal.aborted ? 'Envoi annulé.' : why(e)); }
  removeEventListener('beforeunload', warn); lock?.release().catch(() => {}); sending = null;
  if (S) { await reload(); if (S) refresh(); if (ok) toast(files.length > 1 ? 'Fichiers partagés.' : 'Fichier partagé.'); }
  return ok;
}
const MIMES = /^(image\/(?!svg)|video\/|audio\/|application\/(pdf|zip)|text\/plain)/;
async function download(i, onpct = () => {}) {
  const parts = [];
  for (let n = 0; n < i.chunks; n++) { parts.push(new Blob([await C.openChunk(key, i.id, n, i.chunks, await tries(() => api('GET', `/items/${i.id}/chunks/${n}`)))])); onpct(Math.round((n + 1) / i.chunks * 100)); }
  // Un type inconnu devient neutre : le navigateur l'enregistre au lieu de l'exécuter.
  return new File(parts, i.name, { type: MIMES.test(i.mime) ? i.mime : 'application/octet-stream' });
}
function saveAs(f) { const u = URL.createObjectURL(f), a = h('a', { href: u, download: f.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
async function get(i, b) {
  b.disabled = true; b.setAttribute('aria-busy', 'true');
  try {
    const f = await download(i, (p) => { if (i.chunks > 1) toast(`Réception… ${p} %`); });
    // Sur iPhone, le menu de partage permet « Enregistrer l'image » ou « Enregistrer dans Fichiers », mais il exige un nouveau toucher.
    if (IOS && navigator.canShare?.({ files: [f] })) sheet('C’est prêt', h('div', { class: 'body' }, f.type.startsWith('image/') && i.thumb ? h('img', { src: i.thumb, alt: '' }) : i.name), (d) => [btn('Enregistrer', () => { navigator.share({ files: [f] }).then(() => d.remove(), () => {}); }, '', 'down')]);
    else { saveAs(f); toast('Téléchargé.'); }
  } catch (e) { toast(e instanceof ApiError ? why(e) : 'Ce fichier n’a pas pu être déchiffré.'); }
  b.disabled = false; b.removeAttribute('aria-busy');
}
function sheet(title, body, actions) {
  const d = h('dialog', { 'aria-label': title }); d.addEventListener('close', () => d.remove());
  d.append(h('div', { class: 'between' }, h('h2', {}, title), round('x', 'Fermer', () => d.close(), 'soft')), body, h('div', { class: 'row' }, actions(d)));
  document.body.append(d); d.showModal(); return d;
}
const confirmBox = (title, text, label, fn) => sheet(title, h('p', { class: 'body' }, text), (d) => [btn(label, async (e) => { e.currentTarget.disabled = true; try { await fn(); } catch (x) { toast(why(x)); } d.remove(); }), btn('Annuler', () => d.close(), 'soft')]);
async function remove(i) { try { await api('DELETE', `/items/${i.id}`); toast('Supprimé.'); } catch (e) { toast(why(e)); } reload(); }
function detail(i) {
  const isT = i.type === 'text', u = isT && url(i.text);
  sheet(isT ? 'Texte' : i.name, h('div', { class: 'body' }, isT ? i.text : i.thumb ? h('img', { src: i.thumb, alt: `Aperçu de ${i.name}` }) : `${size(i.size)} · ${devName(i.device)}`), (d) => [
    isT ? btn('Copier', () => copy(i.text), '', 'copy') : btn('Télécharger', (e) => { const b = e.currentTarget; d.close(); get(i, b); }, '', 'down'),
    u && h('a', { class: 'btn pale', href: u, target: '_blank', rel: 'noopener noreferrer' }, ic('link'), 'Ouvrir'),
    btn('Supprimer', () => { d.close(); remove(i); }, 'soft')]);
}
const chooser = (attrs, fn) => { const i = h('input', { type: 'file', hidden: true, ...attrs }); i.addEventListener('change', () => { if (i.files.length) fn([...i.files]); i.remove(); }); i.addEventListener('cancel', () => i.remove()); document.body.append(i); i.click(); };

/* ---------- espace partagé ---------- */
const space = () => small.matches ? spacePhone() : spacePC();
const chip = () => { const o = others(), on = o.filter((d) => d.online); return h('div', { class: 'chip' }, h('span', { class: `dot ${on.length ? 'on' : ''}` }), !o.length ? 'Aucun appareil relié' : o.length === 1 ? `${o[0].name} ${on.length ? 'connecté' : 'relié'}` : `${o.length} appareils reliés`); };
const emptyBox = () => h('div', { class: 'empty' }, h('b', {}, filter === 'all' ? 'Rien pour l’instant' : 'Rien dans ce filtre'), filter === 'all' ? 'Ce que tu partages apparaît ici, sur tous tes appareils.' : 'Choisis « Tout » pour voir le reste.');
function spacePC() {
  const chips = h('div', { class: 'row' }), grid = h('div', { class: 'grid' }), seg = h('div', { class: 'seg' });
  const ta = h('textarea', { id: 'msg', placeholder: 'Écris ou colle un texte…', maxlength: 200000, value: draft, oninput: () => { draft = ta.value; }, onkeydown: (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) share(); } });
  const share = async () => { const t = ta.value; if (!t.trim()) return ta.focus(); b.disabled = true; try { await sendText(t); draft = ta.value = ''; toast('Texte partagé.'); } catch (e) { toast(why(e)); } b.disabled = false; };
  const b = btn('Partager le texte', share, '', 'up'), under = h('span', { class: 'mut' });
  const tile = (i) => {
    const m = h('div', { class: 'meta' }, h('b', {}, devName(i.device)), h('span', {}, ago(i.created)));
    if (i.type === 'text') return h('article', { class: 'tile' }, m, h('button', { type: 'button', class: 'txt', onclick: () => detail(i) }, i.text.slice(0, 400)), h('div', { class: 'between' }, btn('Copier', () => copy(i.text), 'pale small', 'copy'), round('x', 'Supprimer ce texte', () => remove(i))));
    const dl = round('down', `Télécharger ${i.name}`, (e) => get(i, e.currentTarget)), del = round('x', `Supprimer ${i.name}`, () => remove(i));
    if (i.thumb) return h('article', { class: 'tile' }, h('button', { type: 'button', class: 'pic', 'aria-label': `Voir ${i.name}`, onclick: () => detail(i) }, h('img', { src: i.thumb, alt: '' })), h('div', {}, h('div', { class: 'name' }, i.name), h('div', { class: 'sub' }, `${devName(i.device)} · ${size(i.size)}`)), h('div', { class: 'between' }, h('span', { class: 'sub' }, ago(i.created)), h('div', { class: 'row' }, dl, del)));
    return h('article', { class: 'tile' }, m, h('button', { type: 'button', class: 'file', onclick: () => detail(i) }, h('span', { class: 'ext' }, ext(i.name)), h('span', {}, h('span', { class: 'name' }, i.name), h('span', { class: 'sub' }, size(i.size)))), h('div', { class: 'between' }, btn('Télécharger', (e) => get(i, e.currentTarget), 'white small', 'down'), del));
  };
  const going = () => { const fill = h('div'); fill.style.width = `${sending.pct}%`; return h('article', { class: 'tile' }, h('div', { class: 'meta' }, h('b', {}, 'Envoi en cours'), h('span', {}, `${sending.pct} %`)), h('div', { class: 'name' }, sending.file?.name || ''), h('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Envoi', 'aria-valuenow': sending.pct, 'aria-valuemin': 0, 'aria-valuemax': 100 }, fill), btn('Annuler', () => sending?.stop.abort(), 'white small')); };
  const update = () => {
    const f = document.activeElement, at = grid.contains(f) ? [...grid.querySelectorAll('button')].indexOf(f) : -1;
    chips.replaceChildren(others().length ? chip() : btn('Relier un appareil', invite, 'pale small', 'plus'), round('set', 'Appareils et sécurité', devices, 'soft'));
    under.textContent = others().length ? `Visible aussitôt sur ${target()}` : 'Relie un appareil pour le retrouver ailleurs';
    seg.replaceChildren(...[['all', 'Tout'], ['text', 'Textes'], ['file', 'Fichiers']].map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(filter === k), onclick: () => { filter = k; update(); } }, l)));
    const list = items.filter((i) => filter === 'all' || i.type === filter);
    grid.replaceChildren(...(sending && filter !== 'text' ? [going()] : []), ...(list.length || sending ? list.map(tile) : [emptyBox()]));
    if (at >= 0) grid.querySelectorAll('button')[at]?.focus();
  };
  let depth = 0; const files = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  const page = h('div', { class: 'page' }, h('header', { class: 'top' }, logo(), chips),
    h('div', { class: 'hero' }, h('section', { class: 'card compose' }, h('h1', {}, h('label', { for: 'msg' }, 'Colle ici, lis là-bas.')), ta, h('div', { class: 'between' }, under, b)),
      h('section', { class: 'card drop' }, h('div', { class: 'sheet' }), h('div', { class: 'sheet b' }), h('h2', {}, 'Dépose un fichier'), btn('Parcourir', () => chooser({ multiple: true }, sendAll), '', 'plus'))),
    h('div', { class: 'top' }, h('h2', {}, 'Dans l’espace'), seg), grid);
  const on = { dragenter: (e) => { if (files(e)) { e.preventDefault(); depth++; page.classList.add('over'); } }, dragover: (e) => { if (files(e)) e.preventDefault(); }, dragleave: (e) => { if (files(e) && --depth <= 0) { depth = 0; page.classList.remove('over'); } }, drop: (e) => { if (files(e)) { e.preventDefault(); depth = 0; page.classList.remove('over'); sendAll(e.dataTransfer.files); } }, paste: (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); sendAll(f); } } };
  for (const k in on) addEventListener(k, on[k]);
  show('space', page, { update, exit: () => { for (const k in on) removeEventListener(k, on[k]); } }); update();
}
const thumbBox = (i) => h('span', { class: 'th' }, i.type === 'text' ? ic('text', 26) : i.thumb ? h('img', { src: i.thumb, alt: '' }) : ext(i.name));
function spacePhone() {
  const head = h('div', { class: 'top' }), box = h('div'); filter = 'all';
  const act = (i, big) => i.type === 'text' ? (big ? btn('Copier', () => copy(i.text), 'mid', 'copy') : round('copy', 'Copier ce texte', () => copy(i.text))) : (big ? btn('Télécharger', (e) => get(i, e.currentTarget), 'mid', 'down') : round('down', `Télécharger ${i.name}`, (e) => get(i, e.currentTarget)));
  const update = () => {
    head.replaceChildren(h('h1', {}, 'Ton espace'), round('set', 'Appareils et sécurité', devices, 'soft'));
    const [a, ...rest] = items;
    box.replaceChildren(...(!a ? [emptyBox()] : [
      h('article', { class: 'latest' }, h('div', { class: 'meta' }, h('b', {}, devName(a.device)), h('span', {}, ago(a.created))),
        a.type === 'text' ? h('button', { type: 'button', class: 'txt', onclick: () => detail(a) }, a.text.slice(0, 600)) : [a.thumb && h('button', { type: 'button', class: 'pic', 'aria-label': `Voir ${a.name}`, onclick: () => detail(a) }, h('img', { src: a.thumb, alt: '' })), h('button', { type: 'button', class: 'file', onclick: () => detail(a) }, !a.thumb && h('span', { class: 'ext' }, ext(a.name)), h('span', {}, h('span', { class: 'name' }, a.name), h('span', { class: 'sub' }, size(a.size))))], act(a, true)),
      rest.length ? h('h2', { class: 'lab' }, 'Plus tôt') : null,
      h('div', { class: 'list' }, rest.map((i) => h('div', { class: 'item' }, h('button', { type: 'button', class: 'go', onclick: () => detail(i) }, thumbBox(i), h('span', {}, h('span', { class: 'name' }, i.type === 'text' ? i.text.trim().slice(0, 80) : i.name), h('span', { class: 'sub' }, `${devName(i.device)} · ${i.type === 'text' ? 'Texte' : size(i.size)}`))), act(i))))].filter(Boolean)));
  };
  show('space', h('div', { class: 'ph' }, head, box, h('button', { type: 'button', class: 'dock', onclick: () => sending ? transfer() : compose() }, h('span', {}, ic('plus')), 'Texte ou fichier…')), { update }); update();
}

/* ---------- envoyer depuis le téléphone ---------- */
function compose() {
  const ta = h('textarea', { id: 'msg', placeholder: 'Écris ou colle un texte…', maxlength: 200000, value: draft, oninput: () => { draft = ta.value; ready(); } });
  const list = h('div', { class: 'list' }), lab = h('div', { class: 'lab' }, 'Prêt à partir');
  const add = (f) => { picked.push(...f.map((file) => ({ file, th: null }))); draw(); picked.filter((p) => p.th === null).forEach(async (p) => { p.th = await thumb(p.file) || ''; if (p.th && view === 'compose') draw(); }); };
  const draw = () => { lab.hidden = !picked.length; list.replaceChildren(...picked.map((p, n) => h('div', { class: 'item' }, h('div', { class: 'go' }, thumbBox({ type: 'file', name: p.file.name, thumb: p.th }), h('span', {}, h('span', { class: 'name' }, p.file.name), h('span', { class: 'sub' }, size(p.file.size)))), round('x', `Retirer ${p.file.name}`, () => { picked.splice(n, 1); draw(); })))); ready(); };
  const ready = () => { go.disabled = !draft.trim() && !picked.length; };
  const go = btn(`Envoyer à ${target()}`, async () => {
    go.disabled = true;
    try { if (draft.trim()) { await sendText(draft); draft = ta.value = ''; } } catch (e) { toast(why(e)); return ready(); }
    if (!picked.length) { space(); return toast('Texte partagé.'); }
    const files = picked.map((p) => p.file), p = sendAll(files); transfer();
    if (await p) picked = []; if (S && view === 'transfer') picked.length ? compose() : space();
  }, '', 'up');
  const src = (i, l, a) => h('button', { type: 'button', onclick: () => chooser(a, add) }, ic(i, 26), l);
  show('compose', h('div', { class: 'ph' }, h('div', { class: 'top' }, h('h1', {}, 'Envoyer'), round('x', 'Fermer', () => space(), 'soft')), h('label', { class: 'lab', for: 'msg' }, 'Ton texte'), ta, h('div', { class: 'lab' }, 'Ajouter'),
    h('div', { class: 'src' }, src('img', 'Photos', { accept: 'image/*,video/*', multiple: true }), src('file', 'Fichiers', { multiple: true }), src('cam', 'Caméra', { accept: 'image/*', capture: 'environment' })), lab, list, h('div', { class: 'push' }, go))); draw();
}
function transfer() {
  const pic = h('div', { class: 'pic' }), nm = h('span', { class: 'name' }), sz = h('span'), pct = h('div', { class: 'pct' }), fill = h('div'), bar = h('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Envoi', 'aria-valuemin': 0, 'aria-valuemax': 100 }, fill); let was;
  const update = () => { if (!sending) return; const f = sending.file || sending.queue[0]; if (was !== (sending.thumb || f)) { was = sending.thumb || f; pic.replaceChildren(sending.thumb ? h('img', { src: sending.thumb, alt: '' }) : ext(f.name)); nm.textContent = f.name; sz.textContent = size(f.size); } pct.textContent = `${sending.pct} %`; fill.style.width = `${sending.pct}%`; bar.setAttribute('aria-valuenow', sending.pct); };
  show('transfer', h('div', { class: 'ph' }, h('div', { class: 'top' }, logo(), round('x', 'Fermer', () => space(), 'soft')), h('div', { class: 'shot' }, pic, h('div', { class: 'between' }, nm, sz)), h('div', { class: 'stack full' }, pct, bar, h('h1', {}, 'En route'), h('p', {}, 'Garde Relais ouvert jusqu’à la fin de l’envoi.'), btn('Annuler l’envoi', () => sending?.stop.abort(), 'pale'))), { update }); update();
}

/* ---------- appareils et sécurité ---------- */
function devices() {
  const root = h('div', { class: 'page' });
  const update = () => {
    const n = S.devices.length, me = (d) => d.id === S.device;
    const out = (d) => confirmBox(me(d) ? 'Déconnecter cet appareil ?' : `Déconnecter ${d.name} ?`, n === 1 ? 'C’est le dernier appareil : tout le contenu de l’espace sera effacé.' : 'Il n’aura plus accès à l’espace. Il faudra un nouveau QR code pour revenir.', 'Déconnecter', async () => { await api('DELETE', `/devices/${d.id}`); if (me(d)) await lost('Cet appareil a été déconnecté.'); else await reload(); });
    root.replaceChildren(h('header', { class: 'top' }, logo(), btn('Retour à l’espace', () => space(), 'soft', 'back')),
      h('div', { class: 'big' }, h('h1', {}, n === 1 ? 'Un seul appareil pour l’instant.' : n === 2 ? 'Deux appareils, et personne d’autre.' : `${n} appareils, et personne d’autre.`), btn('Relier un appareil', invite, '', 'plus')),
      h('div', { class: 'cards' }, S.devices.map((d) => h('article', { class: 'card dev' }, h('div', { class: 'art' }, d.kind === 'phone' ? mobile(mark(44)) : laptop(mark(92))), h('div', { class: 'between' }, h('div', {}, h('h2', {}, d.name), h('div', {}, me(d) ? 'Cet appareil' : d.online ? 'Connecté' : `Vu : ${ago(d.seen).toLowerCase()}`)), btn('Déconnecter', () => out(d), me(d) ? 'white small' : 'pale small'))))),
      h('div', { class: 'cards' },
        h('section', { class: 'card' }, h('div', {}, h('h2', {}, 'Effacement automatique'), h('p', { class: 'mut' }, 'Chaque élément disparaît après ce délai.')), h('div', { class: 'seg box' }, [[1, '24 h'], [7, '7 jours'], [30, '30 jours']].map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(S.ttl === k), onclick: () => { const set = () => api('PUT', '/ttl', { days: k }).then(reload, (e) => toast(why(e))); if (k < S.ttl && items.some((i) => i.created < Date.now() - k * 864e5)) confirmBox('Réduire le délai ?', 'Les éléments plus anciens que ce délai seront effacés tout de suite.', 'Réduire', set); else if (k !== S.ttl) set(); } }, l)))),
        h('section', { class: 'card' }, h('div', {}, h('h2', {}, 'Chiffrement de bout en bout'), h('p', { class: 'mut' }, 'La clé reste sur tes appareils. Le serveur ne peut lire ni tes textes ni tes fichiers.')), h('div', { class: 'safe' }, ic('lock'), 'Toujours actif')),
        h('section', { class: 'card' }, h('div', {}, h('h2', {}, 'Vider l’espace'), h('p', { class: 'mut' }, 'Supprime tous les textes et fichiers, sur tous les appareils.')), h('div', {}, btn('Tout supprimer', () => confirmBox('Tout supprimer ?', 'Les textes et fichiers de l’espace seront effacés pour de bon.', 'Tout supprimer', async () => { await api('DELETE', '/items'); await reload(); toast('L’espace est vide.'); }), 'pale', null, { disabled: !items.length })))));
  };
  show('devices', root, { update }); update();
}

boot();
