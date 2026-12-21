// The game engine must run with no browser: no window, document or
// localStorage. That keeps it reusable by a native app or a server.
// Run: node tests/unit/engine-portable.test.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/engine');
let failed = 0;

for (const file of readdirSync(dir).filter(f => f.endsWith('.js'))) {
  // testOverrides.js is the one module allowed to look for a window (dev builds only).
  if (file !== 'testOverrides.js') {
    const code = readFileSync(path.join(dir, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const g of ['window.', 'document.', 'localStorage', "from 'react'"]) {
      if (code.includes(g)) { console.log(`  ✗ ${file} uses ${g}`); failed++; }
    }
  }
  try {
    await import(path.join(dir, file));
    console.log(`  ✓ ${file} loads in Node`);
  } catch (e) {
    console.log(`  ✗ ${file} failed to load: ${e.message}`); failed++;
  }
}

const { testOverrides } = await import(path.join(dir, 'testOverrides.js'));
if (Object.keys(testOverrides()).length !== 0) { console.log('  ✗ test overrides active outside a dev build'); failed++; }

console.log(failed ? `${failed} failed` : 'Engine is browser-free — ok');
process.exit(failed ? 1 : 0);
