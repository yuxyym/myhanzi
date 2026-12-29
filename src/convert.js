import { tables } from './schema.js';
import { numberedToMarked } from './pinyin.js';

const HAN = /\p{Script=Han}/u;
const MAX_WORD = 8;
const CHUNK = 100;

const READING = {
  的: 'de5', 了: 'le5', 着: 'zhe5', 著: 'zhe5', 得: 'de5', 地: 'di4', 和: 'he2', 都: 'dou1',
  还: 'hai2', 還: 'hai2', 不: 'bu4', 行: 'xing2', 长: 'chang2', 長: 'chang2', 为: 'wei4', 為: 'wei4',
  要: 'yao4', 么: 'me5', 麼: 'me5', 吗: 'ma5', 嗎: 'ma5', 呢: 'ne5', 个: 'ge4', 個: 'ge4',
  会: 'hui4', 會: 'hui4', 大: 'da4', 看: 'kan4', 好: 'hao3', 中: 'zhong1',
};
const TO_TRADITIONAL = { 后: '後', 里: '裡', 么: '麼', 于: '於', 着: '著', 发: '發', 了: '了', 面: '面', 只: '只' };
const TO_SIMPLIFIED = { 著: '着', 乾: '干' };

function candidates(chars) {
  const found = new Set();
  for (let i = 0; i < chars.length; i++) {
    for (let j = i; j < chars.length && j < i + MAX_WORD && HAN.test(chars[j]); j++) {
      found.add(chars.slice(i, j + 1).join(''));
    }
  }
  return [...found];
}

async function lookup(db, slot, words, columns, canto) {
  const found = new Map();
  if (!words.length) return found;
  const t = tables(slot);
  const stmts = [];
  for (let i = 0; i < words.length; i += CHUNK) {
    const part = words.slice(i, i + CHUNK);
    const marks = part.map((_, n) => `?${n + 1}`).join(',');
    const where = columns.map((c) => `${c} IN (${marks})`).join(' OR ');
    stmts.push(
      db.prepare(`SELECT * FROM ${t.entries} WHERE ${where}`).bind(...part),
    );
  }
  const rows = new Map();
  for (const set of await db.batch(stmts)) for (const r of set.results) if (canto || r.weight < 2) rows.set(r.id, r);
  for (const r of [...rows.values()].sort((a, b) => a.weight - b.weight || a.id - b.id)) {
    for (const key of new Set(columns.map((c) => r[c]))) {
      if (!found.has(key)) found.set(key, []);
      found.get(key).push(r);
    }
  }
  return found;
}

function segment(chars, found) {
  const best = new Array(chars.length + 1);
  best[chars.length] = { cost: 0 };
  for (let i = chars.length - 1; i >= 0; i--) {
    best[i] = { cost: best[i + 1].cost + (HAN.test(chars[i]) ? 2 : 1), end: i + 1 };
    for (let j = i + 1; j <= chars.length && j <= i + MAX_WORD; j++) {
      if (!found.has(chars.slice(i, j).join(''))) continue;
      const cost = best[j].cost + 1;
      if (cost <= best[i].cost) best[i] = { cost, end: j };
    }
  }
  const out = [];
  for (let i = 0; i < chars.length; i = best[i].end) out.push(chars.slice(i, best[i].end).join(''));
  return out;
}

export async function convert(db, slot, text, to, canto = true) {
  const chars = [...text];
  const from = to === 'traditional' ? 'simplified' : 'traditional';
  const found = await lookup(db, slot, candidates(chars), [from], canto);
  const single = to === 'traditional' ? TO_TRADITIONAL : TO_SIMPLIFIED;
  const result = segment(chars, found)
    .map((word) => single[word] ?? found.get(word)?.[0][to] ?? word)
    .join('');
  return { query: text, to, result };
}

export async function toPinyin(db, slot, text, canto = true) {
  const chars = [...text];
  const found = await lookup(db, slot, candidates(chars), ['simplified', 'traditional'], canto);
  let out = '';
  const segments = segment(chars, found).map((word) => {
    const rows = found.get(word);
    if (!rows) {
      out += word;
      return { text: word, pinyin: null };
    }
    const row = rows.find((r) => r.pinyin === READING[word]) ?? rows[0];
    const pinyin = numberedToMarked(row.pinyin);
    if (out && !/[\s(（“‘《「]$/u.test(out)) out += ' ';
    out += pinyin;
    return { text: word, pinyin, pinyinNumbered: row.pinyin, jyutping: row.jyutping || undefined };
  });
  return { query: text, pinyin: out, segments };
}