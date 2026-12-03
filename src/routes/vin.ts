/**
 * src/routes/vin.ts
 * REQ-VIN-001: identify a car from its VIN.
 *
 *   GET  /v1/vin/:vin           make / model / year / body / engine + source
 *   POST /v1/vin/:vin/confirm   a driver confirms what the car is; every
 *                               car with the same VIN pattern is then known
 */

import { Router } from 'express';

import { asyncRoute } from './asyncRoute';
import { requirePrincipal } from '../middleware/principal';
import { BadRequestError } from '../domain/errors';
import {
  parseConfirmation,
  type VinIdentityService,
} from '../services/vinIdentityService';

const VIN = /^[A-HJ-NPR-Z0-9]{17}$/i;

export function buildVinRouter(deps: { vins: VinIdentityService }): Router {
  const r = Router();

  r.get(
    '/v1/vin/:vin',
    asyncRoute(async (req, res) => {
      requirePrincipal(req);
      const vin = String(req.params.vin ?? '');
      if (!VIN.test(vin)) throw new BadRequestError('Not a valid 17-character VIN.');
      res.status(200).json({ status: 'ok', vehicle: await deps.vins.identify(vin) });
    }),
  );

  r.post(
    '/v1/vin/:vin/confirm',
    asyncRoute(async (req, res) => {
      requirePrincipal(req);
      const vin = String(req.params.vin ?? '');
      if (!VIN.test(vin)) throw new BadRequestError('Not a valid 17-character VIN.');
      const id = parseConfirmation(req.body);
      if (!id) {
        throw new BadRequestError('"make", "model" and "year" are required.');
      }
      await deps.vins.learn(vin, id);
      res.status(200).json({ status: 'ok' });
    }),
  );

  return r;
}
