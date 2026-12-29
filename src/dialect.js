import { tables } from './schema.js';

// CC-CEDICT also lists some Cantonese words, marking each sense "(Cantonese)".
const cantoneseSenses = (defs) => defs.every((d) => d.includes('(Cantonese)'));

// Sets entry.dialect to 'only' (Cantonese only) or 'both' (Mandarin and Cantonese).
export async function labelDialects(db, slot, body) {
  const entries = [];
  const walk = (v) => {
    if (!v || typeof v !== 'object') return;
    if (v.definitions) entries.push(v);
    else Object.values(v).forEach(walk);
  };
  walk(body);

  const words = [...new Set(entries.filter((e) => e.cantonese).map((e) => e.traditional))];
  const mandarin = new Set();
  for (let i = 0; i < words.length; i += 90) {
    const part = words.slice(i, i + 90);
    const marks = part.map((_, n) => `?${n + 1}`).join(',');
    const { results } = await db.prepare(`SELECT traditional, simplified, definitions FROM ${tables(slot).entries} WHERE traditional IN (${marks}) AND weight < 2`).bind(...part).all();
    for (const r of results) if (!cantoneseSenses(r.definitions.split('\n'))) mandarin.add(`${r.traditional} ${r.simplified}`);
  }

  for (const e of entries) {
    if (e.cantonese) e.dialect = mandarin.has(`${e.traditional} ${e.simplified}`) ? 'both' : 'only';
    else if (cantoneseSenses(e.definitions)) e.dialect = 'only';
    else if (e.jyutping) e.dialect = 'both';
  }
}

// Removes Cantonese-only entries and Cantonese labels from a response (Jyutping stays).
export function hideCantonese(v) {
  if (Array.isArray(v)) return v.filter((x) => !(x?.cantonese || x?.dialect === 'only')).map(hideCantonese);
  if (!v || typeof v !== 'object') return v;
  const { dialect, ...rest } = v;
  for (const key of Object.keys(rest)) rest[key] = hideCantonese(rest[key]);
  return rest;
}

// Entries with no listed reading get one built from their characters, flagged as approximate.
export async function fillJyutping(db, slot, body) {
  const missing = [];
  const walk = (v) => {
    if (!v || typeof v !== 'object') return;
    if (v.definitions) { if (!v.jyutping) missing.push(v); }
    else Object.values(v).forEach(walk);
  };
  walk(body);

  const han = (s) => [...s].filter((c) => /\p{Script=Han}/u.test(c));
  const chars = [...new Set(missing.flatMap((e) => han(e.traditional)))];
  const readings = new Map();
  for (let i = 0; i < chars.length; i += 90) {
    const part = chars.slice(i, i + 90);
    const marks = part.map((_, n) => `?${n + 1}`).join(',');
    const { results } = await db.prepare(`SELECT traditional, simplified, jyutping FROM ${tables(slot).entries} WHERE (traditional IN (${marks}) OR simplified IN (${marks})) AND len = 1 AND jyutping != '' ORDER BY weight, id`).bind(...part).all();
    for (const r of results) if (!readings.has(r.traditional)) readings.set(r.traditional, r.jyutping);
    for (const r of results) if (!readings.has(r.simplified)) readings.set(r.simplified, r.jyutping);
  }

  for (const e of missing) {
    const parts = han(e.traditional).map((c) => readings.get(c));
    if (parts.length && parts.every(Boolean)) Object.assign(e, { jyutping: parts.join(' '), jyutpingGuess: true });
  }
}
