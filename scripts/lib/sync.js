// Incremental updates: compare a new release with the rows already in D1 and write only the differences.
import { tables } from '../../src/schema.js';
import { charIndexRows } from './cedict.js';

const PAGE = 10000;
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const keyOf = (e) => `${e.traditional}\t${e.simplified}\t${e.pinyin}`;
const joined = (e) => e.definitions.join('\n');

export function readEntries(d1, slot) {
  const t = tables(slot);
  const all = [];
  let last = 0;
  for (;;) {
    const rows = d1.query(
      `SELECT id, traditional, simplified, pinyin, pinyin_plain, pinyin_tone, definitions, len, weight, jyutping, jp_plain, jp_tone FROM ${t.entries} WHERE id > ${last} ORDER BY id LIMIT ${PAGE}`,
    );
    for (const r of rows) all.push(r);
    if (rows.length < PAGE) return all;
    last = rows[rows.length - 1].id;
  }
}

// Entries are matched on (traditional, simplified, pinyin), so existing ids never move.
export function diffEntries(oldRows, newEntries) {
  const byKey = new Map();
  let nextId = 1;
  for (const r of oldRows) {
    const key = keyOf(r);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(r);
    nextId = Math.max(nextId, r.id + 1);
  }

  // Pair identical entries first, so duplicate keys are not rewritten when their order changes.
  const unmatched = [];
  const changes = [];
  for (const e of newEntries) {
    const list = byKey.get(keyOf(e));
    const i = list ? list.findIndex((r) => r.definitions === joined(e)) : -1;
    if (i < 0) {
      unmatched.push(e);
      continue;
    }
    const [old] = list.splice(i, 1);
    if (old.weight !== e.weight || old.jyutping !== e.jyutping || old.pinyin_plain !== e.pinyin_plain || old.pinyin_tone !== e.pinyin_tone) {
      changes.push({ type: 'update', old, next: { ...e, id: old.id } });
    }
  }
  for (const e of unmatched) {
    const old = byKey.get(keyOf(e))?.shift();
    if (old) changes.push({ type: 'update', old, next: { ...e, id: old.id } });
    else changes.push({ type: 'insert', next: { ...e, id: nextId++ } });
  }
  for (const list of byKey.values()) for (const old of list) changes.push({ type: 'delete', old });
  return changes;
}

function changeSql({ type, old, next }, t) {
  const sql = [];
  const oldDefs = old?.definitions;
  const newDefs = next && joined(next);
  const textChanged = type !== 'update' || oldDefs !== newDefs;
  const rankChanged = type !== 'update' || old.weight !== next.weight;
  const oldChars = old && rankChanged ? charIndexRows([old]) : [];
  const newChars = next && rankChanged ? charIndexRows([next]) : [];

  // An external-content FTS5 table needs the old text to remove it from the index.
  if (old && textChanged) sql.push(`INSERT INTO ${t.fts}(${t.fts},rowid,definitions) VALUES('delete',${old.id},${q(oldDefs)});`);
  for (const [ch, rank, id] of oldChars) sql.push(`DELETE FROM ${t.chars} WHERE ch=${q(ch)} AND rank=${rank} AND entry_id=${id};`);

  if (type === 'delete') {
    sql.push(`DELETE FROM ${t.entries} WHERE id=${old.id};`);
  } else if (type === 'insert') {
    const e = next;
    sql.push(
      `INSERT INTO ${t.entries}(id,traditional,simplified,pinyin,pinyin_plain,pinyin_tone,definitions,len,weight,jyutping,jp_plain,jp_tone) VALUES (${e.id},${q(e.traditional)},${q(e.simplified)},${q(e.pinyin)},${q(e.pinyin_plain)},${q(e.pinyin_tone)},${q(newDefs)},${e.len},${e.weight},${q(e.jyutping)},${q(e.jp_plain)},${q(e.jp_tone)});`,
    );
  } else {
    // Only name the columns that changed: each index on a named column costs extra rows written.
    const set = [];
    if (oldDefs !== newDefs) set.push(`definitions=${q(newDefs)}`);
    for (const c of ['pinyin_plain', 'pinyin_tone', 'jyutping', 'jp_plain', 'jp_tone']) if (old[c] !== next[c]) set.push(`${c}=${q(next[c])}`);
    if (old.weight !== next.weight) set.push(`weight=${next.weight}`);
    sql.push(`UPDATE ${t.entries} SET ${set.join(',')} WHERE id=${old.id};`);
  }

  if (next && textChanged) sql.push(`INSERT INTO ${t.fts}(rowid,definitions) VALUES (${next.id},${q(newDefs)});`);
  for (const [ch, rank, id] of newChars) sql.push(`INSERT INTO ${t.chars}(ch,rank,entry_id) VALUES (${q(ch)},${rank},${id});`);

  // Deliberately generous estimate of D1 rows written (table, indexes and FTS internals).
  const cost = (type === 'update' && !textChanged && !rankChanged ? 4 : 12) + oldChars.length + newChars.length;
  return { sql, cost };
}

// Takes as many changes as fit in the write budget. The rest are picked up by the next run.
export function buildSyncSql(changes, slot, maxWrites) {
  const t = tables(slot);
  const out = [];
  let writes = 0;
  let applied = 0;
  let added = 0;
  for (const change of changes) {
    const { sql, cost } = changeSql(change, t);
    if (writes + cost > maxWrites) break;
    out.push(...sql);
    writes += cost;
    applied++;
    if (change.type === 'insert') added++;
    if (change.type === 'delete') added--;
  }
  return { statements: out, applied, remaining: changes.length - applied, writes, added };
}
