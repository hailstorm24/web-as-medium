// Copies every Big Dig headline (../data/big-dig-globe-headlines-all.csv) into data/headlines.json
// for the ticker (js/headlines.js). Run after editing the CSV: node scripts/headlines.mjs
import { readFile, writeFile } from 'node:fs/promises';

const src = new URL('../../data/big-dig-globe-headlines-all.csv', import.meta.url);
const out = new URL('../data/headlines.json', import.meta.url);

// Minimal CSV parser: quoted fields, doubled quotes, commas and newlines inside quotes.
function parseCSV(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some(Boolean));
}

const [header, ...rows] = parseCSV(await readFile(src, 'utf8'));
const col = Object.fromEntries(header.map((h, i) => [h, i]));
const headlines = rows.map((r) => ({
  date: r[col.date],
  headline: r[col.headline],
  url: r[col.url] || null,
  tier: Number(r[col.tier]) || null, // 1-3 for the 100 picked as most influential, else null
}));

await writeFile(out, JSON.stringify({ source: 'The Boston Globe', headlines }, null, 1) + '\n');
console.log(`Wrote ${headlines.length} headlines to ${out.pathname}`);
