// Banc d'essai : morceaux synthétisés dont la tonalité et les accords sont connus, tirés au hasard.
use crate::harmonie::{analyse, Harmonie};
use std::f64::consts::PI;

pub const SR: f64 = 22050.0;

pub struct Alea(pub u64);
impl Alea {
    pub fn u(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9E3779B97F4A7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        ((z ^ (z >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
    pub fn n(&mut self, n: usize) -> usize {
        (self.u() * n as f64) as usize
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Niveau {
    Propre,   // accords seuls, avec ou sans basse
    Batterie, // + kick, caisse claire, charleys, mélodie
    Charge,   // + batterie forte, saturation, bruit, instrument désaccordé
}

/// (début, fin, racine, mineur), en secondes
pub type Verite = Vec<(f64, f64, usize, bool)>;
pub struct Morceau {
    pub son: Vec<f32>,
    pub tonique: usize,
    pub mineur: bool,
    pub bpm: f64,
    pub accords: Verite,
}

/// une note : timbre 0 = scie filtrée, 1 = orgue, 2 = piano (décroît), 3 = scie désaccordée, 4 = carré
pub fn joue(out: &mut [f32], t: f64, dur: f64, midi: f64, amp: f64, timbre: usize, a: &mut Alea) {
    let f0 = 440.0 * 2f64.powf((midi - 69.0) / 12.0);
    let voix: &[f64] = if timbre == 3 { &[-0.12, 0.0, 0.11] } else { &[0.0] };
    let (i0, n) = ((t * SR) as usize, ((dur + 0.05) * SR) as usize);
    for v in voix {
        let f = f0 * 2f64.powf(v / 12.0);
        for h in 1..=14 {
            let fh = f * h as f64;
            if fh > 9000.0 {
                break;
            }
            let hf = h as f64;
            let g = match timbre {
                0 | 3 => 1.0 / hf / (1.0 + (fh / 2500.0).powi(2)),
                1 => [1.0, 0.7, 0.4, 0.35, 0.0, 0.2, 0.0, 0.15].get(h - 1).copied().unwrap_or(0.0),
                2 => 0.6f64.powi(h as i32 - 1),
                _ => if h % 2 == 1 { 1.0 / hf } else { 0.0 },
            };
            if g < 1e-3 {
                continue;
            }
            let (ph, w) = (a.u() * 2.0 * PI, 2.0 * PI * fh / SR);
            let tau = if timbre == 2 { 0.9 / (1.0 + 0.3 * hf) } else { 1e9 };
            // sinus et décroissance par récurrence (un sin et un exp par échantillon coûtent 20 fois plus)
            let (mut y, mut y1, c) = (ph.sin(), (ph - w).sin(), 2.0 * w.cos());
            let (mut e, k) = (amp * g / voix.len() as f64, (-1.0 / SR / tau).exp());
            for (i, o) in out.iter_mut().skip(i0).take(n).enumerate() {
                let s = i as f64 / SR;
                *o += (e * (s / 0.008).min(1.0) * ((dur + 0.05 - s) / 0.05).clamp(0.0, 1.0) * y) as f32;
                (y, y1) = (c * y - y1, y);
                e *= k;
            }
        }
    }
}

const SUITES_MAJ: [&[(usize, bool)]; 7] = [
    &[(0, false), (7, false), (9, true), (5, false)],
    &[(0, false), (9, true), (5, false), (7, false)],
    &[(0, false), (5, false), (7, false), (0, false)],
    &[(2, true), (7, false), (0, false), (0, false)],
    &[(5, false), (7, false), (4, true), (9, true), (5, false), (7, false), (0, false), (0, false)],
    &[(0, false), (4, true), (5, false), (7, false)],
    &[(9, true), (5, false), (0, false), (7, false)], // la même que « i VI III VII » : relative possible
];
const SUITES_MIN: [&[(usize, bool)]; 7] = [
    &[(0, true), (8, false), (3, false), (10, false)],
    &[(0, true), (5, true), (7, false), (0, true)],
    &[(0, true), (10, false), (8, false), (7, false)],
    &[(0, true), (8, false), (5, true), (7, false)],
    &[(0, true), (3, false), (10, false), (5, true)],
    &[(8, false), (10, false), (0, true), (0, true)],
    &[(0, true), (10, false), (0, true), (7, true)],
];

pub fn compose(a: &mut Alea, niv: Niveau) -> Morceau {
    let (tonique, mineur) = (a.n(12), a.u() < 0.5);
    let bpm = (80.0 + a.u() * 140.0).round();
    let per = 60.0 / bpm;
    let suite = if mineur { SUITES_MIN } else { SUITES_MAJ }[a.n(7)];
    let par = if bpm > 150.0 { [4, 8][a.n(2)] } else { [2, 4, 4][a.n(3)] }; // temps par accord
    let nb = 32.max(suite.len() * par);
    let debut = a.u() * 0.4;
    let mut son = vec![0f32; ((debut + nb as f64 * per + 0.3) * SR) as usize];
    let faux = if niv == Niveau::Charge { a.u() * 0.7 - 0.35 } else { 0.0 };
    let (tc, tm, tb) = (a.n(5), a.n(5), [0, 4][a.n(2)]);
    let basse = niv != Niveau::Propre || a.u() < 0.5;
    let mut accords = vec![];
    let gamme: Vec<usize> = if mineur { vec![0, 2, 3, 5, 7, 8, 10] } else { vec![0, 2, 4, 5, 7, 9, 11] };
    let mut b = 0;
    while b < nb {
        let (d, m) = suite[(b / par) % suite.len()];
        let r = (tonique + d) % 12;
        let t = debut + b as f64 * per;
        let dur = par as f64 * per;
        accords.push((t, t + dur, r, m));
        let bas = 52 + a.n(8);
        for iv in [0, if m { 3 } else { 4 }, 7] {
            let k = bas + (r + iv + 120 - bas) % 12;
            if tc == 2 && par >= 2 {
                for q in 0..par / 2 {
                    joue(&mut son, t + q as f64 * 2.0 * per, 2.0 * per, k as f64 + faux, 0.16, tc, a);
                }
            } else {
                joue(&mut son, t, dur, k as f64 + faux, 0.16, tc, a);
            }
        }
        if basse {
            let k = 36 + r % 12;
            for q in 0..par {
                joue(&mut son, t + q as f64 * per, per * 0.9, (k as f64) + faux, 0.28, tb, a);
            }
        }
        if niv != Niveau::Propre {
            // mélodie : note de l'accord sur le temps, note de la gamme entre les temps
            for q in 0..par {
                let iv = [0, if m { 3 } else { 4 }, 7][a.n(3)];
                joue(&mut son, t + q as f64 * per, per * 0.5, (72 + (r + iv) % 12) as f64 + faux, 0.14, tm, a);
                let g = (tonique + gamme[a.n(7)]) % 12;
                joue(&mut son, t + (q as f64 + 0.5) * per, per * 0.5, (72 + g) as f64 + faux, 0.14, tm, a);
            }
        }
        b += par;
    }
    if niv != Niveau::Propre {
        let fort = if niv == Niveau::Charge { 1.0 } else { 0.55 };
        for b in 0..nb {
            let i0 = ((debut + b as f64 * per) * SR) as usize;
            let mut ph = 0.0;
            for i in 0..(0.22 * SR) as usize {
                let s = i as f64 / SR;
                ph += 2.0 * PI * (48.0 + 180.0 * (-s / 0.025).exp()) / SR;
                if let Some(o) = son.get_mut(i0 + i) {
                    *o += (fort * ph.sin() * (-s / 0.09).exp()) as f32;
                }
            }
            for (dec, tau, g) in [(0.5, 0.03, 0.35), if b % 2 == 1 { (0.0, 0.08, 0.6) } else { (0.0, 0.01, 0.1) }] {
                let i1 = ((debut + (b as f64 + dec) * per) * SR) as usize;
                for i in 0..(0.25 * SR) as usize {
                    if let Some(o) = son.get_mut(i1 + i) {
                        *o += (fort * g * (a.u() * 2.0 - 1.0) * (-(i as f64) / SR / tau).exp()) as f32;
                    }
                }
            }
        }
    }
    if niv == Niveau::Charge {
        for o in son.iter_mut() {
            *o = ((*o as f64 * 1.8 + (a.u() * 2.0 - 1.0) * 0.03).tanh() * 0.8) as f32;
        }
    }
    Morceau { son, tonique, mineur, bpm, accords }
}

#[derive(Default, Debug, Clone)]
pub struct Bilan {
    pub n: usize,
    pub tonalite: usize,
    pub relative: usize,
    pub ton_sur: (usize, usize), // (annoncées sûres, dont justes)
    pub tempo: usize,            // au double ou à la moitié près
    pub temps: f64,              // secondes d'accords
    pub juste: f64,
    pub sur: (f64, f64), // secondes annoncées sûres, dont justes
}
impl Bilan {
    pub fn plus(&mut self, m: &Morceau, h: &Harmonie) {
        self.n += 1;
        if let Some(t) = &h.tonalite {
            let ok = t.tonique == m.tonique && t.mineur == m.mineur;
            let maj = |t: usize, m: bool| if m { (t + 3) % 12 } else { t };
            self.tonalite += ok as usize;
            self.relative += (!ok && maj(t.tonique, t.mineur) == maj(m.tonique, m.mineur)) as usize;
            self.ton_sur.0 += !t.douteux as usize;
            self.ton_sur.1 += (!t.douteux && ok) as usize;
        }
        self.tempo += [0.5, 1.0, 2.0].iter().any(|k| (h.bpm * k / m.bpm - 1.0).abs() < 0.01) as usize;
        // durée (par pas de 10 ms) où l'accord annoncé est le vrai
        for (d, f, r, mi) in &m.accords {
            let mut t = *d + 0.005;
            while t < *f {
                self.temps += 0.01;
                if let Some(a) = h.accords.iter().find(|a| a.debut <= t && t < a.fin) {
                    let ok = a.racine == Some(*r) && a.mineur == *mi;
                    self.juste += if ok { 0.01 } else { 0.0 };
                    if !a.douteux {
                        self.sur.0 += 0.01;
                        self.sur.1 += if ok { 0.01 } else { 0.0 };
                    }
                }
                t += 0.01;
            }
        }
    }
    pub fn ligne(&self) -> String {
        let p = |a: f64, b: f64| if b > 0.0 { format!("{:5.1} %", 100.0 * a / b) } else { "    —".into() };
        let n = self.n as f64;
        format!(
            "accords justes {} · annoncés sûrs {} du temps, dont justes {} | tonalité {} (+ relative {}) · sûre {}, dont justes {} | tempo {}",
            p(self.juste, self.temps), p(self.sur.0, self.temps), p(self.sur.1, self.sur.0),
            p(self.tonalite as f64, n), p(self.relative as f64, n), p(self.ton_sur.0 as f64, n), p(self.ton_sur.1 as f64, self.ton_sur.0 as f64), p(self.tempo as f64, n)
        )
    }
}

/// `n` morceaux par niveau, répartis sur les cœurs
pub fn banc(graine: u64, n: usize, niv: Niveau, fils: usize) -> Bilan {
    let l: Vec<Bilan> = std::thread::scope(|s| {
        let h: Vec<_> = (0..fils)
            .map(|f| {
                s.spawn(move || {
                    let mut b = Bilan::default();
                    for i in (f..n).step_by(fils) {
                        let m = compose(&mut Alea(graine * 1_000_003 + i as u64 * 7919 + niv as u64), niv);
                        b.plus(&m, &analyse(&m.son, &m.son, SR, None).unwrap());
                    }
                    b
                })
            })
            .collect();
        h.into_iter().map(|h| h.join().unwrap()).collect()
    });
    l.into_iter().fold(Bilan::default(), |a, b| Bilan {
        n: a.n + b.n,
        tonalite: a.tonalite + b.tonalite,
        relative: a.relative + b.relative,
        ton_sur: (a.ton_sur.0 + b.ton_sur.0, a.ton_sur.1 + b.ton_sur.1),
        tempo: a.tempo + b.tempo,
        temps: a.temps + b.temps,
        juste: a.juste + b.juste,
        sur: (a.sur.0 + b.sur.0, a.sur.1 + b.sur.1),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// suite jouée au piano avec basse, quatre temps par accord, deux fois
    fn joue_suite(suite: &[(usize, bool)], ecart: f64) -> Vec<f32> {
        let mut a = Alea(7);
        let mut son = vec![0f32; (SR * (suite.len() as f64 * 4.0 + 0.5)) as usize];
        for (i, (r, m)) in suite.iter().chain(suite).enumerate() {
            for q in 0..4 {
                let t = i as f64 * 2.0 + q as f64 * 0.5;
                joue(&mut son, t, 0.5, (36 + r) as f64 + ecart, 0.25, 0, &mut a);
                for iv in [0, if *m { 3 } else { 4 }, 7] {
                    joue(&mut son, t, 0.5, (55 + (r + iv + 5) % 12) as f64 + ecart, 0.16, 2, &mut a);
                }
            }
        }
        son
    }
    fn suite_lue(h: &Harmonie) -> Vec<(usize, bool)> {
        h.accords.iter().filter_map(|a| a.racine.map(|r| (r, a.mineur))).collect()
    }

    #[test]
    fn les_24_tonalites() {
        for t in 0..12 {
            for mineur in [false, true] {
                let s: Vec<(usize, bool)> = [(0, mineur), (5, mineur), (7, false), (0, mineur)].iter().map(|(d, m)| ((t + d) % 12, *m)).collect();
                let son = joue_suite(&s, 0.0);
                let h = analyse(&son, &son, SR, Some(120.0)).unwrap();
                let k = h.tonalite.as_ref().unwrap();
                assert_eq!((k.tonique, k.mineur), (t, mineur), "{h:?}");
                // la tonique de fin et celle de la reprise se touchent : un seul accord
                let mut attendu: Vec<_> = s.iter().chain(&s).cloned().collect();
                attendu.dedup();
                assert_eq!(suite_lue(&h), attendu, "tonique {t} mineur {mineur}");
                for (a, d) in h.accords.iter().filter(|a| a.racine.is_some()).zip([0.0, 2.0, 4.0, 6.0, 10.0, 12.0, 14.0]) {
                    assert!((a.debut - d).abs() < 0.1, "accord à {:.2} s au lieu de {d}", a.debut);
                }
            }
        }
    }

    #[test]
    fn instrument_desaccorde() {
        for e in [-0.35, 0.3] {
            let son = joue_suite(&[(9, true), (5, false), (0, false), (7, false)], e);
            let h = analyse(&son, &son, SR, Some(120.0)).unwrap();
            assert!((h.accordage - e * 100.0).abs() < 8.0, "accordage {}", h.accordage);
            assert_eq!(suite_lue(&h)[..4], [(9, true), (5, false), (0, false), (7, false)]);
        }
    }

    /// rien à reconnaître : ni accord ni tonalité annoncés comme sûrs
    #[test]
    fn doute_quand_il_faut() {
        let mut a = Alea(3);
        let n = (SR * 16.0) as usize;
        let bruit: Vec<f32> = (0..n).map(|_| (a.u() - 0.5) as f32).collect();
        // une seule note, puis une quinte sans tierce : majeur ou mineur, on ne peut pas savoir
        let mut note = vec![0f32; n];
        let mut quinte = vec![0f32; n];
        // kick accordé sur chaque temps
        let mut kick = vec![0f32; n];
        for q in 0..32 {
            joue(&mut note, q as f64 * 0.5, 0.45, 57.0, 0.3, 1, &mut a);
            for k in [45.0, 52.0, 57.0] {
                joue(&mut quinte, q as f64 * 0.5, 0.45, k, 0.2, 1, &mut a);
            }
            joue(&mut kick, q as f64 * 0.5, 0.4, 31.0, 0.8, 0, &mut a);
        }
        kick.iter_mut().for_each(|v| *v = (*v * 6.0).tanh());
        for (nom, x) in [("bruit", bruit), ("note", note), ("quinte", quinte), ("kick", kick)] {
            let h = analyse(&x, &x, SR, Some(120.0)).unwrap();
            assert!(h.tonalite.as_ref().map_or(true, |t| t.douteux), "{nom} : {h:?}");
            assert!(h.accords.iter().all(|a| a.racine.is_none() || a.douteux), "{nom} : {h:?}");
        }
    }

    fn taux(niv: Niveau, accords: f64, tonalite: f64) {
        let b = banc(11, 12, niv, 2);
        println!("{niv:?} {}", b.ligne());
        assert!(b.juste / b.temps > accords, "{}", b.ligne());
        assert!(b.sur.1 / b.sur.0 > 0.93, "{}", b.ligne());
        assert!(b.tonalite as f64 / b.n as f64 >= tonalite, "{}", b.ligne());
    }
    #[test]
    fn banc_propre() {
        taux(Niveau::Propre, 0.93, 0.75);
    }
    #[test]
    fn banc_batterie() {
        taux(Niveau::Batterie, 0.93, 0.75);
    }
    #[test]
    fn banc_charge() {
        taux(Niveau::Charge, 0.88, 0.75);
    }
}
