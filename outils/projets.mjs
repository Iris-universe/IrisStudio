// Écrit les démos de l'appli en fichiers .irisp : node outils/projets.mjs <dossier> [id…]
import { mkdirSync, writeFileSync } from 'node:fs';
import { DEMOS } from '../ui/js/demos.js';

const [dossier, ...ids] = process.argv.slice(2);
if (!dossier) { console.error('usage : node outils/projets.mjs <dossier> [id…]'); process.exit(1); }
const inconnus = ids.filter((i) => !DEMOS.some((d) => d.id === i));
if (inconnus.length) { console.error(`démo inconnue : ${inconnus.join(', ')} (${DEMOS.map((d) => d.id).join(', ')})`); process.exit(1); }
mkdirSync(dossier, { recursive: true });
for (const d of DEMOS.filter((x) => !ids.length || ids.includes(x.id))) {
  writeFileSync(`${dossier}/${d.id}.irisp`, JSON.stringify(d.build()));
  console.log(`${dossier}/${d.id}.irisp`);
}
