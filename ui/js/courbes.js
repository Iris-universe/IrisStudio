// Courbes d'automatisation : un réglage (volume, filtre, effet…) qui bouge tout seul pendant le morceau.
// Dessinées sous la playlist, même échelle de temps ; le moteur les applique en mode MORCEAU (src/song.rs, Auto).
import { BAR, PPQ, addAuto } from './project.js';
import { FX, PARAMS } from './instruments.js';
import { fmt, volDb } from './widgets.js';

/** réglages de synthé que le moteur sait faire bouger (= SYNTH_AUTO dans src/song.rs) */
const SYNTH_AUTO = ['cut', 'res', 'drive', 'lfo_rate', 'lfo_cut', 'lfo_pitch', 'det', 'noise', 'pw'];
const VOL = { label: 'Volume', min: 0, max: 1, def: 0.8, fader: true }, PAN = { label: 'Pan', min: -1, max: 1, def: 0 };
export const HW = 120;
const PETITE = 30, GRANDE = 104, MARGE = 9;

// ------------------------------------------------------------ cibles
export const memeCible = (a, b) => a.type === b.type && (a.type === 'mix' ? a.i === b.i && a.k === b.k : a.id === b.id && (a.type === 'fx' ? a.p === b.p : a.k === b.k));
export const courbeDe = (p, cible) => (p.playlist.autos || []).find((a) => memeCible(a.cible, cible));

/** ce que vise une cible : { spec, val (réglage du projet), nom, ou, col } ; null si l'instrument ou l'effet n'existe plus */
export function viser(p, c) {
  const piste = (i) => (i ? `piste ${i} · ${p.mixer[i].name}` : 'master');
  if (c.type === 'mix') {
    const m = p.mixer[c.i]; if (!m) return null;
    return { spec: c.k === 'pan' ? PAN : VOL, val: c.k === 'pan' ? m.pan : m.vol, nom: c.i ? m.name : 'Master', ou: piste(c.i), col: '#7fd6ff' };
  }
  if (c.type === 'fx') {
    const i = p.mixer.findIndex((m) => m.fx.some((f) => f.id === c.id)); if (i < 0) return null;
    const f = p.mixer[i].fx.find((x) => x.id === c.id), spec = FX[f.type]?.params.find((s) => s.idx === c.p);
    return spec ? { spec, val: f.p[c.p], nom: i ? p.mixer[i].name : 'Master', ou: `${FX[f.type].label}, ${piste(i)}`, col: '#ffb37a' } : null;
  }
  const ch = p.channels.find((x) => x.id === c.id); if (!ch) return null;
  if (c.k === 'vol') return { spec: VOL, val: ch.vol, nom: ch.name, ou: 'canal', col: ch.color };
  const spec = ch.type === 'synth' && SYNTH_AUTO.includes(c.k) && PARAMS.synth.find((s) => s.id === c.k);
  return spec ? { spec, val: ch.params[c.k] ?? spec.def, nom: ch.name, ou: 'synthé', col: ch.color } : null;
}

/** toutes les cibles possibles, rangées par endroit : [{ nom, cibles: [{ nom, cible }] }] */
export function ciblesPossibles(p) {
  const out = [];
  p.mixer.forEach((m, i) => {
    if (i && !m.fx.length && !p.channels.some((c) => c.ins === i)) return;
    const l = [{ nom: 'Volume', cible: { type: 'mix', i, k: 'vol' } }, { nom: 'Pan', cible: { type: 'mix', i, k: 'pan' } }];
    for (const f of m.fx) for (const s of FX[f.type]?.params || []) if (!s.choices) l.push({ nom: `${FX[f.type].label} : ${s.label}`, cible: { type: 'fx', id: f.id, p: s.idx } });
    out.push({ nom: i ? `Mixeur ${i} · ${m.name}` : 'Master', cibles: l });
  });
  for (const ch of p.channels) if (ch.type === 'synth') out.push({ nom: `Synthé · ${ch.name}`, cibles: SYNTH_AUTO.map((k) => ({ nom: PARAMS.synth.find((s) => s.id === k).label, cible: { type: 'canal', id: ch.id, k } })) });
  return out;
}

const texte = (s, v) => (s.fader ? (v > 0.0001 ? `${volDb(v) > 0 ? '+' : ''}${volDb(v).toFixed(1)} dB` : 'muet') : fmt({ ...s, int: false }, v));

/** valeur d'une courbe au tick t (même calcul que Auto::val dans src/song.rs) */
export function valeur(a, t) {
  const pts = a.pts; let i = 0;
  while (i < pts.length && pts[i][0] <= t) i++;
  if (!i) return pts[0][1];
  const p = pts[i - 1], q = pts[i]; if (!q) return p[1];
  const f = (t - p[0]) / Math.max(1e-9, q[0] - p[0]);
  return a.courbe === 'log' && p[1] > 0 && q[1] > 0 ? p[1] * (q[1] / p[1]) ** f : p[1] + (q[1] - p[1]) * f;
}

/** crée (ou retrouve) la courbe d'un réglage et l'affiche dans la playlist */
export function automatiser(app, cible) {
  let a = courbeDe(app.p, cible);
  if (!a) {
    const v = viser(app.p, cible); if (!v) return null;
    app.store.change((p) => { a = addAuto(p, `${v.nom} : ${v.spec.label.toLowerCase()}`, cible, [[0, v.val]], v.spec.log ? 'log' : 'lin'); });
    app.mark('auto.add');
    app.toast('Courbe ajoutée sous la playlist : clique dans sa ligne pour poser des points.', 5000);
  }
  app.show('playlist');
  app.playlist.courbes.montrer(a.id);
  return a;
}

/** clic droit sur un potard ou un fader : en faire une courbe */
export function automatisable(app, el, cible) {
  if (!viser(app.p, cible)) return el;
  const a = courbeDe(app.p, cible);
  el.classList.toggle('auto', !!a);
  el.title += a ? '\nUne courbe de la playlist bouge ce réglage pendant le morceau (clic droit : la voir).' : ' · clic droit = automatiser';
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault(); e.stopPropagation();
    app.menu(e.clientX, e.clientY, [{ label: courbeDe(app.p, cible) ? 'Voir sa courbe dans la playlist' : 'Automatiser : dessiner sa courbe dans la playlist', fn: () => automatiser(app, cible) }]);
  });
  return el;
}

// ------------------------------------------------------------ le panneau sous la playlist
export class Courbes {
  constructor(app, pl, el) {
    this.app = app; this.pl = pl; this.el = el;
    this.sel = null; this.sy = 0; this.ouvert = null; this.h = 236; this.survol = null;
    el.innerHTML = `<div class="ca-bord" title="Glisser : plus ou moins de place pour les courbes"></div>
      <div class="ca-head"><button class="ca-plie"></button><button class="ca-plus" data-ctl="auto-add" title="Choisir un réglage à faire bouger pendant le morceau">＋ Courbe…</button>
      <span class="hint">Clic = poser un point · glisser = déplacer (Maj = fin, Alt = sans grille) · clic droit = effacer · double-clic = valeur exacte</span></div>
      <div class="ca-wrap" data-zone="courbes"><canvas></canvas></div>`;
    this.wrap = el.querySelector('.ca-wrap'); this.plie = el.querySelector('.ca-plie');
    this.c = el.querySelector('canvas'); this.g = this.c.getContext('2d');
    this.plie.onclick = () => { this.ouvert = !this.estOuvert(); this.render(); };
    el.querySelector('.ca-plus').onclick = (e) => this.menuAjout(e.clientX, e.clientY);
    const bord = el.querySelector('.ca-bord'); let d = null;
    bord.addEventListener('pointerdown', (e) => { bord.setPointerCapture(e.pointerId); d = { y: e.clientY, h: this.h }; });
    bord.addEventListener('pointermove', (e) => { if (d) { this.h = Math.max(90, Math.min(el.parentElement.clientHeight - 140, d.h + d.y - e.clientY)); this.render(); } });
    bord.addEventListener('pointerup', () => (d = null)); bord.addEventListener('pointercancel', () => (d = null));
    new ResizeObserver(() => this.resize()).observe(this.wrap);
    this.souris();
  }

  get autos() { return this.app.p.playlist.autos || []; }
  estOuvert() { return this.ouvert ?? this.autos.length > 0; }
  render() {
    const n = this.autos.length, o = this.estOuvert();
    this.plie.textContent = `${o ? '▾' : '▸'} Courbes${n ? ` (${n})` : ''}`;
    this.el.classList.toggle('plie', !o);
    this.el.style.height = o ? this.h + 'px' : '';
    if (!this.autos.some((a) => a.id === this.sel)) this.sel = this.autos[0]?.id ?? null;
    this.draw();
  }
  resize() {
    const r = this.wrap.getBoundingClientRect(); if (!r.width || !r.height) return;
    const dpr = devicePixelRatio || 1;
    this.W = r.width; this.H = r.height;
    this.c.width = r.width * dpr; this.c.height = r.height * dpr;
    this.c.style.width = r.width + 'px'; this.c.style.height = r.height + 'px';
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.borner(); this.draw();
  }
  montrer(id) {
    this.sel = id; this.ouvert = true; this.render(); this.resize();
    const l = this.lignes().find((x) => x.a.id === id);
    if (l && (l.y < 0 || l.y + l.h > this.H)) { this.sy += l.y; this.borner(); }
    this.draw();
  }

  lignes() {
    let y = -this.sy;
    return this.autos.map((a) => { const h = a.id === this.sel ? GRANDE : PETITE, l = { a, y, h }; y += h; return l; });
  }
  borner() { const tot = this.autos.reduce((s, a) => s + (a.id === this.sel ? GRANDE : PETITE), 0); this.sy = Math.max(0, Math.min(this.sy, tot - this.H)); }

  // valeur <-> hauteur dans la ligne ; axe logarithmique si la courbe l'est (ses segments restent droits)
  axe(a, s) { return a.courbe === 'log' && s.min > 0; }
  yv(l, s, v) {
    const m = l.h > PETITE ? MARGE : 4, n = this.axe(l.a, s) ? Math.log(v / s.min) / Math.log(s.max / s.min) : (v - s.min) / (s.max - s.min);
    return l.y + l.h - m - Math.max(0, Math.min(1, n)) * (l.h - 2 * m);
  }
  vy(l, s, y) {
    const n = Math.max(0, Math.min(1, (l.y + l.h - MARGE - y) / (l.h - 2 * MARGE)));
    return this.axe(l.a, s) ? s.min * (s.max / s.min) ** n : s.min + n * (s.max - s.min);
  }

  draw() {
    if (!this.W || !this.estOuvert() || this.pl.el.hidden) return;
    const g = this.g, W = this.W, H = this.H, pl = this.pl, p = this.app.p, joue = this.app.snap.playing && this.app.snap.song;
    g.fillStyle = '#15181d'; g.fillRect(0, 0, W, H);
    if (!this.autos.length) {
      g.fillStyle = '#8a94a3'; g.font = '13px Segoe UI';
      g.fillText('Aucune courbe. « ＋ Courbe… », ou clic droit sur un potard (synthé, effet) ou un fader du mixeur.', 14, 28);
      return;
    }
    for (const l of this.lignes()) {
      if (l.y > H || l.y + l.h < 0) continue;
      const a = l.a, v = viser(p, a.cible), sel = a.id === this.sel, vif = a.on !== false && v, col = vif ? v.col : '#5f6876';
      g.save(); g.beginPath(); g.rect(HW, l.y, W - HW, l.h - 1); g.clip();
      g.fillStyle = sel ? '#1f242d' : '#191d23'; g.fillRect(HW, l.y, W, l.h);
      const pas = pl.bw < 12 ? 16 : pl.bw < 24 ? 4 : 1, b0 = Math.floor(pl.sx / pl.bw / pas) * pas;
      for (let b = b0; pl.tx(b * BAR) < W; b += pas) { g.fillStyle = b % (pas * 4) === 0 ? '#3a4250' : '#262c35'; g.fillRect(Math.round(pl.tx(b * BAR)), l.y, 1, l.h); }
      for (const r of p.playlist.reperes || []) { g.fillStyle = 'rgba(127,214,255,.25)'; g.fillRect(pl.tx(r.t), l.y, 1, l.h); }
      if (v && a.pts.length) {
        const s = v.spec;
        if (sel && s.min < 0) { g.fillStyle = '#4a5464'; g.fillRect(HW, this.yv(l, s, 0), W, 1); }
        g.beginPath(); g.moveTo(HW - 1, this.yv(l, s, a.pts[0][1]));
        for (const [t, val] of a.pts) g.lineTo(pl.tx(t), this.yv(l, s, val));
        g.lineTo(Math.max(W + 1, pl.tx(a.pts.at(-1)[0])), this.yv(l, s, a.pts.at(-1)[1]));
        g.strokeStyle = col; g.lineWidth = sel ? 2 : 1.5; g.stroke();
        g.lineTo(Math.max(W + 1, pl.tx(a.pts.at(-1)[0])), l.y + l.h); g.lineTo(HW - 1, l.y + l.h); g.closePath();
        g.globalAlpha = sel ? 0.2 : 0.13; g.fillStyle = col; g.fill(); g.globalAlpha = 1; g.lineWidth = 1;
        if (sel) {
          a.pts.forEach(([t, val], i) => {
            const on = this.survol?.i === i;
            g.beginPath(); g.arc(pl.tx(t), this.yv(l, s, val), on ? 6 : 4, 0, 7);
            g.fillStyle = on ? '#fff' : '#15181d'; g.fill(); g.strokeStyle = col; g.lineWidth = 2; g.stroke(); g.lineWidth = 1;
          });
          const quoi = `${s.label} — ${v.ou}`; g.font = '11px Segoe UI';
          g.fillStyle = 'rgba(21,24,29,.8)'; g.fillRect(HW + 2, l.y + l.h - 18, g.measureText(quoi).width + 10, 15);
          g.fillStyle = '#aab3c0'; g.fillText(quoi, HW + 7, l.y + l.h - 7);
          this.bulle(l, s);
        }
        if (joue) { const x = pl.tx(this.app.snap.pos); g.beginPath(); g.arc(x, this.yv(l, s, valeur(a, this.app.snap.pos)), 3, 0, 7); g.fillStyle = '#fff'; g.fill(); }
      }
      if (joue) { g.fillStyle = '#ffb37a'; g.fillRect(pl.tx(this.app.snap.pos), l.y, 1.5, l.h); }
      g.restore();
      // en-tête : allumée ou non, nom, valeur, menu
      g.fillStyle = sel ? '#2a313c' : '#20252d'; g.fillRect(0, l.y, HW - 1, l.h - 1);
      if (sel) { g.fillStyle = '#ff8a3d'; g.fillRect(0, l.y, 3, l.h - 1); }
      g.fillStyle = vif ? '#2bd67b' : '#555'; g.beginPath(); g.arc(12, l.y + 15, 4, 0, 7); g.fill();
      g.save(); g.beginPath(); g.rect(20, l.y, HW - 36, l.h - 1); g.clip();
      g.font = '12px Segoe UI'; g.fillStyle = vif ? '#cfd5de' : '#777';
      this.couper(a.name, HW - 40, sel ? 4 : 1).forEach((t, i) => g.fillText(t, 22, l.y + 19 + i * 15));
      g.restore();
      g.fillStyle = '#8a94a3'; g.font = '13px Segoe UI'; g.fillText('⋯', HW - 15, l.y + 18);
      if (sel) {
        g.font = '11px Consolas, monospace'; g.fillStyle = v ? '#ffb37a' : '#ff8080';
        g.fillText(v ? texte(v.spec, joue && a.pts.length ? valeur(a, this.app.snap.pos) : v.val) : 'réglage retiré', 22, l.y + l.h - 10);
      }
    }
  }
  /** nom sur n lignes au plus, « … » si ça dépasse */
  couper(nom, w, n) {
    const g = this.g, out = [''];
    for (const mot of nom.split(' ')) {
      const essai = (out.at(-1) + ' ' + mot).trim();
      if (g.measureText(essai).width <= w || !out.at(-1)) out[out.length - 1] = essai; else out.push(mot);
    }
    const garde = out.slice(0, n);
    if (out.length > n || g.measureText(garde.at(-1)).width > w) { let t = n === 1 ? nom : garde.at(-1); while (t && g.measureText(t + '…').width > w) t = t.slice(0, -1); garde[garde.length - 1] = t.trimEnd() + '…'; }
    return garde;
  }
  bulle(l, s) {
    const o = this.survol; if (!o) return;
    const g = this.g, [t, v] = o.i != null ? l.a.pts[o.i] || [] : [o.t, o.v]; if (t == null) return;
    const x = this.pl.tx(t), y = this.yv(l, s, v);
    if (o.i == null) { g.beginPath(); g.arc(x, y, 4, 0, 7); g.strokeStyle = 'rgba(255,255,255,.45)'; g.stroke(); }
    const m = `${texte(s, v)} · mes. ${Math.floor(t / BAR) + 1}.${Math.floor((t % BAR) / PPQ) + 1}`;
    g.font = '11px Segoe UI'; const w = g.measureText(m).width + 10, bx = Math.max(HW + 2, Math.min(x + 10, this.W - w - 4)), by = y < l.y + 34 ? y + 10 : y - 26;
    g.fillStyle = 'rgba(8,10,13,.92)'; g.fillRect(bx, by, w, 17); g.fillStyle = '#fff'; g.fillText(m, bx + 5, by + 12);
  }

  // ------------------------------------------------------------ souris
  souris() {
    const c = this.c, app = this.app, pl = this.pl;
    let drag = null, pose = 0; // pose : dernier point ajouté (un double-clic dans le vide n'ouvre pas la saisie)
    const pos = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const ligne = (y) => this.lignes().find((l) => y >= l.y && y < l.y + l.h);
    const grille = (t, libre) => { const q = libre ? 1 : pl.bw < 24 ? BAR : PPQ; return Math.max(0, Math.round(t / q) * q); };
    const change = (fn) => { if (app.store.lastMerge) app.store.lastMergeT = performance.now(); app.store.change(fn, { merge: 'auto-drag', quiet: true }); };
    const pointA = (l, s, x, y) => {
      let best = null, bd = 10;
      l.a.pts.forEach(([t, v], i) => { const d = Math.hypot(pl.tx(t) - x, this.yv(l, s, v) - y); if (d < bd) { bd = d; best = i; } });
      return best;
    };
    const effacer = (l, i) => {
      if (l.a.pts.length < 2) { app.toast('Une courbe garde au moins un point. Pour la retirer : « ⋯ » à gauche.'); return; }
      change(() => l.a.pts.splice(i, 1)); this.survol = null; app.mark('auto.point'); this.draw();
    };
    // menu : au relâchement (l'appui ferme les menus ouverts, il refermerait celui-ci)
    const menuTete = (e) => { const [x, y] = pos(e), l = x < HW && ligne(y); if (l && (e.type === 'contextmenu' || x > HW - 20)) this.menuCourbe(l.a, e.clientX, e.clientY); };
    c.addEventListener('contextmenu', (e) => { e.preventDefault(); menuTete(e); });
    c.addEventListener('click', menuTete);
    c.addEventListener('pointerdown', (e) => {
      const [x, y] = pos(e), l = ligne(y); if (!l) return;
      if (x < HW) {
        if (e.button === 2 || x > HW - 20) return;
        if (x < 20) app.store.change(() => (l.a.on = l.a.on === false));
        else if (l.a.id !== this.sel) { this.sel = l.a.id; this.borner(); this.draw(); }
        return;
      }
      if (l.a.id !== this.sel) { this.sel = l.a.id; this.survol = null; this.borner(); this.draw(); return; } // d'abord agrandir, puis dessiner
      const v = viser(app.p, l.a.cible); if (!v) return;
      const s = v.spec; let i = pointA(l, s, x, y);
      app.store.lastMerge = null;
      c.setPointerCapture(e.pointerId);
      if (e.button === 2) { drag = { gomme: true, id: l.a.id }; if (i != null) effacer(l, i); return; }
      if (e.button !== 0) return;
      if (i == null) {
        const t = grille(pl.xt(x), e.altKey);
        i = l.a.pts.findIndex((q) => q[0] > t); if (i < 0) i = l.a.pts.length;
        change(() => l.a.pts.splice(i, 0, [t, this.vy(l, s, y)]));
        app.mark('auto.point'); pose = performance.now();
      }
      drag = { id: l.a.id, i, x, y, py: this.yv(l, s, l.a.pts[i][1]), px: pl.tx(l.a.pts[i][0]) };
      this.survol = { i }; this.draw();
    });
    c.addEventListener('pointermove', (e) => {
      const [x, y] = pos(e), l = drag ? this.lignes().find((k) => k.a.id === drag.id) : ligne(y);
      const v = l && viser(app.p, l.a.cible);
      if (!v || (!drag && (x < HW || l.a.id !== this.sel))) {
        c.style.cursor = l ? 'pointer' : 'default'; c.title = l && x < HW ? l.a.name : '';
        if (this.survol) { this.survol = null; this.draw(); }
        return;
      }
      c.title = '';
      const s = v.spec;
      if (!drag || drag.gomme) {
        const i = pointA(l, s, x, y);
        if (drag && i != null) return effacer(l, i);
        c.style.cursor = i != null ? 'grab' : 'crosshair';
        this.survol = i != null ? { i } : { t: grille(pl.xt(x), e.altKey), v: this.vy(l, s, y) };
        this.draw(); return;
      }
      const pts = l.a.pts, q = pts[drag.i]; if (!q) return;
      c.style.cursor = 'grabbing';
      let [t, val] = q;
      // on ne change que l'axe qu'on bouge vraiment : un point garde sa place exacte si on ne fait que le monter
      if (drag.hor ||= Math.abs(x - drag.x) > 5) t = Math.max(pts[drag.i - 1]?.[0] ?? 0, Math.min(pts[drag.i + 1]?.[0] ?? Infinity, grille(pl.xt(drag.px + x - drag.x), e.altKey)));
      if (drag.ver ||= Math.abs(y - drag.y) > 3) {
        drag.py += (y - (drag.ly ?? drag.y)) * (e.shiftKey ? 0.15 : 1); drag.ly = y;
        val = this.vy(l, s, drag.py);
      }
      if (t !== q[0] || val !== q[1]) { change(() => { q[0] = t; q[1] = val; }); app.mark('auto.point'); this.draw(); }
    });
    const fin = () => { if (drag) { drag = null; app.store.lastMerge = null; app.renderBar(); app.updateTitle(); } };
    c.addEventListener('pointerup', fin); c.addEventListener('pointercancel', fin);
    c.addEventListener('dblclick', (e) => {
      const [x, y] = pos(e), l = ligne(y), v = l && viser(app.p, l.a.cible);
      if (!v || l.a.id !== this.sel || x < HW || performance.now() - pose < 600) return;
      const i = pointA(l, v.spec, x, y); if (i != null) this.saisir(l.a, i, v.spec);
    });
    c.addEventListener('pointerleave', () => { if (!drag && this.survol) { this.survol = null; this.draw(); } });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) { this.survol = null; pl.molette(e, pos(e)[0]); } else { this.sy += e.deltaY; this.borner(); this.draw(); }
    }, { passive: false });
  }

  async saisir(a, i, s) {
    const t = await this.app.prompt(`${s.label}${s.fader ? ' (dB)' : s.unit ? ` (${s.unit})` : ` (de ${s.min} à ${s.max})`}`, s.fader ? volDb(a.pts[i][1]).toFixed(1) : String(+a.pts[i][1].toPrecision(4)));
    let n = t ? Number(t.replace(',', '.').replace('−', '-')) : NaN; if (!isFinite(n)) return;
    if (s.fader) n = 0.8 * 10 ** (n / 40);
    this.app.store.change(() => (a.pts[i][1] = Math.max(s.min, Math.min(s.max, n))));
  }

  // ------------------------------------------------------------ menus
  menuAjout(x, y) {
    const app = this.app;
    app.menu(x, y, [{ head: 'Faire bouger…' }, ...ciblesPossibles(app.p).map((o) => ({
      label: o.nom, fn: () => app.menu(x, y, [{ head: o.nom }, ...o.cibles.map((k) => ({ label: (courbeDe(app.p, k.cible) ? '✓ ' : '') + k.nom, fn: () => automatiser(app, k.cible) }))]),
    }))]);
  }
  menuCourbe(a, x, y) {
    const app = this.app, v = viser(app.p, a.cible);
    app.menu(x, y, [
      { label: a.on === false ? 'Rallumer la courbe' : 'Éteindre la courbe', fn: () => app.store.change(() => (a.on = a.on === false)) },
      { label: 'Renommer…', fn: async () => { const n = await app.prompt('Nom de la courbe', a.name); if (n) app.store.change(() => (a.name = n)); } },
      ...(v && v.spec.min > 0 ? [{ label: a.courbe === 'log' ? 'Progression régulière en Hz (linéaire)' : 'Progression à l\'oreille (logarithmique)', fn: () => app.store.change(() => (a.courbe = a.courbe === 'log' ? 'lin' : 'log')) }] : []),
      '-',
      { label: 'Supprimer la courbe', fn: () => app.store.change((p) => (p.playlist.autos = p.playlist.autos.filter((b) => b.id !== a.id))) },
    ]);
  }
}
