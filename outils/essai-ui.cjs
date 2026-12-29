// node outils/essai-ui.cjs <démo> <dossier de vues> : ouvre la vraie interface dans Chromium avec un faux moteur,
// (PLAYWRIGHT = dossier de playwright-core, CHROMIUM = le navigateur, si besoin)
// charge la démo, passe par les quatre vues et vérifie que le projet envoyé au moteur est bien celui de la démo.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright-core');
const [id, sortie] = process.argv.slice(2);
if (!sortie) { console.error('usage : node outils/essai-ui.cjs <démo> <dossier>'); process.exit(1); }
const ui = path.join(__dirname, '../ui'), types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
fs.mkdirSync(sortie, { recursive: true });
let ko = 0; const ok = (n, v, x = '') => { if (!v) ko++; console.log(v ? 'ok ' : 'NON', n, x); };
const srv = http.createServer((q, r) => fs.readFile(path.join(ui, q.url === '/' ? 'index.html' : q.url.split('?')[0]), (e, b) => { r.writeHead(e ? 404 : 200, { 'Content-Type': types[path.extname(q.url)] || types['.html'] }); r.end(b); })).listen(0, async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM || `${process.env.HOME}/.cache/ms-playwright/chromium-1148/chrome-linux/chrome` });
  const p = await b.newPage({ viewport: { width: 1500, height: 940 } }), err = [];
  p.on('pageerror', (e) => err.push(e.message)); p.on('console', (m) => m.type() === 'error' && !/favicon|404/.test(m.text()) && err.push(m.text()));
  await p.addInitScript(() => {
    window.appels = {};
    const rien = async () => () => {};
    window.__TAURI__ = {
      core: { Channel: class {}, invoke: async (n, a) => { window.appels[n] = a && JSON.parse(JSON.stringify(a)); return n === 'set_project' ? { errors: [] } : n === 'audio_outputs' ? [] : null; } },
      event: { listen: rien, emit: rien }, window: { getCurrentWindow: () => new Proxy({}, { get: () => rien }) }, webviewWindow: { getCurrentWebviewWindow: () => ({ onDragDropEvent: rien }) },
    };
  });
  await p.goto(`http://127.0.0.1:${srv.address().port}/`);
  await p.waitForFunction('window.__app', null, { timeout: 6000 }).catch(() => { console.error('la page ne démarre pas :', err.join(' | ')); process.exit(1); });
  const t = await p.evaluate(async (id) => { const { DEMOS } = await import('/js/demos.js'); const d = DEMOS.find((x) => x.id === id); const t = performance.now(); window.__app.store.load(d.build()); return performance.now() - t; }, id);
  ok('la démo s\'ouvre', t < 1500, `${Math.round(t)} ms`);
  for (const v of ['rack', 'piano', 'playlist', 'mixer']) {
    const ms = await p.evaluate((v) => { const t = performance.now(); if (v === 'playlist') window.__app.playlist.bw = 7; window.__app.show(v); return performance.now() - t; }, v);
    await p.waitForTimeout(400); await p.screenshot({ path: `${sortie}/${id}-${v}.png` });
    ok(`vue ${v}`, ms < 1500, `${Math.round(ms)} ms`);
  }
  const r = await p.evaluate(async (id) => { const { DEMOS } = await import('/js/demos.js'), { normalize } = await import('/js/project.js'); return JSON.stringify(window.appels.set_project.project) === JSON.stringify(normalize(DEMOS.find((x) => x.id === id).build())); }, id);
  ok('le moteur reçoit exactement le projet de la démo', r);
  const annule = await p.evaluate(() => { const a = window.__app, n = JSON.stringify(a.p); a.store.change((x) => (x.bpm = 99)); a.store.undo(); return JSON.stringify(a.p) === n; });
  ok('annuler rend le projet intact', annule);
  ok('aucune erreur dans la page', !err.length, err.slice(0, 3).join(' | '));
  await b.close(); srv.close(); process.exit(ko ? 1 : 0);
});
