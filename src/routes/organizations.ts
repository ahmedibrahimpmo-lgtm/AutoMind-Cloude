/**
 * src/routes/organizations.ts
 * REQ-ORG-005: Fleet operator API surface.
 *
 *   POST /v1/orgs                                   create org (caller = admin)
 *   GET  /v1/orgs                                   my orgs
 *   POST /v1/orgs/:orgId/fleets                     create fleet
 *   GET  /v1/orgs/:orgId/fleets                     list fleets (scoped)
 *   POST /v1/orgs/:orgId/members                    add member (role + scope)
 *   POST /v1/orgs/:orgId/fleets/:fleetId/vehicles   assign vehicle to fleet
 *   GET  /v1/fleets/:fleetId/health                 triage rollup
 */

import { Router } from 'express';

import { asyncRoute } from './asyncRoute';
import { requirePrincipal } from '../middleware/principal';
import { BadRequestError } from '../domain/errors';
import type { OrgRole } from '../domain/organization';
import type { OrganizationService } from '../services/organizationService';
import type { FleetHealthService } from '../services/fleetHealthService';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function reqStr(b: Record<string, unknown>, k: string): string {
  const v = b[k];
  if (typeof v !== 'string' || v.trim().length === 0) {
    throw new BadRequestError(`"${k}" is required.`);
  }
  return v.trim();
}

export interface OrgRouteDeps {
  readonly orgs: OrganizationService;
  readonly fleetHealth: FleetHealthService;
}

export function buildOrganizationRouter(deps: OrgRouteDeps): Router {
  const r = Router();

  r.post('/v1/orgs', asyncRoute(async (req, res) => {
    const p = requirePrincipal(req);
    const b: unknown = req.body;
    if (!isRecord(b)) throw new BadRequestError('Body must be an object.');
    const org = await deps.orgs.createOrg(p.uid, reqStr(b, 'name'));
    res.status(201).json({ status: 'ok', organization: org });
  }));

  r.get('/v1/orgs', asyncRoute(async (req, res) => {
    const p = requirePrincipal(req);
    res.json({ status: 'ok', memberships: await deps.orgs.myOrganizations(p.uid) });
  }));

  r.post('/v1/orgs/:orgId/fleets', asyncRoute(async (req, res) => {
    const p = requirePrincipal(req);
    const b: unknown = req.body;
    if (!isRecord(b)) throw new BadRequestError('Body must be an object.');
    const fleet = await deps.orgs.createFleet(p.uid, req.params.orgId ?? '', reqStr(b, 'name'));
    res.status(201).json({ status: 'ok', fleet });
  }));

  r.get('/v1/orgs/:orgId/fleets', asyncRoute(async (req, res) => {
    const p = requirePrincipal(req);
    res.json({ status: 'ok', fleets: await deps.orgs.listFleets(p.uid, req.params.orgId ?? '') });
  }));

  r.post('/v1/orgs/:orgId/members', asyncRoute(async (req, res) => {
    const p = requirePrincipal(req);
    const b: unknown = req.body;
    if (!isRecord(b)) throw new BadRequestError('Body must be an object.');
    const scope = Array.isArray(b.fleetScope)
      ? b.fleetScope.filter((x): x is string => typeof x === 'string')
      : [];
    const m = await deps.orgs.addMember(
      p.uid, req.params.orgId ?? '', reqStr(b, 'uid'),
      reqStr(b, 'role') as OrgRole, scope,
    );
    res.status(201).json({ status: 'ok', membership: m });
  }));

  r.post('/v1/orgs/:orgId/fleets/:fleetId/vehicles', asyncRoute(async (req, res) => {
    const p = requirePrincipal(req);
    const b: unknown = req.body;
    if (!isRecord(b)) throw new BadRequestError('Body must be an object.');
    const fv = await deps.orgs.assignVehicle(
      p.uid, req.params.orgId ?? '', req.params.fleetId ?? '', reqStr(b, 'vehicleId'),
    );
    res.status(201).json({ status: 'ok', fleetVehicle: fv });
  }));

  r.get('/v1/fleets/:fleetId/health', asyncRoute(async (req, res) => {
    const p = requirePrincipal(req);
    const fleetId = req.params.fleetId ?? '';
    // REQ-ORG-006: verify the caller is a member whose scope includes this
    // fleet BEFORE computing or returning anything. Throws 403/404.
    await deps.orgs.assertFleetReadAccess(p.uid, fleetId);
    const summary = await deps.fleetHealth.summarize(fleetId);
    res.json({ status: 'ok', fleetHealth: summary });
  }));

  return r;
}
