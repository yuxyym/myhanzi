// Undoes the last dictionary update using D1 Time Travel (remote only; 7 days of history on the free plan).
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { makeD1 } from './lib/d1.js';

const { values } = parseArgs({ options: { local: { type: 'boolean' }, remote: { type: 'boolean' }, 'persist-to': { type: 'string' } } });
if (!values.remote || values.local) {
  console.error('Rollback works with --remote only. For a local database, delete .wrangler/state and import again.');
  process.exit(1);
}
try {
  const rows = makeD1({ remote: true }).query("SELECT value FROM meta WHERE key = 'state'");
  if (!rows.length) throw new Error('Nothing imported yet.');
  const { restorePoint } = JSON.parse(rows[0].value);
  if (!restorePoint) throw new Error('There is no update to roll back.');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  console.log(`Restoring the database to ${restorePoint} ...`);
  execFileSync(
    process.execPath,
    [path.join(root, 'node_modules/wrangler/bin/wrangler.js'), 'd1', 'time-travel', 'restore', 'DB', `--timestamp=${restorePoint}`],
    { cwd: root, stdio: 'inherit' },
  );
} catch (err) {
  console.error(`Rollback failed: ${err.message}`);
  process.exit(1);
}
