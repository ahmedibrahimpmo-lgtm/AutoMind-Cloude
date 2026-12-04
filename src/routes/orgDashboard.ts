/**
 * src/routes/orgDashboard.ts
 * REQ-FLEETDASH-006: company dashboard API.
 *
 *   GET  /v1/dashboard/session                  which company this key is
 *   GET  /v1/orgs/:orgId/dashboard              every car, ranked by urgency
 *   GET  /v1/orgs/:orgId/vehicles/:vehicleId    one car in depth
 *   POST /v1/orgs/:orgId/enroll                 add cars by VIN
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

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function buildOrgDashboardRouter(deps: { dashboards: OrgDashboardService }): Router {
  const r = Router();
  const d = deps.dashboards;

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
