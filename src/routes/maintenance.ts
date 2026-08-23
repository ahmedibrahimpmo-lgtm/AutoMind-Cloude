/**
 * src/routes/maintenance.ts
 * REQ-MAINT-005: Maintenance API (AutoMind Ecosystem: "Maintenance").
 *
 *   GET  /v1/maintenance/tasks                       generic task catalog
 *   POST /v1/vehicles/:vehicleId/maintenance         record a service
 *   GET  /v1/vehicles/:vehicleId/maintenance         service history
 *   GET  /v1/vehicles/:vehicleId/maintenance/upcoming?currentKm=
 *
 * Keyed by vehicleId (registry), not vehicleToken: maintenance belongs to
 * the vehicle, not to a pairing credential. Ownership enforced via
 * VehicleService.get().
 */

import { Router } from 'express';

import { asyncRoute } from './asyncRoute';
import { requirePrincipal } from '../middleware/principal';
import { BadRequestError } from '../domain/errors';
import type { MaintenanceService } from '../services/maintenanceService';
import type { VehicleService } from '../services/vehicleService';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export interface MaintenanceRouteDeps {
  readonly vehicles: VehicleService;
  readonly maintenance: MaintenanceService;
}

export function buildMaintenanceRouter(deps: MaintenanceRouteDeps): Router {
  const r = Router();

  r.get(
    '/v1/maintenance/tasks',
    asyncRoute(async (_req, res) => {
      res.json({
        status: 'ok',
        tasks: deps.maintenance.tasks,
        noteAr:
          'الفترات المعروضة استرشادية عامة وليست جدول صيانة معتمداً من الشركة المصنّعة.',
      });
    }),
  );

  r.post(
    '/v1/vehicles/:vehicleId/maintenance',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const vehicleId = req.params.vehicleId ?? '';
      await deps.vehicles.get(p, vehicleId); // throws 403/404 on bad access

      const body: unknown = req.body;
      if (!isRecord(body)) throw new BadRequestError('Body must be an object.');
      if (typeof body.taskId !== 'string') {
        throw new BadRequestError('"taskId" is required.');
      }
      if (typeof body.atDate !== 'string') {
        throw new BadRequestError('"atDate" is required (ISO date).');
      }

      const record = await deps.maintenance.recordService(
        vehicleId,
        body.taskId,
        typeof body.atKm === 'number' ? body.atKm : null,
        body.atDate,
        typeof body.notes === 'string' ? body.notes : null,
      );
      res.status(201).json({ status: 'ok', record });
    }),
  );

  r.get(
    '/v1/vehicles/:vehicleId/maintenance',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const vehicleId = req.params.vehicleId ?? '';
      await deps.vehicles.get(p, vehicleId);

      const raw = req.query.limit;
      const limit = raw === undefined ? 50 : Number.parseInt(String(raw), 10);
      if (Number.isNaN(limit)) throw new BadRequestError('"limit" must be an integer.');

      res.json({
        status: 'ok',
        records: await deps.maintenance.history(vehicleId, limit),
      });
    }),
  );

  r.get(
    '/v1/vehicles/:vehicleId/maintenance/upcoming',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const vehicleId = req.params.vehicleId ?? '';
      await deps.vehicles.get(p, vehicleId);

      const raw = req.query.currentKm;
      let currentKm: number | null = null;
      if (raw !== undefined) {
        currentKm = Number.parseFloat(String(raw));
        if (Number.isNaN(currentKm) || currentKm < 0) {
          throw new BadRequestError('"currentKm" must be a non-negative number.');
        }
      }

      res.json({
        status: 'ok',
        upcoming: await deps.maintenance.upcoming(vehicleId, currentKm),
        noteAr:
          'الاستحقاقات محسوبة من سجل الصيانة والفترات الاسترشادية العامة، وليست جدولاً معتمداً من المصنّع.',
      });
    }),
  );

  return r;
}
