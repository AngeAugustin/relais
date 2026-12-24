// Parcours réel : un PC et un iPhone simulé dont la « caméra » filme le QR code du PC. Lancer : node test/e2e.cjs (Playwright requis)
const { chromium, devices } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'relais-e2e-')), SHOTS = process.env.SHOTS || T, PORT = 3977, U = `http://localhost:${PORT}/`;
const CODE = 'code-de-test-123', srv = spawn('node', [path.join(__dirname, '../server.js')], { env: { ...process.env, PORT, DATA_DIR: path.join(T, 'd'), SETUP_CODE: CODE }, stdio: 'inherit' });
const errs = []; let b1, b2;
const watch = (p, n) => { p.on('pageerror', (e) => errs.push(`${n}: ${e}`)); p.on('console', (m) => m.type() === 'error' && errs.push(`${n}: ${m.text()}`)); p.setDefaultTimeout(9000); };
(async () => {
  for (let i = 0; i < 50; i++) { try { await fetch(U); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  b1 = await chromium.launch(); const cx = await b1.newContext({ viewport: { width: 1360, height: 860 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] }), pc = await cx.newPage(); watch(pc, 'pc');
  const shot = (p, n) => p.screenshot({ path: path.join(SHOTS, `${n}.png`) }); fs.mkdirSync(SHOTS, { recursive: true });
  await pc.goto(U); await pc.getByLabel('Nom de cet appareil').fill('PC HP'); await shot(pc, '1-creation');
  await pc.getByLabel('Code d’installation').fill(CODE); await pc.getByRole('button', { name: 'Créer mon espace' }).click();
  await pc.locator('.qr svg').waitFor(); await shot(pc, '2-qr');
  // image du QR -> fausse caméra (y4m)
  const png = (await pc.locator('.qr').screenshot()).toString('base64');
  const luma = await pc.evaluate(async (s) => { const i = new Image(); i.src = `data:image/png;base64,${s}`; await i.decode(); const c = document.createElement('canvas'); c.width = 640; c.height = 480; const g = c.getContext('2d'); g.fillStyle = '#888'; g.fillRect(0, 0, 640, 480); g.drawImage(i, 130, 50, 380, 380); const d = g.getImageData(0, 0, 640, 480).data; return Array.from({ length: 640 * 480 }, (_, k) => d[k * 4]); }, png);
  const fr = Buffer.concat([Buffer.from('FRAME\n'), Buffer.from(luma), Buffer.alloc(640 * 480 / 2, 128)]), cam = path.join(T, 'c.y4m');
  fs.writeFileSync(cam, Buffer.concat([Buffer.from('YUV4MPEG2 W640 H480 F10:1 Ip A1:1 C420jpeg\n'), fr, fr, fr]));
  b2 = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${cam}`] });
  const { defaultBrowserType, ...ip } = devices['iPhone 14']; const cy = await b2.newContext({ ...ip, viewport: { width: 390, height: 844 }, permissions: ['camera'] }), ph = await cy.newPage(); watch(ph, 'iphone');
  await ph.goto(U); await ph.getByText('Installe Relais').waitFor(); await shot(ph, '3-installer');
  await ph.getByRole('button', { name: 'Continuer dans Safari' }).click();
  await ph.locator('.code').waitFor(); await pc.getByText('iPhone veut rejoindre').waitFor();
  const code = await ph.locator('.code').innerText(); assert.match(code, /^\d{3}$/); assert.equal(await pc.locator('.laptop').innerText(), code);
  await shot(ph, '4-code'); await shot(pc, '5-validation');
  await pc.getByRole('button', { name: 'Autoriser iPhone' }).click(); await ph.getByRole('heading', { name: 'Ton espace' }).waitFor(); await ph.getByText('Rien pour l’instant').waitFor();
  console.log('ok appairage par caméra');
  const txt = 'Rendez-vous jeudi à 10 h <b>2e étage</b>'; await pc.locator('#msg').fill(txt); const t0 = Date.now(); await pc.getByRole('button', { name: 'Partager le texte' }).click();
  await ph.locator('.latest .txt', { hasText: txt }).waitFor(); console.log(`ok texte PC -> iPhone en ${Date.now() - t0} ms`);
  await pc.getByRole('button', { name: 'Copier' }).first().click(); await pc.getByText('Copié.').waitFor(); assert.equal(await pc.evaluate(() => navigator.clipboard.readText()), txt);
  // photo + texte iPhone -> PC
  const photo = await pc.evaluate(() => { const c = document.createElement('canvas'); c.width = 1600; c.height = 1000; const g = c.getContext('2d'); g.fillStyle = '#DDEBDD'; g.fillRect(0, 0, 1600, 1000); g.fillStyle = '#7FAF8A'; g.beginPath(); g.moveTo(0, 700); g.quadraticCurveTo(500, 300, 900, 650); g.quadraticCurveTo(1300, 420, 1600, 650); g.lineTo(1600, 1000); g.lineTo(0, 1000); g.fill(); return c.toDataURL('image/png').split(',')[1]; });
  const buf = Buffer.from(photo, 'base64');
  await ph.getByRole('button', { name: /Texte ou fichier/ }).click(); await ph.locator('#msg').fill('Voici la photo pour l’affiche.');
  let fc = ph.waitForEvent('filechooser'); await ph.getByRole('button', { name: 'Photos' }).click(); await (await fc).setFiles({ name: 'Forêt.png', mimeType: 'image/png', buffer: buf }); await ph.locator('.item img').waitFor(); await shot(ph, '6-envoyer');
  await ph.getByRole('button', { name: 'Envoyer à PC HP' }).click(); await pc.locator('.tile .name', { hasText: 'Forêt.png' }).waitFor();
  let dl = pc.waitForEvent('download'); await pc.getByRole('button', { name: 'Télécharger Forêt.png' }).click(); assert.ok(fs.readFileSync(await (await dl).path()).equals(buf)); console.log('ok photo iPhone -> PC, identique');
  // gros fichier PC -> iPhone, 3 morceaux, réseau freiné pour voir la progression
  const big = Buffer.alloc(9_500_000); for (let i = 0; i < big.length; i++) big[i] = (i * 31 + (i >> 9)) & 255;
  fc = pc.waitForEvent('filechooser'); await pc.getByRole('button', { name: 'Parcourir' }).click(); await (await fc).setFiles({ name: 'Contrat signé.pdf', mimeType: 'application/pdf', buffer: big });
  await ph.locator('.latest .name', { hasText: 'Contrat signé.pdf' }).waitFor(); dl = ph.waitForEvent('download'); await ph.getByRole('button', { name: 'Télécharger' }).first().click();
  const sv = ph.getByRole('button', { name: 'Enregistrer' }); await Promise.race([dl.catch(() => {}), sv.waitFor().catch(() => {})]);
  if (!await sv.count()) { assert.ok(fs.readFileSync(await (await dl).path()).equals(big)); console.log('ok fichier de 9,5 Mo PC -> iPhone, identique'); } else console.log('menu de partage affiché');
  await pc.waitForTimeout(3500); await shot(pc, '7-espace-pc'); await shot(ph, '8-espace-iphone');
  // envoi annulé
  await cy.route('**/chunks/*', async (r) => { await new Promise((k) => setTimeout(k, 1500)); await r.continue().catch(() => {}); });
  await ph.getByRole('button', { name: /Texte ou fichier/ }).click(); fc = ph.waitForEvent('filechooser'); await ph.getByRole('button', { name: 'Fichiers' }).click(); await (await fc).setFiles({ name: 'Vidéo.mp4', mimeType: 'video/mp4', buffer: big });
  await ph.getByRole('button', { name: 'Envoyer à PC HP' }).click(); await ph.getByText('42 %').or(ph.getByText('44 %')).waitFor(); await shot(ph, '9-envoi'); await ph.getByRole('button', { name: 'Annuler l’envoi' }).click(); await ph.getByRole('heading', { name: 'Envoyer' }).waitFor(); assert.equal(await pc.locator('.tile').count(), 4); console.log('ok annulation');
  await ph.getByRole('button', { name: 'Fermer' }).click(); await cy.unroute('**/chunks/*');
  // glisser-déposer
  await pc.evaluate(() => { const d = new DataTransfer(); d.items.add(new File(['bonjour'], 'notes.txt', { type: 'text/plain' })); dispatchEvent(new DragEvent('drop', { dataTransfer: d, cancelable: true })); }); await ph.locator('.latest .name', { hasText: 'notes.txt' }).waitFor(); console.log('ok glisser-déposer');
  await pc.reload(); await pc.locator('.tile .name', { hasText: 'notes.txt' }).waitFor(); await ph.reload(); await ph.locator('.latest').waitFor(); console.log('ok connexion conservée après rechargement');
  await pc.getByRole('button', { name: 'Supprimer notes.txt' }).click(); await ph.locator('.latest .name', { hasText: 'Contrat signé.pdf' }).waitFor();
  for (const [p, n] of [[pc, 'pc'], [ph, 'iphone']]) for (const v of ['space', 'devices']) { if (v === 'devices') { await p.getByRole('button', { name: 'Appareils et sécurité' }).click(); await shot(p, `a-appareils-${n}`); } assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `débordement ${n} ${v}`); }
  await pc.locator('.dev', { hasText: 'iPhone' }).getByRole('button', { name: 'Déconnecter' }).click(); await pc.locator('dialog').getByRole('button', { name: 'Déconnecter' }).click();
  await ph.getByText('Cet appareil a été déconnecté.').waitFor(); await pc.getByText('Un seul appareil').waitFor(); await shot(ph, 'b-scanner'); console.log('ok déconnexion à distance');
  await pc.getByRole('button', { name: 'Tout supprimer' }).click(); await pc.locator('dialog').getByRole('button', { name: 'Tout supprimer' }).click(); await pc.getByText('L’espace est vide.').waitFor();
  console.log('ok tout supprimer');
})().catch((e) => { console.error('ÉCHEC', e); process.exitCode = 1; }).finally(async () => { if (errs.length) { console.log('erreurs console :', [...new Set(errs)].join('\n')); } await b1?.close(); await b2?.close(); srv.kill(); });
