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

fn rendre(p: &Value, sortie: &Path, motif: Option<u32>, partie: Option<(f64, f64)>) -> Result<(f64, Vec<f32>), String> {
    let samples = song::Samples::default();
    export::render_partie(p, &samples, 48000.0, motif.is_none(), motif.unwrap_or(0), 2, partie, sortie, |_| {})
}

fn lancer(args: &[String]) -> Result<(), String> {
    let (mut fichiers, mut motif, mut pistes, mut partie) = (vec![], None, false, None);
    let mut it = args.iter();
    while let Some(a) = it.next() {
        match a.as_str() {
            "--motif" => motif = Some(it.next().and_then(|x| x.parse().ok()).ok_or("--motif attend un numéro")?),
            "--mesures" => {
                let (a, b) = it.next().and_then(|x| x.split_once('-')).and_then(|(a, b)| Some((a.parse::<f64>().ok()?, b.parse::<f64>().ok()?))).ok_or("--mesures attend par exemple 65-80")?;
                partie = Some(((a - 1.0) * song::PPQ * 4.0, b * song::PPQ * 4.0));
            }
            "--pistes" => pistes = true,
            _ => fichiers.push(a.clone()),
        }
    }
    let [projet, sortie] = &fichiers[..] else {
        return Err("usage : irisstudio-rendu projet.irisp sortie.wav [--motif N | --mesures 65-80] [--pistes]\n  --pistes : ajoute un WAV par piste du mixeur, à côté de la sortie".into());
    };
    let p: Value = serde_json::from_slice(&std::fs::read(projet).map_err(|e| format!("{projet} : {e}"))?).map_err(|e| format!("{projet} : {e}"))?;
    let sortie = PathBuf::from(sortie);
    let t0 = std::time::Instant::now();
    let (duree, cretes) = rendre(&p, &sortie, motif, partie)?;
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
                        if let Err(e) = rendre(&q, &f, motif, partie) {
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

#[cfg(test)]
mod essais {
    use super::*;
    use crate::audio::core::{Cmd, Core, Telemetry};
    use serde_json::json;

    fn moteur(p: &Value) -> Core {
        let (s, e) = song::compile(p, &Default::default(), 48000.0, &mut Default::default());
        assert!(e.is_empty(), "{e:?}");
        let mut c = Core::new(48000.0, None, None, std::sync::Arc::new(Telemetry::new()));
        c.set_song(Box::new(s));
        c
    }
    fn joue(c: &mut Core, ms: usize) -> Vec<f32> {
        let mut b = vec![[0f32; 2]; ms * 48];
        c.render(&mut b);
        b.iter().map(|x| x[0]).collect()
    }
    fn eff(x: &[f32]) -> f32 {
        (x.iter().map(|v| v * v).sum::<f32>() / x.len() as f32).sqrt()
    }
    /// une note tenue (synthé, piste 2) et un kick (piste 1) à 120 BPM : une mesure = 2 s
    fn projet() -> Value {
        json!({ "bpm": 120, "channels": [
            { "id": 1, "type": "kick", "ins": 1, "vol": 0.8, "params": {} },
            { "id": 2, "type": "synth", "ins": 2, "vol": 0.8, "params": { "ftype": 3, "a": 1 } }],
          "patterns": [{ "id": 3, "len": 16, "notes": { "2": [{ "t": 0, "len": 384, "key": 60, "vel": 1 }] } }],
          "playlist": { "clips": [{ "pat": 3, "track": 0, "start": 0, "len": 384 }] },
          "mixer": [{ "vol": 0.8, "fx": [] }, { "vol": 0.8, "fx": [] }, { "vol": 0.8, "fx": [] }] })
    }

    #[test]
    fn automatisation_suit_la_courbe_puis_rend_le_reglage() {
        let mut p = projet();
        p["playlist"]["autos"] = json!([{ "id": 9, "cible": { "type": "mix", "i": 2, "k": "vol" }, "pts": [[0, 0.8], [192, 0.8], [192, 0.4], [384, 0.4]] }]);
        let mut c = moteur(&p);
        c.apply(Cmd::Play { song: true, pat: 3, from: 0.0 });
        let x = joue(&mut c, 1900);
        let r = eff(&x[24000..40000]) / eff(&x[60000..90000]);
        assert!((r - 4.0).abs() < 0.1, "moitié du curseur = quart du volume, trouvé {r}");
        // en mode motif, le réglage du projet revient
        c.apply(Cmd::Play { song: false, pat: 3, from: 0.0 });
        let y = joue(&mut c, 1900);
        assert!((eff(&y[60000..90000]) / eff(&x[24000..40000]) - 1.0).abs() < 0.05);
    }

    #[test]
    fn courbe_logarithmique() {
        let a = song::Auto { cible: song::Cible::InsVol(0), pts: vec![(10.0, 100.0), (20.0, 10000.0)], log: true, base: 1.0 };
        assert_eq!((a.val(0.0), a.val(99.0)), (100.0, 10000.0));
        assert!((a.val(15.0) - 1000.0).abs() < 1.0);
    }

    #[test]
    fn la_pompe_plonge_a_chaque_kick_seulement() {
        let mut p = projet();
        p["patterns"][0]["notes"]["1"] = json!([{ "t": 192, "len": 24, "key": 60, "vel": 1 }]);
        p["mixer"][1]["mute"] = json!(true); // on n'écoute que le synthé
        p["mixer"][2]["fx"] = json!([{ "id": 8, "type": "pump", "on": true, "p": [1, 1, 400, 1] }]);
        let mut c = moteur(&p);
        c.apply(Cmd::Play { song: true, pat: 3, from: 0.0 });
        let x = joue(&mut c, 1900);
        let plein = eff(&x[30000..46000]);
        assert!(eff(&x[48480..49000]) < plein * 0.1, "le son doit s'effacer sous le kick");
        assert!((eff(&x[70000..86000]) / plein - 1.0).abs() < 0.05, "puis revenir");
    }

    #[test]
    fn kick_a_deux_etages_borne_et_coupe_a_la_fin_de_la_note() {
        for dtype2 in 0..5 {
            let mut p = projet();
            p["channels"][0]["params"] = json!({ "drive": 40, "drive2": 30, "bump": 24, "dtype2": dtype2, "sub": 1, "tail": 1, "decay": 2000, "gate": 1, "vol": 0 });
            p["patterns"][0]["notes"] = json!({ "1": [{ "t": 0, "len": 96, "key": 60, "vel": 1 }] });
            let mut c = moteur(&p);
            c.apply(Cmd::Play { song: true, pat: 3, from: 0.0 });
            let x = joue(&mut c, 1000);
            assert!(x.iter().all(|v| v.is_finite() && v.abs() <= 1.0));
            assert!(eff(&x[4800..23000]) > 0.05, "type {dtype2} muet");
            assert!(eff(&x[30000..48000]) < 0.001, "type {dtype2} : la queue doit être coupée");
        }
    }
}
