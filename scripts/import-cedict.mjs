import { readFileSync, writeFileSync, mkdirSync, appendFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import path from 'node:path';
import os from 'node:os';
import { CANTO_SOURCES, mergeCantonese } from './lib/canto.js';
import { pinyinKeys } from '../src/pinyin.js';
import { parseCedict, validate, sha256 } from './lib/cedict.js';
import { buildSlotSql } from './lib/sql.js';
import { readEntries, diffEntries, buildSyncSql } from './lib/sync.js';
import { makeD1 } from './lib/d1.js';
import { decodeSource } from './lib/source.js';
import { SLOTS, tables, META_SQL, jyutpingIndexSql } from '../src/schema.js';

export const DEFAULT_SOURCE = 'https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.zip';

const { values: opts } = parseArgs({
  options: {
    source: { type: 'string', default: process.env.CEDICT_URL || DEFAULT_SOURCE },
    local: { type: 'boolean', default: false },
    remote: { type: 'boolean', default: false },
    force: { type: 'boolean', default: false },
    'canto-source': { type: 'string', multiple: true },
    'dry-run': { type: 'boolean', default: false },
    'min-entries': { type: 'string', default: '100000' },
    'max-drop': { type: 'string', default: '0.05' },
    'max-writes': { type: 'string', default: '50000' },
    'persist-to': { type: 'string', default: '.wrangler/state' },
  },
});

const log = (...a) => console.log(...a);
const summary = (line) => process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + '\n');
const sqlStr = (s) => `'${String(s).replace(/'/g, "''")}'`;
const stateSql = (state) => `INSERT OR REPLACE INTO meta(key, value) VALUES ('state', ${sqlStr(JSON.stringify(state))});`;

async function download(source, previousEtag) {
  if (!/^https?:\/\//.test(source)) {
    return { buf: readFileSync(source), etag: null, notModified: false };
  }
  const res = await fetch(source, { headers: previousEtag ? { 'If-None-Match': previousEtag } : {} });
  if (res.status === 304) return { notModified: true };
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status} ${res.statusText} (${source})`);
  return { buf: Buffer.from(await res.arrayBuffer()), etag: res.headers.get('etag') || res.headers.get('last-modified'), notModified: false };
}

function readState(d1) {
  // Only create the table when it is missing, so an up-to-date run writes nothing.
  if (!d1.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'meta'").length) {
    d1.query(META_SQL.replace(/;$/, ''));
  }
  const rows = d1.query("SELECT value FROM meta WHERE key = 'state'");
  return rows.length ? JSON.parse(rows[0].value) : null;
}

function verifySlot(d1, slot, entries) {
  const t = tables(slot);
  const [r] = d1.query(`SELECT (SELECT COUNT(*) FROM ${t.entries}) AS entries, (SELECT COUNT(*) FROM ${t.fts}_docsize) AS fts_docs`);
  if (r.entries !== entries || r.fts_docs !== entries) {
    throw new Error(`Verification of slot "${slot}" failed: expected ${entries}, found ${r.entries} entries and ${r.fts_docs} FTS documents.`);
  }
}

function runSql(d1, name, sql) {
  const dir = path.join(os.tmpdir(), 'myhanzi-import');
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  writeFileSync(file, sql);
  d1.file(file);
}

async function main() {
  if (opts.local === opts.remote && !opts['dry-run']) {
    throw new Error('Specify exactly one of --local or --remote (or --dry-run).');
  }
  const maxWrites = Number(opts['max-writes']);
  if (!(maxWrites >= 1000)) throw new Error('--max-writes must be a number of at least 1000.');
  const dryRun = opts['dry-run'];
  const d1 = dryRun ? null : makeD1({ remote: opts.remote, persistTo: opts['persist-to'] });
  const state = dryRun ? null : readState(d1);
  log(state ? `Current release: ${state.sha256.slice(0, 12)} (${state.header.date || 'unknown date'}), slot "${state.slot}", ${state.entries} entries.` : 'No release imported yet.');

  log(`Fetching ${opts.source} ...`);
  const dl = await download(opts.source, !opts.force && state?.canto && state?.etag ? state.etag : null);
  if (dl.notModified) {
    log('Source reports "304 Not Modified": dictionary is up to date.');
    summary('CC-CEDICT: already up to date (304 Not Modified).');
    return;
  }
  const text = decodeSource(dl.buf);
  const cantoTexts = [];
  for (const s of opts['canto-source'] ?? CANTO_SOURCES) cantoTexts.push(decodeSource((await download(s)).buf));
  const hash = sha256([text, ...cantoTexts].join('\n'));
  if (state && state.sha256 === hash && !opts.force) {
    log(`Release ${hash.slice(0, 12)} is already imported: nothing to do.`);
    summary(`CC-CEDICT: already up to date (${hash.slice(0, 12)}).`);
    return;
  }

  const parsed = parseCedict(text);
  log(`Parsed ${parsed.entries.length} entries, ${parsed.skipped.length} unparseable lines. Header: ${JSON.stringify(parsed.header)}`);
  const problems = validate(parsed, {
    minEntries: Number(opts['min-entries']),
    maxDrop: Number(opts['max-drop']),
    previousCount: opts.force ? null : state?.cedictEntries ?? state?.entries ?? null,
  });
  if (problems.length) throw new Error(`Validation failed, database untouched:\n - ${problems.join('\n - ')}`);
  log('Validation passed.');
  const entries_ = mergeCantonese(parsed.entries, cantoTexts, pinyinKeys);
  if (dryRun) {
    log('Dry run: stopping before any database changes.');
    return;
  }

  const release = { canto: true, cedictEntries: parsed.entries.length, sha256: hash, etag: dl.etag || null, header: parsed.header, source: opts.source, importedAt: new Date().toISOString() };

  // Upgrade a database created before Cantonese support.
  if (state && !d1.query(`SELECT 1 FROM pragma_table_info('entries_${state.slot}') WHERE name = 'jyutping'`).length) {
    const columns = ['jyutping', 'jp_plain', 'jp_tone'].map((c) => `ALTER TABLE entries_${state.slot} ADD COLUMN ${c} TEXT NOT NULL DEFAULT '';`);
    runSql(d1, 'upgrade.sql', [...columns, jyutpingIndexSql(state.slot)].join('\n'));
  }

  // First import into an empty database: a full load. This does not fit in the free plan's daily limit.
  if (!state) {
    const slot = SLOTS[0];
    const { sql } = buildSlotSql(entries_, slot);
    log(`Empty database: loading all entries into slot "${slot}" (${(sql.length / 1e6).toFixed(1)} MB of SQL) ...`);
    runSql(d1, `load-${slot}.sql`, sql);
    verifySlot(d1, slot, entries_.length);
    d1.query(stateSql({ ...release, slot, entries: entries_.length }).replace(/;$/, ''));
    log('Activated.');
    summary(`CC-CEDICT: imported ${entries_.length} entries.`);
    return;
  }

  log('Comparing with the database ...');
  const changes = diffEntries(readEntries(d1, state.slot), entries_);
  const sync = buildSyncSql(changes, state.slot, maxWrites);
  const entries = state.entries + sync.added;
  log(`${changes.length} changed entries; applying ${sync.applied} (at most about ${sync.writes} rows written).`);

  const newState = {
    ...release,
    slot: state.slot,
    entries,
    // Time Travel restore point used by rollback.mjs.
    restorePoint: sync.applied ? release.importedAt : state.restorePoint ?? null,
  };
  if (sync.remaining) {
    // Keep the old release details and a unique hash, so the next run continues and cached replies expire.
    Object.assign(newState, { sha256: sha256(`partial:${hash}:${release.importedAt}`), header: state.header, etag: null, partial: true });
  }
  // The changes and the new state go in one file, so they are applied together.
  runSql(d1, 'sync.sql', [...sync.statements, stateSql(newState)].join('\n') + '\n');
  verifySlot(d1, state.slot, entries);

  const message = sync.remaining
    ? `applied ${sync.applied} changes, ${sync.remaining} left for the next run`
    : `up to date, ${sync.applied} changes applied, ${entries} entries`;
  log(`Done: ${message}.`);
  summary(`CC-CEDICT: ${message}.`);
}

main().catch((err) => {
  console.error(`\nImport failed: ${err.message}`);
  summary(`CC-CEDICT import FAILED: ${err.message.split('\n')[0]}`);
  process.exit(1);
});
