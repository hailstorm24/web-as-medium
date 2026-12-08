// Reads the page's words from copy.js (the author writes all of them; code writes none).
//
//   text('debt.unpaid')                       -> the string, or [YOUR TEXT: debt.unpaid]
//   text('tip.volume', { volume: '12,345' })  -> fills {volume}
//
// An unwritten slot's placeholder also carries its live values, so the layout stays realistic.

import { COPY } from '../copy.js';

const lookup = (path) => path.reduce((node, key) => node?.[key], COPY);
const warned = new Set();

// id is dot-separated ('debt.unpaid'); pass an array when a key has dots or spaces in it.
export function text(id, values = {}) {
  const path = Array.isArray(id) ? id : id.split('.');
  const s = lookup(path);
  if (s === undefined && !warned.has(path.join('.'))) {
    warned.add(path.join('.'));
    console.warn(`copy.js has no slot ${path.join('.')} (a typo in the code, or a slot to add)`);
  }
  if (s == null) {
    const live = Object.values(values);
    return `[YOUR TEXT: ${path.join('.')}${live.length ? ` · ${live.join(' · ')}` : ''}]`;
  }
  return s.replace(/\{(\w+)\}/g, (match, key) => (key in values ? values[key] : match));
}

// A slot that holds several paragraphs: an array of strings, or one string.
export function paragraphs(id) {
  const path = id.split('.');
  const value = lookup(path);
  if (Array.isArray(value)) return value.map((_, i) => text([...path, String(i)])).filter((s) => s !== '');
  return [text(id)].filter((s) => s !== '');
}

// For text going into innerHTML.
export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Every slot still null, as dot paths.
export function unwritten(node = COPY, prefix = []) {
  return Object.entries(node).flatMap(([key, value]) => {
    const path = [...prefix, key];
    if (value === null) return [path.join('.')];
    return typeof value === 'object' ? unwritten(value, path) : [];
  });
}
