/**
 * src/routes/index.ts
 *
 * REQ-CLOUD-017: The API Gateway surface. These three endpoints are the
 * exact contract that lib/data/cloud/cloud_api.dart already calls.
 * Changing a field name here breaks the phone. Treat as frozen.
 */

import { appCheckStats } from '../middleware/appCheck';
import { Router, type Request, type Response, type NextFunction } from 'express';

import { parseAcpMessage } from '../protocol/acp';
import type { SyncItem } from '../domain/types';
import type { DiagnosisRunner } from '../services/diagnosticPipeline';
import type { SyncService } from '../services/syncService';
import type { VehicleStateService } from '../services/vehicleStateService';
import type { AutoMindRepository } from '../repositories/types';
import type { AuthService } from '../services/authService';
import { requirePrincipal } from '../middleware/principal';
import { KNOWLEDGE_BASE_SIZE } from '../knowledge/knowledgeBase';
import { adviseObservations, parseObservations } from '../services/observationAdvisor';

class BadRequest extends Error {
  public readonly statusCode = 400;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export interface RouteDeps {
  readonly repo: AutoMindRepository;
  /** REQ-PACK-014: live pack totals for /healthz. */
  readonly packSummary?: () => { totalCodes: number; packs: string[] };
  /**
   * REQ-RULES-003: the DiagnosticPipeline is injected here, so a live
   * scan evaluates rules and fires notifications. DiagnosisService alone
   * still satisfies this interface for a bare gateway deployment.
   */
  readonly diagnosis: DiagnosisRunner;
  readonly sync: SyncService;
  readonly vehicleState: VehicleStateService;
  /** REQ-AUTH-004: closes the "any API key reads any vehicle" hole. */
  readonly auth: AuthService;
}

/** Wraps an async handler so rejections reach the error middleware. */
function asyncRoute(
  fn: (req: Request, res: Response) => Promise<void>,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res).catch(next);
  };
}

export function buildRouter(deps: RouteDeps): Router {
  const router = Router();

  // ---- POST /v1/diagnose -------------------------------------------
  // Body: ACP-1.0 envelope. Response: { status, correlationId, reports }
  router.post(
    '/v1/diagnose',
    asyncRoute(async (req, res) => {
      const envelope = parseAcpMessage(req.body);
      const principal = requirePrincipal(req);
      await deps.auth.assertVehicleAccess(principal, envelope.vehicle.token);
      const result = await deps.diagnosis.analyze(envelope);
      // REQ-OBS-001: optional gateway observations (pending / permanent
      // codes, freeze frame, misfire per cylinder, readiness) become
      // expert findings. Absent or malformed observations change nothing.
      const body: unknown = req.body;
      const observations = parseObservations(
        isRecord(body) && isRecord(body.payload) ? body.payload.observations : undefined,
      );
      const findings = adviseObservations(observations, envelope.payload.dtcCodes);
      res.status(200).json(findings.length > 0 ? { ...result, findings } : result);
    }),
  );

  // ---- POST /v1/sync/batch -----------------------------------------
  // Body: { items: [ { clientId, kind, payload, queuedAt } ] }
  // Response: { status: 'ok', acks: [ { clientId, accepted, reason? } ] }
  router.post(
    '/v1/sync/batch',
    asyncRoute(async (req, res) => {
      const body: unknown = req.body;
      if (!isRecord(body) || !Array.isArray(body.items)) {
        throw new BadRequest('Body must contain an "items" array.');
      }
      if (body.items.length > 200) {
        throw new BadRequest('Batch too large (max 200 items).');
      }

      const items: SyncItem[] = [];
      for (const raw of body.items) {
        if (!isRecord(raw) || typeof raw.clientId !== 'number' ||
            typeof raw.kind !== 'string') {
          throw new BadRequest(
            'Each item needs numeric "clientId" and string "kind".',
          );
        }
        items.push({
          clientId: raw.clientId,
          kind: raw.kind,
          payload: raw.payload,
          queuedAt:
            typeof raw.queuedAt === 'string' ? raw.queuedAt : undefined,
        });
      }

      const acks = await deps.sync.ingest(items);
      res.status(200).json({ status: 'ok', acks });
    }),
  );

  // ---- GET /v1/vehicles/:token/state --------------------------------
  router.get(
    '/v1/vehicles/:token/state',
    asyncRoute(async (req, res) => {
      const token = req.params.token;
      if (!token || token.trim().length === 0) {
        throw new BadRequest('Missing vehicle token.');
      }
      const principal = requirePrincipal(req);
      await deps.auth.assertVehicleAccess(principal, token.trim());
      const state = await deps.vehicleState.latest(token.trim());
      res.status(200).json(state);
    }),
  );

  // ---- GET /healthz (unauthenticated, mounted before auth) ----------
  router.get(
    '/healthz',
    asyncRoute(async (_req, res) => {
      await deps.repo.ping();
      res.status(200).json({
        status: 'ok',
        knowledgeBaseCodes: KNOWLEDGE_BASE_SIZE,
        totalDtcCodes: deps.packSummary
          ? deps.packSummary().totalCodes
          : KNOWLEDGE_BASE_SIZE,
        packs: deps.packSummary ? deps.packSummary().packs : [],
        uptimeSeconds: Math.floor(process.uptime()),
        // REQ-SEC-003: evidence for switching App Check to enforce.
        appCheck: appCheckStats,
      });
    }),
  );

  return router;
}
