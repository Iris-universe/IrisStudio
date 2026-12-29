// node outils/essai-harmonie.cjs <harmonie (exécutable)> <fichier audio> <dossier de vues>
// (PLAYWRIGHT = dossier de playwright-core, CHROMIUM = le navigateur, si besoin)
// La vraie interface dans Chromium, moteur audio simulé mais analyse faite par le vrai code Rust (outils/harmonie).
const http = require('http'), fs = require('fs'), path = require('path');
const { execFile } = require('child_process');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright-core');
const [exe, audio, sortie] = process.argv.slice(2);
if (!sortie) { console.error('usage : node outils/essai-harmonie.cjs <harmonie> <fichier audio> <dossier>'); process.exit(1); }
const ui = path.join(__dirname, '../ui'), types = { '.js': 'text/javascript', '.css': 'text/css' };
fs.mkdirSync(sortie, { recursive: true });
let ko = 0; const ok = (n, v, x = '') => { if (!v) ko++; console.log(v ? 'ok ' : 'NON', n, x); };
const analyse = (f, bpm) => new Promise((res) => execFile(exe, ['--json', f, ...(bpm ? [String(bpm)] : [])], (e, out, err) => res(e ? { erreur: err.trim() } : JSON.parse(out))));
const srv = http.createServer((q, r) => fs.readFile(path.join(ui, q.url === '/' ? 'index.html' : q.url.split('?')[0]), (e, b) => { r.writeHead(e ? 404 : 200, { 'Content-Type': types[path.extname(q.url)] || 'text/html; charset=utf-8' }); r.end(b); })).listen(0, async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM || `${process.env.HOME}/.cache/ms-playwright/chromium-1148/chrome-linux/chrome` });
  const p = await b.newPage({ viewport: { width: 1500, height: 940 } }), err = [];
  p.setDefaultTimeout(30000);
  p.on('pageerror', (e) => err.push(e.message));
  await p.exposeFunction('__analyse', analyse);
  await p.addInitScript((audio) => {
    window.__TAURI__ = {
      core: { Channel: class {}, invoke: async (n, a) => {
        if (n === 'harmonie') { const h = await window.__analyse(a.path, a.bpm); if (h.erreur) throw h.erreur; return h; }
        if (n === 'sample_info') return { dur: 1, peaks: [0.5, 1] };
        return n === 'sample_pick' ? [audio] : n === 'set_project' ? { errors: [] } : null;
      } },
      event: { listen: async () => () => {} },
      webviewWindow: { getCurrentWebviewWindow: () => ({ onDragDropEvent: async () => () => {} }) },
    };
  }, audio);
  await p.goto(`http://127.0.0.1:${srv.address().port}/`);
  await p.waitForFunction('window.__app');
  const vrai = await analyse(audio);

  // onglet Fichiers -> résultat
  await p.click('[data-t="files"]'); await p.click('#bf-harmonie');
  await p.waitForSelector('.suite-ac');
  ok('la tonalité affichée est celle de l\'analyse', (await p.textContent('.ton b')).startsWith(vrai.tonalite?.nom || 'Pas de'), await p.textContent('.ton'));
  const nb = await p.evaluate(() => [document.querySelectorAll('.ac:not(.suite)').length, document.querySelectorAll('.ac.doute:not(.suite)').length]);
  ok('un bloc par accord, les douteux hachurés', nb[0] === vrai.accords.length && nb[1] === vrai.accords.filter((a) => a.racine != null && a.douteux).length, nb.join(' dont '));
  const boite = await p.evaluate(() => { const m = document.querySelector('.modal-box'); return m.scrollWidth <= m.clientWidth; });
  ok('rien ne dépasse en largeur', boite);
  await p.screenshot({ path: `${sortie}/resultat.png` });

  // autre tempo
  await p.fill('#h-bpm', String(vrai.bpm / 2)); await p.click('#h-refaire');
  await p.waitForFunction((v) => Math.abs(document.querySelector('#h-bpm')?.value - v) < 0.02 && document.querySelector('.suite-ac'), vrai.bpm / 2);
  ok('relire avec un tempo donné', true);
  await p.fill('#h-bpm', String(vrai.bpm)); await p.click('#h-refaire');
  await p.waitForFunction((v) => Math.abs(document.querySelector('#h-bpm')?.value - v) < 0.02 && document.querySelector('.suite-ac'), vrai.bpm);

  // motif
  const avant = await p.evaluate(() => { const a = window.__app; return { json: JSON.stringify(a.p), motifs: a.p.patterns.length }; });
  const de = Number(await p.inputValue('#h-de'));
  await p.check('#h-tempo'); await p.click('[data-v="motif"]');
  await p.waitForTimeout(400);
  const r = await p.evaluate(() => { const a = window.__app; return { vue: a.view, motifs: a.p.patterns.length, len: a.curPat().len, bpm: a.p.bpm, notes: a.curPat().notes[a.sel], canal: a.selChannel().name, gamme: [a.piano.root, a.piano.scale] }; });
  const attendus = vrai.accords.filter((a) => a.racine != null && a.temps + a.duree > (de - 1) * 4 && a.temps < (de + 7) * 4);
  ok('le motif s\'ouvre dans le piano roll', r.vue === 'piano' && r.motifs === avant.motifs + 1 && r.len === 128 && r.canal === 'Accords');
  ok('quatre notes par accord, à leur place', r.notes.length === attendus.length * 4 && attendus.every((a, i) => r.notes[i * 4].key % 12 === a.racine && r.notes[i * 4].t === Math.max(0, a.temps - (de - 1) * 4) * 96), `${attendus.map((a) => a.nom).join(' ')}`);
  ok('le tempo du projet suit', Math.abs(r.bpm - vrai.bpm) < 0.02, r.bpm);
  ok('la gamme est réglée si la tonalité est sûre', !vrai.tonalite || vrai.tonalite.douteux || (r.gamme[0] === vrai.tonalite.tonique && r.gamme[1] === (vrai.tonalite.mineur ? 'minor' : 'major')), r.gamme.join(' '));
  await p.screenshot({ path: `${sortie}/motif.png` });
  ok('annuler rend le projet intact', await p.evaluate((j) => { window.__app.store.undo(); return JSON.stringify(window.__app.p) === j; }, avant.json));

  // sampler et assistant
  await p.evaluate((f) => window.__app.addSamples([f]), audio);
  await p.click('.harm'); await p.waitForSelector('.suite-ac');
  ok('bouton du sampler', true);
  await p.click('[data-v="fermer"]');
  const o = await p.evaluate(() => window.irisAgent.analyze_audio({ pattern: true, bars: 4 }));
  ok('outil analyze_audio', o.tempo_bpm === vrai.bpm && o.accords.length === vrai.accords.length && !!o.motif, JSON.stringify(o.tonalite));
  await p.evaluate(() => { document.querySelector('[data-t="files"]').click(); const i = window.__TAURI__.core.invoke; window.__TAURI__.core.invoke = async (n, a) => (n === 'sample_pick' ? ['/absent.wav'] : i(n, a)); });
  await p.click('#bf-harmonie'); await p.waitForSelector('text=Analyse impossible');
  ok('fichier illisible : message', true);
  ok('aucune erreur dans la page', !err.length, err.slice(0, 3).join(' | '));
  await b.close(); srv.close(); process.exit(ko ? 1 : 0);
});
