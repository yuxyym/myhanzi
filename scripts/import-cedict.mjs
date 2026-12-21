import { readFileSync, writeFileSync, mkdirSync, appendFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import path from 'node:path';
import os from 'node:os';
import { parseCedict, validate, sha256 } from './lib/cedict.js';
import { buildSlotSql } from './lib/sql.js';
import { makeD1 } from './lib/d1.js';
import { decodeSource } from './lib/source.js';
import { SLOTS, otherSlot, tables, META_SQL } from '../src/schema.js';

export const DEFAULT_SOURCE = 'https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.zip';
const MIN_SECONDS_BETWEEN_FLIPS = 120;

const { values: opts } = parseArgs({
  options: {
    source: { type: 'string', default: process.env.CEDICT_URL || DEFAULT_SOURCE },
    local: { type: 'boolean', default: false },
    remote: { type: 'boolean', default: false },
    force: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
    'min-entries': { type: 'string', default: '100000' },
    'max-drop': { type: 'string', default: '0.05' },
    'persist-to': { type: 'string', default: '.wrangler/state' },
  },
});

const log = (...a) => console.log(...a);
const summary = (line) => process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + '\n');
const sqlStr = (s) => `'${String(s).replace(/'/g, "''")}'`;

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
  d1.query(META_SQL.replace(/;$/, ''));
  const rows = d1.query("SELECT value FROM meta WHERE key = 'state'");
  return rows.length ? JSON.parse(rows[0].value) : null;
}

function verifySlot(d1, slot, expected, sample) {
  const t = tables(slot);
  const match = sample.definitions[0].match(/[A-Za-z]{4,}/)?.[0];
  const rows = d1.query(
    `SELECT
       (SELECT COUNT(*) FROM ${t.entries}) AS entries,
       (SELECT COUNT(*) FROM ${t.fts}_docsize) AS fts_docs,
       (SELECT COUNT(*) FROM ${t.chars}) AS char_rows,
       (SELECT COUNT(*) FROM ${t.entries} WHERE id = ${sample.id} AND simplified = ${sqlStr(sample.simplified)} AND pinyin = ${sqlStr(sample.pinyin)}) AS sample_ok,
       (SELECT COUNT(*) FROM ${t.entries} WHERE id IN (SELECT rowid FROM ${t.fts} WHERE ${t.fts} MATCH ${sqlStr(`"${match || 'x'}"`)})) AS fts_hits`,
  );
  const r = rows[0];
  const problems = [];
  if (r.entries !== expected.entries) problems.push(`entries: expected ${expected.entries}, found ${r.entries}`);
  if (r.fts_docs !== expected.entries) problems.push(`FTS documents: expected ${expected.entries}, found ${r.fts_docs}`);
  if (r.char_rows !== expected.charRows) problems.push(`char_index rows: expected ${expected.charRows}, found ${r.char_rows}`);
  if (r.sample_ok !== 1) problems.push('sample entry lookup failed');
  if (match && r.fts_hits < 1) problems.push(`FTS search for "${match}" returned nothing`);
  if (problems.length) throw new Error(`Verification of slot "${slot}" failed: ${problems.join('; ')}`);
}

async function main() {
  if (opts.local === opts.remote && !opts['dry-run']) {
    throw new Error('Specify exactly one of --local or --remote (or --dry-run).');
  }
  const dryRun = opts['dry-run'];
  const d1 = dryRun ? null : makeD1({ remote: opts.remote, persistTo: opts['persist-to'] });
  const state = dryRun ? null : readState(d1);
  log(state ? `Current release: ${state.sha256.slice(0, 12)} (${state.header.date || 'unknown date'}), slot "${state.slot}", ${state.entries} entries.` : 'No release imported yet.');

  log(`Fetching ${opts.source} ...`);
  const dl = await download(opts.source, !opts.force && state?.etag ? state.etag : null);
  if (dl.notModified) {
    log('Source reports "304 Not Modified": dictionary is up to date.');
    summary('CC-CEDICT: already up to date (304 Not Modified).');
    return;
  }
  const text = decodeSource(dl.buf);
  const hash = sha256(text);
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
    previousCount: opts.force ? null : state?.entries ?? null,
  });
  if (problems.length) throw new Error(`Validation failed, database untouched:\n - ${problems.join('\n - ')}`);
  log('Validation passed.');
  if (dryRun) {
    log('Dry run: stopping before any database changes.');
    return;
  }

  if (state && !opts.force) {
    const age = (Date.now() - Date.parse(state.importedAt)) / 1000;
    if (age < MIN_SECONDS_BETWEEN_FLIPS) throw new Error(`Last import was ${Math.round(age)}s ago; wait or use --force.`);
  }
  const target = state ? otherSlot(state.slot) : SLOTS[0];
  const { sql, charRows } = buildSlotSql(parsed.entries, target);
  const dir = path.join(os.tmpdir(), 'myhanzi-import');
  mkdirSync(dir, { recursive: true });
  const sqlFile = path.join(dir, `load-${target}.sql`);
  writeFileSync(sqlFile, sql);
  log(`Loading slot "${target}" (${(sql.length / 1e6).toFixed(1)} MB of SQL) ...`);
  d1.file(sqlFile);

  const sample = parsed.entries[Math.floor(parsed.entries.length / 2)];
  verifySlot(d1, target, { entries: parsed.entries.length, charRows }, sample);
  log('Slot verified (row counts, FTS index, sample lookups).');

  const newState = {
    slot: target,
    sha256: hash,
    etag: dl.etag || null,
    entries: parsed.entries.length,
    header: parsed.header,
    source: opts.source,
    importedAt: new Date().toISOString(),
    previous: state ? { slot: state.slot, sha256: state.sha256, header: state.header, entries: state.entries } : null,
  };
  d1.query(`INSERT OR REPLACE INTO meta(key, value) VALUES ('state', ${sqlStr(JSON.stringify(newState))})`);
  const confirmed = readState(d1);
  if (confirmed?.sha256 !== hash || confirmed.slot !== target) throw new Error('Activation could not be confirmed.');
  log(`Activated release ${hash.slice(0, 12)} on slot "${target}". Previous slot "${state?.slot ?? '-'}" is kept for rollback.`);
  summary(`CC-CEDICT: imported ${parsed.entries.length} entries (release ${parsed.header.date || hash.slice(0, 12)}) into slot ${target}.`);
}

main().catch((err) => {
  console.error(`\nImport failed: ${err.message}`);
  summary(`CC-CEDICT import FAILED: ${err.message.split('\n')[0]}`);
  process.exit(1);
});
