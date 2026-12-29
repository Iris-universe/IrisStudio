// Harmonie d'un enregistrement : tempo, tonalité et suite d'accords calée sur les temps, avec un indice
// de confiance pour chaque réponse (mieux vaut « douteux » qu'une fausse certitude).
//
// 1. temps : `tempo` d'IrisDJ (src/analysis.rs) ; sans pouls net, tranches régulières
// 2. par temps : spectre médian (la médiane efface les percussions), ramené en demi-tons, accordage corrigé,
//    fond sonore retiré (ce qui sonne à l'identique sur tous les temps : kick accordé, bourdon),
//    puis décomposé en notes (chaque note = une fondamentale et ses harmoniques, moindres carrés positifs)
// 3. accords : ressemblance avec les 24 accords parfaits, bonus aux accords de la gamme et « pas d'accord »
//    quand rien ne ressort ; la suite la plus probable est choisie d'un bloc (Viterbi), les changements
//    étant plus faciles sur le premier temps de la mesure
// 4. tonalité : profils de Krumhansl-Kessler, départagés par les accords trouvés
//
// La comparaison à des gabarits avec bonus de gamme est l'idée du module « audio-harmonic-analysis » de GemJam
// (Google Creative Lab, Apache 2.0, github.com/googlecreativelab/agent-skills) ; aucun code n'en est repris.
use rustfft::{num_complex::Complex, FftPlanner};
use serde::Serialize;
use std::f64::consts::PI;

pub const SUR: f64 = 0.75; // confiance à partir de laquelle une réponse n'est plus « douteuse »

#[derive(Serialize, Clone, Debug)]
pub struct Tonalite {
    pub tonique: usize, // 0 = do
    pub mineur: bool,
    pub nom: String,   // « La mineur »
    pub court: String, // « Am »
    pub confiance: f64,
    pub douteux: bool,
    pub sinon: String, // deuxième candidate
}
#[derive(Serialize, Clone, Debug)]
pub struct Accord {
    pub racine: Option<usize>, // None = pas d'accord reconnu
    pub mineur: bool,
    pub nom: String,
    pub debut: f64, // secondes
    pub fin: f64,
    pub temps: i64, // premier temps de l'accord, 0 = première mesure entière (négatif = levée)
    pub duree: i64, // en temps
    pub confiance: f64,
    pub douteux: bool,
}
#[derive(Serialize, Clone, Debug)]
pub struct Harmonie {
    pub duree: f64,
    pub bpm: f64,
    pub bpm_sur: bool,
    pub premier_temps: f64, // secondes : début de la première mesure entière
    pub mesure_sure: bool,
    pub accordage: f64, // écart au la 440, en centièmes de demi-ton
    pub tonalite: Option<Tonalite>,
    pub accords: Vec<Accord>,
}

// ------------------------------------------------------------ noms
const DIESES: [&str; 12] = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const BEMOLS: [&str; 12] = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const LATIN: [&str; 7] = ["La", "Si", "Do", "Ré", "Mi", "Fa", "Sol"];

/// l'armure s'écrit-elle avec des bémols ? (tonique de la gamme majeure de même armure : fa, sib, mib, lab, réb)
fn a_bemols(t: usize, mineur: bool) -> bool {
    matches!(if mineur { (t + 3) % 12 } else { t }, 1 | 3 | 5 | 8 | 10)
}
fn note(pc: usize, bemols: bool) -> &'static str {
    if bemols { BEMOLS[pc % 12] } else { DIESES[pc % 12] }
}
fn nom_accord(pc: usize, mineur: bool, bemols: bool) -> String {
    format!("{}{}", note(pc, bemols), if mineur { "m" } else { "" })
}
fn nom_tonalite(t: usize, mineur: bool) -> String {
    let n = note(t, a_bemols(t, mineur)).as_bytes();
    let alt = match n.get(1) { Some(b'#') => "♯", Some(b'b') => "♭", _ => "" };
    format!("{}{} {}", LATIN[(n[0] - b'A') as usize], alt, if mineur { "mineur" } else { "majeur" })
}

// ------------------------------------------------------------ spectres
const BAS: i32 = 28; // mi 41 Hz
const HAUT: i32 = 96; // do 2093 Hz
const NOTES: usize = (HAUT - BAS + 1) as usize;
const PAR: usize = 3; // cases par demi-ton
const CASES: usize = NOTES * PAR + PAR * 12; // une octave de plus pour les harmoniques
const NF: usize = 8192;

/// filtre passe-bas puis une valeur sur `d` : ~12 kHz suffisent pour les accords
fn decime(x: &[f32], d: usize) -> Vec<f32> {
    if d <= 1 {
        return x.to_vec();
    }
    let m = 12 * d as i64;
    let mut h: Vec<f32> = (-m..=m)
        .map(|k| {
            let t = k as f64 / d as f64 * 0.9;
            let s = if k == 0 { 1.0 } else { (PI * t).sin() / (PI * t) };
            (s * (0.5 + 0.5 * (PI * k as f64 / (m + 1) as f64).cos())) as f32
        })
        .collect();
    let s: f32 = h.iter().sum();
    h.iter_mut().for_each(|v| *v /= s);
    (0..x.len() / d)
        .map(|i| {
            let a = (i * d) as i64 - m;
            h.iter().enumerate().map(|(k, c)| x.get((a + k as i64) as usize).map_or(0.0, |v| v * c)).sum()
        })
        .collect()
}

struct Spectres {
    fft: std::sync::Arc<dyn rustfft::Fft<f32>>,
    court: Vec<f32>,
    long: Vec<f32>,
    sr: f64,
}
impl Spectres {
    fn new(sr: f64) -> Self {
        let hann = |n: usize| -> Vec<f32> { (0..n).map(|i| ((0.5 - 0.5 * (2.0 * PI * (i as f64 + 0.5) / n as f64).cos()) * 2.0 / n as f64) as f32).collect() };
        Spectres { fft: FftPlanner::new().plan_fft_forward(NF), court: hann(NF / 2), long: hann(NF), sr }
    }
    /// amplitudes autour de `centre` : fenêtre longue (0,7 s) sous 200 Hz où les notes sont serrées, courte au-dessus
    fn a(&self, x: &[f32], centre: i64) -> Vec<f32> {
        let f = |w: &[f32]| {
            let o = centre - w.len() as i64 / 2;
            let mut b = vec![Complex::new(0f32, 0f32); NF];
            for (i, c) in w.iter().enumerate() {
                if let Some(v) = x.get((o + i as i64) as usize) {
                    b[i].re = v * c;
                }
            }
            self.fft.process(&mut b);
            b
        };
        let (c, l) = (f(&self.court), f(&self.long));
        let k0 = (200.0 * NF as f64 / self.sr) as usize;
        (0..NF / 2).map(|k| if k < k0 { l[k].norm() } else { c[k].norm() }).collect()
    }
    /// spectre -> cases d'un tiers de demi-ton (interpolé dans le grave, maximum dans l'aigu)
    fn cases(&self, s: &[f32], accord: f64) -> Vec<f32> {
        let pos = |m: f64| 440.0 * 2f64.powf((m + accord - 69.0) / 12.0) * NF as f64 / self.sr;
        let demi = 0.5 / PAR as f64;
        (0..CASES)
            .map(|i| {
                let m = BAS as f64 + (i as f64 - 1.0) / PAR as f64;
                let (a, c, b) = (pos(m - demi), pos(m), pos(m + demi));
                let k = c as usize;
                if k + 1 >= s.len() {
                    return 0.0;
                }
                let t = (c - k as f64) as f32;
                let mut v = s[k] * (1.0 - t) + s[k + 1] * t;
                for q in a.ceil() as usize..=(b.floor() as usize).min(s.len() - 1) {
                    v = v.max(s[q]);
                }
                v
            })
            .collect()
    }
}

/// Retire ce qui sonne à l'identique sur (presque) tous les temps alentour : la queue accordée d'un kick,
/// un bourdon, un ronflement. `None` pour un temps où il ne resterait presque rien (passage qui ne bouge pas).
fn sans_fond(sp: &[Vec<f32>]) -> Vec<Option<Vec<f32>>> {
    const AUTOUR: usize = 24; // temps, de chaque côté
    let n = sp.len();
    if n < 12 {
        return vec![None; n];
    }
    let mut net = Vec::with_capacity(n);
    let mut fond = vec![0f32; NF / 2];
    let mut col = vec![];
    for b in 0..n {
        let (a, z) = (b.saturating_sub(AUTOUR), (b + AUTOUR + 1).min(n));
        // le fond change lentement : recalculé un temps sur quatre
        if b % 4 == 0 {
            for (k, f) in fond.iter_mut().enumerate() {
                col.clear();
                col.extend(sp[a..z].iter().map(|s| s[k]));
                let q = (z - a) * 15 / 100;
                *f = *col.select_nth_unstable_by(q, f32::total_cmp).1;
            }
        }
        let e = |v: &[f32]| v.iter().map(|x| x * x).sum::<f32>().sqrt();
        let reste: Vec<f32> = sp[b].iter().zip(&fond).map(|(s, f)| (s - 1.3 * f).max(0.0)).collect();
        net.push((e(&reste) >= 0.25 * e(&sp[b])).then_some(reste));
    }
    net
}

/// écart moyen des pics au tempérament égal (la 440), en demi-tons (-0,5..0,5)
fn accordage(sp: &[&Vec<f32>], sr: f64) -> f64 {
    let (mut re, mut im) = (0f64, 0f64);
    let k = |f: f64| (f * NF as f64 / sr) as usize;
    for s in sp {
        let mx = s[k(100.0)..k(2000.0)].iter().cloned().fold(0f32, f32::max);
        for i in k(200.0)..k(2000.0) {
            let (a, b, c) = (s[i - 1], s[i], s[i + 1]);
            if b > a && b >= c && b > mx * 0.1 {
                let (la, lb, lc) = ((a + 1e-9).ln(), (b + 1e-9).ln(), (c + 1e-9).ln());
                let d = 0.5 * (la - lc) / (la - 2.0 * lb + lc).min(-1e-6);
                let m = 69.0 + 12.0 * ((i as f64 + d as f64) * sr / NF as f64 / 440.0).log2();
                re += b as f64 * (2.0 * PI * m).cos();
                im += b as f64 * (2.0 * PI * m).sin();
            }
        }
    }
    if re == 0.0 && im == 0.0 { 0.0 } else { im.atan2(re) / (2.0 * PI) }
}

/// retire le niveau de fond (médiane d'une octave autour) : charleys, caisse claire, souffle, saturation
fn sans_bruit(v: &[f32]) -> Vec<f32> {
    let w = PAR * 6;
    let mut col = vec![];
    (0..v.len())
        .map(|i| {
            col.clear();
            col.extend_from_slice(&v[i.saturating_sub(w)..(i + w + 1).min(v.len())]);
            let m = col.len() / 2;
            (v[i] - *col.select_nth_unstable_by(m, f32::total_cmp).1).max(0.0)
        })
        .collect()
}

/// ce que donne chaque note seule (8 harmoniques) dans les mêmes cases
fn dictionnaire(sp: &Spectres) -> Vec<Vec<f32>> {
    (0..NOTES)
        .map(|n| {
            let f = 440.0 * 2f64.powf((BAS as f64 + n as f64 - 69.0) / 12.0);
            let x: Vec<f32> = (0..NF)
                .map(|i| (1..=8).filter(|h| *h as f64 * f < sp.sr * 0.45).map(|h| 0.65f64.powi(h - 1) * (2.0 * PI * f * h as f64 * i as f64 / sp.sr + h as f64).sin()).sum::<f64>() as f32)
                .collect();
            let c = sp.cases(&sp.a(&x, NF as i64 / 2), 0.0);
            let nrm = c.iter().map(|v| v * v).sum::<f32>().sqrt();
            c.iter().map(|v| v / nrm).collect()
        })
        .collect()
}

/// moindres carrés positifs (mises à jour multiplicatives) : force de chaque note
fn notes(v: &[f32], dico: &[Vec<f32>], gram: &[Vec<f32>]) -> Vec<f32> {
    let b: Vec<f32> = dico.iter().map(|d| d.iter().zip(v).map(|(a, b)| a * b).sum()).collect();
    let mut h = b.clone();
    for _ in 0..60 {
        h = (0..NOTES).map(|i| h[i] * b[i] / (gram[i].iter().zip(&h).map(|(a, b)| a * b).sum::<f32>() + 1e-9)).collect();
    }
    h
}

// ------------------------------------------------------------ analyse
type V12 = [f64; 12];

fn unite(v: &V12) -> V12 {
    let n = v.iter().map(|x| x * x).sum::<f64>().sqrt();
    if n < 1e-12 { [0.0; 12] } else { v.map(|x| x / n) }
}
fn corr(a: &V12, b: &V12) -> f64 {
    let (ma, mb) = (a.iter().sum::<f64>() / 12.0, b.iter().sum::<f64>() / 12.0);
    let (mut n, mut da, mut db) = (0.0, 0.0, 0.0);
    for i in 0..12 {
        n += (a[i] - ma) * (b[i] - mb);
        da += (a[i] - ma).powi(2);
        db += (b[i] - mb).powi(2);
    }
    if da * db <= 0.0 { 0.0 } else { n / (da * db).sqrt() }
}

const MAJ: V12 = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MIN: V12 = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/// accords d'une tonalité (numéro = racine × 2 + mineur) ; en mineur, la dominante majeure en fait partie
fn gamme(k: usize) -> Vec<usize> {
    let (t, m) = (k / 2, k % 2 == 1);
    let l: &[(usize, usize)] = if m { &[(0, 1), (3, 0), (5, 1), (7, 1), (7, 0), (8, 0), (10, 0)] } else { &[(0, 0), (2, 1), (4, 1), (5, 0), (7, 0), (9, 1)] };
    l.iter().map(|(d, q)| ((t + d) % 12) * 2 + q).collect()
}

const RIEN: usize = 24;
const NET: f64 = 14.0; // poids d'un écart de ressemblance face au coût d'un changement d'accord

struct Temps {
    aigu: V12, // notes de l'accord (norme 1)
    grave: V12,
    force: f64,
}

fn ressemblances(t: &Temps, seuil: f64, tonalite: Option<usize>) -> [f64; 25] {
    let mut s = [0.0; 25];
    for (c, v) in s.iter_mut().enumerate().take(24) {
        let (r, m) = (c / 2, c % 2);
        let trois = t.aigu[r] + t.aigu[(r + 4 - m) % 12] + t.aigu[(r + 7) % 12];
        // un Am7 (la do mi sol) contient aussi do majeur : comparé à quatre notes, il reste un accord de la
        let sept = if m == 1 { t.aigu[(r + 10) % 12] } else { t.aigu[(r + 10) % 12].max(t.aigu[(r + 11) % 12]) };
        *v = (trois / 3f64.sqrt()).max((trois + sept) / 2.0 - 0.03) + 0.12 * t.grave[r] + 0.04 * t.grave[(r + 7) % 12];
    }
    if let Some(k) = tonalite {
        for c in gamme(k) {
            s[c] += 0.08;
        }
    }
    s[RIEN] = if t.force < seuil { 9.0 } else { 0.72 };
    s
}

/// coût d'un changement d'accord à ce temps
fn cout(b: usize, phase: Option<usize>) -> f64 {
    match phase.map(|p| (b + 4 - p) % 4) {
        Some(0) => 1.5,
        Some(2) => 3.0,
        Some(_) => 4.5,
        None => 2.5,
    }
}

/// suite d'accords la plus probable (Viterbi)
fn suite(e: &[[f64; 25]], phase: Option<usize>) -> Vec<usize> {
    let mut d = e[0].map(|v| v * NET);
    let mut de = vec![[0usize; 25]; e.len()];
    for b in 1..e.len() {
        let (mi, mx) = (0..25).fold((0, f64::MIN), |a, i| if d[i] > a.1 { (i, d[i]) } else { a });
        let p = cout(b, phase);
        let mut n = [0.0; 25];
        for c in 0..25 {
            let (de_, v) = if d[c] >= mx - p { (c, d[c]) } else { (mi, mx - p) };
            de[b][c] = de_;
            n[c] = v + e[b][c] * NET;
        }
        d = n;
    }
    let mut c = (0..25).max_by(|a, b| d[*a].total_cmp(&d[*b])).unwrap();
    let mut out = vec![c; e.len()];
    for b in (1..e.len()).rev() {
        c = de[b][c];
        out[b - 1] = c;
    }
    out
}

/// les 24 tonalités notées : profil des notes entendues + part des accords trouvés qui sont la tonique ou dans
/// la gamme ; `accords` = un par temps, avec sa confiance
fn tonalites(hist: &V12, accords: &[(usize, f64)]) -> Vec<(f64, usize)> {
    let poids = accords.iter().map(|a| a.1).sum::<f64>();
    let mut v: Vec<(f64, usize)> = (0..24)
        .map(|k| {
            let (t, m) = (k / 2, k % 2 == 1);
            let mut p = [0.0; 12];
            for (i, x) in p.iter_mut().enumerate() {
                *x = if m { MIN } else { MAJ }[(i + 12 - t) % 12];
            }
            let mut s = corr(hist, &p);
            if poids > 0.0 {
                let g = gamme(k);
                let part = |f: &dyn Fn(usize) -> bool| accords.iter().filter(|a| f(a.0)).map(|a| a.1).sum::<f64>() / poids;
                s += 0.35 * part(&|c| c == k) + 0.5 * part(&|c| g.contains(&c));
                // une phrase commence et finit souvent sur la tonique
                s += 0.10 * (accords[0].0 == k) as u8 as f64 + 0.10 * (accords[accords.len() - 1].0 == k) as u8 as f64;
                // la dominante majeure n'existe que pour appeler sa tonique
                s += if m { 0.3 * part(&|c| c == ((t + 7) % 12) * 2).min(0.25) } else { 0.0 };
            }
            (s, k)
        })
        .collect();
    v.sort_by(|a, b| b.0.total_cmp(&a.0));
    v
}

fn logistique(x: f64) -> f64 {
    1.0 / (1.0 + (-x).exp())
}

/// `bpm` : tempo imposé (sinon il est cherché)
pub fn analyse(l: &[f32], r: &[f32], sr: f64, bpm: Option<f64>) -> Result<Harmonie, String> {
    let duree = l.len() as f64 / sr;
    if duree < 2.0 {
        return Err("Enregistrement trop court : il faut au moins 2 secondes.".into());
    }
    let mono: Vec<f32> = l.iter().zip(r).map(|(a, b)| (a + b) * 0.5).collect();
    let crete = mono.iter().fold(0f32, |a, v| a.max(v.abs()));
    if crete < 1e-4 {
        return Err("Enregistrement silencieux.".into());
    }
    // --- grille des temps
    let (trouve, premier, nettete) = tempo(&mono, sr, bpm);
    let bpm_sur = bpm.is_some() || (trouve > 0.0 && nettete > 0.35);
    let (tempo_, t0) = if trouve > 0.0 { (trouve, premier) } else { (bpm.unwrap_or(120.0), 0.0) };
    let periode = 60.0 / tempo_;
    let t0 = if t0 > periode * 0.5 { t0 - periode } else { t0 };
    let nb = ((duree - t0) / periode - 0.25).ceil().max(1.0) as usize;

    // --- notes entendues à chaque temps
    let d = (sr / 11025.0).round().max(1.0) as usize;
    let x = decime(&mono, d);
    drop(mono);
    let sr = sr / d as f64;
    let sp = Spectres::new(sr);
    let mut medians = Vec::with_capacity(nb);
    for b in 0..nb {
        let a = t0 + b as f64 * periode;
        let vues = ((periode / 0.045) as usize).clamp(5, 11);
        let s: Vec<Vec<f32>> = (0..vues).map(|i| sp.a(&x, ((a + periode * (0.15 + 0.8 * i as f64 / (vues - 1) as f64)) * sr) as i64)).collect();
        let mut col = vec![0f32; vues];
        medians.push(
            (0..NF / 2)
                .map(|k| {
                    for (c, s) in col.iter_mut().zip(&s) {
                        *c = s[k];
                    }
                    col.sort_by(f32::total_cmp);
                    col[vues / 2]
                })
                .collect::<Vec<f32>>(),
        );
    }
    let nets = sans_fond(&medians);
    // l'accordage se lit sur ce qui bouge, sinon le kick le fausse
    let bouge: Vec<&Vec<f32>> = nets.iter().flatten().collect();
    let accord = accordage(&if bouge.len() >= 4 { bouge } else { medians.iter().collect() }, sr);
    let dico = dictionnaire(&sp);
    let gram: Vec<Vec<f32>> = dico.iter().map(|a| dico.iter().map(|b| a.iter().zip(b).map(|(x, y)| x * y).sum()).collect()).collect();
    let lire = |s: &[f32]| {
        let h = notes(&sans_bruit(&sp.cases(s, accord)), &dico, &gram);
        let (mut aigu, mut grave) = ([0f64; 12], [0f64; 12]);
        for (i, v) in h.iter().enumerate() {
            let m = BAS + i as i32;
            let v = *v as f64;
            // fondu entre la basse et l'accord, de do2 à do3
            let g = ((60 - m) as f64 / 12.0).clamp(0.0, 1.0);
            grave[(m % 12) as usize] += v * g;
            aigu[(m % 12) as usize] += v * (1.0 - 0.85 * g);
        }
        let force = aigu.iter().sum::<f64>();
        Temps { aigu: unite(&aigu.map(f64::sqrt)), grave: unite(&grave), force }
    };
    // tel quel ou sans le fond : la lecture qui ressemble le plus à un accord (retirer le fond efface le kick,
    // mais aussi les notes communes à deux accords qui alternent)
    let net_de = |t: &Temps| ressemblances(t, 0.0, None)[..24].iter().cloned().fold(0.0, f64::max);
    let temps: Vec<Temps> = medians
        .iter()
        .zip(&nets)
        .map(|(s, n)| {
            let t = lire(s);
            match n.as_ref().map(|n| lire(n)) {
                Some(u) if net_de(&u) > net_de(&t) => u,
                _ => t,
            }
        })
        .collect();
    let mut forces: Vec<f64> = temps.iter().map(|t| t.force).collect();
    forces.sort_by(f64::total_cmp);
    let seuil = (forces[forces.len() * 9 / 10] * 0.03).max(crete as f64 * 1e-4);

    // --- premier temps de la mesure : là où les notes, et surtout les accords, changent le plus
    let brut: Vec<[f64; 25]> = temps.iter().map(|t| ressemblances(t, seuil, None)).collect();
    let libre = suite(&brut, None);
    let mut par_phase = [0f64; 4];
    for b in 1..nb {
        let (p, q) = (&temps[b - 1], &temps[b]);
        let c: f64 = (0..12).map(|i| p.aigu[i] * q.aigu[i]).sum::<f64>();
        if p.force > seuil || q.force > seuil {
            par_phase[b % 4] += (1.0 - c).max(0.0);
        }
        if libre[b] != libre[b - 1] {
            par_phase[b % 4] += 1.0;
        }
    }
    let phase = (0..4).max_by(|a, b| par_phase[*a].total_cmp(&par_phase[*b])).unwrap();
    let autre = (0..4).filter(|p| *p != phase).map(|p| par_phase[p]).fold(0.0, f64::max);
    let mesure_sure = nb >= 12 && par_phase[phase] > 1.5 * autre && par_phase[phase] > 0.3;
    let ph = mesure_sure.then_some(phase);

    // --- tonalité, accords, puis tonalité relue avec les accords
    // confiance de chaque temps, sans le bonus de gamme : l'enregistrement seul dit-il cet accord plutôt qu'un autre ?
    let sur = |s: &[usize]| -> Vec<(usize, f64)> {
        let mut out = vec![];
        let mut b = 0;
        while b < nb {
            let c = s[b];
            let f = (b..nb).find(|i| s[*i] != c).unwrap_or(nb);
            let n = (f - b) as f64;
            let moy = |q: usize| (b..f).map(|i| brut[i][q]).sum::<f64>() / n;
            let mut p = 1.0;
            if c != RIEN {
                let rival = (0..25).filter(|q| *q != c).map(moy).fold(f64::MIN, f64::max);
                p = 0.97 * logistique((moy(c) - rival - 0.06) * 25.0 + (moy(c) - 0.85) * 8.0 + (n.min(4.0) - 2.0) * 0.3);
                // six mesures ou plus sans rien qui change : souvent la queue accordée d'un kick, dont les
                // harmoniques imitent un accord majeur
                if n >= 24.0 {
                    p *= 0.5;
                }
            }
            out.extend((b..f).map(|_| (c, p)));
            b = f;
        }
        out
    };
    // un son qui reste des dizaines de temps (kick accordé, bourdon) ne pèse pas plus que quatre mesures
    let pesees = |l: &[(usize, f64)]| -> (V12, Vec<(usize, f64)>) {
        let (mut hist, mut e) = ([0f64; 12], vec![]);
        let mut b = 0;
        while b < nb {
            let f = (b..nb).find(|i| l[*i].0 != l[b].0).unwrap_or(nb);
            let g = (16.0 / (f - b) as f64).min(1.0);
            for i in (b..f).filter(|i| temps[*i].force > seuil) {
                let p = g * if l[i].0 == RIEN { 0.1 } else { l[i].1 };
                for (n, h) in hist.iter_mut().enumerate() {
                    *h += p * (temps[i].aigu[n] + 0.3 * temps[i].grave[n]);
                }
                if l[i].0 != RIEN {
                    e.push((l[i].0, p));
                }
            }
            b = f;
        }
        (hist, e)
    };
    let juge = |l: &[(usize, f64)]| {
        let (hist, e) = pesees(l);
        tonalites(&hist, &e)
    };
    let mut l = sur(&suite(&brut, ph));
    let mut rang = juge(&l);
    for _ in 0..2 {
        let e: Vec<_> = temps.iter().map(|t| ressemblances(t, seuil, Some(rang[0].1))).collect();
        l = sur(&suite(&e, ph));
        rang = juge(&l);
    }
    let k = rang[0].1;
    let entendus: Vec<_> = l.iter().filter(|a| a.0 != RIEN).collect();
    let bemols = a_bemols(k / 2, k % 2 == 1);

    // --- regroupement
    let mut accords: Vec<Accord> = vec![];
    let mut b = 0;
    while b < nb {
        let (c, confiance) = l[b];
        let f = (b..nb).find(|i| l[*i].0 != c).unwrap_or(nb);
        let nom = if c == RIEN { "—".into() } else { nom_accord(c / 2, c % 2 == 1, bemols) };
        accords.push(Accord {
            racine: (c != RIEN).then_some(c / 2),
            mineur: c != RIEN && c % 2 == 1,
            nom,
            debut: (t0 + b as f64 * periode).max(0.0),
            fin: (t0 + f as f64 * periode).min(duree),
            temps: b as i64 - phase as i64,
            duree: (f - b) as i64,
            confiance,
            douteux: confiance < SUR,
        });
        b = f;
    }
    let tonalite = (entendus.len() >= 4).then(|| {
        // chaque accord différent apporte sa preuve, à hauteur de sa confiance
        let preuves: f64 = (0..24).map(|c| entendus.iter().filter(|a| a.0 == c).map(|a| a.1).fold(0.0, f64::max)).sum();
        let confiance = 0.97 * logistique((rang[0].0 - rang[1].0 - 0.05) * 14.0) * (1.0 - (-1.2 * preuves).exp());
        let (t, m) = (k / 2, k % 2 == 1);
        Tonalite {
            tonique: t,
            mineur: m,
            nom: nom_tonalite(t, m),
            court: nom_accord(t, m, bemols),
            confiance,
            douteux: confiance < SUR,
            sinon: nom_tonalite(rang[1].1 / 2, rang[1].1 % 2 == 1),
        }
    });
    let premier_temps = t0 + phase as f64 * periode;
    Ok(Harmonie { duree, bpm: tempo_, bpm_sur, premier_temps, mesure_sure, accordage: (accord * 100.0).round(), tonalite, accords })
}

// ------------------------------------------------------------ tempo
// Repris d'IrisDJ (src/analysis.rs), plus un tempo imposé et la netteté du pouls (0..1).
// Tempo : enveloppe d'attaques (basses + large bande), puis « DFT » de l'enveloppe à chaque tempo
// candidat : l'amplitude dit à quel point les attaques tombent sur une grille régulière, la phase
// donne la position des temps.
fn tempo(x: &[f32], sr: f64, impose: Option<f64>) -> (f64, f64, f64) {
    let (min_bpm, max_bpm) = (65.0, 235.0);
    let hop = (sr / 200.0).round() as usize;
    let fr = sr / hop as f64;
    let n = x.len() / hop;
    if (n as f64) < fr * 4.0 {
        return (0.0, 0.0, 0.0);
    }
    let al = one_pole(150.0, sr) as f32;
    let (mut lp, mut lp2) = (0f32, 0f32);
    let mut e_low = vec![0f32; n];
    let mut e_all = vec![0f32; n];
    for k in 0..n {
        let (mut sl, mut sa) = (0f32, 0f32);
        for &v in &x[k * hop..k * hop + hop] {
            lp += al * (v - lp);
            lp2 += al * (lp - lp2);
            sl += lp2 * lp2;
            sa += v * v;
        }
        e_low[k] = (1e-9 + sl).ln();
        e_all[k] = (1e-9 + sa).ln();
    }
    let mut on = vec![0f32; n];
    let mut on_b = vec![0f32; n];
    for k in 1..n {
        on_b[k] = (e_all[k] - e_all[k - 1]).max(0.0);
    }
    for k in 2..n {
        let dl = e_low[k] - e_low[k - 2];
        let da = e_all[k] - e_all[k - 2];
        on[k] = dl.max(0.0) + da.max(0.0) * 0.6;
    }
    // retirer la moyenne locale (garde les pics)
    let w = (fr * 0.25).round() as usize;
    let mut cs = vec![0f64; n + 1];
    for k in 0..n {
        cs[k + 1] = cs[k] + on[k] as f64;
    }
    let mut o = vec![0f32; n];
    for k in 0..n {
        let a = k.saturating_sub(w);
        let b = (k + w).min(n);
        o[k] = (on[k] as f64 - (cs[b] - cs[a]) / (b - a) as f64).max(0.0) as f32;
    }
    let amp = |bpm: f64| -> (f64, f64) {
        let omega = 2.0 * PI * (bpm / 60.0) / fr;
        let (c, s) = (omega.cos(), omega.sin());
        let (mut re, mut im) = (0f64, 0f64);
        let (mut cr, mut ci) = (1f64, 0f64);
        for (k, &v) in o.iter().enumerate() {
            if v != 0.0 {
                re += v as f64 * cr;
                im -= v as f64 * ci;
            }
            let nr = cr * c - ci * s;
            ci = cr * s + ci * c;
            cr = nr;
            if k & 1023 == 0 {
                let m = cr.hypot(ci);
                cr /= m;
                ci /= m;
            }
        }
        (re.hypot(im), im.atan2(re))
    };
    let prior = |b: f64| (-0.5 * ((b / 145.0).log2() / 1.1).powi(2)).exp();
    let mut best = (min_bpm, -1.0);
    let mut b = min_bpm;
    while b <= max_bpm {
        let m = (amp(b).0 + 0.5 * amp(b * 2.0).0 + 0.3 * amp(b / 2.0).0) * prior(b);
        if m > best.1 {
            best = (b, m);
        }
        b += 0.25;
    }
    let mut fine = (best.0, -1.0);
    let mut b = best.0 - 0.3;
    while b <= best.0 + 0.3 {
        let m = amp(b).0;
        if m > fine.1 {
            fine = (b, m);
        }
        b += 0.01;
    }
    let mut bpm = fine.0;
    // tempo entier ou au demi si c'est proche
    let r1 = bpm.round();
    let r2 = (bpm * 2.0).round() / 2.0;
    if (bpm - r1).abs() < 0.06 {
        bpm = r1;
    } else if (bpm - r2).abs() < 0.04 {
        bpm = r2;
    }
    if let Some(b) = impose {
        bpm = b;
    }
    let (force, phase) = amp(bpm);
    let nettete = force / o.iter().map(|v| *v as f64).sum::<f64>().max(1e-9);
    let period = 60.0 / bpm;
    let omega = 2.0 * PI * (bpm / 60.0) / fr;
    let mut k0 = (-phase / omega) % (fr * period);
    if k0 < 0.0 {
        k0 += fr * period;
    }
    // affinage : attaque large bande la plus forte juste avant / autour de chaque temps (médiane)
    let mut offs = vec![];
    let mut kb = k0;
    while kb < (n as f64) - 8.0 {
        let c = kb.round() as i64;
        let (mut best, mut bk) = (-1f32, 0i64);
        let lo = (c - 14).max(1);
        let hi = (c + 4).min(n as i64 - 1);
        for k in lo..=hi {
            if on_b[k as usize] > best {
                best = on_b[k as usize];
                bk = k;
            }
        }
        if best > 0.0 {
            offs.push(bk - c);
        }
        kb += fr * period;
    }
    offs.sort();
    let med = if offs.is_empty() { 0 } else { offs[offs.len() / 2] };
    let mut first = ((k0 + med as f64 - 1.0) * hop as f64) / sr;
    first %= period;
    if first < 0.0 {
        first += period;
    }
    ((bpm * 100.0).round() / 100.0, first, nettete)
}

fn one_pole(f: f64, sr: f64) -> f64 {
    1.0 - (-2.0 * PI * f / sr).exp()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn noms() {
        assert_eq!(nom_tonalite(9, true), "La mineur");
        assert_eq!(nom_tonalite(10, false), "Si♭ majeur");
        assert_eq!(nom_tonalite(6, true), "Fa♯ mineur");
        assert_eq!(nom_accord(10, false, a_bemols(5, false)), "Bb");
        assert_eq!(nom_accord(8, true, a_bemols(4, false)), "G#m");
    }

    #[test]
    fn refus() {
        let z = vec![0f32; 44100 * 4];
        assert!(analyse(&z, &z, 44100.0, None).is_err()); // silence
        assert!(analyse(&z[..20000], &z[..20000], 44100.0, None).is_err()); // trop court
        assert!(analyse(&[], &[], 44100.0, None).is_err());
    }
}
