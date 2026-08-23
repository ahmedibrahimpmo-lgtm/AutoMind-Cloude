/**
 * src/routes/admin.ts
 * REQ-ADMIN-001..005: Admin APIs skeleton.
 *
 * Guarded by requireRole('admin'). The mobile app's AUTOMIND_API_KEY maps
 * to the `service` role only, so a leaked app key cannot reach this
 * surface. Admin requires a Firebase admin claim or ADMIN_API_KEY.
 */

import { Router } from 'express';

import { asyncRoute } from './asyncRoute';
import { requireRole } from '../middleware/requireRole';
import { BadRequestError } from '../domain/errors';
import type { Role } from '../domain/principal';
import type { OtaConfigPatch } from '../domain/config';
import type { AdminService } from '../services/adminService';
import type { OtaConfigService } from '../services/otaConfigService';

const VALID_ROLES: readonly Role[] = ['admin', 'service', 'user'];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export interface AdminRouteDeps {
  readonly admin: AdminService;
  readonly config: OtaConfigService;
}

export function buildAdminRouter(deps: AdminRouteDeps): Router {
  const r = Router();

  r.use('/v1/admin', requireRole('admin'));

  r.get(
    '/v1/admin/stats',
    asyncRoute(async (_req, res) => {
      res.json({ status: 'ok', stats: await deps.admin.stats() });
    }),
  );

  r.get(
    '/v1/admin/vehicles/:vehicleId',
    asyncRoute(async (req, res) => {
      const detail = await deps.admin.vehicleDetail(req.params.vehicleId ?? '');
      res.json({ status: 'ok', ...detail });
    }),
  );

  r.get(
    '/v1/admin/diagnostics/:vehicleToken',
    asyncRoute(async (req, res) => {
      const raw = req.query.limit;
      const limit = raw === undefined ? 20 : Number.parseInt(String(raw), 10);
      if (Number.isNaN(limit)) throw new BadRequestError('"limit" must be an integer.');
      const diagnostics = await deps.admin.diagnosticsHistory(
        req.params.vehicleToken ?? '',
        limit,
      );
      res.json({ status: 'ok', diagnostics });
    }),
  );

  r.put(
    '/v1/admin/config',
    asyncRoute(async (req, res) => {
      const body: unknown = req.body;
      if (!isRecord(body)) throw new BadRequestError('Body must be an object.');

      const patch: OtaConfigPatch = {
        ...(typeof body.minSupportedAppVersion === 'string'
          ? { minSupportedAppVersion: body.minSupportedAppVersion }
          : {}),
        ...(typeof body.scanIntervalSeconds === 'number'
          ? { scanIntervalSeconds: body.scanIntervalSeconds }
          : {}),
        ...(typeof body.syncBatchSize === 'number'
          ? { syncBatchSize: body.syncBatchSize }
          : {}),
        ...(typeof body.syncRetryMaxBackoffSeconds === 'number'
          ? { syncRetryMaxBackoffSeconds: body.syncRetryMaxBackoffSeconds }
          : {}),
        ...(isRecord(body.featureFlags)
          ? { featureFlags: body.featureFlags as Record<string, boolean> }
          : {}),
      };

      const config = await deps.config.update(patch);
      res.json({ status: 'ok', config });
    }),
  );

  r.post(
    '/v1/admin/users/:uid/roles',
    asyncRoute(async (req, res) => {
      const body: unknown = req.body;
      if (!isRecord(body) || !Array.isArray(body.roles)) {
        throw new BadRequestError('Body must contain a "roles" array.');
      }
      const roles: Role[] = [];
      for (const raw of body.roles) {
        if (typeof raw !== 'string' || !VALID_ROLES.includes(raw as Role)) {
          throw new BadRequestError(
            `Invalid role "${String(raw)}". Allowed: ${VALID_ROLES.join(' | ')}`,
          );
        }
        roles.push(raw as Role);
      }
      await deps.admin.setUserRoles(req.params.uid ?? '', roles);
      res.json({ status: 'ok', roles });
    }),
  );

  return r;
}
