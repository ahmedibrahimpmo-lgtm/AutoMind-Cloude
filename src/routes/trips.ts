/**
 * src/routes/trips.ts
 * REQ-TRIP-004: Trips API (AutoMind Ecosystem: "Trips").
 *
 *   POST /v1/trips                    submit a completed trip (idempotent)
 *   GET  /v1/trips?vehicleToken=&limit=   trip history, newest first
 *   GET  /v1/trips/:tripId?vehicleToken=  one trip
 *
 * Every route passes assertVehicleAccess: a user reads only their own
 * vehicle's trips; the service role follows the platform token policy.
 */

import { Router } from 'express';

import { asyncRoute } from './asyncRoute';
import { requirePrincipal } from '../middleware/principal';
import { BadRequestError, NotFoundError } from '../domain/errors';
import type { AuthService } from '../services/authService';
import { parseTripSubmission, type TripService } from '../services/tripService';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export interface TripRouteDeps {
  readonly auth: AuthService;
  readonly trips: TripService;
}

export function buildTripRouter(deps: TripRouteDeps): Router {
  const r = Router();

  r.post(
    '/v1/trips',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const body: unknown = req.body;
      if (!isRecord(body) || typeof body.vehicleToken !== 'string') {
        throw new BadRequestError('"vehicleToken" is required.');
      }
      const vehicleToken = body.vehicleToken.trim();
      await deps.auth.assertVehicleAccess(p, vehicleToken);

      const submission = parseTripSubmission(body);
      const result = await deps.trips.ingest(vehicleToken, submission);

      res.status(result.duplicate ? 200 : 201).json({
        status: 'ok',
        duplicate: result.duplicate,
        trip: result.trip,
      });
    }),
  );

  r.get(
    '/v1/trips',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const vehicleToken = req.query.vehicleToken;
      if (typeof vehicleToken !== 'string' || vehicleToken.length === 0) {
        throw new BadRequestError('"vehicleToken" query param is required.');
      }
      await deps.auth.assertVehicleAccess(p, vehicleToken);

      const raw = req.query.limit;
      const limit = raw === undefined ? 20 : Number.parseInt(String(raw), 10);
      if (Number.isNaN(limit)) throw new BadRequestError('"limit" must be an integer.');

      res.json({ status: 'ok', trips: await deps.trips.list(vehicleToken, limit) });
    }),
  );

  r.get(
    '/v1/trips/:tripId',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const vehicleToken = req.query.vehicleToken;
      if (typeof vehicleToken !== 'string' || vehicleToken.length === 0) {
        throw new BadRequestError('"vehicleToken" query param is required.');
      }
      await deps.auth.assertVehicleAccess(p, vehicleToken);

      const trip = await deps.trips.get(vehicleToken, req.params.tripId ?? '');
      if (!trip) throw new NotFoundError('Trip not found.');
      res.json({ status: 'ok', trip });
    }),
  );

  return r;
}
