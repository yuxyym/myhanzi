const MARKS = {
  a: 'āáǎà',
  e: 'ēéěè',
  i: 'īíǐì',
  o: 'ōóǒò',
  u: 'ūúǔù',
  v: 'ǖǘǚǜ',
};
const MARK_TO_BASE = {};
const BASE_TO_MARK = {};
for (const [base, marks] of Object.entries(MARKS)) {
  BASE_TO_MARK[base] = [...marks];
  [...marks].forEach((m, i) => {
    MARK_TO_BASE[m] = { base, tone: i + 1 };
  });
}

export function syllableToMarked(syllable) {
  const m = /^(.*?)([0-5])$/.exec(syllable);
  let body = m ? m[1] : syllable;
  const tone = m ? Number(m[2]) : 0;
  body = body.replace(/u:/g, 'ü').replace(/U:/g, 'Ü');
  if (tone === 0 || tone === 5) return body;

  const lower = body.toLowerCase().replace(/ü/g, 'v');
  let idx = lower.search(/[ae]/);
  if (idx < 0) idx = lower.indexOf('ou');
  if (idx < 0) {
    for (let i = lower.length - 1; i >= 0; i--) {
      if ('aeiouv'.includes(lower[i])) {
        idx = i;
        break;
      }
    }
  }
  if (idx < 0) return body;

  const chars = [...body];
  const original = chars[idx];
  const base = lower[idx];
  let marked = BASE_TO_MARK[base][tone - 1];
  if (original !== original.toLowerCase()) marked = marked.toUpperCase();
  chars[idx] = marked;
  return chars.join('');
}

export function numberedToMarked(pinyin) {
  return pinyin.split(' ').map(syllableToMarked).join(' ');
}

export function pinyinKeys(pinyin) {
  const base = pinyin.toLowerCase().replace(/u:/g, 'u');
  return {
    plain: base.replace(/[^a-z]/g, ''),
    tone: base.replace(/[^a-z0-9]/g, '').replace(/0/g, '5'),
  };
}

const SYLLABLE =
  /(?:[zcs]h|[bpmfdtnlgkhjqxrzcsyw])?[aeiouv]+(?:ng(?![aeiouv])|n(?![aeiouv])|r(?![aeiouv]))?/y;

function marksToNumbered(token) {
  let plain = '';
  const tones = [];
  for (const ch of token) {
    const m = MARK_TO_BASE[ch];
    if (m) {
      plain += m.base;
      tones[plain.length - 1] = m.tone;
    } else {
      plain += ch === 'ü' ? 'v' : ch;
    }
  }
  let out = '';
  let pos = 0;
  while (pos < plain.length) {
    SYLLABLE.lastIndex = pos;
    const m = SYLLABLE.exec(plain);
    if (!m || m[0].length === 0) {
      out += plain.slice(pos);
      break;
    }
    out += m[0];
    let tone = 0;
    for (let i = pos; i < pos + m[0].length; i++) if (tones[i]) tone = tones[i];
    if (tone) out += tone;
    pos += m[0].length;
  }
  return out;
}

export function parsePinyinQuery(input) {
  const q = input.normalize('NFC').toLowerCase().replace(/u:/g, 'ü');
  if (!/^[\p{L}\p{N}\s'’\-·]+$/u.test(q)) return null;

  const hasDigits = /[0-9]/.test(q);
  const hasMarks = [...q].some((ch) => MARK_TO_BASE[ch]);
  let key;
  if (hasDigits) {
    key = [...q.replace(/[\s'’\-·]/g, '')]
      .map((ch) => (MARK_TO_BASE[ch] ? MARK_TO_BASE[ch].base : ch))
      .join('')
      .replace(/[üv]/g, 'u')
      .replace(/0/g, '5');
  } else if (hasMarks) {
    key = q
      .split(/[\s'’\-·]+/)
      .filter(Boolean)
      .map(marksToNumbered)
      .join('')
      .replace(/v/g, 'u');
  } else {
    key = q.replace(/[\s'’\-·]/g, '').replace(/[üv]/g, 'u');
  }
  if (!/^[a-z0-9]+$/.test(key) || /^[0-9]+$/.test(key)) return null;
  return { kind: /[0-9]/.test(key) ? 'tone' : 'plain', key };
}
