// Merges CC-Canto and the CC-CEDICT Cantonese readings into the CEDICT entries.
const LINE = /^(\S+) (\S+) \[([^\]]*)\] \{([^}]*)\}(?:\s*\/(.*)\/)?/;
export const CANTO_SOURCES = ['https://cantonese.org/cccanto-170202.zip', 'https://cantonese.org/cccedict-canto-readings-150923.zip'];
export const CANTO_WEIGHT = 2; // sorts after every Mandarin entry (weights 0 and 1)

export const jyutpingKeys = (jp) => {
  const tone = jp.toLowerCase().replace(/[^a-z1-6]/g, '');
  return { jyutping: jp, jp_tone: tone, jp_plain: tone.replace(/\d/g, '') };
};

export function mergeCantonese(entries, texts, pinyinKeys) {
  const rows = texts.flatMap((t) => t.split('\n')).map((l) => !l.startsWith('#') && LINE.exec(l.trim())).filter(Boolean);
  if (rows.length < 2) throw new Error('No Cantonese rows parsed.');
  const exact = new Map();
  const word = new Map();
  for (const [, t, s, py, jp, defs] of rows) {
    if (defs) continue;
    exact.set(`${t} ${s} ${py.toLowerCase()}`, jp);
    const k = `${t} ${s}`;
    word.set(k, word.has(k) && word.get(k) !== jp ? null : jp);
  }
  const out = entries.map((e) => {
    const k = `${e.traditional} ${e.simplified}`;
    return { ...e, ...jyutpingKeys(exact.get(`${k} ${e.pinyin.toLowerCase()}`) ?? word.get(k) ?? '') };
  });
  let id = out.length;
  for (const [, traditional, simplified, pinyin, jp, defs] of rows) {
    const definitions = defs?.split('/').map((d) => d.replace(/[\u0000-\u001f]/g, '').trim()).filter(Boolean);
    if (!definitions?.length) continue;
    const keys = pinyinKeys(pinyin);
    out.push({ id: ++id, traditional, simplified, pinyin, pinyin_plain: keys.plain, pinyin_tone: keys.tone, definitions, len: [...simplified].length, weight: CANTO_WEIGHT, ...jyutpingKeys(jp) });
  }
  return out;
}
