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


// ------------------------------------------------------------ outils communs aux n° 2 et 3
const temps = (n, d = 0) => Array.from({ length: n }, (_, i) => [i * 4, d]);
const enMesures = (l) => l.flatMap((m, i) => m.map(([s, ...r]) => [s + i * 16, ...r]));
/** triolets de croches à partir du pas `s` */
const triolets = (s, ...dts) => dts.map((d, i) => [s + (i * 4) / 3, d]);
/** voix parallèle, `n` degrés de la gamme en dessous ; ce qui n'est pas dans la gamme descend quand même sur elle */
const parallele = (m, n, racine, gamme, v = 0.6) => m.map(([s, l, k]) => [s, l, sous(k, n, racine, gamme), v]);
/** grave retiré sur le master pendant la montée, rendu d'un coup au drop */
function graveRetire(c, filtre, ...drops) {
  c.courbe('Grave retiré avant le drop', filtre, 'cut', drops.flatMap(([de, a]) => [[de, 25], [a - 0.1, 420], [a, 25]]));
  c.courbe('Grave retiré : dosage', filtre, 'mix', drops.flatMap(([de, a]) => [[de - 0.1, 0], [de, 1], [a - 0.01, 1], [a, 0]]));
}

// ------------------------------------------------------------ n° 2
/** 185 BPM, do mineur : la rave d'avant. Kick gabber qui rebondit sur une basse à contretemps, hoover, acid, piano, breakbeat. */
export function cinqHeures() {
  const c = carnet('5 h du matin', 185);
  const DO = 0, mineur = SCALES.minor.iv;

  // --- sons
  const kick = c.son('kick-gabber', 'Kick gabber', 1, { end: 65.4, hold: 60, decay: 420, tail: 0.45, start: 1500, drive: 30, bump: 12, bumpf: 330, drive2: 9, dtype2: 0, sub: 0.45, tone: 7500, gate: 1, vol: -4 });
  const casseK = c.son('kick-dnb', 'Kick du break', 2, { end: 65.4, decay: 170, drive: 12, vol: 1 }), casseS = c.son('snare-dnb', 'Caisse du break', 2, { vol: -1 }), casseH = c.son('hat', 'Charley du break', 2, { decay: 60, vol: -7 });
  const clap = c.son('clap-hardcore', 'Clap', 3, { vol: 2 }), snare = c.son('snare', 'Caisse claire', 3, { decay: 150, tone: 1.1, vol: -8 });
  const hat = c.son('hat', 'Charley', 4, { vol: -4 }), ohat = c.son('ohat', 'Charley ouvert', 4, { decay: 130, vol: 0 }), ride = c.son('ride', 'Ride', 4, { decay: 220, vol: -5 });
  const hoover = c.son('hoover', 'Hoover', 5, { cut: 11000, glide: 70, vol: 1 });
  const acid = c.son('acid', 'Acid', 6, { drive: 0.6, vol: -4 });
  const piano = c.son('keys', 'Piano de rave', 7, { w1: 0, uni: 3, det: 0.08, spread: 0.5, w2: 3, semi2: 12, mix2: 0.45, cut: 3200, fkey: 0.4, fenv: 2.2, fa: 1, fd: 260, a: 1, d: 750, s: 0.12, r: 160, vol: 4 });
  const nappe = c.son('pad', 'Nappe', 8, { vol: -3 });
  const basse = c.son('bass-offbeat', 'Basse à contretemps', 9, { w2: 1, mix2: 0.4, cut: 900, d: 260, s: 0.5, drive: 0.4, oct: 0, vol: -4 });
  const souffle = c.son('montee', 'Souffle', 10), sirene = c.son('hoover', 'Sirène', 10, { lfo_rate: 1.54, lfo_pitch: 5, glide: 300, vol: -16 });
  const crash = c.son('crash', 'Crash', 11, { vol: -4 }), boum = c.son('kick-808', 'Boum', 11, { end: 65.4, start: 240, decay: 1800, vol: -7 }), zap = c.son('zap', 'Zap', 11);
  const lead = c.son('supersaw', 'Lead', 12, { det: 0.4, drive: 0.2, cut: 12000, fkey: 0.3, vol: 0 });

  // --- mixage
  const [mur] = c.piste(1, 'Kick', 0.78, ['filter', { type: 0, cut: 20000, res: 0.1 }], ['eq', { low: 2, mid: -2, freq: 800, high: 2 }], ['limiter', { ceil: -1, gain: 2, rel: 30 }]);
  c.piste(2, 'Breakbeat', 0.86, ['dist', { drive: 10, type: 0, tone: 14000, out: -4, hq: 1 }], ['comp', { thr: -16, ratio: 4, att: 12, rel: 90, makeup: 4 }], ['reverb', { size: 0.3, mix: 0.1 }]);
  c.piste(3, 'Clap', 0.76, ['dist', { drive: 9, type: 0, tone: 11000, out: -1, hq: 1 }], ['eq', { low: -14, mid: 3, freq: 1600, high: 3 }], ['reverb', { size: 0.35, mix: 0.14 }]);
  c.piste(4, 'Charleys', 0.76, ['eq', { low: -18, mid: 0, high: 2 }], ['pump', { src: 1, depth: 0.5, time: 120 }]);
  const [fHoover] = c.piste(5, 'Hoover', 0.84, ['filter', { type: 0, cut: 16000, res: 0.15 }], ['dist', { drive: 12, type: 0, tone: 9500, out: -3, hq: 1 }], ['eq', { low: -14, mid: 2, freq: 1500, high: 3 }],
    ['pump', { src: 1, depth: 0.55, time: 150, curve: 1.2 }], ['delay', { time: 3, fb: 0.25, mix: 0.14, pp: 1 }], ['reverb', { size: 0.6, mix: 0.16 }]);
  c.piste(6, 'Acid', 0.78, ['dist', { drive: 16, type: 0, tone: 9000, out: -3, hq: 1 }], ['eq', { low: -12, mid: 2, freq: 1400, high: 3 }], ['pump', { src: 1, depth: 0.5, time: 130 }], ['delay', { time: 3, fb: 0.35, mix: 0.18, pp: 1 }]);
  const [fPiano] = c.piste(7, 'Piano', 0.86, ['filter', { type: 0, cut: 18000, res: 0.1 }], ['eq', { low: -9, mid: 1.5, freq: 2200, high: 4 }], ['pump', { src: 1, depth: 0.55, time: 170, curve: 1.2 }], ['delay', { time: 3, fb: 0.25, mix: 0.12, pp: 1 }], ['reverb', { size: 0.65, mix: 0.2 }]);
  const [fNappe] = c.piste(8, 'Nappe', 0.74, ['filter', { type: 0, cut: 1500, res: 0.1 }], ['eq', { low: -10, mid: -2, freq: 350 }], ['pump', { src: 1, depth: 0.8, time: 230 }], ['reverb', { size: 0.85, mix: 0.35 }]);
  c.piste(9, 'Basse', 0.78, ['dist', { drive: 10, type: 0, tone: 3500, out: -4, hq: 1 }], ['pump', { src: 1, depth: 1, time: 110, curve: 0.8 }]);
  c.piste(10, 'Montée', 0.72, ['eq', { low: -16 }], ['reverb', { size: 0.6, mix: 0.2 }]);
  c.piste(11, 'Impacts', 0.8, ['reverb', { size: 0.8, mix: 0.22 }]);
  c.piste(12, 'Lead', 0.84, ['eq', { low: -12, mid: -2, freq: 450, high: 3 }], ['pump', { src: 1, depth: 0.55, time: 190, curve: 1.3 }], ['delay', { time: 3, fb: 0.3, mix: 0.16 }], ['reverb', { size: 0.75, mix: 0.22 }]);
  const [fMaster] = c.piste(0, 'Master', 0.8, ['filter', { type: 1, cut: 25, res: 0, mix: 0 }], ['eq', { low: 0, mid: 0, high: 1.5 }], ['dist', { drive: 2, type: 0, tone: 20000, out: -0.5, hq: 1 }], ['limiter', { ceil: -1.7, gain: 1, rel: 60 }]);

  // --- harmonie : Dom · Lab · Mib · Sib, puis Dom · Lab · Fam · Sol (deux mesures chacun)
  const Dom = ['C5', 'D#5', 'G5', 'C6'], Lab = ['C5', 'D#5', 'G#5', 'C6'], Mib = ['A#4', 'D#5', 'G5', 'A#5'], Sib = ['A#4', 'D5', 'F5', 'A#5'], Fam = ['C5', 'F5', 'G#5', 'C6'], Sol = ['B4', 'D5', 'G5', 'B5'];
  const suite = [Dom, Lab, Mib, Sib, Dom, Lab, Fam, Sol], graves = ['C4', 'G#3', 'D#4', 'A#3', 'C4', 'G#3', 'F3', 'G3'];
  // le piano de rave plaque ses accords en 3 + 3 + 4 + 2 + 4, la main gauche en octaves
  const plaque = (a, g, i) => decale([0, 3, 6, 10, 12, 16, 19, 22, 24, 27, 30].flatMap((s, j, l) => {
    const len = Math.min((l[j + 1] ?? 32) - s, 3) * 0.9;
    return [...a.map((k) => [s, len, k, j % 5 === 0 ? 0.95 : 0.78]), ...(j % 2 ? [] : [[s, len, g, 0.8]])];
  }), i * 32);
  const accordsPiano = c.motif('Piano · accords', 16, [piano, suite.flatMap((a, i) => plaque(a, graves[i], i))]);
  const tapis = c.motif('Nappe', 16, [nappe, accords(suite, 32)]);
  const chant = [[0, 6, 'G5'], [6, 4, 'C6'], [10, 6, 'D#6'], [16, 10, 'D6'], [26, 6, 'C6'], [32, 6, 'C6'], [38, 4, 'D#6'], [42, 6, 'G#6'], [48, 10, 'G6'], [58, 6, 'D#6'],
    [64, 6, 'G6'], [70, 4, 'F6'], [74, 6, 'D#6'], [80, 10, 'A#5'], [90, 6, 'D#6'], [96, 6, 'F6'], [102, 4, 'D#6'], [106, 6, 'D6'], [112, 10, 'F6'], [122, 6, 'D6'],
    [128, 6, 'G5'], [134, 4, 'C6'], [138, 6, 'D#6'], [144, 10, 'G6'], [154, 6, 'D#6'], [160, 6, 'G#6'], [166, 4, 'G6'], [170, 6, 'D#6'], [176, 10, 'C6'], [186, 6, 'D#6'],
    [192, 6, 'F6'], [198, 4, 'G6'], [202, 6, 'G#6'], [208, 10, 'C7'], [218, 6, 'G#6'], [224, 6, 'G6'], [230, 4, 'D6'], [234, 6, 'B5'], [240, 14, 'G6']];
  const melodie = c.motif('Lead · chant', 16, [lead, chant]), duo = c.motif('Lead · sixte', 16, [lead, parallele(chant, 5, DO, mineur, 0.55)]);

  // --- hoover : le riff de deux mesures, sa réponse, et la version longue
  const riff = [[0, 3, 'C5', 1], [3, 3, 'C5'], [6, 2, 'D#5'], [8, 3, 'C5'], [11, 3, 'A#4'], [14, 2, 'G4'], [16, 3, 'C5', 1], [19, 3, 'C5'], [22, 2, 'F5'], [24, 3, 'D#5'], [27, 3, 'D5'], [30, 2, 'A#4']];
  const reponse = [[0, 3, 'G#4', 1], [3, 3, 'G#4'], [6, 2, 'C5'], [8, 3, 'D#5'], [11, 3, 'D5'], [14, 2, 'C5'], [16, 3, 'A#4', 1], [19, 3, 'A#4'], [22, 2, 'D5'], [24, 4, 'F5'], [28, 4, 'G5', 1]];
  const chute = [[0, 3, 'F5', 1], [3, 3, 'F5'], [6, 2, 'G#5'], [8, 3, 'F5'], [11, 3, 'D#5'], [14, 2, 'C5'], [16, 12, 'G5', 1], [28, 4, 'B4']];
  const h1 = c.motif('Hoover · riff', 8, [hoover, [...riff, ...decale(reponse, 32), ...decale(riff, 64), ...decale(chute, 96)]]);
  const h2 = c.motif('Hoover · appel', 4, [hoover, [[0, 6, 'C5', 0.9], [6, 6, 'D#5', 0.9], [12, 18, 'G5', 1], [40, 4, 'G5', 0.8], [44, 4, 'F5', 0.8], [48, 14, 'C5', 1]]]);

  // --- acid : une phrase de seize doubles, déplacée par l'accord
  const phrase = [0, 0, 12, 0, 3, 0, 10, 12, 0, 7, 0, 12, 15, 0, 10, 7];
  const acide = (racines) => racines.flatMap((r, m) => phrase.map((d, i) => [m * 16 + i, [2, 6, 11, 12].includes(i) ? 1.1 : 0.7, r + d, [0, 3, 6, 11, 14].includes(i) ? 1 : 0.65]));
  const a1 = c.motif('Acid · do', 4, [acid, acide([48, 48, 48, 46])]), a2 = c.motif('Acid · qui voyage', 8, [acid, acide([48, 48, 44, 44, 51, 51, 46, 46]).map(([s, l, k, v]) => [s, l, mineur.includes(k % 12) ? k : k - 1, v])]);

  // --- kick : court, il laisse le contretemps à la basse
  const rebond = (racine, n = 4) => Array.from({ length: n }, (_, i) => [i * 4, 2.3, 60 + racine, 1]);
  const contre = (note, n = 4) => Array.from({ length: n }, (_, i) => [i * 4 + 2.3, 1.6, note, i % 2 ? 0.85 : 1]);
  const mk = [0, 0, -4, -4, 3, 3, -2, -2], suiteK = [...mk, 0, 0, -4, -4, 5, 5, -5, -5];
  const k1 = c.motif('Kick et basse · do', 4, [kick, enMesures([rebond(0), rebond(0), rebond(0), [...rebond(0, 3), [12, 1.8, 60, 1], [14, 1.8, 60, 1]]])], [basse, enMesures([contre('C4'), contre('C4'), contre('C4'), contre('C4', 3)])]);
  const kSuite = c.motif('Kick et basse · accords', 16, [kick, enMesures(suiteK.map((d, i) => (i % 4 === 3 ? [...rebond(d, 3), [12, 1.8, 60 + d, 1], [14, 1.8, 60 + d, 1]] : rebond(d))))], [basse, enMesures(suiteK.map((d, i) => contre(48 + d, i % 4 === 3 ? 3 : 4)))]);
  const mur1 = c.motif('Kick plein', 4, [kick, kicks(temps(16), 64)]);
  const dts = [0, 0, 0, -4, 3, 3, -2, -2, 0, 0, -4, -4, 5, 5, -5, -5];
  const furie = c.motif('Kick furieux', 16, [kick, kicks(enMesures(dts.map((d, i) => (i % 4 === 1 ? [[0, d], [4, d], [6, d], [8, d], [12, d]] : i % 8 === 7 ? [[0, d], [4, d], ...triolets(8, d, d, d, d + 2, d + 2, d + 2)] : i % 4 === 3 ? [[0, d], [4, d], [8, d], [10, d], [12, d], [14, d]] : temps(4, d)))), 256)]);
  const arret = c.motif('Kick qui bégaie', 2, [kick, kicks([...temps(3), [12, 0], [14, 0], ...Array.from({ length: 4 }, (_, i) => [16 + i * 2, 0]), ...Array.from({ length: 4 }, (_, i) => [24 + i, 3 + i])], 28, 0.75)]);

  // --- percussions
  const claps = c.motif('Claps', 1, [clap, pas('....X.......X...')]), charl = c.motif('Charleys', 1, [ohat, pas('..x...x...x...x.')], [hat, pas('x..ox..ox..ox.oo')]), rides = c.motif('Ride', 1, [ride, pas('x...x...x...x...')], [ohat, pas('..x...x...x...x.')]);
  const bb = c.motif('Breakbeat', 4,
    [casseK, enMesures([pas('X.x.......xx....'), pas('X.x.......x.....'), pas('X.x.......xx....'), pas('X.....x...x.....')])],
    [casseS, enMesures([pas('....X..o.o..X..o'), pas('....X..o.o..X..o'), pas('....X..o.o....X.'), pas('.o..X..o.o..X.xX')])],
    [casseH, fois(4, 16, pas('x.x.x.x.x.x.x.x.'))]);
  const monteeCC = c.motif('Roulement de caisse claire', 16, [snare, [...roulement(0, 128, 4, [0.35, 0.6], [57, 60]), ...roulement(128, 192, 2, [0.5, 0.75], [60, 63]), ...roulement(192, 224, 1, [0.6, 0.9], [63, 67]), ...roulement(224, 240, 0.5, [0.7, 1], [67, 74])]]);
  const choc = c.motif('Crash', 1, [crash, [[0, 4, 'C5', 1]]]), impact = c.motif('Impact', 2, [crash, [[0, 4, 'G4', 1]]], [boum, [[0, 30, 'C5', 1]]]), zaps = c.motif('Zap', 1, [zap, [[0, 3, 'G6', 0.9], [8, 3, 'C6', 0.6]]]);
  const vent = c.motif('Souffle et sirène', 16, [souffle, [[0, 236, 'C5', 0.9]]], [sirene, [[128, 108, 'C5', 0.8]]]);

  // --- arrangement
  const [lk, lb, lc, lh, lo, la, lp, ln, ll, l2, lr, li] = ['Kick et basse', 'Breakbeat', 'Claps', 'Charleys', 'Hoover', 'Acid', 'Piano', 'Nappe', 'Lead', 'Lead (sixte)', 'Montées', 'Impacts'].map((n) => c.ligne(n));
  c.reperes([[1, 'Intro acid'], [17, 'Entrée'], [33, 'Piano'], [49, 'Montée'], [65, 'Drop 1'], [81, 'Drop 1 + piano'], [97, 'Breakbeat'], [113, 'Montée 2'], [121, 'Drop 2'], [137, 'Drop 2 + chant'], [153, 'Fin']]);
  c.pose(lk, mur1, [1, 16]); c.pose(lk, k1, [17, 32]); c.pose(lk, arret, [63, 64], [119, 120]);
  c.pose(lk, k1, [65, 80]); c.pose(lk, kSuite, [81, 96]); c.pose(lk, furie, [121, 136], [137, 152]); c.pose(lk, k1, [153, 160]); c.pose(lk, mur1, [161, 168]);
  c.pose(lb, bb, [41, 56], [97, 116]);
  c.pose(lc, claps, [9, 31], [65, 95], [121, 160]); c.pose(lh, charl, [5, 32], [65, 80], [121, 136], [153, 164]); c.pose(lh, rides, [81, 96], [137, 152]);
  c.pose(la, a1, [1, 32], [97, 104], [121, 128], [153, 168]); c.pose(la, a2, [105, 112], [129, 136]);
  c.pose(lo, h2, [21, 24], [29, 32], [109, 112]); c.pose(lo, h1, [49, 62], [65, 80], [113, 118], [121, 136]);
  c.pose(lp, accordsPiano, [33, 48], [81, 96], [137, 152]); p2(c, lp, accordsPiano, 49, 1, 14);
  c.pose(ln, tapis, [33, 62], [97, 112], [137, 152]); c.pose(ll, melodie, [105, 118], [137, 152]); c.pose(l2, duo, [137, 152]);
  c.pose(lr, vent, [49, 64]); c.pose(lr, monteeCC, [49, 63]); p2(c, lr, vent, 113, 9, 16); p2(c, lr, monteeCC, 113, 9, 15);
  c.pose(li, choc, [9, 9], [17, 17], [25, 25], [41, 41], [73, 73], [89, 89], [105, 105], [129, 129], [145, 145]);
  c.pose(li, impact, [33, 34], [65, 66], [81, 82], [97, 98], [121, 122], [137, 138], [153, 154]); c.pose(li, zaps, [16, 16], [48, 48], [80, 80], [136, 136]);

  // --- ce qui bouge
  c.courbe('Kick derrière le mur', mur, 'cut', [[1, 200], [8, 420], [15, 3000], [16.9, 6000], [17, 20000], [153, 20000], [161, 6000], [168.9, 200]]);
  c.courbeMix('Kick : volume', 1, [[1, 0.46], [16.9, 0.62], [17, 0.66], [33, 0.68], [63, 0.78], [153, 0.78], [161, 0.7], [168.9, 0.45]]);
  c.courbeSon('Acid qui s\'ouvre', acid, 'cut', [[1, 180], [17, 900], [32.9, 1600], [97, 260], [112.9, 2400], [121, 700], [136.9, 2600], [153, 1500], [168.9, 180]], 'log');
  c.courbeMix('Acid : devant puis derrière', 6, [[1, 0.56], [16.9, 0.64], [17, 0.6], [97, 0.5], [120.9, 0.58], [121, 0.66], [153, 0.66], [168.9, 0.4]]);
  c.courbe('Piano qui s\'ouvre', fPiano, 'cut', [[33, 1200], [41, 6000], [48, 18000], [62, 18000]]);
  c.courbe('Hoover qui s\'ouvre', fHoover, 'cut', [[17, 3000], [32.9, 9000], [49, 600], [62.9, 14000], [65, 16000], [113, 900], [119, 14000], [121, 16000]]);
  c.courbe('Nappe qui s\'ouvre', fNappe, 'cut', [[33, 400], [62, 7000], [97, 500], [112, 6000], [137, 5000]]);
  c.courbeMix('Piano plus fort dans les drops', 7, [[33, 0.5], [48, 0.56], [62, 0.5], [81, 0.5], [81, 0.98], [97, 0.98], [137, 0.94]]);
  c.courbeMix('Hoover retenu dans les montées', 5, [[17, 0.7], [49, 0.52], [64.9, 0.62], [65, 0.84], [109, 0.6], [120.9, 0.62], [121, 0.84]]);
  c.courbeMix('Breakbeat en retrait', 2, [[41, 0.62], [97, 0.62], [97, 0.72]]);
  c.courbeMix('Lead plus fort dans le drop', 12, [[105, 0.55], [118, 0.62], [137, 0.62], [137, 0.94]]);
  c.courbeSon('Souffle qui monte', souffle, 'cut', [[49, 300], [63.9, 9000], [113, 400], [119.9, 9000]], 'log');
  graveRetire(c, fMaster, [57, 65], [115, 121]);
  return c.p;
}

// ------------------------------------------------------------ n° 3
/** 230 BPM, ré mineur harmonique : une boîte à musique, un téléphone occupé, et le kick « piep » qui chante à leur place. */
export function deconnecter() {
  const c = carnet('Déconnecter', 230);
  const RE = 2, harmo = SCALES.harmonic.iv;

  // --- sons (la3 à 440 Hz : la vraie hauteur de la tonalité du téléphone)
  const kick = c.son('kick-uptempo-gras', 'Kick', 1, { end: 73.4, bumpf: 300, drive: 19, gate: 1, vol: -4 });
  const sale = c.son('kick-uptempo-sale', 'Kick sale', 1, { end: 73.4, sub: 0.7, bumpf: 520, drive2: 14, gate: 1, vol: -1.5 });
  const piep = c.son('kick-piep', 'Kick piep', 2, { end: 293.7, bumpf: 1900, sub: 0, vol: -1 });
  const clap = c.son('clap-hardcore', 'Clap', 3, { decay: 220, vol: 2 }), snare = c.son('snare', 'Caisse claire', 3, { decay: 140, tone: 1.1, vol: -8 });
  const hat = c.son('hat', 'Charley', 4, { decay: 35, vol: -3 }), ohat = c.son('ohat', 'Charley ouvert', 4, { decay: 110, vol: -1 }), ride = c.son('ride', 'Ride', 4, { decay: 200, vol: -5 });
  const cri = c.son('screech-cri', 'Screech', 5, { glide: 25, penv: 12 });
  const lead = c.son('supersaw', 'Lead', 6, { det: 0.5, drive: 0.15, cut: 13000, fkey: 0.3, vol: 2 }), leadBas = c.son('raw-lead', 'Lead (corps)', 6, { cut: 4500, vol: -3 });
  const boite = c.son('pluck', 'Boîte à musique', 7, { w1: 2, uni: 1, w2: 2, semi2: 24, fine2: 4, mix2: 0.35, ftype: 3, fenv: 0, d: 700, r: 600, vol: -2 });
  const nappe = c.son('pad', 'Nappe', 8, { vol: -8 }), choeur = c.son('supersaw', 'Chœur', 8, { det: 0.25, spread: 1, a: 250, r: 700, lfo_rate: 5, lfo_pitch: 0.12, cut: 6000, vol: -8 });
  const tone = c.son('sub', 'Tonalité', 9, { w1: 2, oct: 0, cut: 20000, ftype: 3, a: 4, r: 8, mono: 0, vol: 0 }), porteuse = c.son('zap', 'Modem', 9, { w1: 1, penv: 0, s: 1, r: 5, lfo_rate: 28, lfo_pitch: 5, vol: -10 });
  const souffle = c.son('montee', 'Souffle', 10), sirene = c.son('supersaw', 'Sirène', 10, { uni: 3, vol: -20, lfo_rate: 7.6, lfo_pitch: 0.5 });
  const crash = c.son('crash', 'Crash', 11, { vol: -4 }), boum = c.son('kick-808', 'Boum', 11, { end: 36.7, start: 240, decay: 1800, vol: -6 }), zap = c.son('zap', 'Zap', 11);
  const sub = c.son('sub', 'Basse du break', 12, { w1: 3, cut: 500, oct: 0, r: 200 });

  // --- mixage
  const [mur] = c.piste(1, 'Kick', 0.78, ['filter', { type: 0, cut: 20000, res: 0.1 }], ['eq', { low: 2, mid: -2, freq: 1000, high: 2 }], ['limiter', { ceil: -1, gain: 2, rel: 25 }]);
  c.piste(2, 'Kick piep', 0.82, ['dist', { drive: 6, type: 0, tone: 9000, out: -3, hq: 1 }], ['reverb', { size: 0.3, mix: 0.07 }]);
  c.piste(3, 'Clap', 0.78, ['dist', { drive: 9, type: 0, tone: 11000, out: -1, hq: 1 }], ['eq', { low: -14, mid: 3, freq: 1800, high: 4 }], ['reverb', { size: 0.3, mix: 0.12 }]);
  c.piste(4, 'Charleys', 0.76, ['eq', { low: -18, mid: 0, high: 2 }], ['pump', { src: 1, depth: 0.5, time: 100 }]);
  const [voix] = c.piste(5, 'Screech', 0.78, ['vowel', { vowel: 1, q: 0.5, mix: 0.75, time: 3, move: 2 }], ['dist', { drive: 20, type: 1, tone: 9500, out: -3, hq: 1 }], ['eq', { low: -18, mid: 2, freq: 2400, high: 3 }],
    ['pump', { src: 1, depth: 0.7, time: 140, curve: 1.2 }], ['delay', { time: 3, fb: 0.25, mix: 0.14, pp: 1 }], ['reverb', { size: 0.5, mix: 0.12 }]);
  const [fLead] = c.piste(6, 'Lead', 0.95, ['filter', { type: 0, cut: 18000, res: 0.15 }], ['eq', { low: -12, mid: -2, freq: 450, high: 3 }],
    ['pump', { src: 1, depth: 0.55, time: 170, curve: 1.3 }], ['delay', { time: 3, fb: 0.28, mix: 0.14 }], ['reverb', { size: 0.7, mix: 0.2 }]);
  c.piste(7, 'Boîte à musique', 0.84, ['eq', { low: -12, mid: 0, high: 2 }], ['delay', { time: 6, fb: 0.35, mix: 0.24, pp: 1 }], ['reverb', { size: 0.85, mix: 0.34 }]);
  const [fNappe] = c.piste(8, 'Nappe et chœur', 0.76, ['filter', { type: 0, cut: 1500, res: 0.1 }], ['eq', { low: -12, mid: -2, freq: 350, high: 1 }], ['pump', { src: 1, depth: 0.75, time: 200 }], ['reverb', { size: 0.9, mix: 0.4 }]);
  c.piste(9, 'Téléphone', 0.78, ['filter', { type: 2, cut: 800, res: 0.05 }], ['dist', { drive: 6, type: 0, tone: 3400, out: -3, hq: 1 }], ['reverb', { size: 0.4, mix: 0.08 }]);
  c.piste(10, 'Montée', 0.72, ['eq', { low: -16 }], ['reverb', { size: 0.6, mix: 0.2 }]);
  c.piste(11, 'Impacts', 0.8, ['reverb', { size: 0.8, mix: 0.22 }]);
  c.piste(12, 'Basse', 0.76, ['dist', { drive: 6, type: 0, tone: 1500, out: -4, hq: 1 }], ['pump', { src: 1, depth: 1, time: 240 }]);
  const [fMaster] = c.piste(0, 'Master', 0.8, ['filter', { type: 1, cut: 25, res: 0, mix: 0 }], ['eq', { low: 0, mid: 0, high: 1.5 }], ['dist', { drive: 2, type: 0, tone: 20000, out: -0.5, hq: 1 }], ['limiter', { ceil: -1.5, gain: 1, rel: 60 }]);

  // --- mélodie : Rém · Sib · Solm · La, puis Rém · Sib · Solm · La → Rém
  const tete = [[0, 4, 'A5'], [4, 4, 'D6'], [8, 6, 'F6'], [14, 2, 'E6'], [16, 8, 'D6'], [24, 4, 'A5'], [28, 4, 'C#6'], [32, 4, 'D6'], [36, 4, 'F6'], [40, 6, 'A#6'], [46, 2, 'A6'], [48, 8, 'F6'], [56, 8, 'D6']];
  const melQ = [...tete, [64, 4, 'G6'], [68, 4, 'F6'], [72, 6, 'D6'], [78, 2, 'E6'], [80, 8, 'F6'], [88, 4, 'D6'], [92, 4, 'A#5'], [96, 4, 'C#6'], [100, 4, 'E6'], [104, 6, 'A6'], [110, 2, 'G6'], [112, 12, 'E6'], [124, 4, 'C#6']];
  const melR = [...tete, [64, 4, 'A#6'], [68, 4, 'A6'], [72, 6, 'G6'], [78, 2, 'F6'], [80, 8, 'G6'], [88, 8, 'D6'], [96, 4, 'A6'], [100, 4, 'G6'], [104, 4, 'E6'], [108, 4, 'C#6'], [112, 14, 'D6']];
  const tout = [...melQ, ...decale(melR, 128)];
  const Rem = ['A4', 'D5', 'F5', 'A5'], Sib = ['A#4', 'D5', 'F5', 'A#5'], Solm = ['A#4', 'D5', 'G5', 'A#5'], La = ['A4', 'C#5', 'E5', 'A5'];
  const suite = [Rem, Rem, Sib, Sib, Solm, Solm, La, La, Rem, Rem, Sib, Sib, Solm, Solm, La, Rem], graves = ['D4', 'D4', 'A#3', 'A#3', 'G3', 'G3', 'A3', 'A3', 'D4', 'D4', 'A#3', 'A#3', 'G3', 'G3', 'A3', 'D4'];
  const mel = c.motif('Mélodie', 16, [lead, tout]), duo = c.motif('Deuxième voix', 16, [lead, parallele(tout, 2, RE, harmo)], [leadBas, tout]);
  const mbox = c.motif('Boîte à musique · mélodie', 16, [boite, tout.map(([s, l, k]) => [s, l, k, 0.9])]);
  const mecanique = c.motif('Boîte à musique · rouages', 16, [boite, suite.flatMap((a, m) => [0, 2, 1, 3, 2, 1, 3, 2].map((n, i) => [m * 16 + i * 2, 1.8, parseNote(a[n]), i % 4 ? 0.35 : 0.5]))]);
  const tapis = c.motif('Accords', 16, [nappe, accords(suite, 16)]), chant = c.motif('Chœur', 16, [choeur, accords(suite.map((a) => a.slice(1)), 16, 0.6)]), fond = c.motif('Basse du break', 16, [sub, graves.map((k, i) => [i * 16, 15.5, k, 0.85])]);

  // --- téléphone : occupé (440 Hz, une demi-seconde sur deux ≈ deux temps à 230), numérotation, modem
  const occupe = c.motif('Ligne occupée', 1, [tone, [[0, 8, 'A5', 1]]]), decroche = c.motif('Décroché', 4, [tone, [[0, 60, 'A5', 0.8]]]);
  // touches du clavier : une fréquence de ligne et une de colonne, à un quart de ton près
  const touche = (t) => [['F6', 'G6', 'G#6'][Math.floor((t - 1) / 3)] ?? 'A#6', t ? ['D7', 'E7', 'F#7'][(t - 1) % 3] : 'E7'];
  const numero = (l, ecart, debut = 0) => l.flatMap((t, i) => touche(t).map((k) => [debut + i * ecart, ecart * 0.6, k, 0.9]));
  const compose = c.motif('Numérotation', 2, [tone, numero([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 3)]);
  const modem = c.motif('Modem', 4, [porteuse, [[0, 8, 'A7', 0.8], [8, 8, 'D7', 0.8], [16, 4, 'F7'], [20, 4, 'A6'], [24, 8, 'C#7'], [32, 28, 'A6', 0.7]]], [tone, [[0, 8, 'E7', 0.6], [32, 28, 'E6', 0.6]]]);

  // --- le kick piep chante : le grave donne le coup, le piep la note
  const P = (l) => l.map(([s, n, k]) => [s, n * 0.92, parseNote(k) - 2 - (parseNote(k) > 74 ? 12 : 0), 1]);
  const phraseP = [[8, 2, 'D5'], [10, 2, 'F5'], [12, 4, 'A5'], [24, 2, 'A5'], [26, 2, 'G5'], [28, 2, 'F5'], [30, 2, 'E5'], [40, 2, 'D5'], [42, 2, 'F5'], [44, 4, 'A#5'], [56, 2, 'A5'], [58, 2, 'F5'], [60, 4, 'D5'],
    [68, 4, 'G5'], [72, 4, 'A#5'], [76, 2, 'A5'], [78, 2, 'G5'], [84, 4, 'F5'], [88, 4, 'G5'], [92, 4, 'D5'], [100, 4, 'E5'], [104, 4, 'A5'], [108, 2, 'G5'], [110, 2, 'E5'], [112, 4, 'C#5'], [116, 4, 'E5'], ...triolets(120, 'A5', 'G5', 'E5', 'C#5', 'E5', 'A5').map(([s, k]) => [s, 4 / 3, k])];
  const phraseQ = [...phraseP.filter(([s]) => s < 64), [64, 4, 'A#5'], [68, 4, 'A5'], [72, 4, 'G5'], [76, 2, 'F5'], [78, 2, 'E5'], [80, 4, 'F5'], [84, 4, 'G5'], [88, 4, 'A5'], [92, 4, 'A#5'], ...triolets(96, 'A5', 'E5', 'C#5', 'A5', 'E5', 'C#5', 'G5', 'E5', 'C#5', 'A5', 'G5', 'E5').map(([s, k]) => [s, 4 / 3, k]), [112, 4, 'D5'], [116, 4, 'D5'], [120, 2, 'F5'], [122, 2, 'E5'], [124, 4, 'D5']];
  /** coups graves : partout où le piep se tait, à la hauteur de l'accord */
  const dt = { D4: 0, 'A#3': -4, G3: -7, A3: -5 };
  const coups = (pieps, base) => { const l = []; for (let s = 0; s < 128; s += 4) if (!pieps.some(([t, n]) => t < s + 4 && t + n > s)) l.push([s, 3.85, 60 + dt[graves[base + Math.floor(s / 16)]], 1]); return l; };
  const chantP = c.motif('Piep · question', 8, [piep, P(phraseP)], [kick, coups(phraseP, 0)]), chantQ = c.motif('Piep · réponse', 8, [piep, P(phraseQ)], [kick, coups(phraseQ, 8)]);
  const appelP = c.motif('Piep · appel', 4, [piep, P([[56, 2, 'D5'], [58, 2, 'F5'], [60, 4, 'A5']])], [kick, kicks(temps(14), 56)]);

  // --- kicks graves
  const droit = c.motif('Kick droit', 4, [kick, kicks(temps(16), 64)]), relance = c.motif('Kick droit + relance', 4, [kick, kicks([...temps(15), [60, 0], [62, 0]], 64)]);
  const suiteK = graves.map((g) => dt[g]);
  const marche = c.motif('Kick mélodie', 16, [kick, kicks(enMesures(suiteK.map((d, i) => (i % 4 === 3 ? [[0, d], [4, d], [8, d], [10, d], [12, d], [14, d]] : temps(4, d)))), 256)]);
  const rafales = c.motif('Kick en rafales', 16, [sale, kicks(enMesures(suiteK.map((d, i) => [
    [[0, d], [4, d], [7, d], [8, d], [12, d], [14, d]], temps(4, d), [[0, d], [4, d], [7, d], [8, d], [12, d], [14, d]], [[0, d], [4, d], ...triolets(8, d, d + 12, d, d + 12, d, d + 12)],
  ][i % 4])), 256)]);
  const mitraille = c.motif('Kick mitraille', 16, [sale, kicks(enMesures(suiteK.map((d, i) => (i % 2 ? [[0, d], [2, d], [4, d], [6, d], ...triolets(8, d, d, d, d, d, d)] : triolets(0, d, d, d, d, d, d, d, d, d, d, d, d)))), 256)]);
  const arret = c.motif('Kick qui bégaie', 2, [kick, kicks([...temps(4), [16, 0], [18, 0], [20, 0], [22, 0], ...Array.from({ length: 4 }, (_, i) => [24 + i, i * 2])], 28, 0.75)]);

  // --- percussions
  const claps = c.motif('Claps', 1, [clap, pas('....X.......X...')]), charl = c.motif('Charleys', 1, [ohat, pas('..x...x...x...x.')], [hat, pas('x.o.x.o.x.o.x.oo')]), rides = c.motif('Ride', 1, [ride, pas('x...x...x...x...')], [ohat, pas('..x...x...x...x.')]);
  const monteeCC = c.motif('Roulement de caisse claire', 16, [snare, [...roulement(0, 128, 4, [0.35, 0.6], [57, 60]), ...roulement(128, 192, 2, [0.5, 0.75], [60, 63]), ...roulement(192, 240, 1, [0.6, 1], [63, 72])]]);
  const choc = c.motif('Crash', 1, [crash, [[0, 4, 'C5', 1]]]), impact = c.motif('Impact', 2, [crash, [[0, 4, 'G4', 1]]], [boum, [[0, 30, 'C5', 1]]]), zaps = c.motif('Zap', 1, [zap, [[0, 3, 'A6', 0.9], [8, 3, 'D6', 0.6]]]);
  const vent = c.motif('Souffle', 16, [souffle, [[0, 236, 'C5', 0.9]]], [sirene, [[128, 108, 'A5', 0.8]]]);

  // --- screech : il imite le modem, tout en sauts
  const cR = [[2, 2, 'D5'], [6, 2, 'A5'], [10, 2, 'D5'], [14, 1, 'A#5'], [15, 1, 'A5'], [18, 2, 'D5'], [22, 2, 'F5'], [24, 6, 'D6', 1]];
  const cF = [[2, 2, 'D5'], [6, 2, 'A#5'], [10, 2, 'D5'], [14, 2, 'A5'], [16, 4, 'C#6', 1], [20, 4, 'A5'], [24, 6, 'E6', 1]];
  const cris = c.motif('Screech · sauts', 8, [cri, [...cR, ...decale(cR, 32), ...decale(cR, 64, 5), ...decale(cF, 96)]]);

  // --- arrangement
  const [lk, lc, lh, ls, lm, l2, lq, lw, la, lx, lb, lt, lr, li] = ['Kick et piep', 'Claps', 'Charleys', 'Screech', 'Mélodie', 'Deuxième voix', 'Boîte à musique', 'Rouages', 'Accords', 'Chœur', 'Basse', 'Téléphone', 'Montées', 'Impacts'].map((n) => c.ligne(n));
  c.reperes([[1, 'Décroché'], [9, 'Intro'], [25, 'Entrée'], [41, 'Boîte à musique'], [57, 'Montée'], [73, 'Drop 1 : piep'], [89, 'Drop 1 : screech'], [105, 'Occupé'], [109, 'Break 2'], [125, 'Montée 2'], [133, 'Drop 2 : rafales'], [149, 'Drop 2 + mélodie'], [165, 'Mitraille'], [181, 'Fin'], [193, 'Raccroché']]);
  c.pose(lt, decroche, [1, 4]); c.pose(lt, compose, [5, 6]); c.pose(lt, modem, [5 + 2, 5 + 5], [21, 24]); c.pose(lt, occupe, [57, 71], [105, 108], [193, 200]); c.pose(lt, compose, [39, 40], [71, 72], [131, 132]);
  c.pose(lk, droit, [9, 16]); c.pose(lk, relance, [17, 24]); c.pose(lk, appelP, [25, 36]); c.pose(lk, relance, [37, 40]);
  c.pose(lk, arret, [71, 72], [131, 132]);
  c.pose(lk, chantP, [73, 80]); c.pose(lk, chantQ, [81, 88]); c.pose(lk, marche, [89, 104]);
  c.pose(lk, rafales, [133, 148]); c.pose(lk, marche, [149, 164]); c.pose(lk, mitraille, [165, 172]); c.pose(lk, chantQ, [173, 180]); c.pose(lk, droit, [181, 188]); c.pose(lk, relance, [189, 192]);
  c.pose(lc, claps, [17, 39], [89, 104], [133, 192]); c.pose(lh, charl, [13, 40], [73, 104], [133, 148], [165, 188]); c.pose(lh, rides, [149, 164]);
  c.pose(ls, cris, [89, 104], [133, 148], [165, 172]);
  c.pose(lq, mbox, [41, 56], [109, 124]); c.pose(lw, mecanique, [41, 70], [109, 130], [181, 188]);
  c.pose(la, tapis, [49, 70], [109, 130], [149, 164]); c.pose(lx, chant, [57, 70], [117, 130], [149, 164]); c.pose(lb, fond, [49, 70], [109, 130]);
  c.pose(lm, mel, [57, 70], [149, 164]); c.pose(l2, duo, [149, 164]); p2(c, lm, mel, 117, 1, 14);
  c.pose(lr, vent, [57, 72]); c.pose(lr, monteeCC, [57, 71]); p2(c, lr, vent, 125, 9, 16); p2(c, lr, monteeCC, 125, 9, 15);
  c.pose(li, choc, [25, 25], [81, 81], [97, 97], [141, 141], [157, 157], [173, 173]); c.pose(li, impact, [41, 42], [73, 74], [89, 90], [105, 106], [133, 134], [149, 150], [165, 166], [181, 182], [193, 194]); c.pose(li, zaps, [24, 24], [88, 88], [148, 148], [164, 164]);

  // --- ce qui bouge
  c.courbe('Kick derrière le mur', mur, 'cut', [[9, 200], [16, 700], [23, 4000], [24.9, 7000], [25, 20000], [181, 20000], [192.9, 260]]);
  c.courbeMix('Kick : volume', 1, [[9, 0.45], [24.9, 0.62], [25, 0.72], [41, 0.72], [71, 0.78], [181, 0.78], [192.9, 0.45]]);
  c.courbe('Nappe qui s\'ouvre', fNappe, 'cut', [[49, 400], [70, 9000], [109, 600], [130, 9000], [149, 6000]]);
  c.courbe('Lead qui s\'ouvre', fLead, 'cut', [[57, 600], [70, 18000], [117, 1200], [130, 18000]]);
  c.courbeMix('Lead plus fort dans le drop', 6, [[57, 0.58], [130, 0.62], [149, 0.62], [149, 0.98]]);
  c.courbe('La bouche du screech', voix, 'move', [[89, 1.5], [104, 3], [133, 2], [148, 4], [165, 4]]);
  c.courbeMix('Téléphone : loin, puis tout près', 9, [[1, 0.8], [25, 0.7], [57, 0.34], [70.9, 0.6], [71, 0.7], [105, 0.86], [131, 0.7], [193, 0.86], [200.9, 0.86]]);
  c.courbeSon('Souffle qui monte', souffle, 'cut', [[57, 300], [71.9, 9000], [125, 400], [131.9, 9000]], 'log');
  graveRetire(c, fMaster, [65, 73], [127, 133]);
  return c.p;
}

export const MORCEAUX = [
  { id: 'mode-calme', name: 'Mode calme · morceau entier', bpm: 210, desc: 'Uptempo de 3 min 30 en Sol mineur : intro, break mélodique, montée, deux drops, fin. À démonter pour voir comment un morceau complet est construit.', build: modeCalme },
  { id: 'cinq-heures', name: '5 h du matin · morceau entier', bpm: 185, desc: 'Gabber à l\'ancienne de 3 min 38 en Do mineur : kick court et basse à contretemps, hoover, acid, piano de rave, breakbeat.', build: cinqHeures },
  { id: 'deconnecter', name: 'Déconnecter · morceau entier', bpm: 230, desc: 'Uptempo de 3 min 29 en Ré mineur harmonique : boîte à musique, tonalité de téléphone, et un kick « piep » qui chante la mélodie.', build: deconnecter },
];
