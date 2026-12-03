/**
 * src/server.ts
 *
 * REQ-CLOUD-019: Standalone HTTP server. Use this to run the gateway on
 * a laptop (Cloud Run also runs this entrypoint).
 *
 *   npm run dev     -> memory storage, no auth, port 8080
 */

// Must run before anything imports firebase-admin.
import './credentials';
import { createApp } from './app';
import { loadConfig } from './config';

const config = loadConfig();
const app = createApp(config);

app.listen(config.port, () => {
  console.log(`[gateway] listening on http://0.0.0.0:${config.port}`);
});
