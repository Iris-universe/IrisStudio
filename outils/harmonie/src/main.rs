// harmonie <fichier audio> [bpm]          tonalité et accords d'un enregistrement
// harmonie --json <fichier audio> [bpm]   la même chose, telle que l'appli la reçoit
// harmonie --banc [graine] [morceaux]     taux de réussite sur des morceaux synthétisés
mod banc;
#[path = "../../../src/harmonie.rs"]
mod harmonie;

fn main() {
    let mut args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().map(|a| a == "--banc") == Some(true) {
        let g = args.get(1).and_then(|v| v.parse().ok()).unwrap_or(1);
        let n = args.get(2).and_then(|v| v.parse().ok()).unwrap_or(60);
        for niv in [banc::Niveau::Propre, banc::Niveau::Batterie, banc::Niveau::Charge] {
            let t = std::time::Instant::now();
            println!("{:9} {} ({:.0} s)", format!("{niv:?}"), banc::banc(g, n, niv, 3).ligne(), t.elapsed().as_secs_f64());
        }
        return;
    }
    let json = args.first().map(|a| a == "--json") == Some(true);
    if json {
        args.remove(0);
    }
    let Some(f) = args.first() else {
        eprintln!("usage : harmonie [--json] <fichier audio> [bpm]  |  harmonie --banc [graine] [morceaux]");
        std::process::exit(2);
    };
    let r = iris_decode::decode_file(std::path::Path::new(f)).and_then(|p| harmonie::analyse(&p.l, &p.r, p.sr, args.get(1).and_then(|v| v.parse().ok())));
    let h = match r {
        Ok(h) => h,
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1);
        }
    };
    if json {
        println!("{}", serde_json::to_string(&h).unwrap());
        return;
    }
    if let Some(t) = &h.tonalite {
        println!("{} ({}) {:.0} %{}", t.nom, t.court, t.confiance * 100.0, if t.douteux { format!(", douteux : peut-être {}", t.sinon) } else { String::new() });
    }
    println!("{} BPM{} · première mesure à {:.2} s{} · accordage {:+} centièmes", h.bpm, if h.bpm_sur { "" } else { " ?" }, h.premier_temps, if h.mesure_sure { "" } else { " ?" }, h.accordage);
    for a in &h.accords {
        println!("{:7.2} s  {:>3} temps  {}{}  {:.0} %", a.debut, a.duree, a.nom, if a.douteux { " ?" } else { "" }, a.confiance * 100.0);
    }
}
