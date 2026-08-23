# Free deploy — get a public HTTPS URL without a credit card

Firebase **Cloud Functions requires the paid Blaze plan**. There is no way
around that inside Firebase. But the cloud is a plain Express app, so it
runs anywhere Node runs. This guide puts it on Render's free tier: a real
public HTTPS URL your app can reach from anywhere, no card required.

**Important:** Firestore itself is FREE on the Spark plan. Only *Functions*
needs Blaze. So you can keep using your real Firebase database later
(section 4) even while hosting the code elsewhere.

---

## What you get, and the honest limits

| | Free tier reality |
| --- | --- |
| Public HTTPS URL | yes, with managed TLS |
| Credit card | not required |
| RAM | 512 MB (this app needs far less) |
| Sleep | spins down after ~15 min idle |
| Cold start | ~30–60s on the first request after sleeping |
| Persistence | none with `STORAGE_DRIVER=memory` — data resets on restart |

The cold start is the thing to plan for: your app's first request after a
quiet period will take up to a minute. Hit `/healthz` in a browser to wake
the service before testing, and it stays warm while you work.

---

## 1. Put the code on GitHub

Render deploys from a Git repository, so the code needs to be on GitHub
(or GitLab). From the project folder:

```
git init
git add .
git commit -m "AutoMind cloud"
```

Create an empty repo on github.com, then:

```
git remote add origin https://github.com/YOUR-USERNAME/automind-cloud.git
git branch -M main
git push -u origin main
```

`.gitignore` already excludes `node_modules/`, `dist/`, and every `.env`
file, so no keys and no build output get committed.

## 2. Create the service on Render

1. Sign up at render.com (GitHub login is easiest — no card).
2. **New → Web Service**, connect the repo you just pushed.
3. Render reads `render.yaml` and fills in the settings. Confirm:
   - Runtime: **Node**
   - Build command: `npm install && npm run build`
   - Start command: `npm start`
   - Health check path: `/healthz`
   - Plan: **Free**
4. It will prompt for the two values marked `sync: false`:
   - `AUTOMIND_API_KEY` — 16+ chars. **This is what your app sends.**
   - `ADMIN_API_KEY` — 24+ chars, and it MUST be different. The server
     refuses to boot if the two match, by design.
5. **Create Web Service.** First build takes a few minutes.

## 3. Verify it is live

Render gives you a URL like `https://automind-cloud.onrender.com`.

Open in a browser:
```
https://automind-cloud.onrender.com/healthz
```
Expect `"totalDtcCodes": 4660` and three packs.

Test a real diagnosis (Windows CMD quoting):
```
curl -X POST https://automind-cloud.onrender.com/v1/diagnose ^
  -H "Authorization: Bearer YOUR_APP_KEY" ^
  -H "Content-Type: application/json" ^
  -d "{\"protocol\":\"ACP-1.0\",\"messageType\":\"DIAGNOSTIC_REPORT\",\"timestamp\":\"2026-07-23T10:00:00.000Z\",\"vehicle\":{\"token\":\"vt_test\"},\"payload\":{\"dtcCodes\":[\"P0301\",\"P0420\"]}}"
```
Expect `rootCauses: [P0301]`, `symptoms: [P0420]`.

## 3b. Point the app at it

Two changes in the mobile/AAOS app, nothing else:

- Base URL → `https://automind-cloud.onrender.com`
- Header → `Authorization: Bearer YOUR_APP_KEY`

Because the URL is HTTPS, you do **not** need
`android:usesCleartextTraffic="true"` — that is only for plain-HTTP local
testing.

---

## 4. Optional: switch to real Firestore (still free)

`STORAGE_DRIVER=memory` loses data on every restart. To persist, point the
service at your real Firebase project — Firestore is free on Spark.

1. Firebase console → ⚙️ Project settings → **Service accounts** →
   **Generate new private key**. A JSON file downloads.
2. In Render → your service → **Environment**:
   - Change `STORAGE_DRIVER` to `firestore`
   - Add `GOOGLE_APPLICATION_CREDENTIALS_JSON` and paste the ENTIRE
     contents of that JSON file as the value.
3. Add this to the very top of `src/server.ts`, before anything else runs,
   so the Admin SDK finds the credentials:

```ts
// Free-host credential bootstrap: write the service account JSON supplied
// via env into a temp file, which is what the Admin SDK expects.
if (process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON) {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const file = path.join(os.tmpdir(), 'sa.json');
  fs.writeFileSync(file, process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON);
  process.env.GOOGLE_APPLICATION_CREDENTIALS = file;
}
```

4. Deploy the Firestore rules from your laptop (this does NOT need Blaze):
```
firebase deploy --only firestore:rules
```

That service account key is a full-access credential to your Firebase
project. Never commit it; only ever paste it into the host's environment
settings.

---

## When to move to Firebase Functions

Nothing here is wasted work — the app code, the auth header, the ACP
envelope, and the endpoints are identical. Moving to Firebase later means
upgrading to Blaze and changing one base URL in the app. Do it when you
want no cold starts, or when you are ready to run for real.
