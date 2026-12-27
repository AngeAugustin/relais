// Lance Relais sur ce PC et le rend accessible à tes appareils par Tailscale.
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';

const env = process.env, win = process.platform === 'win32';
const PORT = Number(env.PORT || 3777);
const stop = (...lines) => { console.error('\n' + lines.join('\n') + '\n'); process.exit(1); };

const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 22 || (maj === 22 && min < 13)) stop(`Node.js ${process.versions.node} est trop ancien.`, 'Installe la version LTS depuis https://nodejs.org puis relance.');

const installed = path.join(env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe');
const TS = env.TAILSCALE_BIN || (win && fs.existsSync(installed) ? installed : 'tailscale');
const ask = (...args) => spawnSync(TS, args, { encoding: 'utf8', windowsHide: true, timeout: 20_000 });
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };

const state = ask('status', '--json');
if (state.error?.code === 'ENOENT') stop('Tailscale n’est pas installé sur ce PC.', 'Installe-le depuis https://tailscale.com/download, connecte-toi, puis relance.');
const st = parse(state.stdout);
if (st?.BackendState !== 'Running') stop('Tailscale n’est pas connecté.', 'Ouvre Tailscale près de l’horloge, connecte-toi, puis relance.');
const name = (st.Self?.DNSName || '').replace(/\.$/, '');
if (!name) stop('Ce PC n’a pas de nom dans Tailscale.', 'Active « MagicDNS » sur https://login.tailscale.com/admin/dns puis relance.');
const url = `https://${name}`;

// Ne remplace pas un autre service déjà partagé à la même adresse.
const target = `http://127.0.0.1:${PORT}`;
const root = parse(ask('serve', 'status', '--json').stdout)?.Web?.[`${name}:443`]?.Handlers?.['/'];
if (root && root.Proxy !== target) stop('Tailscale partage déjà autre chose à cette adresse :', JSON.stringify(root), 'Je n’y touche pas. Arrête ce partage, puis relance Relais.');

const running = await fetch(`${target}/healthz`, { signal: AbortSignal.timeout(2000) }).then((r) => r.text()).then((t) => t === 'ok', () => false);
if (!running) {
  const free = await new Promise((ok) => { const s = net.createServer().once('error', () => ok(false)).listen(PORT, '127.0.0.1', () => s.close(() => ok(true))); });
  if (!free) stop(`Le port ${PORT} est déjà utilisé par un autre programme.`);
  // Hors du dossier de l'application : une mise à jour ne fait rien perdre.
  env.DATA_DIR ||= path.join(env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'Relais');
  env.PORT = String(PORT);
  env.HOST = '127.0.0.1'; // seul Tailscale, sur ce PC, peut joindre le serveur
  process.removeAllListeners('warning'); // node:sqlite s'annonce « expérimental »
  await import('./server.js');
}

console.log('\nConnexion à Tailscale… Si un lien s’affiche, ouvre-le et accepte : c’est demandé une seule fois.');
const code = await new Promise((ok) => spawn(TS, ['serve', '--bg', target], { stdio: 'inherit' }).on('close', ok).on('error', () => ok(1)));
if (code) stop('Tailscale n’a pas pu créer l’adresse https. Le message ci-dessus dit pourquoi.');

console.log(`\nRelais est prêt : ${url}\n${running ? 'Il tournait déjà dans une autre fenêtre.' : 'Garde cette fenêtre ouverte. La fermer arrête Relais.'}\n`);
if (win) spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', windowsHide: true }).on('error', () => {});
