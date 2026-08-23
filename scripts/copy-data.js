/**
 * scripts/copy-data.js
 * REQ-BUILD-001: Copy non-TypeScript assets into dist/ after tsc.
 *
 * tsc only emits .js — it does not copy .json data files. The DTC pack
 * (dtc-core-pack-v1.json, ~4,654 codes) must land in dist/ or the server
 * boots with only the 71 curated codes and logs a warning.
 *
 * This used to be a shell one-liner using `mkdir -p` and `cp`. Those are
 * Unix-only, so `npm run build` failed on Windows CMD with "The syntax of
 * the command is incorrect." Node's own fs API works identically on
 * Windows, macOS and Linux, and needs no extra dependency.
 */

const fs = require('node:fs');
const path = require('node:path');

const PAIRS = [
  {
    from: path.join('src', 'knowledge', 'packs', 'data'),
    to: path.join('dist', 'knowledge', 'packs', 'data'),
  },
];

let copied = 0;

for (const pair of PAIRS) {
  const srcDir = path.resolve(__dirname, '..', pair.from);
  const outDir = path.resolve(__dirname, '..', pair.to);

  if (!fs.existsSync(srcDir)) {
    console.warn(`[copy-data] source missing, skipped: ${pair.from}`);
    continue;
  }

  fs.mkdirSync(outDir, { recursive: true });

  for (const entry of fs.readdirSync(srcDir)) {
    if (!entry.endsWith('.json')) continue;
    fs.copyFileSync(path.join(srcDir, entry), path.join(outDir, entry));
    copied++;
  }
}

console.log(`[copy-data] copied ${copied} data file(s) into dist/`);
