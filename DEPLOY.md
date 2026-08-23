# Deploying AutoMind cloud to Firebase & linking the app

Three parts:
1. Deploy the cloud to Firebase (Cloud Functions + Firestore rules).
2. Link the in-car / mobile app to the deployed cloud.
3. Test the app against the live cloud, end to end.

> Honesty note: these commands run on YOUR machine against YOUR Firebase
> project. They were NOT executed in the build sandbox (no Firebase project,
> locked network). Every step is standard Firebase tooling; verify each one
> as you go rather than assuming.

---

## Part 1 — Deploy the cloud to Firebase

### 1.0a Windows note
All npm scripts are cross-platform (plain Node, no shell built-ins), so
`npm run build` works in CMD, PowerShell, Git Bash, macOS and Linux alike.
If you ever see `The syntax of the command is incorrect.` from an npm
script, it means a Unix-only shell command crept back in — replace it with
a small Node script under `scripts/`.

### 1.0 Prerequisites (once)
```bash
node -v            # must be Node 20.x — firebase.json pins nodejs20
npm i -g firebase-tools
firebase login
```

### 1.1 Create / pick a Firebase project
Firebase console → Add project. Note the **project id** (e.g. `automind-prod`).
On the project, enable:
- **Firestore** (Native mode, pick the region you'll serve — match the
  Functions region `europe-west1`, or change both to align).
- **Cloud Functions** (requires the **Blaze** pay-as-you-go plan; the free
  Spark plan cannot deploy Functions).
- **Cloud Messaging** (for push) and **Authentication** (if you use
  `AUTH_MODE=firebase`).

### 1.2 Point the repo at your project
Create `.firebaserc` in the project root:
```json
{
  "projects": {
    "default": "automind-prod"
  }
}
```
(or run `firebase use --add` and select the project.)

### 1.3 Set the production configuration

Config is split in two, deliberately:

**Non-secret values live in `.env`** (already in the repo, deployed with the
function): `STORAGE_DRIVER=firestore`, `AUTH_MODE=apikey`,
`NOTIFICATION_TRANSPORT=fcm`, `ALLOW_UNREGISTERED_VEHICLE_TOKENS=true`.
Edit that file if you want different behaviour. `NODE_ENV=production` is set
by the Functions runtime itself, which arms the production safety gates.

**The two API keys are secrets** and go in Google Secret Manager. They are
already declared in `src/index.ts`, so you only need to set their values:

```
firebase functions:secrets:set AUTOMIND_API_KEY
firebase functions:secrets:set ADMIN_API_KEY
```

Each command prompts for the value. Rules the server enforces at boot:
- `AUTOMIND_API_KEY` must be at least 16 chars. This is the key your APP
  sends. Its role is `service` — never admin.
- `ADMIN_API_KEY` must be at least 24 chars AND must differ from the app
  key. If they match, the server refuses to start, by design.

Generate strong values (any method); for example in PowerShell:
```
[Convert]::ToBase64String((1..32|%{Get-Random -Max 256}))
```

Keep the app key somewhere you can paste into the mobile app — you need it
in Part 2.

### 1.4 Deploy the Firestore rules FIRST
The rules deny all client access — this is the invariant that keeps the app
off Firestore. Deploy them before anything else:
```bash
firebase deploy --only firestore:rules
```

### 1.5 Deploy the Functions
The `predeploy` hook in `firebase.json` runs `npm run build` automatically
(tsc + copies the DTC pack JSON into `dist`).
```bash
firebase deploy --only functions
```
On success you get a URL like:
```
https://europe-west1-automind-prod.cloudfunctions.net/api
```
Your endpoints are that base + the route, e.g.
`.../api/v1/diagnose`, `.../api/healthz`.

### 1.6 Smoke-test the live cloud
```bash
BASE=https://europe-west1-automind-prod.cloudfunctions.net/api

# health — no auth required
curl -s $BASE/healthz

# a diagnose call WITH the app key
curl -s -X POST $BASE/v1/diagnose \
  -H "Authorization: Bearer $AUTOMIND_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"protocol":"ACP-1.0","messageType":"DIAGNOSTIC_REPORT",
       "timestamp":"2026-07-22T10:00:00.000Z",
       "vehicle":{"token":"vt_smoke_test"},
       "payload":{"dtcCodes":["P0301","P0420"]}}'
```
Expect a JSON body with Arabic `reports` and an `analysis` naming P0301 as
the root cause. If you get 401, the key/secret isn't wired; if 403 on the
admin routes with the app key, that's correct — the app key is not admin.

---

## Part 2 — Link the app to the cloud

The app is a THIN GATEWAY. Linking it is configuration, not new logic. It
needs exactly three things, all of which the cloud already defines:

### 2.1 The base URL
Point the app's cloud client at the deployed base URL from step 1.5. In the
Phase-1 Flutter client this is the constant in `lib/data/cloud/cloud_api.dart`
(the base-URL / host field). Replace the dev URL with:
```
https://europe-west1-automind-prod.cloudfunctions.net/api
```
Keep it in a build config / `--dart-define`, not hard-coded, so debug and
release can differ:
```bash
flutter run --dart-define=AUTOMIND_BASE_URL=https://europe-west1-automind-prod.cloudfunctions.net/api
```

### 2.2 The auth credential
Send the app key as a bearer token on every request:
```
Authorization: Bearer <AUTOMIND_API_KEY>
```
Do NOT ship the admin key in the app. If you use `AUTH_MODE=firebase`
instead, the app sends the user's Firebase ID token here rather than the
app key, and the cloud verifies it.

> Security caveat, stated plainly: a bearer key baked into a distributed app
> can be extracted. For a hardened production posture, move to
> `AUTH_MODE=firebase` (per-user ID tokens) or put a lightweight token-broker
> in front. The app-key mode is fine for a pilot; know its limit.

### 2.3 The message contract (already implemented)
The app already builds this — it's the ACP envelope. The cloud validates:
- `protocol`: `"ACP-1.0"`
- `messageType`: `"DIAGNOSTIC_REPORT"`
- `timestamp`: ISO 8601
- `vehicle.token`: the pairing token (opaque)
- `payload.dtcCodes`: array of raw code strings, e.g. `["P0301"]`

The DTC regex the cloud enforces is `^[PCBU][0-3][0-9A-F]{3}$`. The app must
send codes in that shape (it already does — Mode-03 decode produces exactly
these strings).

### 2.4 AAOS-specific checks
On an Android Automotive head unit:
- The app needs the `INTERNET` permission and, for BLE OBD, the Bluetooth +
  location permissions already in the Phase-1 manifest.
- Head units are often on flaky/absent connectivity. The offline queue
  (persist-to-SQLite-before-network, drain via `/v1/sync/batch`) is what
  makes this survivable — make sure it's enabled, not bypassed.
- Cleartext is blocked by default on Android; the Functions URL is HTTPS, so
  no cleartext exception is needed (don't add one).

---

## Part 3 — Test the app against the cloud

### 3.1 Fastest loop: emulator (no deploy, no cost, no Firebase project)

This is the highest-value test available to you. It runs the REAL Firestore
provider code against a local Firestore, which is the single biggest thing
that could never be exercised in the build sandbox.

**Prerequisite: Java.** The Firestore emulator is a Java program. Install a
JDK (17 or 21 is fine) and confirm:
```
java -version
```
If that errors, install from adoptium.net first — nothing below will work
without it.

**You do NOT need a real Firebase project.** Any project id starting with
`demo-` runs the emulator fully offline:

```
npm run build
firebase emulators:start --only functions,firestore --project demo-automind
```

Credentials come from `.env.local` in the project root, which the Firebase
CLI loads automatically for emulator runs (and never uploads on deploy).
That file sets `STORAGE_DRIVER=firestore` so the Firestore code path is
genuinely exercised, `AUTH_MODE=apikey` so the real bearer-token path is
exercised, and `NOTIFICATION_TRANSPORT=console` so you can read the push
text that would have been sent.

**The emulator URL shape** is:
```
http://localhost:5001/<project-id>/<region>/<function>/<route>
```
With the values in this repo (`region: 'europe-west1'`, export name `api`):
```
http://localhost:5001/demo-automind/europe-west1/api/healthz
```

**Smoke tests against the emulator** (Windows CMD quoting):
```
curl http://localhost:5001/demo-automind/europe-west1/api/healthz

curl -X POST http://localhost:5001/demo-automind/europe-west1/api/v1/diagnose ^
  -H "Authorization: Bearer emulator-only-fake-app-key-0000000000" ^
  -H "Content-Type: application/json" ^
  -d "{\"protocol\":\"ACP-1.0\",\"messageType\":\"DIAGNOSTIC_REPORT\",\"timestamp\":\"2026-07-23T10:00:00.000Z\",\"vehicle\":{\"token\":\"vt_emu\"},\"payload\":{\"dtcCodes\":[\"P0301\",\"P0420\"]}}"
```

Expected: `roots=[P0301]`, `symptoms=[P0420]` in the analysis block.

**What to watch for** — this run is specifically hunting Firestore bugs:
- Open the Emulator UI (printed on start, usually `http://localhost:4000`)
  and inspect the Firestore tab. After a diagnose call you should see
  documents under `vehicles/{token}/diagnostics`.
- Replay the same request 3x. `vehicles/{token}` analytics
  `totalDiagnostics` must NOT increase past 1 — that is idempotency
  working against real Firestore, not just the memory adapter.
- Any `FAILED_PRECONDITION: The query requires an index` error means a
  composite index is missing. Firestore prints a URL to create it; add it
  to `firestore.indexes.json` so it deploys with the project.

Point the app at the emulator by using the emulator URL as the base URL.
From an Android emulator, `localhost` refers to the device itself, so use
`http://10.0.2.2:5001/...` (`10.0.2.2` is the host loopback as seen from
inside the Android emulator). On a physical head unit on the same Wi-Fi,
use your PC's LAN IP instead.

### 3.2 Staged testing ladder
1. **Cloud alone (curl)** — Part 1.6 above. Confirms the deploy.
2. **App → emulator** — Part 3.1. Confirms the app's network layer, auth
   header, and envelope shape against real Firestore semantics, for free.
3. **App → deployed cloud, no car** — in the app, trigger a diagnostic with a
   hard-coded test code list (bypass the OBD read). Confirms TLS, auth, and
   the live URL from a real device/head unit.
4. **App → deployed cloud, real OBD** — plug into the ELM327, read live
   codes, watch them resolve in the cloud. This is the full loop.

### 3.3 What to verify at each rung
- **Persist-before-network**: kill connectivity mid-scan; the code must be in
  the local queue and must sync later. This is the property that protects a
  car on a bad connection.
- **Idempotency**: let the queue resend the same envelope; `totalDiagnostics`
  for that vehicle must not double-count (replay-safe by design).
- **Root-cause analysis**: send `P0301` + `P0420`; the response must mark
  P0301 as root and P0420 as a symptom ("don't replace the catalyst").
- **Auth separation**: the app key must get 403 on any `/v1/admin/...` route.

### 3.4 Reading logs while testing
```bash
firebase functions:log
# or stream in the console: Functions → api → Logs
```
The cloud emits one structured JSON line per request (method, path, status,
ms, uid, ip), so you can watch the app's calls arrive in real time.

---

## Rollback / safety
- Re-deploying is the rollback: `firebase deploy --only functions` from a
  known-good checkout.
- The Firestore rules deny-all is the backstop — even a misconfigured client
  cannot read or write the database directly.
- If a bad config boots, the cloud FAILS FAST (e.g. memory store under
  production, equal app/admin keys) rather than running insecurely. Read the
  Functions log; the thrown message names the exact problem.
