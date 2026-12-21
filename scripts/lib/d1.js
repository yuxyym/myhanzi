import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const wranglerBin = path.join(root, 'node_modules/wrangler/bin/wrangler.js');

export function makeD1({ remote, config = 'wrangler.toml', persistTo = '.wrangler/state' }) {
  function run(args) {
    const full = ['d1', 'execute', 'DB', '--config', config, '--yes', ...(remote ? ['--remote'] : ['--local', '--persist-to', persistTo]), ...args];
    try {
      return execFileSync(process.execPath, [wranglerBin, ...full], {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 256 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1', NO_COLOR: '1' },
      });
    } catch (err) {
      const detail = `${err.stdout || ''}\n${err.stderr || ''}`.trim();
      throw new Error(`wrangler d1 execute failed:\n${detail.slice(-3000)}`);
    }
  }

  return {
    remote,
    query(sql) {
      const out = run(['--json', '--command', sql]);
      const parsed = JSON.parse(out.slice(out.indexOf('[')));
      const last = parsed[parsed.length - 1];
      if (last.success === false) throw new Error(`Query failed: ${sql}`);
      return last.results || [];
    },
    file(filePath) {
      run(['--file', filePath]);
    },
  };
}
