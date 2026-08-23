# AutoMind Cloud Platform — Module Architecture

Ten platform modules, built on the existing
**Repository → Service → API → Firebase Provider** pattern.
No module reaches around its layer. The UI never touches Firebase.

---

## Layering (enforced, not aspirational)

```
routes/          HTTP shape only. Parse, authorize, serialize.
  |
services/        All behaviour. Depend on interfaces, never on firebase.
  |
repositories/    Interfaces (platform.ts, types.ts)
  |
providers/       firestore*Repository.ts   memory*Repository.ts
```

**Exactly three files import `firebase-admin`:**

| File | Why |
| --- | --- |
| `repositories/firestoreRepository.ts` | diagnostics store |
| `repositories/firestorePlatformRepository.ts` | platform store |
| `services/notificationTransport.ts` | FCM messaging |

Plus `middleware/auth.ts` for ID-token verification. Nothing else. Swapping
Firebase for Postgres = write two new provider classes and change two lines
in `app.ts`.

`firestore.rules` denies **all** client access. The phone physically cannot
reach Firestore; it must go through the gateway.

---

## The ten modules

### 1. Authentication — `services/authService.ts`
Vehicle token issuance (`randomBytes(24)`, URL-safe) and **the single
authorization gate**, `assertVehicleAccess()`.

Three principals, deliberately separated:

| Credential | Role | Can reach admin? |
| --- | --- | --- |
| `AUTOMIND_API_KEY` (the phone holds this) | `service` | **No** |
| `ADMIN_API_KEY` | `admin` | Yes |
| Firebase ID token | from user record | Only with admin role |

Config refuses to boot if `ADMIN_API_KEY === AUTOMIND_API_KEY`.

### 2. Users — `services/userService.ts`
Lazy `ensureUser()` on first authenticated request, so there is no signup
endpoint to keep in sync with the identity provider. Profile PATCH,
device-token registration.

### 3. Vehicles — `services/vehicleService.ts`
Registry with ownership. VIN validated (17 chars, no I/O/Q) but **never
decoded on the phone** — GP-1 holds. Deleting a vehicle revokes every
token first.

Identity split, documented deliberately:
- `vehicleId` — registry key
- `vehicleToken` — the opaque credential inside ACP envelopes

Runtime diagnostics stay keyed by `vehicleToken` (matching the pre-existing
provider); `vehicleTokens/{token}` maps one to the other. No existing data
was migrated.

### 4. Cloud Sync Engine — `services/syncEngineService.ts`
The device already PUSHES via `POST /v1/sync/batch`. This is the missing
PULL half: `GET /v1/sync/changes?since=N`.

Sequence numbers are **monotonic integers assigned in a transaction**, not
timestamps. Two changes in the same millisecond can never be skipped by a
cursor. Conflict policy: platform is authoritative; the feed is append-only,
so a device replaying from a stale cursor converges without special cases.

### 5. Vehicle Status Engine — `services/vehicleStatusEngine.ts`
Server-side truth: `ONLINE` if a heartbeat landed within 5 min,
`STALE` if the newest diagnostic is older than 24 h. Every field is derived
from stored facts. The phone knows its Bluetooth link; only the cloud knows
whether the car actually reported in.

### 6. Notification Engine — `services/notificationService.ts`
**Persist-then-deliver.** The record is written *before* the push is
attempted, so a failed push still lands in the in-app inbox. Same
offline-first ordering as the device.

Transports behind one interface: `FcmTransport` (real `sendEachForMulticast`)
and `ConsoleTransport` (real dev delivery, honest counts). Tokens FCM reports
as permanently invalid are purged immediately.

### 7. Rules Engine — `services/rulesEngine.ts`
Rules are **pure functions** of a `RuleContext`. No IO, no clock, no mutation
— so they are unit-testable and can be replayed over history.

| Rule | Fires when |
| --- | --- |
| R-001 CRITICAL_FAULT | any CRITICAL report |
| R-002 CATALYST_RISK | misfire P0300–P0312 |
| R-003 CHRONIC_CODE | same code ≥3 times in recent history |
| R-004 NETWORK_LOSS | U01xx communication loss |
| R-005 MULTI_FAULT | ≥5 faults in one scan |

A rule that throws is logged and contributes nothing; it never takes down a
diagnosis. Multiple notifiable rules aggregate into **one** push, not five.

### 8. OTA Configuration — `services/otaConfigService.ts`
Real served config: scan cadence, sync batch size, feature flags,
`minSupportedAppVersion` for force-upgrade. `configVersion` is
server-controlled and bumped on every admin write. `GET /v1/config` supports
`ETag` / `304 Not Modified`.

### 9. AI Gateway — `services/ai/`
Interfaces, plus everything that doesn't need a model made **fully real**:

- `CompletionPort` — the swap point (one interface, one class per provider)
- `RepositoryVehicleContextBuilder` — real, pure data assembly
- `ArabicPromptBuilder` — real
- `DisabledCompletionPort` — returns **503 with an honest message**

No key configured → `/v1/ai/ask` says so. It never fabricates an answer.
Turning AI on is a config change, not a code change.

### 10. Admin APIs — `routes/admin.ts`
Guarded by `requireRole('admin')`. Stats, vehicle detail, diagnostics
history, OTA config write, user role assignment.

---

## Cross-cutting: `services/diagnosticPipeline.ts`

`DiagnosisService` was **not modified**. The pipeline wraps it:

```
analyze() -> diagnosis committed & returned
          -> [best effort] rules -> notifications -> change feed
```

If every downstream effect fails, the driver still gets their fault report.
Effects are a side channel, never a reason to deny a diagnosis.

`SyncService` takes a `DiagnosisRunner` interface, so the offline backlog
runs the same pipeline as a live scan.

---

## Verified, not claimed

```
tsc --noEmit (strict, noUncheckedIndexedAccess) ....... 0 errors
node --test dist/platform.test.js ..................... 11/11 pass
```

Executed against a running instance:

| Check | Result |
| --- | --- |
| Register vehicle, bad year / bad VIN | 201 / 400 / 400 |
| 3 rules fire on one scan | **1** aggregated HIGH push, not 3 |
| R-003 chronic on 3rd scan | change feed `STATUS flag=CHRONIC` at seq 4 |
| Change feed cursor `since=2&limit=1` | `seq=[3] cursor=3 hasMore=true` |
| `GET /v1/config` then `If-None-Match` | 200 then **304** |
| Admin config write | `configVersion 1 → 2` |
| `scanIntervalSeconds: 5` | 400, rejected |
| **App key → `/v1/admin/stats`** | **403 "Requires role: admin"** |
| **Admin key → `/v1/admin/stats`** | 200 |
| Unregistered token, strict policy | 404 |
| Revoked token | 403 |
| `ADMIN_API_KEY == AUTOMIND_API_KEY` | **refuses to boot** |
| `/v1/ai/ask`, no provider | 503 "AI gateway is not configured" |
| Stranger reads owner's vehicle | rejected (unit test) |
| **Regression:** replay ×3 | `totalDiagnostics` stayed **3, not 6** |

---

## What is deliberately NOT here

Per instruction, and honestly scoped:

- **Mitsubishi-specific P1xxx diagnostics** — not started
- **Trips** — not started; the app captures no trip telemetry to send
- Maintenance schedules
- Firebase Auth wiring in the mobile app (backend `firebase` mode is ready)

The platform foundation is what shipped.

---

## One security change you should know about

Before this work, `GET /v1/vehicles/{token}/state` served **any** vehicle to
**any** holder of the shared API key. Ownership is now enforced.

Backward compatibility is preserved: the current app authenticates with
`AUTOMIND_API_KEY` → `service` role → bypasses ownership by design (it *is*
the platform), and `ALLOW_UNREGISTERED_VEHICLE_TOKENS=true` lets it keep
using tokens the registry never issued. Unowned tokens log a warning and
skip push notifications rather than failing.

When the app moves to Firebase Auth and `POST /v1/vehicles`, set
`ALLOW_UNREGISTERED_VEHICLE_TOKENS=false` and ownership becomes mandatory
on every request.
