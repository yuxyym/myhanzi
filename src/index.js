import { search, getWord, getChar } from './queries.js';
import { labelDialects, hideCantonese, fillJyutping } from './dialect.js';
import { convert, toPinyin } from './convert.js';

const DEFAULT_STATE_TTL_MS = 30_000;
const ttl = (env) => Number(env.STATE_TTL_MS ?? DEFAULT_STATE_TTL_MS);
let stateCache = { at: 0, value: null };

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const BASE_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'access-control-allow-origin': '*',
  'x-content-type-options': 'nosniff',
};

const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { ...BASE_HEADERS, ...extra } });

async function getState(env) {
  if (Date.now() - stateCache.at < ttl(env) && stateCache.value) return stateCache.value;
  let raw;
  try {
    raw = await env.DB.prepare("SELECT value FROM meta WHERE key = 'state'").first('value');
  } catch (err) {
    if (/no such table/i.test(String(err.message || err))) raw = null;
    else throw err;
  }
  if (!raw) throw new HttpError(503, 'not_imported', 'The dictionary has not been imported yet.');
  const value = JSON.parse(raw);
  stateCache = { at: Date.now(), value };
  return value;
}

const clampInt = (value, fallback, min, max) => {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

async function route(request, env, state) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const canto = url.searchParams.get('canto') !== '0';

  if (path === '/api/meta') {
    const h = state.header || {};
    return {
      body: {
        entries: state.entries,
        release: { date: h.date || null, version: h.version ? `${h.version}.${h.subversion || 0}` : null, sha256: state.sha256 },
        importedAt: state.importedAt,
        license: { name: 'CC BY-SA 4.0', url: h.license || 'https://creativecommons.org/licenses/by-sa/4.0/' },
        source: { name: 'CC-CEDICT', url: 'https://cc-cedict.org/wiki/' },
      },
    };
  }
  if (path === '/api/search') {
    const q = (url.searchParams.get('q') || '').trim();
    if (q.length > 100) throw new HttpError(400, 'query_too_long', 'Query is limited to 100 characters.');
    return { body: await search(env.DB, state.slot, q, clampInt(url.searchParams.get('limit'), 20, 1, 50), state.canto && canto, canto) };
  }
  if (path === '/api/convert' || path === '/api/pinyin') {
    const q = (url.searchParams.get('q') || '').normalize('NFC');
    if (!q.trim()) throw new HttpError(400, 'missing_query', 'Add some text in q.');
    if ([...q].length > 100) throw new HttpError(400, 'query_too_long', 'Query is limited to 100 characters.');
    if (path === '/api/pinyin') return { body: await toPinyin(env.DB, state.slot, q, canto) };

    const to = url.searchParams.get('to');
    if (to !== 'traditional' && to !== 'simplified') throw new HttpError(400, 'bad_to', 'to must be traditional or simplified.');
    return { body: await convert(env.DB, state.slot, q, to, canto) };
  }
  let m;
  if ((m = /^\/api\/word\/(.+)$/.exec(path))) {
    const text = decodeURIComponent(m[1]).normalize('NFC');
    if (!text || [...text].length > 30) throw new HttpError(400, 'bad_word', 'Word must be 1-30 characters.');
    return { body: await getWord(env.DB, state.slot, text) };
  }
  if ((m = /^\/api\/char\/(.+)$/.exec(path))) {
    const ch = decodeURIComponent(m[1]).normalize('NFC');
    if ([...ch].length !== 1) throw new HttpError(400, 'bad_char', 'Expected exactly one character.');
    const body = await getChar(env.DB, state.slot, ch, clampInt(url.searchParams.get('vocab_limit'), 40, 1, 100), clampInt(url.searchParams.get('vocab_offset'), 0, 0, 100000), canto);
    return { body };
  }
  throw new HttpError(404, 'not_found', 'Unknown endpoint.');
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { ...BASE_HEADERS, 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-max-age': '86400' } });
    }
    if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);

    try {
      const url = new URL(request.url);
      if (!url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
      if (url.pathname.replace(/\/+$/, '') === '/api/health') return json({ ok: true }, 200, { 'cache-control': 'no-store' });

      const state = await getState(env);
      const cache = caches.default;
      const key = new Request(`${url.origin}${url.pathname}${url.search}${url.search ? '&' : '?'}_v=4-${state.sha256.slice(0, 12)}${state.slot}`);
      const hit = await cache.match(key);
      if (hit) {
        const res = new Response(hit.body, hit);
        res.headers.set('x-cache', 'HIT');
        res.headers.set('cache-control', 'public, max-age=300');
        return res;
      }

      const { body } = await route(request, env, state);
      await labelDialects(env.DB, state.slot, body);
      if (state.canto) await fillJyutping(env.DB, state.slot, body);
      const shown = url.searchParams.get('canto') === '0' ? hideCantonese(body) : body;
      const res = json(shown, 200, { 'cache-control': 'public, max-age=300', 'x-cache': 'MISS' });
      const stored = new Response(res.clone().body, res);
      stored.headers.set('cache-control', 'public, max-age=86400');
      ctx.waitUntil(cache.put(key, stored));
      return res;
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.code, message: err.message }, err.status, { 'cache-control': 'no-store' });
      console.error(err);
      return json({ error: 'internal_error', message: 'Something went wrong.' }, 500, { 'cache-control': 'no-store' });
    }
  },
};
