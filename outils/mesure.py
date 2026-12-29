#!/usr/bin/env python3
"""Mesure un morceau (WAV, MP3, FLAC…) : niveau perçu (LUFS, norme BS.1770), crête réelle, écrêtage, équilibre du spectre.

usage : mesure.py fichier… [--json] [--image sortie.png] [--sections "Intro:0,Drop:64.2"]
Avec --sections (début en secondes), chaque partie est mesurée à part.
"""
import json, subprocess, sys
import numpy as np
from scipy import signal

SR = 48000
BANDES = [("sub 20-60", 20, 60), ("grave 60-150", 60, 150), ("bas-méd 150-500", 150, 500), ("médium 500-2k", 500, 2000), ("présence 2k-6k", 2000, 6000), ("aigu 6k-16k", 6000, 16000)]


def lire(f):
    b = subprocess.run(["ffmpeg", "-v", "error", "-i", f, "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"], capture_output=True, check=True).stdout
    return np.frombuffer(b, np.float32).reshape(-1, 2)


def db(x):
    return float(20 * np.log10(max(float(x), 1e-9)))


def puissances(x):
    """puissance pondérée K par blocs de 400 ms, un tous les 100 ms"""
    y = signal.lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585], x, axis=0)
    y = signal.lfilter([1, -2, 1], [1, -1.99004745483398, 0.99007225036621], y, axis=0)
    c = np.concatenate([[0], np.cumsum((y.astype(np.float64) ** 2).sum(1))])
    n, h = int(0.4 * SR), int(0.1 * SR)
    d = np.arange(0, max(len(x) - n, 1), h)
    return (c[np.minimum(d + n, len(x))] - c[d]) / n


def lufs(x):
    p = puissances(x)
    l = -0.691 + 10 * np.log10(p + 1e-12)
    g = p[l > -70]
    if not len(g):
        return -120.0
    seuil = -0.691 + 10 * np.log10(g.mean()) - 10
    return float(-0.691 + 10 * np.log10(p[(l > -70) & (l > seuil)].mean()))


def mesure(x):
    crete = np.abs(x).max()
    vraie = max(np.abs(signal.resample_poly(x[a:a + SR * 10], 4, 1, axis=0)).max() for a in range(0, len(x), SR * 10))
    rms = np.sqrt((x.astype(np.float64) ** 2).mean())
    m = x.mean(1)
    f, p = signal.welch(m, SR, nperseg=8192)
    tot = p[(f >= 20) & (f < 16000)].sum() + 1e-20
    # écrêtage : au moins 4 échantillons de suite collés au plafond
    plat = (np.abs(x) > crete * 0.9995).astype(np.int8)
    suite = plat[3:] & plat[2:-1] & plat[1:-2] & plat[:-3]
    g, d = x[:, 0], x[:, 1]
    corr = float((g * d).mean() / (np.sqrt((g ** 2).mean() * (d ** 2).mean()) + 1e-12))
    return {
        "duree": round(len(x) / SR, 1), "lufs": round(lufs(x), 1), "crete": round(db(crete), 2), "crete_vraie": round(db(vraie), 2),
        "facteur_crete": round(db(crete) - db(rms), 1), "plat_pour_mille": round(float(suite.mean()) * 1000, 2), "continu": round(float(m.mean()), 4), "correlation": round(corr, 2),
        "spectre": {n: round(10 * float(np.log10(p[(f >= a) & (f < b)].sum() / tot + 1e-12)), 1) for n, a, b in BANDES},
    }


def dire(nom, r):
    print(f"{nom:<26} {r['duree']:6.1f} s  {r['lufs']:6.1f} LUFS  crête {r['crete']:5.2f} (vraie {r['crete_vraie']:5.2f})  c/eff {r['facteur_crete']:4.1f} dB  plat {r['plat_pour_mille']:5.2f}‰  G/D {r['correlation']:4.2f}  | "
          + "  ".join(f"{v:5.1f}" for v in r["spectre"].values()))


def image(x, sortie, titre, sections):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    fig, (a, b) = plt.subplots(2, 1, figsize=(16, 8), sharex=True, height_ratios=[1, 2], facecolor="#111318", layout="constrained")
    m = x.mean(1)
    n = max(len(m) // 3000, 1)
    y = m[: len(m) // n * n].reshape(-1, n)
    t = np.arange(len(y)) * n / SR
    a.fill_between(t, y.min(1), y.max(1), color="#ff5a3c", lw=0)
    a.set_ylim(-1, 1)
    f, tt, s = signal.spectrogram(signal.resample_poly(m, 2, 3), SR * 2 / 3, nperseg=4096, noverlap=0)
    b.pcolormesh(tt, f[1:], 10 * np.log10(s[1:] + 1e-12), cmap="magma", vmin=-100, vmax=-30, shading="auto", rasterized=True)
    b.set_yscale("log"); b.set_ylim(25, 16000)
    for ax in (a, b):
        ax.set_facecolor("#111318"); ax.tick_params(colors="#cfd5de")
        for nom, d in sections:
            ax.axvline(d, color="#7fd6ff", lw=0.8)
    for nom, d in sections:
        a.text(d, 1.03, " " + nom, color="#7fd6ff", fontsize=9)
    a.set_title(titre, color="#ffffff", pad=18); b.set_xlabel("secondes", color="#cfd5de"); b.set_ylabel("Hz", color="#cfd5de")
    fig.savefig(sortie, dpi=80); plt.close(fig)


def main(args):
    def option(n):
        if n in args:
            i = args.index(n); v = args[i + 1]; del args[i:i + 2]; return v
    sortie, sec = option("--image"), option("--sections")
    sec = [(s.rsplit(":", 1)[0], float(s.rsplit(":", 1)[1])) for s in sec.split(",")] if sec else []
    js = "--json" in args
    fichiers = [a for a in args if a != "--json"]
    if not fichiers or "--help" in args:
        print(__doc__); return
    tout = {}
    if not js:
        print(" " * 107 + "| " + " / ".join(n for n, _, _ in BANDES) + "  (dB du total)")
    for f in fichiers:
        x = lire(f)
        r = mesure(x)
        r["sections"] = {}
        if not js:
            dire(f.rsplit("/", 1)[-1][:26], r)
        for i, (n, d) in enumerate(sec):
            fin = sec[i + 1][1] if i + 1 < len(sec) else len(x) / SR
            r["sections"][n] = mesure(x[int(d * SR):int(fin * SR)])
            if not js:
                dire("  " + n, r["sections"][n])
        tout[f] = r
        if sortie:
            image(x, sortie, f.rsplit("/", 1)[-1], sec)
    if js:
        print(json.dumps(tout, ensure_ascii=False))


main(sys.argv[1:])
