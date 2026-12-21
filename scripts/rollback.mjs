import { parseArgs } from 'node:util';
import { makeD1 } from './lib/d1.js';

const { values } = parseArgs({ options: { local: { type: 'boolean' }, remote: { type: 'boolean' }, 'persist-to': { type: 'string', default: '.wrangler/state' } } });
if (values.local === values.remote) {
  console.error('Specify exactly one of --local or --remote.');
  process.exit(1);
}
const sqlStr = (s) => `'${String(s).replace(/'/g, "''")}'`;
try {
  const d1 = makeD1({ remote: values.remote, persistTo: values['persist-to'] });
  const rows = d1.query("SELECT value FROM meta WHERE key = 'state'");
  if (!rows.length) throw new Error('Nothing imported yet.');
  const cur = JSON.parse(rows[0].value);
  if (!cur.previous) throw new Error('There is no previous release to roll back to.');
  const next = {
    ...cur,
    slot: cur.previous.slot,
    sha256: cur.previous.sha256,
    header: cur.previous.header,
    entries: cur.previous.entries,
    etag: null,
    importedAt: new Date().toISOString(),
    previous: { slot: cur.slot, sha256: cur.sha256, header: cur.header, entries: cur.entries },
  };
  d1.query(`INSERT OR REPLACE INTO meta(key, value) VALUES ('state', ${sqlStr(JSON.stringify(next))})`);
  console.log(`Active release is now ${next.sha256.slice(0, 12)} (${next.header.date || 'unknown date'}) on slot "${next.slot}". Run again to roll forward.`);
} catch (err) {
  console.error(`Rollback failed: ${err.message}`);
  process.exit(1);
}
