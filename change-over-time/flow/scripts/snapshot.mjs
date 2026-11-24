// Saves the current live data as data/latest.json, the page's fallback copy.
// Run from anywhere: node change-over-time/flow/scripts/snapshot.mjs
import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { loadLive } from '../js/load.js';

const out = fileURLToPath(new URL('../data/latest.json', import.meta.url));
const data = await loadLive();
await mkdir(fileURLToPath(new URL('../data/', import.meta.url)), { recursive: true });
await writeFile(out, JSON.stringify(data));

const year = Object.keys(data.years)[0];
console.log(`Saved ${year}: ${Object.keys(data.roads).length} roads, ${Object.keys(data.stations).length} stations -> ${out}`);
