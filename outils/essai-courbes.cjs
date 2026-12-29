// node outils/essai-courbes.cjs <dossier> : les courbes d'automatisation, à la vraie souris, dans la vraie interface (faux moteur).
// Écrit aussi avant.irisp / apres.irisp : le même projet, filtre plat puis filtre dessiné, à rendre par irisstudio-rendu.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright-core');
const sortie = process.argv[2]; if (!sortie) { console.error('usage : node outils/essai-courbes.cjs <dossier>'); process.exit(1); }
const ui = path.join(__dirname, '../ui'), types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
fs.mkdirSync(sortie, { recursive: true });
let ko = 0; const ok = (n, v, x = '') => { if (!v) ko++; console.log(v ? 'ok ' : 'NON', n, x); };
const srv = http.createServer((q, r) => fs.readFile(path.join(ui, q.url === '/' ? 'index.html' : q.url.split('?')[0]), (e, b) => { r.writeHead(e ? 404 : 200, { 'Content-Type': types[path.extname(q.url)] || types['.html'] }); r.end(b); })).listen(0, async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM || `${process.env.HOME}/.cache/ms-playwright/chromium-1148/chrome-linux/chrome` });
  const p = await b.newPage({ viewport: { width: 1500, height: 940 } }), err = [];
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => err.push(e.message)); p.on('console', (m) => m.type() === 'error' && !/favicon|404/.test(m.text()) && err.push(m.text()));
  await p.addInitScript(() => {
    window.appels = {};
    const rien = async () => () => {};
    window.__TAURI__ = {
      core: { Channel: class {}, invoke: async (n, a) => { window.appels[n] = a && JSON.parse(JSON.stringify(a)); return n === 'set_project' ? { errors: [] } : n === 'audio_outputs' ? [] : null; } },
      event: { listen: rien, emit: rien }, window: { getCurrentWindow: () => new Proxy({}, { get: () => rien }) }, webviewWindow: { getCurrentWebviewWindow: () => ({ onDragDropEvent: rien }) },
    };
  });
  const E = (f, a) => p.evaluate(f, a), photo = (n) => p.screenshot({ path: `${sortie}/${n}.png` });
  try {
    await p.goto(`http://127.0.0.1:${srv.address().port}/`);
    await p.waitForFunction('window.__app');
    // ---- un morceau entier : ses courbes se voient
    await E(async () => { const { DEMOS } = await import('/js/demos.js'); __app.store.load(DEMOS.find((d) => d.id === 'mode-calme').build()); __app.show('playlist'); });
    await p.waitForTimeout(200); await p.click('#pl-tout'); await p.waitForTimeout(200);
    ok('panneau ouvert, 12 courbes', (await p.textContent('.ca-plie')) === '▾ Courbes (12)', await p.textContent('.ca-plie'));
    ok('« Tout voir » : le morceau tient dans la largeur', await E(() => { const l = __app.playlist; return l.tx(Math.max(...__app.p.playlist.clips.map((c) => c.start + c.len))) <= l.W; }));
    await E(() => { __app.snap = { ...__app.snap, playing: true, song: true, pos: 110 * 384 }; __app.playlist.draw(); }); await photo('1-mode-calme');
    await E(() => { __app.snap = { ...__app.snap, playing: false }; });
    const cote = await E(async () => { const c = await import('/js/courbes.js'), a = __app.p.playlist.autos; return a.every((x) => c.viser(__app.p, x.cible)); });
    ok('chaque courbe retrouve son réglage', cote);

    // ---- le cours, de bout en bout, à la souris
    await E(() => __app.learn.start('courbes', { ask: false })); await p.waitForTimeout(300);
    if (await E(() => !document.querySelector('#modal').hidden)) await p.click('#modal .primary');
    await p.waitForFunction("__app.p.name === 'Cours · Courbes'");
    const jouer = (v) => E((v) => { __app.snap = { ...__app.snap, playing: v, song: v }; __app.learn.tick(); }, v);
    fs.writeFileSync(`${sortie}/avant.irisp`, await E(() => JSON.stringify(__app.p)));
    await p.click('#pl-play'); await jouer(true);
    await p.keyboard.press('F6'); await p.click('.rrow .name:has-text("Mon lead")');
    await p.click('[data-ctl="p.cut"]', { button: 'right' }); await photo('2-clic-droit');
    await p.click('.ctx div'); await p.waitForTimeout(300); await jouer(false);
    const A = () => E(() => { const a = __app.p.playlist.autos[0]; return { ...a, pts: a.pts.map((q) => [...q]) }; });
    let a = await A();
    ok('clic droit sur Coupure : une courbe à la valeur du potard', a?.cible.k === 'cut' && a.pts.length === 1 && a.pts[0][1] === 6000 && a.courbe === 'log', JSON.stringify(a));
    ok('la playlist s\'affiche', await E(() => __app.view === 'playlist' && !__app.playlist.el.hidden));
    // où est un point (tick, valeur) à l'écran
    const ou = (t, v) => E(([t, v]) => { const k = __app.playlist.courbes, l = k.lignes().find((x) => x.a.id === k.sel), r = k.c.getBoundingClientRect(); return [r.x + __app.playlist.tx(t), r.y + k.yv(l, { min: 20, max: 20000, log: true }, v)]; }, [t, v]);
    const glisser = async (d, f) => { await p.mouse.move(...d); await p.mouse.down(); await p.mouse.move((d[0] + f[0]) / 2, (d[1] + f[1]) / 2, { steps: 4 }); await p.mouse.move(...f, { steps: 4 }); await p.mouse.up(); };
    const n0 = await E(() => __app.store.undoStack.length);
    await glisser(await ou(0, 6000), await ou(0, 300)); a = await A();
    ok('glisser vers le bas : 300 Hz, toujours mesure 1', a.pts[0][0] === 0 && Math.abs(a.pts[0][1] / 300 - 1) < 0.1, a.pts[0]);
    ok('un glissé = un seul « annuler »', (await E(() => __app.store.undoStack.length)) === n0 + 1);
    await jouer(false);
    const h = await ou(8 * 384 + 9, 14000); await p.mouse.click(...h); a = await A();
    ok('un clic pose un point calé mesure 9', a.pts.length === 2 && a.pts[1][0] === 8 * 384 && Math.abs(a.pts[1][1] / 14000 - 1) < 0.1, a.pts[1]);
    ok('le moteur a reçu la courbe', await E(() => JSON.stringify(appels.set_project.project.playlist.autos) === JSON.stringify(__app.p.playlist.autos)));
    fs.writeFileSync(`${sortie}/apres.irisp`, await E(() => JSON.stringify(__app.p)));
    await E(() => { __app.snap = { ...__app.snap, playing: false }; __app.learn.tick(); });
    await p.mouse.move(...(await ou(4 * 384, 2000))); await photo('3-dessinee');
    await p.click('#pl-play'); await jouer(true); await p.waitForTimeout(100);
    ok('le cours va jusqu\'au bout', await E(() => __app.learn.finished));
    await jouer(false);
    // le point ne passe pas devant son voisin, et le clic droit efface
    await p.mouse.click(...(await ou(4 * 384, 1000))); await glisser(await ou(...(await A()).pts[1]), await ou(12 * 384, 1000)); a = await A();
    ok('un point s\'arrête à son voisin (saut net)', a.pts.length === 3 && a.pts[1][0] === 8 * 384, JSON.stringify(a.pts));
    await p.mouse.click(...(await ou(...a.pts[1])), { button: 'right' }); a = await A();
    ok('clic droit efface un point', a.pts.length === 2);
    await p.waitForTimeout(600); await p.mouse.dblclick(...(await ou(...a.pts[0]))); await p.fill('[data-prompt]', '450'); await p.keyboard.press('Enter'); await p.waitForTimeout(100); a = await A();
    ok('double-clic : valeur exacte', a.pts[0][1] === 450, a.pts[0]);
    await p.waitForTimeout(300); await p.mouse.dblclick(...(await ou(5 * 384, 3000)));
    ok('double-clic dans le vide : un point, pas de fenêtre', (await A()).pts.length === 3 && await E(() => document.querySelector('#modal').hidden), (await A()).pts.length + ' points');
    // éteindre, annuler, supprimer
    const tete = await E(() => { const k = __app.playlist.courbes, l = k.lignes()[0], r = k.c.getBoundingClientRect(); return [r.x, r.y + l.y + 15]; });
    await p.mouse.click(tete[0] + 12, tete[1]); ok('pastille : éteinte', (await A()).on === false);
    await p.keyboard.press('Control+z'); ok('annuler la rallume', (await A()).on === true);
    await p.click('.ca-plus'); await p.click('.ctx div:has-text("Master")'); await p.click('.ctx div:has-text("Volume")'); await p.waitForTimeout(150);
    ok('« ＋ Courbe… » : volume du master', await E(() => __app.p.playlist.autos.length === 2 && __app.p.playlist.autos[1].pts[0][1] === 0.8 && __app.playlist.courbes.sel === __app.p.playlist.autos[1].id));
    await p.keyboard.press('F9'); ok('le fader porte sa marque', await E(() => document.querySelector('[data-ctl="master-fader"]').classList.contains('auto'))); await photo('4-mixeur');
    await p.keyboard.press('F5');
    await p.mouse.click(tete[0] + 112, tete[1]); await p.click('.ctx div:has-text("Supprimer")'); ok('⋯ supprime la courbe', await E(() => __app.p.playlist.autos.length === 1));
    await p.click('#pl-tout');
    const clip = await E(() => { const l = __app.playlist, r = l.c.getBoundingClientRect(), c = __app.p.playlist.clips[1]; return [r.x + l.tx(c.start) + 15, r.y + l.ty(c.track) + 20]; });
    await p.mouse.dblclick(...clip); ok('double-clic sur un clip ouvre son motif', await E(() => __app.view === 'rack' && __app.curPat().name === 'Drop')); await p.keyboard.press('F5');
    // un instrument retiré ne casse rien
    await p.keyboard.press('Control+z'); await E(() => { __app.store.change((q) => (q.channels = q.channels.filter((c) => c.name !== 'Mon lead'))); });
    // l'outil d'Orbiz
    const r = await E(() => { const o = window.irisAgent; return [o.automation({ action: 'set', where: 'master', param: 'pan', points: [{ bar: 1, value: -1 }, { bar: 5, value: 9 }] }), o.automation({ action: 'list' }), o.automation({ action: 'set', where: 'rien', param: 'x' })]; });
    ok('Orbiz pose une courbe, bornée à la plage', r[0].ok && r[1].at(-1).points[1].value === 1 && r[1].at(-1).points[1].bar === 5 && r[1][0].ou === 'réglage retiré' && !!r[2].error);
    // fenêtre étroite
    await p.setViewportSize({ width: 1100, height: 700 }); await p.waitForTimeout(200); await photo('5-petit');
  } catch (e) { ok('essai interrompu', false, e.message); await photo('panne').catch(() => {}); }
  ok('aucune erreur dans la page', !err.length, err.slice(0, 3).join(' | '));
  await b.close(); srv.close(); process.exit(ko ? 1 : 0);
});
