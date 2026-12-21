import { createHash } from 'node:crypto';
import { pinyinKeys } from '../../src/pinyin.js';

const LINE = /^(\S+)\s+(\S+)\s+\[([^\]]*)\]\s+\/(.+)\/\s*$/;
const HAN = /\p{Script=Han}/u;
const LOW_VALUE_DEF = /^(surname |variant of |old variant of |archaic variant of |erhua variant of |also written |Japanese variant of |same as )/;

export const sha256 = (text) => createHash('sha256').update(text).digest('hex');

export function parseHeader(text) {
  const header = {};
  for (const line of text.split('\n')) {
    if (!line.startsWith('#')) break;
    const m = /^#!\s*([\w-]+)=(.*)$/.exec(line.trim());
    if (m) header[m[1]] = m[2].trim();
  }
  return header;
}

const stripControl = (s) => s.replace(/[\u0000-\u001f\u007f]/g, '');

export function parseCedict(text) {
  const header = parseHeader(text);
  const entries = [];
  const skipped = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, '');
    if (line === '' || line.startsWith('#')) continue;
    const m = LINE.exec(line);
    if (!m) {
      skipped.push({ lineNo: i + 1, line: line.slice(0, 120) });
      continue;
    }
    const [, traditional, simplified, pinyin, defs] = m;
    const definitions = defs
      .split('/')
      .map((d) => stripControl(d).trim())
      .filter(Boolean);
    if (definitions.length === 0) {
      skipped.push({ lineNo: i + 1, line: line.slice(0, 120) });
      continue;
    }
    const keys = pinyinKeys(pinyin);
    const len = [...simplified].length;
    entries.push({
      id: entries.length + 1,
      traditional,
      simplified,
      pinyin: pinyin.trim(),
      pinyin_plain: keys.plain,
      pinyin_tone: keys.tone,
      definitions,
      len,
      weight: definitions.every((d) => LOW_VALUE_DEF.test(d)) ? 1 : 0,
    });
  }
  return { header, entries, skipped };
}

export function validate({ header, entries, skipped }, { minEntries = 100000, previousCount = null, maxDrop = 0.05 } = {}) {
  const problems = [];
  if (entries.length < minEntries) problems.push(`Only ${entries.length} entries parsed (minimum ${minEntries}).`);
  if (header.entries && Number(header.entries) !== entries.length) {
    problems.push(`Header says ${header.entries} entries but ${entries.length} were parsed.`);
  }
  if (skipped.length > Math.max(5, entries.length * 0.0005)) {
    problems.push(`${skipped.length} unparseable lines (first: line ${skipped[0].lineNo}: ${skipped[0].line}).`);
  }
  const withHan = entries.filter((e) => HAN.test(e.simplified)).length;
  if (entries.length && withHan / entries.length < 0.95) {
    problems.push(`Only ${withHan}/${entries.length} headwords contain Chinese characters.`);
  }
  if (previousCount && entries.length < previousCount * (1 - maxDrop)) {
    problems.push(`Entry count dropped from ${previousCount} to ${entries.length} (more than ${maxDrop * 100}%).`);
  }
  return problems;
}

export function charIndexRows(entries) {
  const rows = [];
  for (const e of entries) {
    if (e.len < 2) continue;
    const seen = new Set();
    for (const ch of e.simplified + e.traditional) {
      if (HAN.test(ch)) seen.add(ch);
    }
    const rank = e.weight * 100 + Math.min(e.len, 99);
    for (const ch of seen) rows.push([ch, rank, e.id]);
  }
  return rows;
}
