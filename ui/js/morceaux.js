// Morceaux entiers (intro, montée, drop, break, second drop, fin), écrits avec les mêmes briques qu'un projet normal.
// Ils sont composés par du code : aucun échantillon, tous les sons sortent du moteur.
import { emptyProject, addChannel, addPattern, addFx, addAuto, BAR, STEP } from './project.js';
import { parseNote, FX, SCALES } from './instruments.js';

/** carnet d'écriture : mesures comptées à partir de 1, pas de 0 à 15 dans la mesure */
function carnet(nom, bpm) {
  const p = emptyProject(nom);
  p.bpm = bpm; p.patterns = [];
  let piste = 0;
  const c = {
    p,
    /** instrument sur la piste `ins` du mixeur */
    son(preset, name, ins, params = {}, extra = {}) {
      const ch = addChannel(p, preset, { name, ins });
      Object.assign(ch.params, params); Object.assign(ch, extra);
      return ch;
    },
    piste(ins, name, vol, ...fx) {
      Object.assign(p.mixer[ins], { name, vol });
      return fx.map(([type, params]) => addFx(p, ins, type, params));
    },
    /** motif : { son: [[pas, longueur, note, force]…] } sous forme de paires */
    motif(name, mesures, ...paires) {
      const m = addPattern(p, name, mesures * 16);
      for (const [ch, notes] of paires) {
        m.notes[ch.id] = (m.notes[ch.id] || []).concat(notes.map(([s, l, k, v = 0.85]) => ({ t: Math.round(s * STEP), len: Math.max(1, Math.round(l * STEP)), key: parseNote(k), vel: v })));
      }
      return m;
    },
    /** place un motif sur une ligne de la playlist, de la mesure `de` à la mesure `a` comprise */
    pose(ligne, m, ...plages) {
      for (const [de, a] of plages) p.playlist.clips.push({ pat: m.id, track: ligne, start: (de - 1) * BAR, len: (a - de + 1) * BAR });
    },
    ligne(name) { p.playlist.tracks[piste].name = name; return piste++; },
    /** courbe d'un réglage d'effet ; pts = [[mesure, valeur]…] */
    courbe(name, fx, id, pts) {
      const spec = FX[fx.type].params.find((x) => x.id === id);
      return addAuto(p, name, { type: 'fx', id: fx.id, p: spec.idx }, pts.map(([m, v]) => [(m - 1) * BAR, v]), spec.log ? 'log' : 'lin');
    },
    courbeSon(name, ch, k, pts, forme = 'lin') { return addAuto(p, name, { type: 'canal', id: ch.id, k }, pts.map(([m, v]) => [(m - 1) * BAR, v]), forme); },
    courbeMix(name, i, pts) { return addAuto(p, name, { type: 'mix', i, k: 'vol' }, pts.map(([m, v]) => [(m - 1) * BAR, v])); },
    reperes(l) { p.playlist.reperes = l.map(([m, name]) => ({ t: (m - 1) * BAR, name })); },
  };
  return c;
}

/** « x..X » → notes ; X = accent, x = normal, o = doux */
const pas = (str, note = 'C5', len = 1) => [...str.replace(/[\s|]/g, '')].flatMap((c, i) => (c === '.' ? [] : [[i, len, note, c === 'X' ? 1 : c === 'o' ? 0.55 : 0.82]]));
/** répète des notes `n` fois tous les `tous` pas */
const fois = (n, tous, notes) => Array.from({ length: n }, (_, i) => notes.map(([s, ...r]) => [s + i * tous, ...r])).flat();
const decale = (notes, pasEnPlus, demiTons = 0) => notes.map(([s, l, k, v]) => [s + pasEnPlus, l, parseNote(k) + demiTons, v]);
/** note de la gamme sous une note (tierce, quinte… comptées en degrés) */
function sous(note, degres, racine, gamme) {
  let k = parseNote(note);
  for (let d = degres; d > 0;) { k--; if (gamme.includes((k - racine + 120) % 12)) d--; }
  return k;
}
/** accords tenus : une liste de notes par tranche de `len` pas */
const accords = (liste, len, v = 0.7) => liste.flatMap((a, i) => a.map((k) => [i * len, len - 0.2, k, v]));
/** kicks : suite de [pas, demi-tons]… ; chaque kick dure jusqu'au suivant */
const kicks = (liste, fin, part = 0.96) => liste.map(([s, dt = 0, v = 1], i) => [s, ((liste[i + 1]?.[0] ?? fin) - s) * part, 60 + dt, v]);
/** roulement : un coup tous les `ecart` pas de `de` à `a`, de plus en plus fort et aigu */
const roulement = (de, a, ecart, [v0, v1], [k0, k1]) => Array.from({ length: Math.round((a - de) / ecart) }, (_, i, n = Math.round((a - de) / ecart)) => [de + i * ecart, ecart * 0.9, Math.round(k0 + ((k1 - k0) * i) / n), v0 + ((v1 - v0) * i) / n]);

// ------------------------------------------------------------ n° 1
/** 210 BPM, sol mineur : une mélodie triste et large, puis le contraire du calme. */
export function modeCalme() {
  const c = carnet('Mode calme', 210);
  const G = 7, mineur = SCALES.minor.iv;

  // --- sons
  const kick = c.son('kick-uptempo-gras', 'Kick', 1, { end: 49, gate: 1 });
  const sale = c.son('kick-uptempo-sale', 'Kick sale', 1, { end: 49, sub: 0.7, drive2: 13, gate: 1, vol: -1.5 });
  const piep = c.son('kick-piep', 'Kick piep', 2, { end: 196, vol: -2 });
  const clap = c.son('clap-hardcore', 'Clap', 3, { vol: 2 }), snare = c.son('snare', 'Caisse claire', 3, { decay: 160, tone: 1.1, vol: -8 });
  const hat = c.son('hat', 'Charley', 4, { vol: -3 }), ohat = c.son('ohat', 'Charley ouvert', 4, { decay: 150, vol: -2 }), ride = c.son('ride', 'Ride', 4, { decay: 260, vol: -5 });
  const cri = c.son('screech-cri', 'Screech', 5);
  const lead = c.son('supersaw', 'Lead', 6, { det: 0.5, drive: 0.15, cut: 13000, fkey: 0.3, vol: 2 }), leadBas = c.son('raw-lead', 'Lead (corps)', 6, { oct: 0, vol: -3, cut: 4500 });
  const nappe = c.son('pad', 'Nappe', 7, { vol: -7 });
  const corde = c.son('pluck', 'Corde pincée', 8, { cut: 900, fenv: 4, fd: 260, d: 420, r: 350 });
  const souffle = c.son('montee', 'Souffle', 9), sirene = c.son('supersaw', 'Sirène', 9, { uni: 3, vol: -20, lfo_rate: 6, lfo_pitch: 0.4 });
  const crash = c.son('crash', 'Crash', 10, { vol: -4 }), boum = c.son('kick-808', 'Boum', 10, { end: 49, start: 240, decay: 1800, vol: -7 }), zap = c.son('zap', 'Zap', 10);
  const sub = c.son('sub', 'Basse du break', 11, { w1: 3, cut: 500, oct: 0, r: 200 });
  const choeur = c.son('supersaw', 'Chœur', 12, { det: 0.25, spread: 1, a: 250, r: 700, lfo_rate: 5, lfo_pitch: 0.12, cut: 7000, vol: -7 });

  // --- mixage
  const [mur] = c.piste(1, 'Kick', 0.78, ['filter', { type: 0, cut: 20000, res: 0.1 }], ['eq', { low: 1.5, mid: -2, freq: 900, high: 2 }], ['limiter', { ceil: -1, gain: 2, rel: 30 }]);
  c.piste(2, 'Kick piep', 0.74, ['dist', { drive: 6, type: 0, tone: 9000, out: -3, hq: 1 }], ['reverb', { size: 0.3, mix: 0.08 }]);
  c.piste(3, 'Clap', 0.78, ['dist', { drive: 9, type: 0, tone: 11000, out: -1, hq: 1 }], ['eq', { low: -14, mid: 3, freq: 1800, high: 4 }], ['reverb', { size: 0.35, mix: 0.14 }]);
  c.piste(4, 'Charleys', 0.76, ['eq', { low: -18, mid: 0, high: 2 }], ['pump', { src: 1, depth: 0.5, time: 120 }]);
  const [voix] = c.piste(5, 'Screech', 0.76, ['vowel', { vowel: 0, q: 0.45, mix: 0.75, time: 4, move: 2 }], ['dist', { drive: 18, type: 0, tone: 9500, out: -2, hq: 1 }], ['eq', { low: -18, mid: 2, freq: 2200, high: 4 }],
    ['pump', { src: 1, depth: 0.75, time: 170, curve: 1.2 }], ['delay', { time: 3, fb: 0.28, mix: 0.16, pp: 1 }], ['reverb', { size: 0.55, mix: 0.14 }]);
  const [fLead, , pLead] = c.piste(6, 'Lead', 0.9, ['filter', { type: 0, cut: 18000, res: 0.15 }], ['eq', { low: -12, mid: -2, freq: 450, high: 3 }],
    ['pump', { src: 1, depth: 0.7, time: 200, curve: 1.3 }], ['delay', { time: 3, fb: 0.3, mix: 0.16 }], ['reverb', { size: 0.75, mix: 0.24 }]);
  const [fNappe] = c.piste(7, 'Nappe', 0.78, ['filter', { type: 0, cut: 1200, res: 0.1 }], ['eq', { low: -10, mid: -2, freq: 350 }], ['pump', { src: 1, depth: 0.8, time: 230 }], ['reverb', { size: 0.85, mix: 0.35 }]);
  const [fCorde] = c.piste(8, 'Corde', 0.82, ['filter', { type: 0, cut: 6000, res: 0.2 }], ['eq', { low: -10 }], ['delay', { time: 3, fb: 0.42, mix: 0.3, pp: 1 }], ['reverb', { size: 0.8, mix: 0.3 }]);
  c.piste(9, 'Montée', 0.72, ['eq', { low: -16 }], ['reverb', { size: 0.6, mix: 0.2 }]);
  c.piste(10, 'Impacts', 0.8, ['reverb', { size: 0.8, mix: 0.22 }]);
  c.piste(11, 'Basse', 0.78, ['dist', { drive: 6, type: 0, tone: 1500, out: -4, hq: 1 }], ['pump', { src: 1, depth: 1, time: 260 }]);
  c.piste(12, 'Chœur', 0.8, ['vowel', { vowel: 0.2, q: 0.35, mix: 0.7, time: 64, move: 0.9 }], ['eq', { low: -14, mid: 0, high: 2 }], ['pump', { src: 1, depth: 0.7, time: 220 }], ['reverb', { size: 0.9, mix: 0.4 }]);
  const [fMaster] = c.piste(0, 'Master', 0.8, ['filter', { type: 1, cut: 25, res: 0, mix: 0 }], ['eq', { low: 0, mid: 0, high: 1.5 }], ['dist', { drive: 2, type: 0, tone: 20000, out: -0.5, hq: 1 }], ['limiter', { ceil: -1.2, gain: 1, rel: 60 }]);

  // --- mélodie (8 mesures) : Solm · Mib · Sib · Fa, puis Solm · Mib · Dom · Ré
  const melA = [[0, 6, 'D6'], [6, 4, 'A#5'], [10, 6, 'G5'], [16, 6, 'A5'], [22, 4, 'A#5'], [26, 6, 'D6'], [32, 6, 'D#6'], [38, 4, 'D6'], [42, 6, 'A#5'], [48, 10, 'G5'], [58, 6, 'A#5']];
  const melB = [[0, 6, 'F6'], [6, 4, 'D6'], [10, 6, 'A#5'], [16, 6, 'C6'], [22, 4, 'D6'], [26, 6, 'F6'], [32, 6, 'C6'], [38, 4, 'A5'], [42, 6, 'F5'], [48, 10, 'A5'], [58, 3, 'C6'], [61, 3, 'D6']];
  const melC = [[0, 6, 'D#6'], [6, 4, 'D6'], [10, 6, 'C6'], [16, 6, 'G5'], [22, 4, 'C6'], [26, 6, 'D#6'], [32, 10, 'D6'], [42, 6, 'C6'], [48, 6, 'A5'], [54, 4, 'F#5'], [58, 6, 'D6']];
  const melodie = [...melA, ...decale(melB, 64)], reponse = [...melA, ...decale(melC, 64)];
  // une voix une tierce ou une sixte dessous (fa# passe à la main : l'accord de ré est majeur)
  const deuxieme = (m) => m.map(([s, l, k, v]) => [s, l, k === 'F#5' ? parseNote('D5') : sous(k, 2, G, mineur), v]);
  const harm = {
    A: [['G4', 'A#4', 'D5', 'G5'], ['G4', 'A#4', 'D5', 'A5'], ['G4', 'A#4', 'D#5', 'G5'], ['G4', 'A#4', 'D#5', 'A#5']],
    B: [['F4', 'A#4', 'D5', 'F5'], ['F4', 'A#4', 'D5', 'A#5'], ['F4', 'A4', 'C5', 'F5'], ['F4', 'A4', 'C5', 'A5']],
    C: [['G4', 'C5', 'D#5', 'G5'], ['G4', 'C5', 'D#5', 'C6'], ['F#4', 'A4', 'D5', 'A5'], ['F#4', 'A4', 'D5', 'C6']],
  };
  const suite = [...harm.A, ...harm.B, ...harm.A, ...harm.C];
  const basse = ['G3', 'D#3', 'A#3', 'F3', 'G3', 'D#3', 'C4', 'D4'];
  const arpege = (a, v) => [0, 1, 2, 3, 2, 1, 3, 2].flatMap((n, i) => [[i * 2, 1.6, parseNote(a[n]) + 12, v * (i % 4 === 0 ? 1 : 0.75)]]);

  const mel1 = c.motif('Mélodie · question', 8, [lead, melodie]), mel2 = c.motif('Mélodie · réponse', 8, [lead, reponse]);
  const duo1 = c.motif('Deuxième voix · question', 8, [lead, deuxieme(melodie).map((n) => [n[0], n[1], n[2], 0.6])], [leadBas, melodie]);
  const duo2 = c.motif('Deuxième voix · réponse', 8, [lead, deuxieme(reponse).map((n) => [n[0], n[1], n[2], 0.6])], [leadBas, reponse]);
  const pince1 = c.motif('Corde · question', 8, [corde, melodie]), pince2 = c.motif('Corde · réponse', 8, [corde, reponse]);
  const arp = c.motif('Arpège', 16, [corde, suite.flatMap((a, i) => decale(arpege(a, 0.5), i * 16))]);
  const tapis = c.motif('Accords', 16, [nappe, accords(suite, 16)]), chant = c.motif('Chœur', 16, [choeur, accords(suite.map((a) => a.slice(1)), 16, 0.6)]);
  const fond = c.motif('Basse du break', 16, [sub, basse.map((k, i) => [i * 32, 31, k, 0.85])]);

  // --- kicks (demi-tons par rapport au sol)
  const T = 4 / 3; // triolet de croches
  const droit = c.motif('Kick droit', 4, [kick, kicks(Array.from({ length: 16 }, (_, i) => [i * 4]), 64)]);
  const droit2 = c.motif('Kick droit + relance', 4, [kick, kicks([...Array.from({ length: 15 }, (_, i) => [i * 4]), [60], [62]], 64)]);
  const temps = (dts) => dts.map((d, i) => [i * 4, d]);
  const drop1 = c.motif('Kick mélodie 1', 8, [kick, kicks([
    ...temps([0, 0, 0, 0, 0, 0, 0]), [28, 0], [30, 3], ...temps([-4, -4, -4, -4, -4, -4, -4]).map(([s, d]) => [s + 32, d]), [60, -4], [62, -2],
    ...temps([3, 3, 3, 3, 3, 3, 3]).map(([s, d]) => [s + 64, d]), [92, 3], [94, 5], ...temps([-2, -2, -2, -2, -2, -2]).map(([s, d]) => [s + 96, d]), [120, -2], [120 + T, 0], [120 + 2 * T, 2], [124, 3], [124 + T, 5], [124 + 2 * T, 7],
  ], 128)]);
  const drop2 = c.motif('Kick mélodie 2', 8, [kick, kicks([
    ...temps([0, 0, 0, 0, 0, 0, 0, 0]), ...temps([-4, -4, -4, -4, -4, -4, -4]).map(([s, d]) => [s + 32, d]), [60, -4], [62, -4],
    ...temps([5, 5, 5, 5, 5, 5, 5, 5]).map(([s, d]) => [s + 64, d]), ...temps([7, 7, 7, 7]).map(([s, d]) => [s + 96, d]), [112, 7], [114, 7], [116, 7], [118, 7], ...Array.from({ length: 6 }, (_, i) => [120 + i * T, 7 - i]),
  ], 128)]);
  // second drop : galop (noire, puis croche pointée + double) et rafales de triolets
  const galop = (d) => [[0, d], [4, d], [7, d], [8, d], [12, d], [14, d]];
  const rafale = (d) => [[0, d], [4, d], ...Array.from({ length: 6 }, (_, i) => [8 + i * T, d + (i % 2 ? 12 : 0)])];
  const enMesures = (l) => l.flatMap((m, i) => m.map(([s, d]) => [s + i * 16, d]));
  const furie1 = c.motif('Kick furie 1', 8, [sale, kicks(enMesures([galop(0), galop(0), galop(-4), rafale(-4), galop(3), galop(3), galop(-2), rafale(-2)]), 128)]);
  const furie2 = c.motif('Kick furie 2', 8, [sale, kicks(enMesures([galop(0), galop(0), galop(-4), rafale(-4), galop(5), galop(5), rafale(7), Array.from({ length: 12 }, (_, i) => [i * T, 7 - (i % 3) * 2])]), 128)]);
  // casse : le kick grave pose la question, le kick piep répond
  const casse = c.motif('Casse · grave', 4, [kick, kicks([[0, 0], [4, 0], [8, 0]], 12).concat(kicks([[16, 0], [20, 0], [22, 0], [24, 0]], 28), kicks([[32, -4], [36, -4], [40, -4]], 44), kicks([[48, -2], [52, -2], [56, -2], [58, 0], [60, 2], [62, 3]], 64))]);
  const cassePiep = c.motif('Casse · piep', 4, [piep, [[12, 1.7, 'G5'], [14, 1.7, 'A#5'], [28, 1.2, 'D6'], [29.33, 1.2, 'C6'], [30.67, 1.2, 'A#5'], [44, 1.7, 'D#6'], [46, 1.7, 'D6']].map(([s, l, k]) => [s, l, parseNote(k) - 7, 1])]);
  const arret = c.motif('Kick qui bégaie', 2, [kick, kicks([[0, 0], [4, 0], [8, 0], [10, 0], [12, 0], [14, 0], ...Array.from({ length: 8 }, (_, i) => [16 + i, i]), [24, 12]], 25, 0.8)]);

  // --- percussions
  const claps = c.motif('Claps', 1, [clap, pas('....X.......X...')]);
  const contre = c.motif('Charleys', 1, [hat, pas('x.ooo.oox.ooo.oo')], [ohat, pas('..x...x...x...x.')]);
  const rides = c.motif('Ride', 1, [ride, pas('x...x...x...x...')], [ohat, pas('..x...x...x...x.')]);
  const monteeCC = c.motif('Roulement de caisse claire', 16, [snare, [
    ...roulement(0, 128, 4, [0.35, 0.6], [57, 60]), ...roulement(128, 192, 2, [0.5, 0.75], [60, 63]), ...roulement(192, 224, 1, [0.6, 0.9], [63, 67]), ...roulement(224, 240, 0.5, [0.7, 1], [67, 74])]]);
  const choc = c.motif('Crash', 1, [crash, [[0, 4, 'C5', 1]]]), impact = c.motif('Impact', 2, [crash, [[0, 4, 'G4', 1]]], [boum, [[0, 30, 'C5', 1]]]), zaps = c.motif('Zap', 1, [zap, [[0, 3, 'G6', 0.9], [8, 3, 'D6', 0.6]]]);

  // --- screech : il se glisse entre les kicks
  const riff = [[2, 2, 'G5'], [6, 1, 'G5'], [7, 1, 'A#5'], [10, 2, 'G5'], [14, 2, 'F#5'], [18, 2, 'G5'], [22, 2, 'A#5'], [26, 1, 'C6'], [27, 1, 'C#6'], [28, 4, 'D6', 1]];
  const riffFin = [[2, 2, 'A#5'], [6, 1, 'A#5'], [7, 1, 'C6'], [10, 2, 'A#5'], [14, 2, 'A5'], [16, 6, 'C6', 1], [22, 2, 'A5'], [24, 2, 'F5'], [26, 2, 'A5'], [28, 4, 'G5', 1]];
  const cris1 = c.motif('Screech · riff', 8, [cri, [...riff, ...decale(riff, 32, -4).map(([s, l, k, v]) => [s, l, [6, 8].includes(k % 12) ? k - 1 : k, v]), ...decale(riffFin, 64), ...decale(riff, 96)]]);
  const cris2 = c.motif('Screech · réponse', 8, [cri, [...riff, ...decale(riffFin, 32), [66, 2, 'C6'], [70, 2, 'C6'], [74, 2, 'D#6'], [78, 2, 'D6'], [80, 12, 'G6', 1], [92, 4, 'F6'], [96, 14, 'F#6', 1], [112, 6, 'D6'], [118, 4, 'A5'], [122, 6, 'F#5', 1]]]);
  const appel = c.motif('Screech · appel', 4, [cri, [[48, 6, 'D6', 0.8], [54, 4, 'A#5', 0.8], [58, 6, 'G5', 0.9]]]);

  // --- montées
  const vent = c.motif('Souffle 16', 16, [souffle, [[0, 236, 'C5', 0.9]]], [sirene, [[128, 108, 'G5', 0.8]]]), vent8 = c.motif('Souffle 8', 8, [souffle, [[0, 124, 'C5', 0.7]]]);

  // --- arrangement
  const lk = c.ligne('Kick'), lp = c.ligne('Kick piep'), lc = c.ligne('Claps'), lh = c.ligne('Charleys'), ls = c.ligne('Screech'), lm = c.ligne('Mélodie'), l2 = c.ligne('Deuxième voix'), la = c.ligne('Accords'), lx = c.ligne('Chœur'), lq = c.ligne('Corde'), lb = c.ligne('Basse'), lr = c.ligne('Montées'), li = c.ligne('Impacts');
  c.reperes([[1, 'Intro'], [17, 'Entrée'], [33, 'Break'], [49, 'Montée'], [65, 'Drop 1'], [81, 'Drop 1 + mélodie'], [97, 'Casse'], [113, 'Break 2'], [129, 'Montée 2'], [137, 'Drop 2'], [153, 'Drop 2 + mélodie'], [169, 'Fin']]);

  c.pose(lk, droit, [1, 4], [9, 12]); c.pose(lk, droit2, [5, 8], [13, 16]);
  c.pose(lk, drop1, [17, 24]); c.pose(lk, drop2, [25, 32]);
  c.pose(lk, arret, [63, 64], [135, 136]);
  c.pose(lk, drop1, [65, 72], [81, 88]); c.pose(lk, drop2, [73, 80], [89, 96]);
  c.pose(lk, casse, [97, 112]); c.pose(lp, cassePiep, [97, 112]);
  c.pose(lk, furie1, [137, 144], [153, 160]); c.pose(lk, furie2, [145, 152], [161, 168]);
  c.pose(lk, droit, [169, 172], [177, 180]); c.pose(lk, droit2, [173, 176]); c.pose(lk, droit, [181, 184]);
  c.pose(lc, claps, [9, 31], [65, 111], [137, 176]);
  c.pose(lh, contre, [5, 32], [65, 80], [97, 112], [137, 152], [169, 184]); c.pose(lh, rides, [81, 96], [153, 168]);
  c.pose(ls, appel, [13, 16], [21, 24], [29, 32]);
  c.pose(ls, cris1, [65, 72], [137, 144]); c.pose(ls, cris2, [73, 80], [145, 152]);
  c.pose(ls, appel, [101, 104], [109, 112], [157, 160], [165, 168]);
  c.pose(lm, mel1, [49, 56], [81, 88], [121, 128], [153, 160]); c.pose(lm, mel2, [57, 62], [89, 96], [129, 134], [161, 168]);
  c.pose(l2, duo1, [81, 88], [121, 128], [153, 160]); c.pose(l2, duo2, [57, 62], [89, 96], [129, 134], [161, 168]);
  c.pose(la, tapis, [33, 62], [81, 96], [113, 134], [153, 168]);
  c.pose(lx, chant, [41, 62], [113, 134], [153, 168]);
  c.pose(lq, arp, [33, 48]); c.pose(lq, pince1, [33, 40], [113, 120]); c.pose(lq, pince2, [41, 48]);
  c.pose(lb, fond, [33, 62], [113, 134]);
  c.pose(lr, vent, [49, 64]); c.pose(lr, monteeCC, [49, 63]); c.pose(lr, vent8, [25, 32], [129, 136]);
  p2(c, lr, monteeCC, 129, 9, 15);
  c.pose(li, choc, [9, 9], [17, 17], [25, 25], [73, 73], [89, 89], [105, 105], [145, 145], [161, 161], [169, 169]);
  c.pose(li, impact, [33, 34], [65, 66], [81, 82], [97, 98], [113, 114], [137, 138], [153, 154]);
  c.pose(li, zaps, [16, 16], [48, 48], [80, 80], [112, 112], [152, 152]);

  // --- ce qui bouge
  // l'intro et la fin s'entendent « à travers le mur » : le filtre du kick s'ouvre puis se referme
  c.courbe('Kick derrière le mur', mur, 'cut', [[1, 170], [8, 260], [9, 420], [15, 2200], [16.9, 5000], [17, 20000], [169, 20000], [173, 5000], [177, 900], [184, 160]]);
  c.courbeMix('Kick : volume', 1, [[1, 0.42], [9, 0.5], [16.9, 0.62], [17, 0.68], [33, 0.7], [63, 0.78], [169, 0.78], [170, 0.68], [177, 0.6], [184.9, 0.42]]);
  c.courbe('Nappe qui s\'ouvre', fNappe, 'cut', [[33, 350], [49, 2200], [62, 9000], [65, 5000], [113, 800], [134, 9000], [153, 6000]]);
  c.courbe('Corde qui s\'ouvre', fCorde, 'cut', [[33, 700], [41, 2500], [48, 9000], [113, 1500], [121, 9000]]);
  c.courbe('Lead qui s\'ouvre', fLead, 'cut', [[49, 700], [57, 3000], [62, 18000], [121, 1800], [133, 18000]]);
  c.courbe('Lead : pompe', pLead, 'depth', [[1, 0.6], [81, 0.55], [113, 0.6], [153, 0.55]]);
  c.courbeMix('Lead plus fort dans les drops', 6, [[49, 0.56], [81, 0.56], [81, 0.95], [113, 0.95], [113, 0.5], [134, 0.6], [153, 0.6], [153, 0.98]]);
  c.courbeMix('Chœur en retrait dans le drop', 12, [[41, 0.66], [153, 0.66], [153, 0.8]]);
  c.courbe('La bouche du screech', voix, 'move', [[1, 1], [65, 2], [73, 3], [81, 1.5], [137, 2.5], [145, 3.8], [153, 2]]);
  c.courbe('Grave retiré avant le drop', fMaster, 'cut', [[57, 25], [64.9, 420], [65, 25], [129, 25], [136.9, 420], [137, 25]]);
  c.courbe('Grave retiré : dosage', fMaster, 'mix', [[56.9, 0], [57, 1], [64.99, 1], [65, 0], [128.9, 0], [129, 1], [136.99, 1], [137, 0]]);
  c.courbeSon('Souffle qui monte', souffle, 'cut', [[25, 400], [32.9, 5000], [49, 300], [63.9, 9000], [129, 400], [136.9, 9000]], 'log');
  return c.p;
}
/** pose seulement les mesures `de`..`a` d'un motif, à la mesure `ou` */
function p2(c, ligne, m, ou, de, a) {
  c.p.playlist.clips.push({ pat: m.id, track: ligne, start: (ou - 1) * BAR, len: (a - de + 1) * BAR, off: (de - 1) * BAR });
}

export const MORCEAUX = [
  { id: 'mode-calme', name: 'Mode calme · morceau entier', bpm: 210, desc: 'Uptempo de 3 min 30 en Sol mineur : intro, break mélodique, montée, deux drops, fin. À démonter pour voir comment un morceau complet est construit.', build: modeCalme },
];
