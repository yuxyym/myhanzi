export const SLOTS = ['a', 'b'];
export const otherSlot = (slot) => (slot === 'a' ? 'b' : 'a');

export function tables(slot) {
  if (!SLOTS.includes(slot)) throw new Error(`Invalid slot: ${slot}`);
  return {
    entries: `entries_${slot}`,
    fts: `entries_${slot}_fts`,
    chars: `char_index_${slot}`,
  };
}

export const META_SQL = 'CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);';

export function resetSlotSql(slot) {
  const t = tables(slot);
  return `
DROP TABLE IF EXISTS ${t.fts};
DROP TABLE IF EXISTS ${t.chars};
DROP TABLE IF EXISTS ${t.entries};
CREATE TABLE ${t.entries} (
  id INTEGER PRIMARY KEY,
  traditional TEXT NOT NULL,
  simplified TEXT NOT NULL,
  pinyin TEXT NOT NULL,        -- CEDICT numbered pinyin, e.g. "nu:3 ren2"
  pinyin_plain TEXT NOT NULL,  -- "nvren"
  pinyin_tone TEXT NOT NULL,   -- "nv3ren2"
  definitions TEXT NOT NULL,   -- one definition per line
  len INTEGER NOT NULL,        -- number of characters in the simplified form
  weight INTEGER NOT NULL,     -- 0 = normal, 1 = surname-only or variant, 2 = Cantonese (CC-Canto)
  jyutping TEXT NOT NULL DEFAULT '',
  jp_plain TEXT NOT NULL DEFAULT '',
  jp_tone TEXT NOT NULL DEFAULT ''
);
-- Related vocabulary: one row per (character, multi-character word containing it), pre-sorted by rank.
CREATE TABLE ${t.chars} (
  ch TEXT NOT NULL,
  rank INTEGER NOT NULL,       -- weight * 100 + min(len, 99)
  entry_id INTEGER NOT NULL,
  PRIMARY KEY (ch, rank, entry_id)
) WITHOUT ROWID;
-- External-content FTS5 index over the definitions column; rows are inserted explicitly by the importer.
CREATE VIRTUAL TABLE ${t.fts} USING fts5(
  definitions, content='${t.entries}', content_rowid='id', tokenize='porter unicode61 remove_diacritics 2'
);`;
}

// Partial indexes: creating them on an existing table writes no rows.
export const jyutpingIndexSql = (slot) => ['plain', 'tone']
  .map((k) => `CREATE INDEX IF NOT EXISTS idx_${slot}_jp_${k} ON entries_${slot}(jp_${k}) WHERE jp_${k} != '';`)
  .join('\n');

export function indexSlotSql(slot) {
  const t = tables(slot);
  return `
CREATE INDEX idx_${slot}_simplified ON ${t.entries}(simplified);
CREATE INDEX idx_${slot}_traditional ON ${t.entries}(traditional);
CREATE INDEX idx_${slot}_pinyin_plain ON ${t.entries}(pinyin_plain, weight, len, id);
CREATE INDEX idx_${slot}_pinyin_tone ON ${t.entries}(pinyin_tone, weight, len, id);
${jyutpingIndexSql(slot)}`;
}
