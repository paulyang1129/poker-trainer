// Runs every tests/unit/*.test.mjs file in turn and stops at the first failure.
// Run: npm run test:unit
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));
for (const file of readdirSync(dir).filter(f => f.endsWith('.test.mjs')).sort()) {
  console.log(`\n▶ ${file}`);
  const r = spawnSync(process.execPath, [path.join(dir, file)], { stdio: 'inherit' });
  if (r.status !== 0) { console.error(`\n✗ ${file} failed`); process.exit(r.status ?? 1); }
}
console.log('\nAll unit tests passed.');
