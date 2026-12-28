#![allow(dead_code)]
// Rendu sans fenêtre : le même moteur que l'appli (../src), sans Tauri ni carte son.
#[path = "moteur.rs"]
mod audio;
#[path = "../../src/decode.rs"]
mod decode;
#[path = "../../src/export.rs"]
mod export;
#[path = "../../src/song.rs"]
mod song;

use serde_json::Value;
use std::path::{Path, PathBuf};

fn rendre(p: &Value, sortie: &Path, motif: Option<u32>) -> Result<(f64, Vec<f32>), String> {
    let samples = song::Samples::default();
    export::render_stats(p, &samples, 48000.0, motif.is_none(), motif.unwrap_or(0), 2, sortie, |_| {})
}

fn lancer(args: &[String]) -> Result<(), String> {
    let (mut fichiers, mut motif, mut pistes) = (vec![], None, false);
    let mut it = args.iter();
    while let Some(a) = it.next() {
        match a.as_str() {
            "--motif" => motif = Some(it.next().and_then(|x| x.parse().ok()).ok_or("--motif attend un numéro")?),
            "--pistes" => pistes = true,
            _ => fichiers.push(a.clone()),
        }
    }
    let [projet, sortie] = &fichiers[..] else {
        return Err("usage : irisstudio-rendu projet.irisp sortie.wav [--motif N] [--pistes]\n  --pistes : ajoute un WAV par piste du mixeur, à côté de la sortie".into());
    };
    let p: Value = serde_json::from_slice(&std::fs::read(projet).map_err(|e| format!("{projet} : {e}"))?).map_err(|e| format!("{projet} : {e}"))?;
    let sortie = PathBuf::from(sortie);
    let t0 = std::time::Instant::now();
    let (duree, cretes) = rendre(&p, &sortie, motif)?;
    println!("{} : {duree:.1} s de musique en {:.1} s", sortie.display(), t0.elapsed().as_secs_f64());
    let nom = |i: usize| p.pointer(&format!("/mixer/{i}/name")).and_then(|x| x.as_str()).unwrap_or("?").to_string();
    for (i, c) in cretes.iter().enumerate().filter(|(_, c)| **c > 0.0) {
        println!("  {i:2} {:<20} crête {:6.1} dB{}", nom(i), 20.0 * c.log10(), if i == 0 { " (avant le limiteur)" } else { "" });
    }
    if pistes {
        let base = sortie.with_extension("");
        std::thread::scope(|s| {
            // deux à la fois : le serveur sert aussi à autre chose
            let utiles: Vec<usize> = (1..cretes.len()).filter(|&i| cretes[i] > 0.0).collect();
            let (base, p, nom) = (&base, &p, &nom);
            for k in 0..2 {
                let lot: Vec<usize> = utiles.iter().copied().skip(k).step_by(2).collect();
                s.spawn(move || {
                    for i in lot {
                        let mut q = p.clone();
                        if let Some(m) = q["mixer"].as_array_mut() {
                            m.iter_mut().enumerate().for_each(|(j, x)| x["solo"] = Value::Bool(i == j));
                            m[0]["fx"] = Value::Array(vec![]);
                        }
                        let f = PathBuf::from(format!("{}.{i:02}-{}.wav", base.display(), nom(i).replace(['/', '\\', ' '], "_")));
                        if let Err(e) = rendre(&q, &f, motif) {
                            eprintln!("piste {i} : {e}");
                        }
                    }
                });
            }
        });
    }
    Ok(())
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if let Err(e) = lancer(&args) {
        eprintln!("{e}");
        std::process::exit(1);
    }
}
