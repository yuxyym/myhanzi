import { tables } from './schema.js';
import { numberedToMarked, parsePinyinQuery } from './pinyin.js';

const COLS = '*'; // also works before the database has the Cantonese columns
const HAN = /\p{Script=Han}/u;
const MAX_CODEPOINT = '\u{10FFFF}';

export function mapEntry(r, match) {
  const entry = {
    id: r.id,
    simplified: r.simplified,
    traditional: r.traditional,
    pinyin: numberedToMarked(r.pinyin),
    pinyinNumbered: r.pinyin,
    definitions: r.definitions.split('\n'),
  };
  if (r.jyutping) entry.jyutping = r.jyutping;
  if (r.weight >= 2) entry.cantonese = true;
  if (match) entry.match = match;
  return entry;
}

export function ftsQuery(q) {
  const words = q.toLowerCase().match(/[\p{L}\p{N}]+/gu);
  if (!words) return null;
  const used = words.slice(0, 8);
  return used.map((w, i) => `"${w}"${i === used.length - 1 ? '*' : ''}`).join(' ');
}

export function mergeGroups(groups, limit) {
  const seen = new Set();
  const out = [];
  const take = (rows, match, cap) => {
    let added = 0;
    for (const r of rows) {
      if (out.length >= limit || added >= cap) break;
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      out.push(mapEntry(r, match));
      added++;
    }
  };
  const share = Math.ceil(limit / 2);
  for (const g of groups) take(g.rows, g.match, share);
  for (const g of groups) take(g.rows, g.match, limit);
  return out;
}

const cantoSlots = (limit) => Math.ceil(limit / 4);

// Keeps some places for Cantonese words, then lists every Mandarin result before them.
function ranked(all, extras, limit, show) {
  const groups = show ? all : all.map((g) => ({ ...g, rows: g.rows.filter((r) => r.weight < 2) }));
  const cantonese = show ? extras : [];
  const main = mergeGroups(groups, limit);
  const ids = new Set(main.map((e) => e.id));
  const extra = cantonese.filter((r) => !ids.has(r.id)).map((r) => mapEntry(r, 'cantonese'));
  return [...main.slice(0, limit - extra.length), ...extra].sort((a, b) => !!a.cantonese - !!b.cantonese);
}

export async function search(db, slot, rawQuery, limit, canto, show = true) {
  const q = rawQuery.normalize('NFC').trim().replace(/\s+/g, ' ');
  const t = tables(slot);
  if (!q) return { query: q, mode: 'empty', results: [] };

  if (HAN.test(q)) {
    const stmts = [
      db
        .prepare(`SELECT ${COLS} FROM ${t.entries} WHERE simplified = ?1 OR traditional = ?1 ORDER BY weight, len, id LIMIT ?2`)
        .bind(q, limit),
    ];
    const single = [...q].length === 1;
    if (!single) {
      stmts.push(
        db
          .prepare(
            `SELECT ${COLS} FROM ${t.entries}
             WHERE ((simplified >= ?1 AND simplified < ?2) OR (traditional >= ?1 AND traditional < ?2))
               AND simplified != ?1 AND traditional != ?1
             ORDER BY weight, len, id LIMIT ?3`,
          )
          .bind(q, q + MAX_CODEPOINT, limit),
      );
    }
    stmts.push(db.prepare(`SELECT * FROM ${t.entries} WHERE weight = 2 AND ((simplified >= ?1 AND simplified < ?2) OR (traditional >= ?1 AND traditional < ?2)) ORDER BY len, id LIMIT ?3`).bind(q, q + MAX_CODEPOINT, cantoSlots(limit)));
    const sets = await db.batch(stmts);
    const [exact, prefix] = single ? [sets[0]] : sets;
    const groups = [{ rows: exact.results, match: 'exact' }];
    if (prefix) groups.push({ rows: prefix.results, match: 'prefix' });
    return { query: q, mode: 'hanzi', results: ranked(groups, sets.at(-1).results, limit, show) };
  }

  const stmts = [];
  const labels = [];
  const py = parsePinyinQuery(q);
  if (py) {
    const col = py.kind === 'tone' ? 'pinyin_tone' : 'pinyin_plain';
    stmts.push(
      db.prepare(`SELECT ${COLS} FROM ${t.entries} WHERE ${col} = ?1 ORDER BY weight, len, id LIMIT ?2`).bind(py.key, limit),
    );
    labels.push('pinyin');
  }
  const fts = /[a-z]/i.test(q) && !/[^\x00-\x7f]/.test(q) ? ftsQuery(q) : null;
  if (fts) {
    stmts.push(
      db
        .prepare(
          `SELECT e.* FROM ${t.fts}
           JOIN ${t.entries} e ON e.id = ${t.fts}.rowid
           WHERE ${t.fts} MATCH ?1
           ORDER BY e.weight, bm25(${t.fts}), e.len LIMIT ?2`,
        )
        .bind(fts, limit),
    );
    labels.push('english');
  }
  if (py && py.key.length >= 2) {
    const col = py.kind === 'tone' ? 'pinyin_tone' : 'pinyin_plain';
    stmts.push(
      db
        .prepare(
          `SELECT ${COLS} FROM ${t.entries}
           WHERE ${col} > ?1 AND ${col} < ?2 ORDER BY ${col}, weight, len, id LIMIT ?3`,
        )
        .bind(py.key, py.key + MAX_CODEPOINT, limit),
    );
    labels.push('pinyin-prefix');
  }
  const jp = q.toLowerCase().replace(/[\s'-]/g, '');
  if (canto && /^([a-z]+[1-6]?)+$/.test(jp)) {
    const col = /\d/.test(jp) ? 'jp_tone' : 'jp_plain';
    stmts.push(db.prepare(`SELECT * FROM ${t.entries} WHERE ${col} = ?1 AND ${col} != '' ORDER BY weight, len, id LIMIT ?2`).bind(jp, limit));
    labels.push('jyutping');
    if (jp.length >= 2) {
      stmts.push(db.prepare(`SELECT * FROM ${t.entries} WHERE ${col} > ?1 AND ${col} < ?2 AND ${col} != '' ORDER BY ${col}, weight, len, id LIMIT ?3`).bind(jp, jp + MAX_CODEPOINT, limit));
      labels.push('jyutping-prefix');
    }
  }
  if (fts) {
    stmts.push(db.prepare(`SELECT e.* FROM ${t.fts} JOIN ${t.entries} e ON e.id = ${t.fts}.rowid WHERE ${t.fts} MATCH ?1 AND e.weight = 2 ORDER BY bm25(${t.fts}), e.len LIMIT ?2`).bind(fts, cantoSlots(limit)));
    labels.push('cantonese-english');
  }
  if (!stmts.length) return { query: q, mode: 'latin', results: [] };
  const sets = await db.batch(stmts);
  const all = sets.map((s, i) => ({ rows: s.results, match: labels[i] }));
  const groups = all.filter((g) => g.match !== 'cantonese-english');
  const extra = all.find((g) => g.match === 'cantonese-english')?.rows ?? [];
  return { query: q, mode: 'latin', results: ranked(groups, extra, limit, show) };
}

export async function getWord(db, slot, text) {
  const t = tables(slot);
  const chars = [...new Set([...text].filter((c) => HAN.test(c)))].slice(0, 20);
  const stmts = [
    db.prepare(`SELECT ${COLS} FROM ${t.entries} WHERE simplified = ?1 OR traditional = ?1 ORDER BY weight, len, id LIMIT 50`).bind(text),
  ];
  if (chars.length) {
    const marks = chars.map((_, i) => `?${i + 1}`).join(',');
    stmts.push(
      db
        .prepare(`SELECT ${COLS} FROM ${t.entries} WHERE len = 1 AND (simplified IN (${marks}) OR traditional IN (${marks})) ORDER BY weight, id`)
        .bind(...chars),
    );
  }
  const [words, charRows] = await db.batch(stmts);
  const byChar = new Map();
  for (const r of charRows?.results ?? []) {
    for (const key of new Set([r.simplified, r.traditional])) {
      if (!byChar.has(key)) byChar.set(key, []);
      byChar.get(key).push(mapEntry(r));
    }
  }
  return {
    text,
    entries: words.results.map((r) => mapEntry(r)),
    characters: [...text].filter((c) => HAN.test(c)).map((c) => ({ char: c, entries: byChar.get(c) ?? [] })),
  };
}

export async function getChar(db, slot, ch, vocabLimit, vocabOffset, canto = true) {
  const maxRank = canto ? 1000 : 200; // Cantonese words have ranks of 200 and up
  const t = tables(slot);
  const [entries, vocab, total] = await db.batch([
    db.prepare(`SELECT ${COLS} FROM ${t.entries} WHERE len = 1 AND (simplified = ?1 OR traditional = ?1) ORDER BY weight, id`).bind(ch),
    db
      .prepare(
        `SELECT e.* FROM ${t.chars} ci
         JOIN ${t.entries} e ON e.id = ci.entry_id
         WHERE ci.ch = ?1 AND ci.rank < ?4 ORDER BY ci.rank, ci.entry_id LIMIT ?2 OFFSET ?3`,
      )
      .bind(ch, vocabLimit, vocabOffset, maxRank),
    db.prepare(`SELECT COUNT(*) AS n FROM ${t.chars} WHERE ch = ?1 AND rank < ?2`).bind(ch, maxRank),
  ]);
  const mapped = entries.results.map((r) => mapEntry(r));
  const forms = new Set();
  for (const e of mapped) {
    forms.add(e.simplified);
    forms.add(e.traditional);
  }
  return {
    char: ch,
    forms: { simplified: [...new Set(mapped.map((e) => e.simplified))], traditional: [...new Set(mapped.map((e) => e.traditional))] },
    entries: mapped,
    vocabulary: { total: total.results[0].n, offset: vocabOffset, limit: vocabLimit, items: vocab.results.map((r) => mapEntry(r)) },
  };
}
