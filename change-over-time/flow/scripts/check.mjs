// Checks the page before a commit: npm run check (or node scripts/check.mjs).
//
// - Every script parses.
// - Every text slot the code asks for exists in copy.js, and every slot in copy.js is used.
// - data/headlines.json is well formed: dates, tiers, headline text, links.
// - js/config.js names only things that exist (key entries, chronology sizes).
//
// Errors fail the check (exit code 1). Warnings and the count of unwritten slots don't.

import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(root + path, 'utf8');
const errors = [];
const warnings = [];
const counts = { scripts: 0, slots: 0, unwritten: 0, headlines: 0 }; // for the summary line

// ---------- scripts parse ----------

const scripts = [
  'copy.js',
  ...readdirSync(root + 'js').filter((f) => f.endsWith('.js')).map((f) => `js/${f}`),
  ...readdirSync(root + 'scripts').filter((f) => f.endsWith('.mjs')).map((f) => `scripts/${f}`),
];
for (const file of scripts) {
  try {
    execFileSync(process.execPath, ['--check', root + file], { stdio: 'pipe' });
  } catch (err) {
    errors.push(`${file} doesn't parse:\n${err.stderr.toString().trim()}`);
  }
}
counts.scripts = scripts.length;
if (errors.length) finish(); // the rest imports these files

const { COPY } = await import(root + 'copy.js');
const { CONFIG } = await import(root + 'js/config.js');

// ---------- copy.js slots ----------

// Every slot in copy.js, as dot paths. A slot is a string, null, or a list of paragraphs.
function slots(node, prefix = []) {
  return Object.entries(node).flatMap(([key, value]) => {
    const path = [...prefix, key];
    if (value === null || typeof value === 'string' || Array.isArray(value)) return [path.join('.')];
    return slots(value, path);
  });
}
const defined = new Set(slots(COPY));

// Slots the code asks for: quoted 'a.b' ids inside text(...) and paragraphs(...) calls,
// plus the slots named by data (key entries, cost estimates).
const used = new Set();
for (const file of scripts.filter((f) => f.startsWith('js/'))) {
  // The first argument: up to the first comma or closing paren (ids are plain quoted strings,
  // sometimes in a ternary).
  for (const call of read(file).matchAll(/\b(?:text|paragraphs)\(([^,)]*)/g)) {
    for (const [, id] of call[1].matchAll(/'([a-z]+(?:\.[A-Za-z]+)+)'/g)) used.add(id);
  }
}
for (const e of CONFIG.key.entries) used.add(`key.entries.${e.id}`);
for (const e of CONFIG.debt.estimates) used.add(`debt.estimates.${e.name}`);

for (const id of used) if (!defined.has(id)) errors.push(`The code asks for copy.js slot ${id}, which doesn't exist`);
for (const id of defined) if (!used.has(id)) warnings.push(`copy.js slot ${id} isn't used by the code`);

counts.slots = defined.size;
counts.unwritten = [...defined].filter((id) => id.split('.').reduce((n, k) => n?.[k], COPY) === null).length;

// ---------- headlines ----------

const { headlines } = JSON.parse(read('data/headlines.json'));
counts.headlines = headlines.length;
const seen = new Map();
headlines.forEach((h, i) => {
  const where = `headlines.json #${i + 1} (${h.date} "${String(h.headline).slice(0, 40)}")`;
  if (!/^\d{4}(-\d{2}(-\d{2})?)?$/.test(h.date ?? '') || Number.isNaN(Date.parse(h.date))) errors.push(`${where}: date isn't YYYY, YYYY-MM or YYYY-MM-DD`);
  if (![1, 2, 3, null].includes(h.tier)) errors.push(`${where}: tier ${JSON.stringify(h.tier)} isn't 1, 2, 3 or null`);
  if (typeof h.headline !== 'string' || !h.headline.trim()) errors.push(`${where}: no headline text`);
  if (h.url != null && !/^https?:\/\//.test(h.url)) errors.push(`${where}: url isn't http(s)`);
  const key = `${h.date} ${h.headline}`;
  if (seen.has(key)) warnings.push(`${where}: same date and headline as #${seen.get(key)}`);
  else seen.set(key, i + 1);
});

// ---------- config ----------

const samples = [...read('js/key.js').matchAll(/^ {2}([a-z]+)\(ctx/gm)].map((m) => m[1]);
for (const e of CONFIG.key.entries) {
  if (!samples.includes(e.id)) errors.push(`config key.entries: '${e.id}' has no sample in js/key.js (${samples.join(', ')})`);
}
const { sizes, sameAs = {} } = CONFIG.chronology;
const looks = new Set(headlines.map((h) => (h.tier == null ? 'none' : String(sameAs[h.tier] ?? h.tier))));
for (const look of looks) {
  if (!(look in sizes)) errors.push(`config chronology.sizes has no size for tier ${look}`);
  else if (!read('style.css').includes(`.tier-${look}`)) errors.push(`style.css has no .tier-${look} rule`);
}

finish();

function finish() {
  for (const w of warnings) console.log(`warning: ${w}`);
  for (const e of errors) console.log(`ERROR: ${e}`);
  if (!errors.length) {
    console.log(`ok: ${counts.scripts} scripts, ${counts.slots} copy slots (${counts.unwritten} not written yet), ${counts.headlines} headlines`);
  }
  process.exit(errors.length ? 1 : 0);
}
