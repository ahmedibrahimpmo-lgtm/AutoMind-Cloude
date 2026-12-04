/**
 * src/routes/orgDashboard.ts
 * REQ-FLEETDASH-006: company dashboard API.
 *
 *   GET  /v1/dashboard/session                  which company this key is
 *   GET  /v1/orgs/:orgId/dashboard              every car, ranked by urgency
 *   GET  /v1/orgs/:orgId/vehicles/:vehicleId    one car in depth
 *   POST /v1/orgs/:orgId/enroll                 add cars by VIN
 *   GET/POST /v1/orgs/:orgId/drivers            the company's driver phone list
 *   DELETE /v1/orgs/:orgId/drivers/:phone
 *   POST /v1/drivers/link                       app: verified phone + car
 *
 * Platform admin only (ADMIN_API_KEY):
 *   POST /v1/admin/companies                    company + fleet + first key
 *   GET  /v1/admin/companies/:orgId/keys        list keys (never the key)
 *   POST /v1/admin/companies/:orgId/keys        issue another key
 *   POST /v1/admin/companies/:orgId/keys/:keyId/revoke
 *   POST /v1/admin/platform-keys                AutoMind owner key (all companies)
 *   GET  /v1/admin/platform-keys
 *   POST /v1/admin/platform-keys/:keyId/revoke
 *
 * AutoMind owner key only:
 *   GET  /v1/platform/companies                 every company, headline numbers
 */

import { Router } from 'express';

import { asyncRoute } from './asyncRoute';
import { requirePrincipal } from '../middleware/principal';
import { requireRole } from '../middleware/requireRole';
import { BadRequestError } from '../domain/errors';
import type { OrgRole } from '../domain/organization';
import { PLATFORM_ORG, type OrgDashboardService } from '../services/orgDashboardService';
import type { DriverService, RosterRow } from '../services/driverService';
import { normalizePhone } from '../domain/driver';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Drivers list from JSON rows or one pasted block: a line per driver,
 * phone and optional name separated by a comma, tab or semicolon
 * (either order) — what pasting two Excel columns produces.
 */
function parseRoster(b: Record<string, unknown>): RosterRow[] {
  if (Array.isArray(b.rows)) {
    return b.rows.filter(isRecord).map((x) => ({
      phone: typeof x.phone === 'string' ? x.phone : String(x.phone ?? ''),
      name: typeof x.name === 'string' ? x.name : null,
    }));
  }
  if (typeof b.text === 'string') {
    return b.text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
      const parts = line.split(/[,;\t]/).map((p) => p.trim()).filter(Boolean);
      const phoneIdx = parts.findIndex((p) => normalizePhone(p) !== null);
      if (phoneIdx < 0) return { phone: line, name: null };
      const name = parts.filter((_, i) => i !== phoneIdx).join(' ') || null;
      return { phone: parts[phoneIdx]!, name };
    });
  }
  throw new BadRequestError('Send "rows" (list) or "text" (one driver per line).');
}

export function buildOrgDashboardRouter(deps: {
  dashboards: OrgDashboardService;
  drivers: DriverService;
}): Router {
  const r = Router();
  const d = deps.dashboards;
  const drv = deps.drivers;

  // ---------------- drivers (REQ-DRIVER) ----------------

  // From the app: a verified phone sign-in links the driver to the car.
  r.post('/v1/drivers/link', asyncRoute(async (req, res) => {
    requirePrincipal(req);
    const b: unknown = req.body;
    if (!isRecord(b) || typeof b.idToken !== 'string' || typeof b.vehicleToken !== 'string') {
      throw new BadRequestError('"idToken" and "vehicleToken" are required.');
    }
    res.json({ status: 'ok', ...(await drv.linkDriver(b.idToken, b.vehicleToken)) });
  }));

  r.get('/v1/orgs/:orgId/drivers', asyncRoute(async (req, res) => {
    const p = requirePrincipal(req);
    res.json({ status: 'ok', drivers: await drv.listRoster(p.uid, req.params.orgId ?? '') });
  }));

  r.post('/v1/orgs/:orgId/drivers', asyncRoute(async (req, res) => {
    const p = requirePrincipal(req);
    const b: unknown = req.body;
    if (!isRecord(b)) throw new BadRequestError('Body must be an object.');
    const fleetId = typeof b.fleetId === 'string' && b.fleetId ? b.fleetId : undefined;
    const result = await drv.uploadRoster(p.uid, req.params.orgId ?? '', parseRoster(b), fleetId);
    res.json({ status: 'ok', ...result });
  }));

  r.delete('/v1/orgs/:orgId/drivers/:phone', asyncRoute(async (req, res) => {
    const p = requirePrincipal(req);
    await drv.removeDriver(p.uid, req.params.orgId ?? '', req.params.phone ?? '');
    res.json({ status: 'ok' });
  }));

  r.get('/v1/dashboard/session', asyncRoute(async (req, res) => {
    const p = requirePrincipal(req);
    res.json({ status: 'ok', session: await d.session(p.uid) });
  }));

  r.get('/v1/platform/companies', asyncRoute(async (req, res) => {
    const p = requirePrincipal(req);
    res.json({ status: 'ok', companies: await d.companies(p.uid) });
  }));

  r.get('/v1/orgs/:orgId/dashboard', asyncRoute(async (req, res) => {
    const p = requirePrincipal(req);
    res.json({ status: 'ok', dashboard: await d.dashboard(p.uid, req.params.orgId ?? '') });
  }));

  r.get('/v1/orgs/:orgId/vehicles/:vehicleId', asyncRoute(async (req, res) => {
    const p = requirePrincipal(req);
    const detail = await d.vehicleDetail(p.uid, req.params.orgId ?? '', req.params.vehicleId ?? '');
    res.json({ status: 'ok', ...detail });
  }));

  r.post('/v1/orgs/:orgId/enroll', asyncRoute(async (req, res) => {
    const p = requirePrincipal(req);
    const b: unknown = req.body;
    if (!isRecord(b)) throw new BadRequestError('Body must be an object.');
    // Accept a JSON list or one pasted block (lines, commas, spaces).
    const vins = Array.isArray(b.vins)
      ? b.vins.filter((x): x is string => typeof x === 'string')
      : typeof b.vins === 'string'
        ? b.vins.split(/[\s,;]+/)
        : null;
    if (!vins) throw new BadRequestError('"vins" must be a list or text.');
    const fleetId = typeof b.fleetId === 'string' && b.fleetId ? b.fleetId : undefined;
    const result = await d.enroll(p.uid, req.params.orgId ?? '', vins, fleetId);
    res.json({ status: 'ok', ...result });
  }));

  // ---------------- platform admin ----------------

  const admin = requireRole('admin');

  r.post('/v1/admin/companies', admin, asyncRoute(async (req, res) => {
    const p = requirePrincipal(req);
    const b: unknown = req.body;
    if (!isRecord(b) || typeof b.name !== 'string') {
      throw new BadRequestError('"name" is required.');
    }
    const created = await d.createCompany(p.uid, b.name);
    res.status(201).json({
      status: 'ok',
      ...created,
      noteAr: 'احفظ مفتاح الدخول الآن: لن يظهر مرة أخرى.',
    });
  }));

  r.get('/v1/admin/companies/:orgId/keys', admin, asyncRoute(async (req, res) => {
    res.json({ status: 'ok', keys: await d.listKeys(req.params.orgId ?? '') });
  }));

  r.post('/v1/admin/companies/:orgId/keys', admin, asyncRoute(async (req, res) => {
    const b: unknown = req.body ?? {};
    if (!isRecord(b)) throw new BadRequestError('Body must be an object.');
    const role = (typeof b.role === 'string' ? b.role : 'fleet_viewer') as OrgRole;
    const label = typeof b.label === 'string' ? b.label : role;
    const scope = Array.isArray(b.fleetScope)
      ? b.fleetScope.filter((x): x is string => typeof x === 'string')
      : [];
    const { accessKey, record } = await d.issueKey(req.params.orgId ?? '', role, label, scope);
    const { keyHash: _h, ...safe } = record;
    res.status(201).json({ status: 'ok', accessKey, key: safe });
  }));

  r.post('/v1/admin/companies/:orgId/keys/:keyId/revoke', admin, asyncRoute(async (req, res) => {
    await d.revokeKey(req.params.orgId ?? '', req.params.keyId ?? '');
    res.json({ status: 'ok' });
  }));

  r.post('/v1/admin/platform-keys', admin, asyncRoute(async (req, res) => {
    const b: unknown = req.body ?? {};
    const label = isRecord(b) && typeof b.label === 'string' ? b.label : 'AutoMind owner';
    const { accessKey, record } = await d.issuePlatformKey(label);
    const { keyHash: _h, ...safe } = record;
    res.status(201).json({
      status: 'ok',
      accessKey,
      key: safe,
      noteAr: 'مفتاح المالك يرى كل الشركات. احفظه الآن: لن يظهر مرة أخرى.',
    });
  }));

  r.get('/v1/admin/platform-keys', admin, asyncRoute(async (_req, res) => {
    res.json({ status: 'ok', keys: await d.listKeys(PLATFORM_ORG) });
  }));

  r.post('/v1/admin/platform-keys/:keyId/revoke', admin, asyncRoute(async (req, res) => {
    await d.revokeKey(PLATFORM_ORG, req.params.keyId ?? '');
    res.json({ status: 'ok' });
  }));

  return r;
}
