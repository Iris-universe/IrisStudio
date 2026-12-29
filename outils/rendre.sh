#!/usr/bin/env bash
# Compose, rend et mesure un morceau : outils/rendre.sh <id> [dossier]
set -euo pipefail
cd "$(dirname "$0")/.."
id=${1:?usage : outils/rendre.sh <id de démo> [dossier]}; d=${2:-/tmp/irisstudio}
export CARGO_TARGET_DIR=${CARGO_TARGET_DIR:-$HOME/.cache/cargo-cibles/irisstudio-rendu} CARGO_BUILD_JOBS=2
PATH=$HOME/.cargo/bin:$PATH nice -n 15 cargo build -q --release --manifest-path rendu/Cargo.toml
node outils/projets.mjs "$d" "$id"
nice -n 15 "$CARGO_TARGET_DIR/release/irisstudio-rendu" "$d/$id.irisp" "$d/$id.wav" ${PISTES:+--pistes}
sections=$(node -e 'const p=JSON.parse(require("fs").readFileSync(process.argv[1]));console.log((p.playlist.reperes||[]).map(r=>r.name+":"+(r.t/96*60/p.bpm).toFixed(2)).join(","))' "$d/$id.irisp")
nice -n 15 python3 outils/mesure.py "$d/$id.wav" ${sections:+--sections "$sections"} --image "$d/$id.png"
