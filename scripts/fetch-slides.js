// Optional: download the chart/map slides as PNG via the Google Slides API.
//
//   GOOGLE_ACCESS_TOKEN=$(gcloud auth print-access-token \
//     --scopes=https://www.googleapis.com/auth/presentations.readonly) npm run fetch-slides
//
// Any OAuth access token with the presentations.readonly (or drive.readonly)
// scope works. Without a token, export the slides by hand (see README).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PRESENTATION_ID = process.env.SLIDES_ID || '16uUQczi_FrkxoDd19o_vXegB9GOYqbSpFjm1SGUzm5w';

// Target file (relative to public/) → slide page id in the deck.
const SLIDES = {
  'slides/q07-quiz.png': 'p15',
  'slides/q07-loesung.png': 'p16',
  'slides/q09-quiz.png': 'p20',
  'slides/q09-loesung.png': 'p21',
  'slides/q11-quiz.png': 'p25',
  'slides/q11-loesung.png': 'p26',
};

const token = process.env.GOOGLE_ACCESS_TOKEN;
if (!token) {
  console.error('GOOGLE_ACCESS_TOKEN fehlt. Siehe Kommentar oben in scripts/fetch-slides.js oder README („Bilder exportieren“).');
  process.exit(1);
}

for (const [file, pageId] of Object.entries(SLIDES)) {
  const url = `https://slides.googleapis.com/v1/presentations/${PRESENTATION_ID}/pages/${pageId}/thumbnail` +
    '?thumbnailProperties.mimeType=PNG&thumbnailProperties.thumbnailSize=LARGE';
  const meta = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!meta.ok) {
    console.error(`✗ ${file}: ${meta.status} ${await meta.text()}`);
    continue;
  }
  const { contentUrl } = await meta.json();
  const img = await fetch(contentUrl);
  const out = path.join(ROOT, 'public', file);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, Buffer.from(await img.arrayBuffer()));
  console.log(`✓ ${file}`);
}
