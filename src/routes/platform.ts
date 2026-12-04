/**
 * src/routes/platform.ts
 * REQ-CLOUD-031: The platform API surface.
 *
 * Route ordering note: `GET /v1/vehicles/:vehicleId` cannot shadow the
 * pre-existing `GET /v1/vehicles/:token/state` because Express matches on
 * segment count. Both routers coexist.
 */

import { Router, type Request } from 'express';

import { asyncRoute } from './asyncRoute';
import { requirePrincipal } from '../middleware/principal';
import { requireRole } from '../middleware/requireRole';
import { BadRequestError } from '../domain/errors';
import type { VehicleRegistration } from '../domain/vehicle';
import type { AuthService } from '../services/authService';
import type { UserService } from '../services/userService';
import type { VehicleService } from '../services/vehicleService';
import type { VehicleStatusEngine } from '../services/vehicleStatusEngine';
import type { SyncEngineService } from '../services/syncEngineService';
import type { NotificationService } from '../services/notificationService';
import type { OtaConfigService } from '../services/otaConfigService';
import type { IntelligenceService } from '../services/ai/intelligenceService';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function requireString(body: Record<string, unknown>, key: string): string {
  const v = body[key];
  if (typeof v !== 'string' || v.trim().length === 0) {
    throw new BadRequestError(`"${key}" is required.`);
  }
  return v.trim();
}

function intQuery(req: Request, key: string, fallback: number): number {
  const raw = req.query[key];
  if (raw === undefined) return fallback;
  const n = Number.parseInt(String(raw), 10);
  if (Number.isNaN(n)) throw new BadRequestError(`"${key}" must be an integer.`);
  return n;
}

export interface PlatformRouteDeps {
  readonly auth: AuthService;
  readonly users: UserService;
  readonly vehicles: VehicleService;
  readonly status: VehicleStatusEngine;
  readonly sync: SyncEngineService;
  readonly notifications: NotificationService;
  readonly config: OtaConfigService;
  readonly intelligence: IntelligenceService;
}

export function buildPlatformRouter(deps: PlatformRouteDeps): Router {
  const r = Router();

  // ================= Users (REQ-USER-003) =================

  r.get(
    '/v1/me',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const user = await deps.users.ensureUser(p.uid);
      res.json({ status: 'ok', user, roles: p.roles, method: p.method });
    }),
  );

  r.patch(
    '/v1/me',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const body: unknown = req.body;
      if (!isRecord(body)) throw new BadRequestError('Body must be an object.');

      const patch: Record<string, string> = {};
      for (const key of ['displayName', 'phone', 'locale'] as const) {
        const v = body[key];
        if (v !== undefined) {
          if (typeof v !== 'string') {
            throw new BadRequestError(`"${key}" must be a string.`);
          }
          patch[key] = v;
        }
      }
      const user = await deps.users.updateProfile(p.uid, patch);
      res.json({ status: 'ok', user });
    }),
  );

  // ================= Devices (REQ-NOTIFY-005) =================

  r.post(
    '/v1/devices',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const body: unknown = req.body;
      if (!isRecord(body)) throw new BadRequestError('Body must be an object.');
      const token = requireString(body, 'token');
      const platform = requireString(body, 'platform');
      const device = await deps.users.registerDevice(p.uid, token, platform);
      res.status(201).json({ status: 'ok', device });
    }),
  );

  r.delete(
    '/v1/devices/:token',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const token = req.params.token ?? '';
      await deps.users.unregisterDevice(p.uid, token);
      res.json({ status: 'ok' });
    }),
  );

  // ================= Notifications (REQ-NOTIFY-006) =================

  r.get(
    '/v1/notifications',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const limit = intQuery(req, 'limit', 30);
      const notifications = await deps.notifications.list(p.uid, limit);
      res.json({ status: 'ok', notifications });
    }),
  );

  r.post(
    '/v1/notifications/:id/read',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const id = req.params.id ?? '';
      await deps.notifications.markRead(p.uid, id);
      res.json({ status: 'ok' });
    }),
  );

  // ================= Vehicles (REQ-VEHICLE-003) =================

  r.post(
    '/v1/vehicles',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const body: unknown = req.body;
      if (!isRecord(body)) throw new BadRequestError('Body must be an object.');

      const yearRaw = body.year;
      if (typeof yearRaw !== 'number') {
        throw new BadRequestError('"year" must be a number.');
      }
      const reg: VehicleRegistration = {
        make: requireString(body, 'make'),
        model: requireString(body, 'model'),
        year: yearRaw,
        ...(typeof body.vin === 'string' ? { vin: body.vin } : {}),
        ...(body.fuelType !== undefined && body.fuelType !== null
          ? { fuelType: body.fuelType as VehicleRegistration['fuelType'] }
          : {}),
      };

      await deps.users.ensureUser(p.uid);
      const created = await deps.vehicles.register(p.uid, reg);
      res.status(created.created ? 201 : 200).json({
        status: 'ok',
        created: created.created,
        vehicle: created.vehicle,
        // Shown once at registration; the app stores it for ACP envelopes.
        vehicleToken: created.token.token,
      });
    }),
  );

  r.get(
    '/v1/vehicles',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const vehicles = await deps.vehicles.listMine(p.uid);
      res.json({ status: 'ok', vehicles });
    }),
  );

  r.get(
    '/v1/vehicles/:vehicleId',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const vehicle = await deps.vehicles.get(p, req.params.vehicleId ?? '');
      res.json({ status: 'ok', vehicle });
    }),
  );

  r.delete(
    '/v1/vehicles/:vehicleId',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      await deps.vehicles.remove(p, req.params.vehicleId ?? '');
      res.json({ status: 'ok' });
    }),
  );

  r.post(
    '/v1/vehicles/:vehicleId/tokens',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const token = await deps.vehicles.issueToken(p, req.params.vehicleId ?? '');
      res.status(201).json({ status: 'ok', vehicleToken: token.token });
    }),
  );

  r.get(
    '/v1/vehicles/:vehicleId/tokens',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const tokens = await deps.vehicles.tokens(p, req.params.vehicleId ?? '');
      res.json({ status: 'ok', tokens });
    }),
  );

  r.delete(
    '/v1/vehicle-tokens/:token',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const token = req.params.token ?? '';
      await deps.auth.assertVehicleAccess(p, token);
      await deps.auth.revokeVehicleToken(token);
      res.json({ status: 'ok' });
    }),
  );

  // ================= Vehicle status (REQ-STATUS-013) =================

  r.post(
    '/v1/vehicles/:token/heartbeat',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const token = req.params.token ?? '';
      await deps.auth.assertVehicleAccess(p, token);
      const at = await deps.status.heartbeat(token);
      res.json({ status: 'ok', lastSeenAt: at });
    }),
  );

  r.get(
    '/v1/vehicles/:token/status',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const token = req.params.token ?? '';
      await deps.auth.assertVehicleAccess(p, token);
      res.json({ status: 'ok', vehicleStatus: await deps.status.status(token) });
    }),
  );

  // ================= Sync pull channel (REQ-SYNC-023) =================

  r.get(
    '/v1/sync/changes',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const token = req.query.vehicleToken;
      if (typeof token !== 'string' || token.length === 0) {
        throw new BadRequestError('"vehicleToken" query param is required.');
      }
      await deps.auth.assertVehicleAccess(p, token);

      const page = await deps.sync.changesSince(
        token,
        intQuery(req, 'since', 0),
        intQuery(req, 'limit', 50),
      );
      res.json({ status: 'ok', ...page });
    }),
  );

  // ================= OTA config (REQ-OTA-005) =================

  r.get(
    '/v1/config',
    asyncRoute(async (req, res) => {
      const config = await deps.config.effective();
      const etag = deps.config.etag(config);
      if (req.header('if-none-match') === etag) {
        res.status(304).end();
        return;
      }
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'no-cache');
      res.json({ status: 'ok', config });
    }),
  );

  // ================= AI gateway (REQ-AI-027) =================

  r.post(
    '/v1/ai/ask',
    requireRole('user', 'service', 'admin'),
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const body: unknown = req.body;
      if (!isRecord(body)) throw new BadRequestError('Body must be an object.');

      const vehicleToken = requireString(body, 'vehicleToken');
      const question = requireString(body, 'question');
      await deps.auth.assertVehicleAccess(p, vehicleToken);

      // Throws 503 when no AI provider is configured. Never fabricates.
      const answer = await deps.intelligence.askAboutVehicle(
        vehicleToken,
        question,
      );
      res.json({ status: 'ok', ...answer });
    }),
  );

  return r;
}
