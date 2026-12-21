import { tables } from './schema.js';
import { numberedToMarked, parsePinyinQuery } from './pinyin.js';

const COLS = 'id, traditional, simplified, pinyin, definitions';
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

export async function search(db, slot, rawQuery, limit) {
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
    const [exact, prefix] = await db.batch(stmts);
    const groups = [{ rows: exact.results, match: 'exact' }];
    if (prefix) groups.push({ rows: prefix.results, match: 'prefix' });
    return { query: q, mode: 'hanzi', results: mergeGroups(groups, limit) };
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
          `SELECT ${COLS.split(', ').map((c) => 'e.' + c).join(', ')} FROM ${t.fts}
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
  if (!stmts.length) return { query: q, mode: 'latin', results: [] };
  const sets = await db.batch(stmts);
  const groups = sets.map((s, i) => ({ rows: s.results, match: labels[i] }));
  return { query: q, mode: 'latin', results: mergeGroups(groups, limit) };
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

export async function getChar(db, slot, ch, vocabLimit, vocabOffset) {
  const t = tables(slot);
  const [entries, vocab, total] = await db.batch([
    db.prepare(`SELECT ${COLS} FROM ${t.entries} WHERE len = 1 AND (simplified = ?1 OR traditional = ?1) ORDER BY weight, id`).bind(ch),
    db
      .prepare(
        `SELECT ${COLS.split(', ').map((c) => 'e.' + c).join(', ')} FROM ${t.chars} ci
         JOIN ${t.entries} e ON e.id = ci.entry_id
         WHERE ci.ch = ?1 ORDER BY ci.rank, ci.entry_id LIMIT ?2 OFFSET ?3`,
      )
      .bind(ch, vocabLimit, vocabOffset),
    db.prepare(`SELECT COUNT(*) AS n FROM ${t.chars} WHERE ch = ?1`).bind(ch),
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
