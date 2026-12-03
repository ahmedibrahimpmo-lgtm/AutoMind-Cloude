/**
 * src/credentials.ts
 *
 * Free-host credential bootstrap (Render). The Firebase Admin SDK reads a
 * service-account FILE named by GOOGLE_APPLICATION_CREDENTIALS. A host
 * without a file system for secrets supplies the JSON itself in
 * GOOGLE_APPLICATION_CREDENTIALS_JSON; it is written to a private temp
 * file before anything imports firebase-admin. A Render "Secret File"
 * (GOOGLE_APPLICATION_CREDENTIALS=/etc/secrets/…) works without this.
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export function bootstrapCredentials(env: NodeJS.ProcessEnv = process.env): string | null {
  const json = env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
  if (!json || env.GOOGLE_APPLICATION_CREDENTIALS) return null;
  try {
    const parsed = JSON.parse(json) as { project_id?: string };
    const file = path.join(os.tmpdir(), 'automind-sa.json');
    fs.writeFileSync(file, json, { mode: 0o600 });
    env.GOOGLE_APPLICATION_CREDENTIALS = file;
    if (parsed.project_id && !env.GOOGLE_CLOUD_PROJECT) {
      env.GOOGLE_CLOUD_PROJECT = parsed.project_id;
    }
    return parsed.project_id ?? null;
  } catch {
    throw new Error('GOOGLE_APPLICATION_CREDENTIALS_JSON is not valid JSON.');
  }
}

bootstrapCredentials();
