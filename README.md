# AutoMind Cloud Platform — API Gateway + Centralized Intelligence

The **brain**. PROD-008's mobile app is a thin gateway (GP-1); all
diagnostic knowledge lives here and nowhere else.

```
Flutter app  ->  API Gateway (this)  ->  Firestore
                       |
                       +-> Knowledge Base (71 curated DTC codes, Arabic)
                       +-> SAE structural decoder (honest fallback)
                       +-> AI enrichment (optional, prose only)
```

The app never imports a Firebase SDK. Firestore rules **deny all client
access**. Replacing Firebase means writing one new class that implements
`AutoMindRepository` and changing one line in `createRepository()`.

---

## Verified, not claimed

Everything below was executed against a running instance before delivery:

| Check | Result |
| --- | --- |
| `tsc --noEmit` (strict, noUncheckedIndexedAccess) | **0 errors** |
| `POST /v1/diagnose` real DTCs | 200, correct Arabic |
| Uncurated code `P1234` | structurally decoded, `inferred: true` |
| `POST /v1/sync/batch` mixed batch | correct per-item acks |
| Replay same item 3x (lost-ack simulation) | `duplicate`, **analytics not double-counted** (totalDiagnostics stayed 3, not 6) |
| Malformed payload / bad kind | acked `accepted:false` so the phone stops retrying |
| Transient failure | **not** acked, stays in phone queue |
| Auth: no / wrong / correct key | 401 / 401 / 200 |
| `/healthz` without auth | 200 |
| Bad protocol, bad DTC, missing token, bad type | 400 with clear reason |
| Empty DTC list | 200, `reports: []` (= no faults) |

---

## Run it locally, today (no Firebase needed)

```bash
cd automind-cloud
npm install
npm run dev          # STORAGE_DRIVER=memory AUTH_MODE=none, port 8080
curl localhost:8080/healthz
```

`memory` driver is a **real** adapter (idempotency, counters, ordering all
correct), not a mock. `config.ts` refuses to boot it when
`NODE_ENV=production`, because process memory is not durable.

### Point the phone at it

1. Find your PC's LAN IP (`ipconfig` on Windows).
2. In the Flutter app, `lib/presentation/providers/cloud_providers.dart`:

```dart
final api = CloudApi(
  baseUrl: Uri.parse('http://192.168.1.50:8080'),  // your PC's IP
);
```

3. Add to the Android manifest `<application>` tag, **LAN testing only**:

```xml
android:usesCleartextTraffic="true"
```

Now: Lancer -> dongle -> phone -> your laptop -> Arabic cards on screen.
The complete loop, with real hardware, before any cloud bill exists.

---

## Deploy to Firebase

```bash
npm install -g firebase-tools
firebase login
firebase use --add                # select your project

# secrets
firebase functions:config:set   # (or use .env / Secret Manager)
export AUTOMIND_API_KEY="$(openssl rand -hex 32)"

npm run deploy
```

Endpoint becomes:
`https://<region>-<project>.cloudfunctions.net/api/v1/diagnose`

Then in the Flutter app:

```dart
final api = CloudApi(
  baseUrl: Uri.parse('https://europe-west1-YOURPROJECT.cloudfunctions.net/api'),
  apiKey: 'the-same-AUTOMIND_API_KEY',
);
```

Deploy the rules too — they are what keep the phone out of Firestore:

```bash
firebase deploy --only firestore:rules,firestore:indexes
```

---

## Environment

| Var | Values | Notes |
| --- | --- | --- |
| `STORAGE_DRIVER` | `firestore` \| `memory` | memory blocked in production |
| `AUTH_MODE` | `apikey` \| `firebase` \| `none` | none blocked in production |
| `AUTOMIND_API_KEY` | 16+ chars | required when `apikey` |
| `AI_ENRICHMENT_ENABLED` | `true` \| `false` | default false |
| `ANTHROPIC_API_KEY` | key | required when enrichment on |
| `AI_MODEL` | model id | default `claude-sonnet-5` |

---

## The knowledge base (REQ-CLOUD-020)

71 codes with authored technical Arabic — misfires P0301-P0312, injectors
P0201-P0212, fuel trim, O2 sensors, catalyst, EVAP, EGR, VVT correlation,
transmission, CAN loss (U-codes), ABS wheel speed (C-codes), airbags.

**Codes not in the base are never guessed.** `saeDecoder.ts` extracts only
what SAE J2012 structurally guarantees (system, generic vs manufacturer,
subsystem) and says plainly that the detailed entry is not curated yet.
The report is flagged `inferred: true`.

### Severity is never delegated to AI

When `AI_ENRICHMENT_ENABLED=true`, the model may rewrite **prose only**.
`code`, `severity`, and `system` always come from the knowledge base. A
hallucinating model cannot tell a driver that a critical misfire is fine.
If the call fails or times out, the deterministic result is returned
unchanged.

---

## The sync ack contract (subtle, important)

The mobile `SyncEngine` **deletes any item it receives an ack for**,
whether `accepted` is true or false. So an ack means "stop retrying",
not "it worked". Therefore:

- committed successfully -> `accepted: true`
- already committed (lost ack) -> `accepted: true, reason: duplicate`
- permanently unprocessable (bad payload, unknown kind) -> `accepted: false`
- **transient failure (DB down)** -> **no ack at all**, so the phone keeps
  it queued and retries with backoff

---

## Platform modules

All ten platform modules are implemented. See **ARCHITECTURE.md** for the
full map, endpoint list, and verification table.

1. Authentication  2. Users  3. Vehicles  4. Cloud Sync Engine
5. Vehicle Status Engine  6. Notification Engine  7. Rules Engine
8. OTA Configuration  9. AI Gateway  10. Admin APIs

## What is NOT built yet

Honest scope, deliberately deferred:

- **Mitsubishi-specific P1xxx diagnostics**
- **Trips** (the app captures no trip telemetry to send)
- Maintenance schedules
- Firebase Auth in the mobile app (backend `firebase` mode is ready)

---

## Requirement traceability

`REQ-CLOUD-001..022` and `REQ-SYNC-010..011`, `REQ-AI-010` are referenced
in the header comment of every file that implements them.
