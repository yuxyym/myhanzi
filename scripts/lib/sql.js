import { tables, resetSlotSql, indexSlotSql, META_SQL } from '../../src/schema.js';
import { charIndexRows } from './cedict.js';

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

function* chunk(arr, size) {
  for (let i = 0; i < arr.length; i += size) yield arr.slice(i, i + size);
}

export function buildSlotSql(entries, slot) {
  const t = tables(slot);
  const out = [META_SQL, resetSlotSql(slot)];

  for (const rows of chunk(entries, 100)) {
    const values = rows.map(
      (e) =>
        `(${e.id},${q(e.traditional)},${q(e.simplified)},${q(e.pinyin)},${q(e.pinyin_plain)},${q(e.pinyin_tone)},${q(e.definitions.join('\n'))},${e.len},${e.weight},${q(e.jyutping)},${q(e.jp_plain)},${q(e.jp_tone)})`,
    );
    out.push(
      `INSERT INTO ${t.entries}(id,traditional,simplified,pinyin,pinyin_plain,pinyin_tone,definitions,len,weight,jyutping,jp_plain,jp_tone) VALUES ${values.join(',')};`,
    );
    const ftsValues = rows.map((e) => `(${e.id},${q(e.definitions.join('\n'))})`);
    out.push(`INSERT INTO ${t.fts}(rowid,definitions) VALUES ${ftsValues.join(',')};`);
  }

  const charRows = charIndexRows(entries);
  for (const rows of chunk(charRows, 400)) {
    out.push(`INSERT INTO ${t.chars}(ch,rank,entry_id) VALUES ${rows.map(([c, r, id]) => `(${q(c)},${r},${id})`).join(',')};`);
  }

  out.push(indexSlotSql(slot));
  return { sql: out.join('\n') + '\n', charRows: charRows.length };
}
