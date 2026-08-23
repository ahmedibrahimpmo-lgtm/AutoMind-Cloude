/**
 * scripts/dev.js
 * REQ-BUILD-002: Cross-platform local dev boot.
 *
 * The old script was:
 *   STORAGE_DRIVER=memory AUTH_MODE=none ts-node src/server.ts
 *
 * That VAR=value prefix is Unix shell syntax. On Windows CMD it fails.
 * Setting the variables here in Node works identically everywhere.
 *
 * Runs the compiled server, so `npm run build` must succeed first
 * (npm run dev does that automatically).
 *
 * Override any value from your own shell if you want, e.g.
 *   PORT=9000 npm run dev        (macOS/Linux)
 *   set PORT=9000 && npm run dev (Windows CMD)
 */

process.env.STORAGE_DRIVER = process.env.STORAGE_DRIVER || 'memory';
process.env.AUTH_MODE = process.env.AUTH_MODE || 'none';
process.env.PORT = process.env.PORT || '8080';

console.log(
  `[dev] storage=${process.env.STORAGE_DRIVER} ` +
    `auth=${process.env.AUTH_MODE} port=${process.env.PORT}`,
);

require('../dist/server.js');
