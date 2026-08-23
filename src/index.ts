/**
 * src/index.ts
 *
 * REQ-CLOUD-019: Firebase Cloud Functions entrypoint.
 * The same Express app runs unchanged behind Functions or Cloud Run.
 *
 *   firebase deploy --only functions
 *   -> https://<region>-<project>.cloudfunctions.net/api/v1/diagnose
 */

import { onRequest } from 'firebase-functions/v2/https';

import { createApp } from './app';

export const api = onRequest(
  {
    region: 'europe-west1',
    memory: '512MiB',
    timeoutSeconds: 60,
    maxInstances: 20,
    /**
     * REQ-DEPLOY-001: secrets this function is allowed to read at runtime.
     * They live in Google Secret Manager, set once with:
     *   firebase functions:secrets:set AUTOMIND_API_KEY
     *   firebase functions:secrets:set ADMIN_API_KEY
     *
     * Non-sensitive config (STORAGE_DRIVER, AUTH_MODE, ...) comes from the
     * .env file instead — it is not secret and does not belong in Secret
     * Manager. NODE_ENV=production is set by the Functions runtime itself,
     * which is what arms the production safety gates in config.ts.
     */
    secrets: ['AUTOMIND_API_KEY', 'ADMIN_API_KEY'],
  },
  createApp(),
);
