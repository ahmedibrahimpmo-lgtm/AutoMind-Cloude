/**
 * src/routes/diagnostics.ts
 * REQ-MT-005: Multi-tenant diagnostics API.
 *
 *   POST /api/v1/diagnostics              ingest one record (any tenant)
 *   GET  /api/v1/fleet/metrics?org=Uber   records for that org ONLY
 *
 * Note: these use the /api/v1 prefix exactly as specified, distinct from
 * the platform's existing /v1 token endpoints.
 */

import { Router } from 'express';

import { asyncRoute } from './asyncRoute';
import { requirePrincipal } from '../middleware/principal';
import { BadRequestError } from '../domain/errors';
import { DEFAULT_ORG_ID } from '../domain/diagnosticRecord';
import {
  parseDiagnosticBody,
  type DiagnosticRecordService,
} from '../services/diagnosticRecordService';

export interface DiagnosticRouteDeps {
  readonly diagnostics: DiagnosticRecordService;
}

export function buildDiagnosticsRouter(deps: DiagnosticRouteDeps): Router {
  const r = Router();

  // ---- Ingestion (REQ-MT-005) ----
  r.post(
    '/api/v1/diagnostics',
    asyncRoute(async (req, res) => {
      // Auth: any authenticated caller may submit. requirePrincipal throws
      // 401 if the bearer key/token is missing or invalid.
      requirePrincipal(req);

      const submission = parseDiagnosticBody(req.body);
      const record = await deps.diagnostics.ingest(submission);

      res.status(201).json({ status: 'ok', record });
    }),
  );

  // ---- Fleet metrics, strictly org-scoped (REQ-MT-005) ----
  r.get(
    '/api/v1/fleet/metrics',
    asyncRoute(async (req, res) => {
      requirePrincipal(req);

      const org = req.query.org;
      if (typeof org !== 'string' || org.trim().length === 0) {
        throw new BadRequestError('"org" query parameter is required.');
      }
      const orgId = org.trim();

      const raw = req.query.limit;
      const limit =
        raw === undefined ? 100 : Number.parseInt(String(raw), 10);
      if (Number.isNaN(limit)) {
        throw new BadRequestError('"limit" must be an integer.');
      }

      const records = await deps.diagnostics.metricsForOrg(orgId, limit);

      res.json({
        status: 'ok',
        org: orgId,
        count: records.length,
        records,
      });
    }),
  );

  return r;
}

export { DEFAULT_ORG_ID };
