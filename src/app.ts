/**
 * src/app.ts
 *
 * REQ-CLOUD-018: Composition root. Chooses adapters, wires services,
 * mounts middleware in the one correct order:
 *
 *   healthz (open) -> auth -> principal -> platform -> admin -> gateway
 *
 * Only this file knows which concrete adapters exist. Every service is
 * constructed against an interface, so replacing Firebase is a two-line
 * change here plus one new repository class.
 */

import { buildVinRouter } from './routes/vin';
import { VinIdentityService } from './services/vinIdentityService';
import { FirestoreVinPatternStore } from './repositories/firestoreVinPatternStore';
import express, { type Express } from 'express';
import cors from 'cors';

import { loadConfig, type AppConfig } from './config';
import { createAuthMiddleware, type IdTokenVerifier } from './middleware/auth';
import { createAppCheckMiddleware, type AppCheckVerifier } from './middleware/appCheck';
import { createPrincipalMiddleware } from './middleware/principal';
import { errorHandler, notFound } from './middleware/errorHandler';
import { buildRouter } from './routes';
import { buildPlatformRouter } from './routes/platform';
import { buildAdminRouter } from './routes/admin';

import { FirestoreRepository } from './repositories/firestoreRepository';
import { MemoryRepository } from './repositories/memoryRepository';
import { FirestorePlatformRepository } from './repositories/firestorePlatformRepository';
import { MemoryPlatformRepository } from './repositories/memoryPlatformRepository';
import type { AutoMindRepository } from './repositories/types';
import type { PlatformRepository } from './repositories/platform';

import { AiGateway } from './services/aiGateway';
import { DiagnosisService } from './services/diagnosisService';
import { SyncService } from './services/syncService';
import { VehicleStateService } from './services/vehicleStateService';

import {
  AuthService,
  LEGACY_SERVICE_OWNER,
  type ClaimPolicy,
} from './services/authService';
import * as admin from 'firebase-admin';
import { UserService } from './services/userService';
import { VehicleService } from './services/vehicleService';
import { VehicleStatusEngine } from './services/vehicleStatusEngine';
import { SyncEngineService } from './services/syncEngineService';
import { NotificationService } from './services/notificationService';
import {
  ConsoleTransport,
  FcmTransport,
  type NotificationTransport,
} from './services/notificationTransport';
import { RulesEngine } from './services/rulesEngine';
import { OtaConfigService } from './services/otaConfigService';
import { DiagnosticPipeline } from './services/diagnosticPipeline';
import { AdminService } from './services/adminService';

import {
  DisabledCompletionPort,
  type CompletionPort,
} from './services/ai/completionPort';
import { AnthropicCompletionPort } from './services/ai/anthropicCompletionPort';
import {
  ArabicPromptBuilder,
  PlatformIntelligenceService,
  RepositoryVehicleContextBuilder,
} from './services/ai/intelligenceService';

import { KNOWLEDGE_BASE_SIZE } from './knowledge/knowledgeBase';
import { PackRegistry, summarizeRegistry } from './knowledge/packs/registry';
import { GENERIC_PACK } from './knowledge/packs/genericPack';
import { loadArabicPack } from './knowledge/packs/arabicPack';
import {
  importCommunityPack,
  COMMUNITY_GENERIC_PACK_ID,
  COMMUNITY_MANUFACTURER_PACK_ID,
} from './knowledge/packs/communityPackImporter';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { DtcResolver } from './services/dtcResolver';
import { CanPathAnalyzer } from './services/canPathAnalyzer';
import { VehicleProfileService } from './services/vehicleProfileService';
import { TripService } from './services/tripService';
import { MaintenanceService } from './services/maintenanceService';
import { buildTripRouter } from './routes/trips';
import { buildMaintenanceRouter } from './routes/maintenance';
import { CohortService } from './services/cohortService';
import { HealthScoreService } from './services/healthScoreService';
import { DriverAdvisorService } from './services/driverAdvisorService';
import { buildHealthRouter } from './routes/health';
import { DailyScoreService } from './services/dailyScoreService';
import { HighlightsService } from './services/highlightsService';
import { ImprovementService } from './services/improvementService';
import { OrganizationService } from './services/organizationService';
import { FleetHealthService } from './services/fleetHealthService';
import { buildOrganizationRouter } from './routes/organizations';
import { buildOrgDashboardRouter } from './routes/orgDashboard';
import { FleetSnapshotService } from './services/fleetSnapshotService';
import { OrgDashboardService } from './services/orgDashboardService';
import { DriverService } from './services/driverService';
import { DevPhoneVerifier, FirebasePhoneVerifier } from './services/phoneVerifier';
import { DiagnosticRecordService } from './services/diagnosticRecordService';
import { buildDiagnosticsRouter } from './routes/diagnostics';
import { Logger } from './platform/logger';
import { IntrusionDetector, RateLimiter } from './platform/security';
import { createIntrusionGuard, createRateLimit } from './middleware/security';
import { createRequestLog } from './middleware/requestLog';

/**
 * REQ-PACK-005: the DTC pack registry.
 *
 * Registration order sets resolution priority (first = highest). The
 * curated in-house generic pack wins over the community import for the
 * same code, because our 71 have authored Arabic and curated causal edges.
 *
 *   1. generic.sae-j2012          our 71, Arabic + causal edges
 *   2. automind.arabic-core.v1    ~2070 codes, maintainer's Arabic, no severity
 *   3. community.core.generic     ~2066 python-OBD codes, English, no severity
 *   4. community.core.manufacturer ~2588 brandless hints, structural only
 *
 * A licensed brand pack, when acquired, is registered ABOVE all of these:
 *   registry.register(loadPackFromJson(JSON.parse(fs.readFileSync(...))));
 */
function createPackRegistry(): PackRegistry {
  const registry = new PackRegistry(process.env.NODE_ENV === 'production');

  // 1. Curated in-house pack (highest priority for its 71 codes).
  registry.register(GENERIC_PACK);

  // 2. Arabic overlay: Arabic text for ~2,070 codes the community tiers
  // only have in English. Registered BEFORE the community tiers because
  // registration order is documentation; the resolution order itself is
  // each vehicle profile's dtcPackIds.
  const dataDir = path.join(__dirname, 'knowledge', 'packs', 'data');
  try {
    const arabic = loadArabicPack(dataDir);
    registry.register(arabic);
    console.log(
      `[packs] arabic overlay loaded: ${Object.keys(arabic.entries).length} codes`,
    );
  } catch (err) {
    // Degradation, not a crash: drivers get English text for these codes.
    console.warn('[packs] arabic overlay NOT loaded:', (err as Error).message);
  }

  // 3 + 4. Community core pack, split into generic + manufacturer tiers.
  try {
    const raw = fs.readFileSync(
      path.join(dataDir, 'dtc-core-pack-v1.json'),
      'utf8',
    );
    const imported = importCommunityPack(JSON.parse(raw));
    registry.register(imported.generic);
    registry.register(imported.manufacturer);
    console.log(
      `[packs] community core loaded: ${imported.stats.generic} generic + ` +
        `${imported.stats.manufacturer} manufacturer` +
        (imported.stats.skippedMalformed > 0
          ? ` (${imported.stats.skippedMalformed} malformed rows skipped)`
          : ''),
    );
  } catch (err) {
    // The platform still runs on the curated pack alone if the file is
    // missing or malformed. This is a degradation, not a crash.
    console.warn(
      '[packs] community core pack NOT loaded:',
      (err as Error).message,
    );
  }

  return registry;
}

/** REQ-CLOUD-002: the single line that decides the diagnostics store. */
function createRepository(config: AppConfig): AutoMindRepository {
  return config.storageDriver === 'memory'
    ? new MemoryRepository()
    : new FirestoreRepository();
}

/** REQ-CLOUD-002: and the platform store. */
function createPlatformRepository(config: AppConfig): PlatformRepository {
  return config.storageDriver === 'memory'
    ? new MemoryPlatformRepository()
    : new FirestorePlatformRepository();
}

function createTransport(config: AppConfig): NotificationTransport {
  return config.notificationTransport === 'console'
    ? new ConsoleTransport()
    : new FcmTransport();
}

/** REQ-AI-021: no key, no AI. The port refuses rather than fabricating. */
function createCompletionPort(config: AppConfig): CompletionPort {
  if (!config.ai.enabled || !config.ai.apiKey) {
    return new DisabledCompletionPort();
  }
  return new AnthropicCompletionPort(config.ai.apiKey, config.ai.model);
}

/** Test seams; production uses Firebase for both. */
export interface AppOverrides {
  readonly idTokens?: IdTokenVerifier;
  readonly claimable?: ClaimPolicy;
  readonly appCheck?: AppCheckVerifier;
}

/**
 * REQ-SEC-002: a car may move from its old owner to the caller holding
 * its token when the old owner is the legacy shared key, or an anonymous
 * Firebase account (the same phone, now signed in with its number).
 */
function firebaseClaimPolicy(): ClaimPolicy {
  return async (ownerUid) => {
    if (ownerUid === LEGACY_SERVICE_OWNER) return true;
    try {
      if (admin.apps.length === 0) admin.initializeApp();
      const user = await admin.auth().getUser(ownerUid);
      return user.providerData.length === 0; // anonymous account
    } catch {
      return false;
    }
  };
}

export function createApp(
  config: AppConfig = loadConfig(),
  overrides: AppOverrides = {},
): Express {
  // ---- adapters ----
  const repo = createRepository(config);
  const platformRepo = createPlatformRepository(config);
  const transport = createTransport(config);
  const completionPort = createCompletionPort(config);

  // ---- module 1 & 2: authentication + users ----
  const users = new UserService(platformRepo);
  const auth = new AuthService(
    platformRepo,
    config.allowUnregisteredVehicleTokens,
    overrides.claimable ??
      (config.storageDriver === 'firestore' ? firebaseClaimPolicy() : undefined),
  );

  // ---- module 13: fleet cohorts (50k-car comparison) ----
  const cohorts = new CohortService(platformRepo);

  // ---- module 3: vehicles ----
  const vehicles = new VehicleService(platformRepo, auth, cohorts);

  // ---- module 4: cloud sync engine (server pull channel) ----
  const syncEngine = new SyncEngineService(platformRepo);

  // ---- module 5: vehicle status engine ----
  const status = new VehicleStatusEngine(repo, platformRepo);

  // ---- module 6: notification engine ----
  const notifications = new NotificationService(platformRepo, users, transport);

  // ---- module 7: rules engine ----
  const rules = new RulesEngine();

  // ---- module 8: OTA configuration ----
  const otaConfig = new OtaConfigService(platformRepo);

  // ---- module 9: AI gateway ----
  const intelligence = new PlatformIntelligenceService(
    new RepositoryVehicleContextBuilder(repo),
    new ArabicPromptBuilder(),
    completionPort,
  );

  // ---- DTC packs, vehicle profiles, CAN path analysis ----
  const packs = createPackRegistry();
  const resolver = new DtcResolver(packs);
  const analyzer = new CanPathAnalyzer();
  const profiles = new VehicleProfileService(platformRepo);

  // ---- company dashboard: per-vehicle summaries (REQ-FLEETDASH-003) ----
  const snapshots = new FleetSnapshotService(platformRepo, new HealthScoreService());

  // ---- diagnosis + pipeline (rules -> notifications -> change feed) ----
  const ai = new AiGateway(config);
  const diagnosis = new DiagnosisService(repo, ai, resolver, analyzer);
  const pipeline = new DiagnosticPipeline(
    diagnosis,
    rules,
    notifications,
    syncEngine,
    auth,
    repo,
    profiles,
    cohorts,
    platformRepo,
    snapshots,
  );

  // ---- module 11: trips (Ecosystem diagram) ----
  const trips = new TripService(platformRepo, syncEngine, cohorts, platformRepo, snapshots);

  // ---- module 12: maintenance (Ecosystem diagram) ----
  const maintenance = new MaintenanceService(platformRepo);

  // ---- module 14: health score + driver advisor ----
  const scorer = new HealthScoreService();
  const advisor = new DriverAdvisorService();

  // ---- module 16: multi-tenant diagnostics ingestion (Uber/InDrive/DiDi/Personal) ----
  const diagnosticRecords = new DiagnosticRecordService();

  // ---- module 15: fleet operator / multi-tenancy (the Uber case) ----
  const organizations = new OrganizationService(platformRepo, platformRepo);
  const fleetHealth = new FleetHealthService(
    platformRepo, platformRepo, repo, status, maintenance, scorer,
  );
  // ---- module 17: company dashboard (REQ-FLEETDASH) ----
  const dashboards = new OrgDashboardService(
    platformRepo, organizations, repo, snapshots, scorer,
  );
  vehicles.onRegistered((v, created) => dashboards.onVehicleRegistered(v, created));
  // ---- module 18: drivers by phone (REQ-DRIVER) ----
  const drivers = new DriverService(
    platformRepo,
    dashboards,
    config.storageDriver === 'firestore'
      ? new FirebasePhoneVerifier()
      : // Local demos only: the in-memory store never runs in production.
        config.storageDriver === 'memory' && process.env.DEV_FAKE_PHONE_TOKENS === '1'
        ? new DevPhoneVerifier()
        : null,
  );

  // Offline backlog runs the same pipeline as a live scan, and can also
  // carry queued trip_record items (REQ-TRIP-005).
  const sync = new SyncService(repo, pipeline, trips);
  const vehicleState = new VehicleStateService(repo);

  // ---- module 10: admin ----
  const admin = new AdminService(
    repo,
    platformRepo,
    otaConfig,
    rules,
    intelligence,
    config.storageDriver,
    transport.name,
  );

  // ---- Data Management: Logging + Security Services (middleware diagram) ----
  const logger = new Logger('gateway');
  const intrusion = new IntrusionDetector();
  const limiter = new RateLimiter();

  // ---- HTTP ----
  const app = express();
  app.disable('x-powered-by');
  app.use(cors({ origin: true }));
  app.use(express.json({ limit: '1mb' }));

  // Security first: banned IPs are rejected before any work happens.
  app.use(createIntrusionGuard(intrusion, logger.child('ids')));
  // Audit trail: one structured line per completed request.
  app.use(createRequestLog(logger.child('http')));

  const gatewayRouter = buildRouter({
    repo,
    diagnosis: pipeline,
    sync,
    vehicleState,
    auth,
    packSummary: () => summarizeRegistry(packs),
  });

  const platformRouter = buildPlatformRouter({
    auth,
    users,
    vehicles,
    status,
    sync: syncEngine,
    notifications,
    config: otaConfig,
    intelligence,
  });

  const adminRouter = buildAdminRouter({ admin, config: otaConfig });

  // Health first, unauthenticated, so probes need no credential.
  app.get('/healthz', (req, res, next) => gatewayRouter(req, res, next));

  // REQ-FLEETDASH-007: the company dashboard page. Static and public: it
  // holds no data; every figure comes from the authenticated API, using
  // the company's own dashboard key. Strict CSP: own scripts only.
  app.use(
    '/dashboard',
    express.static(path.join(__dirname, '..', 'public', 'dashboard'), {
      index: 'index.html',
      maxAge: '5m',
      setHeaders: (res) => {
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'self'; script-src 'self'; style-src 'self'; " +
            "img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; " +
            "base-uri 'none'; form-action 'none'",
        );
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'no-referrer');
      },
    }),
  );

  // Everything below requires a credential and a resolved principal.
  app.use(createAuthMiddleware(config, dashboards, overrides.idTokens));
  // REQ-SEC-003: genuine-app attestation for the phone's own identity.
  app.use(createAppCheckMiddleware(config.appCheck, overrides.appCheck));
  app.use(createPrincipalMiddleware(config, users));

  // Throttling after principal resolution: per-uid, else per-IP.
  app.use(createRateLimit(limiter, logger.child('rate')));

  app.use(buildTripRouter({ auth, trips }));
  app.use(
    buildVinRouter({
      vins: new VinIdentityService(
        undefined,
        undefined,
        config.storageDriver === 'firestore' ? new FirestoreVinPatternStore() : null,
      ),
    }),
  );
  app.use(
    buildHealthRouter({
      auth,
      diagnostics: repo,
      platform: platformRepo,
      status,
      maintenance,
      cohorts,
      scorer,
      advisor,
      daily: new DailyScoreService(),
      improvements: new ImprovementService(),
      highlights: new HighlightsService(),
    }),
  );
  app.use(buildOrgDashboardRouter({ dashboards, drivers }));
  app.use(buildOrganizationRouter({ orgs: organizations, fleetHealth }));
  app.use(buildDiagnosticsRouter({ diagnostics: diagnosticRecords }));
  app.use(buildMaintenanceRouter({ vehicles, maintenance }));
  app.use(platformRouter);
  app.use(adminRouter);
  app.use(gatewayRouter);

  app.use(notFound);
  app.use(errorHandler);

  console.log(
    `[gateway] storage=${config.storageDriver} auth=${config.authMode} ` +
      `notify=${transport.name} ` +
      `ai=${completionPort.enabled ? completionPort.modelId : 'disabled'} ` +
      `enrichment=${ai.enabled ? 'on' : 'off'} ` +
      `kb=${KNOWLEDGE_BASE_SIZE} packs=${packs.size} rules=${rules.ruleIds.length} ` +
      `adminKey=${config.adminApiKey ? 'set' : 'unset'}`,
  );

  return app;
}
