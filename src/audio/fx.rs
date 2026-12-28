// Effets des pistes du mixeur : EQ, filtre, distorsion, compresseur, delay, reverb, limiteur.
// Les paramètres sont un tableau de 8 nombres (sens selon l'effet, voir ui/js/instruments.js -> FX).
use super::dsp::*;

pub const EQ: u8 = 0;
pub const FILTER: u8 = 1;
pub const DIST: u8 = 2;
pub const COMP: u8 = 3;
pub const DELAY: u8 = 4;
pub const REVERB: u8 = 5;
pub const LIMIT: u8 = 6;
pub const PUMP: u8 = 7;
pub const VOWEL: u8 = 8;

pub fn kind_of(s: &str) -> Option<u8> {
    Some(match s {
        "eq" => EQ,
        "filter" => FILTER,
        "dist" => DIST,
        "comp" => COMP,
        "delay" => DELAY,
        "reverb" => REVERB,
        "limiter" => LIMIT,
        "pump" => PUMP,
        "vowel" => VOWEL,
        _ => return None,
    })
}

pub struct Ctx {
    pub sr: f32,
    pub bpm: f32,
    /// pistes dont un instrument vient de démarrer une note à cet échantillon (bit i = piste i)
    pub hits: u16,
}

/// formants (Hz) des voyelles a, é, i, o, ou et leur niveau
const VOIX: [[(f32, f32); 3]; 5] = [
    [(800.0, 1.0), (1200.0, 0.8), (2700.0, 0.5)],
    [(420.0, 1.0), (2000.0, 0.7), (2700.0, 0.5)],
    [(300.0, 1.0), (2300.0, 0.7), (3100.0, 0.6)],
    [(500.0, 1.0), (850.0, 0.8), (2600.0, 0.3)],
    [(330.0, 1.0), (720.0, 0.6), (2400.0, 0.2)],
];

#[derive(Default)]
pub struct Freeverb {
    combs: Vec<(Vec<f32>, usize, f32)>, // tampon, index, mémoire du filtre
    aps: Vec<(Vec<f32>, usize)>,
}
impl Freeverb {
    fn new(sr: f32, spread: usize) -> Self {
        let k = sr / 44100.0;
        let c = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
        let a = [556, 441, 341, 225];
        Freeverb {
            combs: c.iter().map(|&n| (vec![0.0; ((n + spread) as f32 * k) as usize + 1], 0, 0.0)).collect(),
            aps: a.iter().map(|&n| (vec![0.0; ((n + spread) as f32 * k) as usize + 1], 0)).collect(),
        }
    }
    #[inline]
    fn run(&mut self, x: f32, fb: f32, damp: f32) -> f32 {
        let mut out = 0.0;
        for (buf, i, st) in self.combs.iter_mut() {
            let y = buf[*i];
            *st = y * (1.0 - damp) + *st * damp;
            buf[*i] = x + *st * fb;
            *i += 1;
            if *i >= buf.len() {
                *i = 0;
            }
            out += y;
        }
        for (buf, i) in self.aps.iter_mut() {
            let b = buf[*i];
            buf[*i] = out + b * 0.5;
            out = b - out;
            *i += 1;
            if *i >= buf.len() {
                *i = 0;
            }
        }
        out
    }
}

#[derive(Default)]
pub struct State {
    bq: [Biquad; 6],
    svf: [Svf; 2],
    tone: [OnePole; 2],
    env: f32,
    gain: f32,
    buf_l: Vec<f32>,
    buf_r: Vec<f32>,
    w: usize,
    fb_lp: [OnePole; 2],
    fb_hp: [OnePole; 2],
    rv: Vec<Freeverb>,
    dsmooth: Smooth,
    sur4: [Sur4; 2],
    form: [Svf; 6],
    phase: f32,
    /// coefficients recalculés seulement quand un réglage change
    c: [f32; 4],
    n: u32,
}

pub struct Fx {
    pub id: u32,
    pub kind: u8,
    pub on: bool,
    pub p: [f32; 8],
    last: [f32; 8],
    last_sr: f32,
    pub st: State,
}

impl Fx {
    /// `alloc` = false : pas de tampons (l'état sera repris de l'effet déjà en place dans le fil audio)
    pub fn new(id: u32, kind: u8, on: bool, p: [f32; 8], sr: f32, alloc: bool) -> Fx {
        let mut st = State { gain: 1.0, env: if kind == PUMP { 1e6 } else { 0.0 }, ..Default::default() };
        if alloc {
            match kind {
                DELAY => {
                    let n = (sr * 4.0) as usize;
                    st.buf_l = vec![0.0; n];
                    st.buf_r = vec![0.0; n];
                }
                REVERB => st.rv = vec![Freeverb::new(sr, 0), Freeverb::new(sr, 23)],
                _ => {}
            }
        }
        Fx { id, kind, on, p, last: [f32::NAN; 8], last_sr: 0.0, st }
    }

    pub fn has_buffers(&self) -> bool {
        match self.kind {
            DELAY => !self.st.buf_l.is_empty(),
            REVERB => !self.st.rv.is_empty(),
            _ => true,
        }
    }
    /// rattrape `n` échantillons de silence non calculés (l'arrondi du delay dépend de sa position)
    pub fn saute(&mut self, n: usize) {
        if self.on && !self.st.buf_l.is_empty() {
            self.st.w = (self.st.w + n) % self.st.buf_l.len();
        }
    }
    pub fn mark_dirty(&mut self) {
        self.last = [f32::NAN; 8];
    }

    fn update(&mut self, sr: f32) {
        if self.last == self.p && self.last_sr == sr {
            return;
        }
        self.last = self.p;
        self.last_sr = sr;
        let p = self.p;
        match self.kind {
            EQ => {
                for c in 0..2 {
                    self.st.bq[c * 3].set(BqKind::LowShelf, 110.0, 0.7, p[0], sr);
                    self.st.bq[c * 3 + 1].set(BqKind::Peak, p[2].max(100.0), 0.9, p[1], sr);
                    self.st.bq[c * 3 + 2].set(BqKind::HighShelf, 7000.0, 0.7, p[3], sr);
                }
            }
            DIST => self.st.c = [db(p[0]), db(p[4]), 0.0, 0.0],
            COMP => {
                let k = |t: f32| 1.0 - (-1.0 / (t.max(0.1) * 0.001 * sr)).exp();
                self.st.c = [k(p[2]), k(p[3]), 0.0, 0.0];
            }
            LIMIT => self.st.c = [db(p[2]), db(p[0].min(0.0)), 1.0 - (-1.0 / (p[1].max(1.0) * 0.001 * sr)).exp(), 0.0],
            PUMP => self.st.c = [1.0 - (-1.0 / (0.0015 * sr)).exp(), 0.0, 0.0, 0.0],
            _ => {}
        }
    }

    #[inline]
    pub fn process(&mut self, l: f32, r: f32, cx: &Ctx) -> (f32, f32) {
        if !self.on || !self.has_buffers() {
            return (l, r);
        }
        self.update(cx.sr);
        let p = self.p;
        let sr = cx.sr;
        let st = &mut self.st;
        match self.kind {
            EQ => {
                let mut a = st.bq[0].run(l);
                a = st.bq[1].run(a);
                a = st.bq[2].run(a);
                let mut b = st.bq[3].run(r);
                b = st.bq[4].run(b);
                b = st.bq[5].run(b);
                (a, b)
            }
            FILTER => {
                let fc = st.dsmooth.run(p[1], 0.002);
                let (a1, b1, c1) = st.svf[0].run(l, fc, p[2], sr);
                let (a2, b2, c2) = st.svf[1].run(r, fc, p[2], sr);
                let (yl, yr) = match p[0] as u8 {
                    1 => (c1, c2),
                    2 => (b1, b2),
                    _ => (a1, a2),
                };
                let m = p[3];
                (l + (yl - l) * m, r + (yr - r) * m)
            }
            DIST => {
                let g = st.c[0];
                let k = p[1] as u8;
                let out = st.c[1];
                if p[5] > 0.5 {
                    let m = p[3];
                    let yl = st.sur4[0].run(l, sr, |x| x + (shape(k, x * g) - x) * m);
                    let yr = st.sur4[1].run(r, sr, |x| x + (shape(k, x * g) - x) * m);
                    return (st.tone[0].lp(yl, p[2], sr) * out, st.tone[1].lp(yr, p[2], sr) * out);
                }
                let yl = st.tone[0].lp(shape(k, l * g), p[2], sr);
                let yr = st.tone[1].lp(shape(k, r * g), p[2], sr);
                let m = p[3];
                ((l + (yl - l) * m) * out, (r + (yr - r) * m) * out)
            }
            COMP => {
                let x = l.abs().max(r.abs());
                let xd = to_db(x);
                let over = (xd - p[0]).max(0.0);
                let red = over - over / p[1].max(1.0);
                let k = if red > st.env { st.c[0] } else { st.c[1] };
                st.env += (red - st.env) * k;
                let g = db(-st.env + p[4]);
                (l * g, r * g)
            }
            DELAY => {
                // temps en doubles-croches (1/16), calé sur le tempo
                let step = 60.0 / cx.bpm.max(20.0) / 4.0;
                let target = (p[0].max(0.25) * step * sr).min(st.buf_l.len() as f32 - 2.0);
                let d = st.dsmooth.run(target, 0.0005);
                let n = st.buf_l.len();
                let rp = (st.w as f32 + n as f32 - d) % n as f32;
                let i = rp as usize;
                let f = rp - i as f32;
                let j = (i + 1) % n;
                let dl = st.buf_l[i] + (st.buf_l[j] - st.buf_l[i]) * f;
                let dr = st.buf_r[i] + (st.buf_r[j] - st.buf_r[i]) * f;
                let fb = p[1].clamp(0.0, 0.95);
                let ml = st.fb_hp[0].hp(st.fb_lp[0].lp(dl, p[4].max(500.0), sr), 120.0, sr);
                let mr = st.fb_hp[1].hp(st.fb_lp[1].lp(dr, p[4].max(500.0), sr), 120.0, sr);
                if p[3] > 0.5 {
                    // ping-pong : l'écho passe d'un côté à l'autre
                    st.buf_l[st.w] = (l + r) * 0.5 + mr * fb;
                    st.buf_r[st.w] = ml * fb;
                } else {
                    st.buf_l[st.w] = l + ml * fb;
                    st.buf_r[st.w] = r + mr * fb;
                }
                st.w = (st.w + 1) % n;
                let m = p[2];
                (l + dl * m, r + dr * m)
            }
            REVERB => {
                let fb = 0.7 + p[0].clamp(0.0, 1.0) * 0.28;
                let damp = p[1].clamp(0.0, 1.0) * 0.4;
                let x = (l + r) * 0.015;
                let a = st.rv[0].run(x, fb, damp);
                let b = st.rv[1].run(x, fb, damp);
                let w = p[3].clamp(0.0, 1.0);
                let wl = a * (0.5 + w * 0.5) + b * (0.5 - w * 0.5);
                let wr = b * (0.5 + w * 0.5) + a * (0.5 - w * 0.5);
                let m = p[2];
                (l * (1.0 - m * 0.5) + wl * m * 3.0, r * (1.0 - m * 0.5) + wr * m * 3.0)
            }
            LIMIT => {
                let g_in = st.c[0];
                let ceil = st.c[1];
                let (l, r) = (l * g_in, r * g_in);
                let x = l.abs().max(r.abs());
                let target = if x > ceil { ceil / x } else { 1.0 };
                if target < st.gain {
                    st.gain = target;
                } else {
                    let k = st.c[2];
                    st.gain += (target - st.gain) * k;
                }
                ((l * st.gain).clamp(-ceil, ceil), (r * st.gain).clamp(-ceil, ceil))
            }
            PUMP => {
                // le volume plonge à chaque note de la piste choisie, puis remonte (st.env = temps depuis la note)
                if cx.hits >> (p[0] as u32).min(15) & 1 == 1 {
                    st.env = 0.0;
                }
                let x = (st.env / (p[2].max(5.0) * 0.001)).min(1.0);
                st.env += 1.0 / sr;
                let monte = x.powf(p[3].clamp(0.2, 6.0));
                let g = st.dsmooth.run(1.0 - p[1].clamp(0.0, 1.0) * (1.0 - monte), st.c[0]);
                (l * g, r * g)
            }
            VOWEL => {
                // trois résonances placées comme celles d'une bouche ; la voyelle peut aller et venir en rythme
                let mut v = p[0];
                if p[4] > 0.01 {
                    let pas = 60.0 / cx.bpm.max(20.0) / 4.0;
                    st.phase = (st.phase + 1.0 / (p[3].max(0.25) * pas * sr)) % 1.0;
                    v += p[4] * (0.5 - 0.5 * (st.phase * TAU).cos());
                }
                let v = st.dsmooth.run(v.clamp(0.0, 4.0), 0.004);
                // la bouche bouge lentement : ses résonances sont replacées tous les 16 échantillons
                if st.n % 16 == 0 {
                    st.gain = v;
                }
                st.n = st.n.wrapping_add(1);
                let v = st.gain;
                let (i, f) = ((v as usize).min(3), v - (v as usize).min(3) as f32);
                let q = 0.72 + 0.25 * p[1].clamp(0.0, 1.0);
                let k = 2.0 - 1.96 * q;
                let (mut yl, mut yr) = (0.0, 0.0);
                for n in 0..3 {
                    let (a, b) = (VOIX[i][n], VOIX[i + 1][n]);
                    let fc = a.0 * (b.0 / a.0).powf(f);
                    let g = (a.1 + (b.1 - a.1) * f) * k * 2.2;
                    yl += st.form[n].run(l, fc, q, sr).1 * g;
                    yr += st.form[n + 3].run(r, fc, q, sr).1 * g;
                }
                let m = p[2];
                (l + (yl - l) * m, r + (yr - r) * m)
            }
            _ => (l, r),
        }
    }
}

/// limiteur de sortie (toujours actif sur le master) : -0,3 dB, relâchement 60 ms
pub struct MasterLimiter {
    gain: f32,
}
impl MasterLimiter {
    pub fn new() -> Self {
        MasterLimiter { gain: 1.0 }
    }
    #[inline]
    pub fn run(&mut self, l: f32, r: f32, sr: f32) -> (f32, f32) {
        let ceil = 0.966;
        let x = l.abs().max(r.abs());
        let target = if x > ceil { ceil / x } else { 1.0 };
        if target < self.gain {
            self.gain = target;
        } else {
            self.gain += (target - self.gain) * (1.0 - (-1.0 / (0.06 * sr)).exp());
        }
        let l = (l * self.gain).clamp(-1.0, 1.0);
        let r = (r * self.gain).clamp(-1.0, 1.0);
        if l.is_finite() && r.is_finite() {
            (l, r)
        } else {
            self.gain = 1.0;
            (0.0, 0.0)
        }
    }
}
