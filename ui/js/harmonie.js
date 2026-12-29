// Tonalité et accords d'un enregistrement : fenêtre de résultat, et création d'un motif avec les accords.
// L'analyse est faite en Rust (src/harmonie.rs) ; ici on l'affiche, doutes compris.
import { addChannel, addPattern, PPQ, STEP, BAR } from './project.js';
import { esc } from './widgets.js';

const invoke = (...a) => window.__TAURI__.core.invoke(...a);
const nomFichier = (f) => f.split(/[\\/]/).pop();
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const pc = (x) => `${Math.round(x * 100)} %`;

/** notes d'un accord : basse, puis les trois notes serrées autour de C5 */
export function notesAccord(racine, mineur) {
  return [36 + racine, ...[0, mineur ? 3 : 4, 7].map((i) => 55 + ((racine + i - 7 + 12) % 12))];
}

/** crée un motif avec les accords des mesures [de, de + mesures[ ; renvoie son id et le nombre d'accords */
export function motifAccords(app, h, nom, de, mesures, tempo) {
  let pat, ch, n = 0;
  app.store.change((p) => {
    ch = p.channels.find((c) => c.accords) || addChannel(p, 'pad', { name: 'Accords' });
    ch.accords = true;
    pat = addPattern(p, `Accords · ${nom}`.slice(0, 40), mesures * (BAR / STEP));
    const liste = (pat.notes[ch.id] = []);
    for (const a of h.accords) {
      if (a.racine == null) continue;
      const t0 = Math.max(0, a.temps - de * 4), t1 = Math.min(mesures * 4, a.temps + a.duree - de * 4);
      if (t1 <= t0) continue;
      n++;
      for (const key of notesAccord(a.racine, a.mineur)) liste.push({ t: t0 * PPQ, len: (t1 - t0) * PPQ, key, vel: 0.7 });
    }
    if (tempo) p.bpm = Math.max(40, Math.min(300, h.bpm));
  });
  app.setPattern(pat.id);
  app.select(ch.id);
  if (h.tonalite && !h.tonalite.douteux) app.piano.setScale(h.tonalite.tonique, h.tonalite.mineur ? 'minor' : 'major');
  app.show('piano');
  return { id: pat.id, accords: n };
}

/** analyse un fichier et montre le résultat */
export async function ouvrirHarmonie(app, fichier, bpm = null) {
  const nom = nomFichier(fichier);
  const tour = (app._harmonie = (app._harmonie || 0) + 1);
  app.modalHtml(`<h2>Tonalité et accords</h2><p>Écoute de « ${esc(nom)} »…</p><div class="progress cherche"><div></div></div>`);
  let h;
  try { h = await invoke('harmonie', { path: fichier, bpm }); }
  catch (e) { if (tour === app._harmonie) await app.modal(`<h2>Tonalité et accords</h2><p>Analyse impossible : ${esc(String(e))}</p>`); return null; }
  if (tour !== app._harmonie) return null;
  montrer(app, fichier, h);
  return h;
}

function montrer(app, fichier, h) {
  const nom = nomFichier(fichier), t = h.tonalite;
  const lus = h.accords.filter((a) => a.racine != null);
  const doute = lus.filter((a) => a.douteux).length;
  const derniere = Math.max(1, ...h.accords.map((a) => Math.ceil((a.temps + a.duree) / 4)));
  const ton = t
    ? `<div class="ton${t.douteux ? ' doute' : ''}"><b>${t.nom}${t.douteux ? ' ?' : ''}</b><span>${t.douteux ? `douteux (${pc(t.confiance)}) : peut-être ${t.sinon}` : `confiance ${pc(t.confiance)}`}</span></div>`
    : '<div class="ton doute"><b>Pas de tonalité</b><span>pas assez d\'accords reconnus</span></div>';

  // une ligne = 4 mesures ; chaque accord occupe ses temps, coupé aux bords de ligne
  const rangs = [];
  const deb = Math.min(0, ...h.accords.map((a) => Math.floor(a.temps / 16)));
  for (let r = deb; r * 4 < derniere; r++) rangs.push({ r, cases: [] });
  h.accords.forEach((a, i) => {
    for (let x = a.temps; x < a.temps + a.duree;) {
      const r = Math.floor(x / 16), fin = Math.min(a.temps + a.duree, (r + 1) * 16);
      rangs[r - deb].cases.push({ i, x: x - r * 16, n: fin - x, suite: x > a.temps });
      x = fin;
    }
  });
  const cellule = (c) => {
    const a = h.accords[c.i];
    const cl = a.racine == null ? 'rien' : a.douteux ? 'doute' : '';
    const titre = a.racine == null ? 'Pas d\'accord reconnu' : `${a.nom} · ${mmss(a.debut)} · ${a.duree} temps · confiance ${pc(a.confiance)}`;
    return `<div class="ac ${cl}${c.suite ? ' suite' : ''}" style="grid-column:${c.x + 1}/span ${c.n}" title="${titre}">${c.suite ? '' : esc(a.nom) + (a.racine != null && a.douteux ? '?' : '')}</div>`;
  };
  // par défaut : le groupe de 4 mesures du premier accord sûr
  const de0 = lus.length ? Math.max(0, Math.floor((lus.find((a) => !a.douteux) || lus[0]).temps / 16)) * 4 + 1 : 1;
  const html = `<div class="harmonie"><h2>Tonalité et accords</h2><div class="fich">${esc(nom)} · ${mmss(h.duree)}</div>
    <div class="haut">${ton}
      <div class="tp"><label>Tempo</label><input id="h-bpm" type="number" min="40" max="300" step="0.01" value="${h.bpm}"><span>BPM${h.bpm_sur ? '' : ' ?'}</span><button id="h-refaire" title="Relit les accords avec ce tempo (utile s'il est au double ou à la moitié)">Relire</button></div></div>
    <div class="suite-ac">${rangs.map((g) => `<div class="no">${g.r >= 0 ? g.r * 4 + 1 : ''}</div><div class="rg">${g.cases.map(cellule).join('')}</div>`).join('')}</div>
    <div class="note">${doute ? `<span class="ech"></span> douteux : ${doute} accord${doute > 1 ? 's' : ''} sur ${lus.length}. ` : ''}${h.mesure_sure ? '' : 'Le début des mesures est incertain. '}${Math.abs(h.accordage) >= 15 ? `Enregistrement accordé ${Math.abs(h.accordage)} centièmes trop ${h.accordage > 0 ? 'haut' : 'bas'}. ` : ''}Majeur ou mineur seulement : un Am7 est noté Am.</div>
    ${lus.length ? `<div class="vers">Motif : à partir de la mesure <input id="h-de" type="number" min="1" max="${derniere}" value="${de0}">, sur <select id="h-n"><option value="4">4 mesures</option><option value="8" selected>8 mesures</option><option value="16">16 mesures</option></select>
      <label><input id="h-tempo" type="checkbox"> et le tempo du projet à ${h.bpm}</label></div>` : ''}</div>`;
  const val = {};
  const fini = app.modal(html, lus.length ? [['fermer', 'Fermer'], ['motif', 'Créer le motif']] : [['fermer', 'Fermer']]);
  const $ = (s) => document.querySelector('#modal-body ' + s);
  $('#h-refaire').onclick = () => { const v = Number($('#h-bpm').value); if (v >= 40 && v <= 300) ouvrirHarmonie(app, fichier, v); };
  $('#h-bpm').onkeydown = (e) => { if (e.key === 'Enter') $('#h-refaire').click(); };
  for (const [k, s] of [['de', '#h-de'], ['n', '#h-n']]) if ($(s)) { const lire = () => (val[k] = Number($(s).value)); lire(); $(s).oninput = lire; }
  if ($('#h-tempo')) $('#h-tempo').onchange = () => (val.tempo = $('#h-tempo').checked);
  fini.then((v) => {
    if (v !== 'motif') return;
    const de = Math.max(1, Math.min(derniere, Math.round(val.de) || 1)) - 1;
    const r = motifAccords(app, h, nom.replace(/\.[^.]+$/, ''), de, val.n, val.tempo);
    if (!r.accords) app.toast('Aucun accord reconnu dans ces mesures : le motif est vide.');
    app.mark('harmonie.motif');
  });
}
