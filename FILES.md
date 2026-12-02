# AutoMind Cloud — File Map (one file, one purpose)

Organized by your two architecture diagrams. Layering everywhere:
**routes → services → repository interfaces → Firebase/memory providers.**
Exactly 4 files touch `firebase-admin`; nothing else may.

---

## Middleware & Software Platform diagram

### API Gateway & Service Management
| File | Purpose |
| --- | --- |
| `src/server.ts` | standalone HTTP entrypoint (Cloud Run / laptop) |
| `src/index.ts` | Firebase Cloud Functions entrypoint |
| `src/app.ts` | composition root: wires every module, mounts middleware in order |
| `src/config.ts` | typed fail-fast env config |
| `src/routes/index.ts` | the phone-facing gateway: /v1/diagnose, /v1/sync/batch, /v1/vehicles/:token/state, /healthz |
| `src/routes/asyncRoute.ts` | async error wrapper helper |
| `src/protocol/acp.ts` | ACP-1.0 envelope contract + strict validator |

### Service Orchestration & Composition
| File | Purpose |
| --- | --- |
| `src/services/diagnosticPipeline.ts` | orchestrates diagnosis → rules → notifications → change feed |
| `src/services/diagnosisService.ts` | code resolution → analysis → idempotent persist |
| `src/services/syncService.ts` | offline queue drain (kinds: acp_diagnostic, trip_record), ack contract |

### Data Management — Logging, Storage, Analytics
| File | Purpose |
| --- | --- |
| `src/platform/logger.ts` | structured JSON-lines logger (Cloud Logging-ready) |
| `src/middleware/requestLog.ts` | one audit line per request: method, path, status, ms, uid, ip |
| `src/repositories/types.ts` | diagnostics store interface (the Firebase swap point) |
| `src/repositories/firestoreRepository.ts` | diagnostics provider — Firestore (imports firebase-admin) |
| `src/repositories/memoryRepository.ts` | diagnostics provider — real in-memory dev adapter |
| `src/repositories/platform.ts` | platform store interfaces (users, vehicles, trips, maintenance, feed, notifications, config) |
| `src/repositories/firestorePlatformRepository.ts` | platform provider — Firestore (imports firebase-admin) |
| `src/repositories/memoryPlatformRepository.ts` | platform provider — in-memory, identical semantics |
| `src/services/vehicleStateService.ts` | GET vehicle state + analytics (Scenario 3 cloud cache) |

### AI/ML Runtime & Inference
| File | Purpose |
| --- | --- |
| `src/services/ai/completionPort.ts` | provider-agnostic AI port + honest DisabledCompletionPort (503, never fabricates) |
| `src/services/ai/anthropicCompletionPort.ts` | real Anthropic implementation of the port |
| `src/services/ai/intelligenceService.ts` | vehicle context builder, Arabic prompt builder, /v1/ai/ask service |
| `src/services/aiGateway.ts` | optional prose enrichment of diagnoses (severity never AI-touched) |

### Security Services — Auth, Encryption, IDS/IPS
| File | Purpose |
| --- | --- |
| `src/middleware/auth.ts` | bearer auth: app key / admin key / Firebase ID token (timing-safe) |
| `src/middleware/principal.ts` | verified request → Principal (uid + roles) |
| `src/middleware/requireRole.ts` | role gate (admin surface) |
| `src/domain/principal.ts` | roles: user / service / admin; the app key is NEVER admin |
| `src/platform/security.ts` | RateLimiter (token bucket) + IntrusionDetector (auth-failure IP ban) |
| `src/middleware/security.ts` | HTTP wiring: intrusion guard first, rate limit after principal |
| `firestore.rules` | deny ALL client access — the phone physically cannot reach Firestore |

Encryption note (honest): TLS is terminated by Cloud Run/Functions; at-rest
encryption is Firestore default. This repo adds neither and claims neither.

---

## AutoMind Ecosystem diagram (Firebase Cloud)

### Users
`src/domain/user.ts` · `src/services/userService.ts` · routes in `src/routes/platform.ts` (/v1/me, /v1/devices)

### Vehicles
`src/domain/vehicle.ts` · `src/services/vehicleService.ts` (registry, VIN, tokens) · `src/services/authService.ts` (token issuance + THE ownership gate) · `src/services/vehicleStatusEngine.ts` (ONLINE/STALE derivation) · `src/services/vehicleProfileService.ts` (token → make/model/year → DTC pack chain)

### Trips
| File | Purpose |
| --- | --- |
| `src/domain/trip.ts` | TripSubmission / TripRecord types |
| `src/services/tripService.ts` | validation + idempotent ingest (tripId = sha256(token\|clientTripId)) + change-feed append |
| `src/routes/trips.ts` | POST /v1/trips, GET /v1/trips, GET /v1/trips/:tripId |
| (in `syncService.ts`) | kind=trip_record: trips drain from the offline queue like diagnostics |

### DTC History
Stored per diagnostic in `firestoreRepository.ts` (vehicles/{token}/diagnostics), listed via `listDiagnostics`, served through /v1/vehicles/:token/state and /v1/admin/diagnostics/:token.

### Maintenance
| File | Purpose |
| --- | --- |
| `src/domain/maintenance.ts` | MaintenanceTask / ServiceRecord / DueItem types |
| `src/services/maintenanceService.ts` | generic task catalog (flagged as guidance), service records, derived due states (OVERDUE/DUE_SOON/OK/UNKNOWN — never fabricated OK) |
| `src/routes/maintenance.ts` | /v1/maintenance/tasks, /v1/vehicles/:id/maintenance (+/upcoming) |

### OTA Config (no longer "Future")
`src/domain/config.ts` · `src/services/otaConfigService.ts` (ETag/304, server-bumped version) · served at /v1/config, admin write at /v1/admin/config

### AI Knowledge Base (no longer "Future")
| File | Purpose |
| --- | --- |
| `src/knowledge/knowledgeBase.ts` | the 71 curated codes, authored Arabic (single source of truth for that text) |
| `src/knowledge/saeDecoder.ts` | honest structural fallback for uncurated codes (inferred:true) |
| `src/knowledge/causalGraph.ts` | cause→effect edges (misfire→catalyst etc.) + module ownership |
| `src/knowledge/dtcPresentation.ts` | display rules: Arabic/English fallback, severity placeholder flags |
| `src/knowledge/vehicleProfiles.ts` | make/model/year → topology + ordered pack chain |
| `src/knowledge/packs/registry.ts` | pack registry, strict JSON loader, provenance enforcement |
| `src/knowledge/packs/genericPack.ts` | projection of the 71 into the pack format |
| `src/knowledge/packs/communityPackImporter.ts` | imports dtc-core-pack-v1.json → generic + manufacturer tiers |
| `src/knowledge/packs/arabicPack.ts` | loads the Arabic overlay pack through the strict loader; owns `ARABIC_PACK_ID` |
| `src/knowledge/packs/data/arabic-dtc-pack-v1.json` | the maintainer's Arabic text for ~2,070 codes (data, not code); severity always null |
| `src/knowledge/packs/data/dtc-core-pack-v1.json` | the uploaded 4,654-code community pack (data, not code) |
| `src/domain/dtcPack.ts` | pack/definition/provenance types + CAN analysis result types |
| `src/domain/canTopology.ts` | CAN module dependency graph + transitive propagation |
| `src/services/dtcResolver.ts` | vehicle-scoped resolution chain (curated → Arabic overlay → community → structural); a brandless hint keeps its Arabic and carries a not-brand-confirmed caveat |
| `src/services/canPathAnalyzer.ts` | root cause vs symptom, offline modules, bus propagation |

### Cross-cutting platform modules
`src/domain/sync.ts` + `src/services/syncEngineService.ts` (pull change feed, monotonic seq) · `src/domain/notification.ts` + `src/services/notificationService.ts` + `src/services/notificationTransport.ts` (persist-then-deliver, FCM/console) · `src/domain/rules.ts` + `src/services/rulesEngine.ts` (5 pure deterministic rules) · `src/services/adminService.ts` + `src/routes/admin.ts` (operator surface) · `src/routes/platform.ts` (users/devices/notifications/vehicles/status/sync/config/ai routes) · `src/domain/errors.ts` (typed HTTP errors) · `src/middleware/errorHandler.ts` (uniform JSON envelope, deliberate errors keep their message)

### Fleet operator / multi-tenancy (the Uber case)
| File | Purpose |
| --- | --- |
| `src/domain/organization.ts` | Organization, Fleet, Membership, FleetVehicle types + role predicates (org_admin / fleet_manager / fleet_viewer / maintenance_manager); scope helper |
| `src/domain/fleetHealth.ts` | FleetVehicleHealth (triage row) + FleetHealthSummary (band counts, worst-first queue) |
| `src/services/organizationService.ts` | org/fleet lifecycle + creator-becomes-admin; THE fleet gates: assertFleetReadAccess (fleet-scoped), assertFleetVehicleAccess (vehicle-scoped, independent of owner gate) |
| `src/services/fleetHealthService.ts` | triage rollup — reuses HealthScoreService per vehicle, worst-first ranking, band/critical/overdue counts (scale caveat documented in-file) |
| `src/routes/organizations.ts` | POST /v1/orgs, GET /v1/orgs, POST+GET /v1/orgs/:id/fleets, POST /v1/orgs/:id/members, POST /v1/orgs/:id/fleets/:id/vehicles, GET /v1/fleets/:id/health |

Design invariant: an org sits ABOVE the owner model. A car keeps one owner + token (GP-1). Fleet access is a SECOND, parallel authorization path that never widens owner access.

---

## Tests
| File | Covers |
| --- | --- |
| `src/platform.test.ts` | ownership gate, rules engine (11) |
| `src/packs.test.ts` | pack loading, provenance enforcement, resolution precedence, CAN analysis, community import, Arabic overlay against the real shipped file (41) |
| `src/ecosystem.test.ts` | trip idempotency + validation + feed, maintenance due math, rate limiter, IDS, health cap, cohort self-exclusion |
| `src/organizations.test.ts` | org lifecycle, scoped membership, fleet read/write gates, one-fleet-per-vehicle, role permissions (9) |

**75/75 passing.** Docs: `README.md` (run/deploy) · `ARCHITECTURE.md` (10 platform modules) · `PACKS.md` (three-tier DTC trust model) · this file.
