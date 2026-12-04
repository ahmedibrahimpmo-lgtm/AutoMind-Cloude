/**
 * src/services/orgDashboardService.ts
 * REQ-FLEETDASH-004: what a company sees over its whole fleet.
 *
 *   - dashboard: every car, ranked by urgency (needs repair now → needs
 *     attention → no data → healthy), plus counts, top faults across the
 *     fleet, per-fleet and per-model rollups. Built from the per-vehicle
 *     summaries: one query per company, cached for a minute.
 *   - vehicle detail: one car's current faults with Arabic advice, its
 *     recent scans and trips, and faults that keep coming back.
 *   - enrollment: the company pastes its VINs. Cars already registered
 *     join the fleet at once; the rest join automatically the first time
 *     they connect. A car in ANOTHER company's fleet is never moved.
 *   - dashboard keys: issued by the platform admin per company, stored as
 *     a hash, each one an org membership, so every existing org gate
 *     (role + fleet scope) applies to it unchanged.
 *   - platform owner keys (AutoMind itself): see EVERY company and act as
 *     its admin. Issued only by the platform admin; never a membership, so
 *     no company can grant or see one.
 */

import { createHash, randomBytes } from 'node:crypto';

import type { DiagnosisReport } from '../domain/types';
import type { VehicleRecord } from '../domain/vehicle';
import type {
  OrgAccessKeyRecord,
  VehicleSnapshot,
} from '../domain/fleetSnapshot';
import {
  ORG_ROLES,
  canWriteVehicles,
  type Fleet,
  type Membership,
  type OrgRole,
  type Organization,
} from '../domain/organization';
import { BadRequestError, ForbiddenError, NotFoundError } from '../domain/errors';
import type { PlatformRepository } from '../repositories/platform';
import type { AutoMindRepository } from '../repositories/types';
import type { OrganizationService } from './organizationService';
import type { FleetSnapshotService } from './fleetSnapshotService';
import type { HealthScoreService } from './healthScoreService';

const VIN_PATTERN = /^[A-HJ-NPR-Z0-9]{17}$/;
export const STALE_AFTER_DAYS = 7;
const CACHE_MS = 60_000;
const MAX_ENROLL = 2000;
const KEY_PREFIX = 'ok_';
const DAY_MS = 86_400_000;

export type Priority = 'repair' | 'attention' | 'nodata' | 'ok';
const PRIORITY_ORDER: Record<Priority, number> = {
  repair: 0, attention: 1, nodata: 2, ok: 3,
};

export interface DashboardRow {
  readonly vehicleId: string;
  readonly label: string;
  readonly make: string;
  readonly model: string;
  readonly year: number;
  readonly vin: string | null;
  readonly fuelType: string | null;
  readonly fleetId: string | null;
  readonly fleetName: string | null;
  readonly score: number | null;
  readonly band: string | null;
  readonly status: string | null;
  readonly faultCount: number;
  readonly criticalFaults: number;
  readonly warningFaults: number;
  readonly topFault: { code: string; titleAr: string; severity: string } | null;
  readonly codes: readonly string[];
  readonly lastSeenAt: string | null;
  readonly lastDiagnosticAt: string | null;
  readonly tripKm: number;
  readonly avgLPer100: number | null;
  readonly priority: Priority;
  readonly stale: boolean;
  readonly reasonAr: string;
  readonly driverName: string | null;
  readonly driverPhone: string | null;
}

export interface DashboardView {
  readonly org: { orgId: string; name: string };
  readonly role: OrgRole;
  /** True when viewed with the AutoMind platform owner key. */
  readonly platform: boolean;
  readonly generatedAt: string;
  readonly staleAfterDays: number;
  readonly totals: {
    vehicles: number;
    withData: number;
    needsRepair: number;
    attention: number;
    healthy: number;
    noData: number;
    stale: number;
    avgScore: number | null;
    totalKm: number;
    avgLPer100: number | null;
    pendingVins: number;
  };
  readonly bands: Record<string, number>;
  readonly statuses: Record<string, number>;
  readonly topFaults: readonly {
    code: string; titleAr: string; vehicles: number; critical: boolean;
  }[];
  readonly fleets: readonly {
    fleetId: string; name: string; vehicles: number;
    avgScore: number | null; needsRepair: number; stale: number;
  }[];
  readonly models: readonly {
    label: string; vehicles: number; avgScore: number | null; needsRepair: number;
  }[];
  readonly vehicles: readonly DashboardRow[];
}

export interface EnrollResult {
  readonly enrolled: string[];
  readonly pending: string[];
  readonly invalid: string[];
  readonly otherOrg: string[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const avg = (xs: number[]) =>
  xs.length === 0 ? null : round1(xs.reduce((a, b) => a + b, 0) / xs.length);

/** sha256 of the full key: the only form ever stored. */
export function hashOrgKey(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

/** uid of a dashboard key's membership: orgkey:<orgId>:<keyId>. */
export function orgKeyUid(orgId: string, keyId: string): string {
  return `orgkey:${orgId}:${keyId}`;
}

/** Platform owner keys are stored under this pseudo-org. */
export const PLATFORM_ORG = '*';
export const PLATFORM_ROLE = 'platform_owner';

export function platformKeyUid(keyId: string): string {
  return `platformkey:${keyId}`;
}

export function isPlatformUid(uid: string): boolean {
  return /^platformkey:[^:]+$/.test(uid);
}

export function orgIdOfKeyUid(uid: string): string | null {
  const m = /^orgkey:([^:]+):[^:]+$/.exec(uid);
  return m ? m[1]! : null;
}

export class OrgDashboardService {
  private readonly snapCache = new Map<string, { at: number; rows: VehicleSnapshot[] }>();
  private readonly keyCache = new Map<string, { at: number; uid: string | null }>();

  constructor(
    private readonly repo: PlatformRepository,
    private readonly orgs: OrganizationService,
    private readonly diagnostics: AutoMindRepository,
    private readonly snapshots: FleetSnapshotService,
    private readonly scorer: HealthScoreService,
    private readonly now: () => number = Date.now,
  ) {}

  // =================== keys (platform admin) ===================

  /** Creates a company with a default fleet and its first admin key. */
  async createCompany(
    adminUid: string,
    name: string,
  ): Promise<{ organization: Organization; fleet: Fleet; accessKey: string; keyId: string }> {
    const organization = await this.orgs.createOrg(adminUid, name);
    const fleet = await this.orgs.createFleet(adminUid, organization.orgId, 'Main fleet');
    const { accessKey, record } = await this.issueKey(
      organization.orgId, 'org_admin', 'Company admin',
    );
    return { organization, fleet, accessKey, keyId: record.keyId };
  }

  /** The raw key is returned ONCE; only its hash is stored. */
  async issueKey(
    orgId: string,
    role: OrgRole,
    label: string,
    fleetScope: readonly string[] = [],
  ): Promise<{ accessKey: string; record: OrgAccessKeyRecord }> {
    const org = await this.repo.getOrganization(orgId);
    if (!org) throw new NotFoundError('Organization not found.');
    if (!ORG_ROLES.includes(role)) {
      throw new BadRequestError(`role must be one of ${ORG_ROLES.join(' | ')}`);
    }
    for (const fid of fleetScope) {
      const f = await this.repo.getFleet(fid);
      if (!f || f.orgId !== orgId) {
        throw new BadRequestError(`Fleet ${fid} is not in this organization.`);
      }
    }
    const accessKey = KEY_PREFIX + randomBytes(32).toString('base64url');
    const keyId = randomBytes(6).toString('hex');
    const createdAt = new Date(this.now()).toISOString();
    const record: OrgAccessKeyRecord = {
      keyHash: hashOrgKey(accessKey),
      keyId,
      orgId,
      role,
      label: label.trim() || role,
      createdAt,
      revokedAt: null,
    };
    await this.repo.saveOrgKey(record);
    await this.repo.putMembership({
      orgId,
      uid: orgKeyUid(orgId, keyId),
      role,
      fleetScope: [...fleetScope],
      addedAt: createdAt,
    });
    return { accessKey, record };
  }

  /** AutoMind's own owner key: every company, admin rights. Shown ONCE. */
  async issuePlatformKey(
    label: string,
  ): Promise<{ accessKey: string; record: OrgAccessKeyRecord }> {
    const accessKey = KEY_PREFIX + randomBytes(32).toString('base64url');
    const record: OrgAccessKeyRecord = {
      keyHash: hashOrgKey(accessKey),
      keyId: randomBytes(6).toString('hex'),
      orgId: PLATFORM_ORG,
      role: PLATFORM_ROLE,
      label: label.trim() || 'AutoMind owner',
      createdAt: new Date(this.now()).toISOString(),
      revokedAt: null,
    };
    await this.repo.saveOrgKey(record);
    return { accessKey, record };
  }

  async listKeys(orgId: string): Promise<Omit<OrgAccessKeyRecord, 'keyHash'>[]> {
    const keys = await this.repo.listOrgKeys(orgId);
    return keys.map(({ keyHash: _h, ...rest }) => rest);
  }

  async revokeKey(orgId: string, keyId: string): Promise<void> {
    const rec = (await this.repo.listOrgKeys(orgId)).find((k) => k.keyId === keyId);
    if (!rec) throw new NotFoundError('Key not found.');
    await this.repo.saveOrgKey({ ...rec, revokedAt: new Date(this.now()).toISOString() });
    if (orgId !== PLATFORM_ORG) {
      await this.repo.removeMembership(orgId, orgKeyUid(orgId, keyId));
    }
    this.keyCache.delete(rec.keyHash);
  }

  /** Auth hook: the membership uid of a live key, or null. */
  async resolveKey(raw: string): Promise<string | null> {
    if (!raw.startsWith(KEY_PREFIX)) return null;
    const hash = hashOrgKey(raw);
    const hit = this.keyCache.get(hash);
    if (hit && this.now() - hit.at < CACHE_MS) return hit.uid;
    const rec = await this.repo.getOrgKey(hash);
    const uid =
      rec && rec.revokedAt === null
        ? rec.orgId === PLATFORM_ORG
          ? platformKeyUid(rec.keyId)
          : orgKeyUid(rec.orgId, rec.keyId)
        : null;
    this.keyCache.set(hash, { at: this.now(), uid });
    return uid;
  }

  // =================== session ===================

  private async member(uid: string, orgId: string): Promise<Membership> {
    if (isPlatformUid(uid)) {
      // AutoMind owner: admin of every company, without a membership doc.
      const org = await this.repo.getOrganization(orgId);
      if (!org) throw new NotFoundError('Organization not found.');
      return { orgId, uid, role: 'org_admin', fleetScope: [], addedAt: org.createdAt };
    }
    const m = await this.repo.getMembership(orgId, uid);
    if (!m) throw new ForbiddenError('You are not a member of this organization.');
    return m;
  }

  /** Which company a dashboard key belongs to, and what it may see. */
  async session(uid: string): Promise<{
    orgId: string; name: string; role: OrgRole | typeof PLATFORM_ROLE; fleets: Fleet[];
    platform: boolean;
    companies: { orgId: string; name: string }[];
  }> {
    if (isPlatformUid(uid)) {
      const companies = (await this.repo.listOrganizations())
        .map((o) => ({ orgId: o.orgId, name: o.name }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const first = companies[0];
      return {
        orgId: first?.orgId ?? '',
        name: 'AutoMind',
        role: PLATFORM_ROLE,
        fleets: first ? await this.repo.listFleets(first.orgId) : [],
        platform: true,
        companies,
      };
    }
    const orgId = orgIdOfKeyUid(uid);
    if (!orgId) throw new ForbiddenError('Sign in with a company dashboard key.');
    const m = await this.member(uid, orgId);
    const org = await this.repo.getOrganization(orgId);
    if (!org) throw new NotFoundError('Organization not found.');
    return {
      orgId,
      name: org.name,
      role: m.role,
      fleets: await this.orgs.listFleets(uid, orgId),
      platform: false,
      companies: [{ orgId, name: org.name }],
    };
  }

  /** Owner overview: every company with its headline numbers. */
  async companies(uid: string) {
    if (!isPlatformUid(uid)) throw new ForbiddenError('AutoMind owner key required.');
    const out = [];
    for (const o of await this.repo.listOrganizations()) {
      const d = await this.dashboard(uid, o.orgId);
      out.push({
        orgId: o.orgId,
        name: o.name,
        createdAt: o.createdAt,
        fleets: d.fleets.length,
        ...d.totals,
      });
    }
    return out.sort((a, b) => b.needsRepair - a.needsRepair || b.vehicles - a.vehicles);
  }

  // =================== dashboard ===================

  private async orgSnapshots(orgId: string): Promise<VehicleSnapshot[]> {
    const hit = this.snapCache.get(orgId);
    if (hit && this.now() - hit.at < CACHE_MS) return hit.rows;
    const rows = await this.repo.listOrgSnapshots(orgId);
    this.snapCache.set(orgId, { at: this.now(), rows });
    return rows;
  }

  /** Pure: one summary → one dashboard row. */
  static row(
    s: VehicleSnapshot,
    fleetName: string | null,
    nowMs: number,
  ): DashboardRow {
    const seen = s.lastSeenAt ? Date.parse(s.lastSeenAt) : NaN;
    const stale = Number.isNaN(seen) || nowMs - seen > STALE_AFTER_DAYS * DAY_MS;
    const top = s.faults[0] ?? null;
    let priority: Priority;
    let reasonAr: string;
    if (s.lastDiagnosticAt === null || s.score === null) {
      priority = 'nodata';
      reasonAr = 'لم يُرسل أي فحص بعد.';
    } else if (s.criticalFaults > 0 || s.band === 'CRITICAL') {
      priority = 'repair';
      const crit = s.faults.find((f) => f.severity === 'CRITICAL' && f.severityKnown);
      reasonAr = crit
        ? `عطل حرج ${crit.code}: ${crit.titleAr}`
        : `صحة متدنية ${s.score}/100`;
    } else if (s.band === 'NEEDS_ATTENTION' || s.warningFaults > 0) {
      priority = 'attention';
      reasonAr = top
        ? `${top.code}: ${top.titleAr}`
        : `الصحة ${s.score}/100`;
    } else {
      priority = 'ok';
      reasonAr = s.faultCount === 0 ? 'لا توجد أعطال.' : `${s.faultCount} عطل غير مؤثر.`;
    }
    return {
      vehicleId: s.vehicleId,
      label: [s.make, s.model, s.year || ''].filter(Boolean).join(' '),
      make: s.make,
      model: s.model,
      year: s.year,
      vin: s.vin,
      fuelType: s.fuelType,
      fleetId: s.fleetId,
      fleetName,
      score: s.score,
      band: s.band,
      status: s.status,
      faultCount: s.faultCount,
      criticalFaults: s.criticalFaults,
      warningFaults: s.warningFaults,
      topFault: top ? { code: top.code, titleAr: top.titleAr, severity: top.severity } : null,
      codes: s.faults.map((f) => f.code),
      lastSeenAt: s.lastSeenAt,
      lastDiagnosticAt: s.lastDiagnosticAt,
      tripKm: round1(s.tripKm),
      avgLPer100: s.fuelKm >= 20 ? round1((s.fuelLitres / s.fuelKm) * 100) : null,
      priority,
      stale,
      reasonAr,
      driverName: s.driverName ?? null,
      driverPhone: s.driverPhone ?? null,
    };
  }

  /** Most urgent first; inside a priority, worst score first. */
  static compareRows(a: DashboardRow, b: DashboardRow): number {
    return (
      PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] ||
      b.criticalFaults - a.criticalFaults ||
      (a.score ?? 101) - (b.score ?? 101) ||
      a.label.localeCompare(b.label)
    );
  }

  async dashboard(uid: string, orgId: string): Promise<DashboardView> {
    const m = await this.member(uid, orgId);
    const org = await this.repo.getOrganization(orgId);
    if (!org) throw new NotFoundError('Organization not found.');
    const allFleets = await this.repo.listFleets(orgId);
    const fleetName = new Map(allFleets.map((f) => [f.fleetId, f.name]));
    const inScope = (fleetId: string | null) =>
      m.fleetScope.length === 0 || (fleetId !== null && m.fleetScope.includes(fleetId));

    const nowMs = this.now();
    const rows = (await this.orgSnapshots(orgId))
      .filter((s) => inScope(s.fleetId))
      .map((s) => OrgDashboardService.row(s, s.fleetId ? fleetName.get(s.fleetId) ?? null : null, nowMs))
      .sort(OrgDashboardService.compareRows);

    const scored = rows.filter((r) => r.score !== null);
    const count = (p: Priority) => rows.filter((r) => r.priority === p).length;

    const bands: Record<string, number> = {
      EXCELLENT: 0, GOOD: 0, NEEDS_ATTENTION: 0, CRITICAL: 0, NO_DATA: 0,
    };
    const statuses: Record<string, number> = { OK: 0, WARNING: 0, CRITICAL: 0 };
    for (const r of rows) {
      bands[r.band ?? 'NO_DATA'] = (bands[r.band ?? 'NO_DATA'] ?? 0) + 1;
      if (r.status) statuses[r.status] = (statuses[r.status] ?? 0) + 1;
    }

    // Faults across the fleet: how many CARS have each code now.
    const faultAgg = new Map<string, { titleAr: string; vehicles: number; critical: boolean }>();
    for (const s of await this.orgSnapshots(orgId)) {
      if (!inScope(s.fleetId)) continue;
      for (const f of s.faults) {
        const cur = faultAgg.get(f.code) ?? { titleAr: f.titleAr, vehicles: 0, critical: false };
        cur.vehicles++;
        cur.critical = cur.critical || (f.severity === 'CRITICAL' && f.severityKnown);
        faultAgg.set(f.code, cur);
      }
    }
    const topFaults = [...faultAgg.entries()]
      .map(([code, v]) => ({ code, ...v }))
      .sort((a, b) => b.vehicles - a.vehicles || Number(b.critical) - Number(a.critical))
      .slice(0, 10);

    const fleets = allFleets
      .filter((f) => inScope(f.fleetId))
      .map((f) => {
        const mine = rows.filter((r) => r.fleetId === f.fleetId);
        return {
          fleetId: f.fleetId,
          name: f.name,
          vehicles: mine.length,
          avgScore: avg(mine.filter((r) => r.score !== null).map((r) => r.score!)),
          needsRepair: mine.filter((r) => r.priority === 'repair').length,
          stale: mine.filter((r) => r.stale).length,
        };
      });

    const byModel = new Map<string, DashboardRow[]>();
    for (const r of rows) {
      const k = r.label || '—';
      byModel.set(k, [...(byModel.get(k) ?? []), r]);
    }
    const models = [...byModel.entries()]
      .map(([label, rs]) => ({
        label,
        vehicles: rs.length,
        avgScore: avg(rs.filter((r) => r.score !== null).map((r) => r.score!)),
        needsRepair: rs.filter((r) => r.priority === 'repair').length,
      }))
      .sort((a, b) => b.vehicles - a.vehicles)
      .slice(0, 12);

    const snaps = (await this.orgSnapshots(orgId)).filter((s) => inScope(s.fleetId));
    const fuelKm = snaps.reduce((a, s) => a + s.fuelKm, 0);
    const fuelL = snaps.reduce((a, s) => a + s.fuelLitres, 0);
    const pending =
      m.fleetScope.length === 0
        ? (await this.repo.listPendingEnrollments(orgId)).length
        : 0;

    return {
      org: { orgId, name: org.name },
      role: m.role,
      platform: isPlatformUid(uid),
      generatedAt: new Date(nowMs).toISOString(),
      staleAfterDays: STALE_AFTER_DAYS,
      totals: {
        vehicles: rows.length,
        withData: scored.length,
        needsRepair: count('repair'),
        attention: count('attention'),
        healthy: count('ok'),
        noData: count('nodata'),
        stale: rows.filter((r) => r.stale).length,
        avgScore: avg(scored.map((r) => r.score!)),
        totalKm: round1(snaps.reduce((a, s) => a + s.tripKm, 0)),
        avgLPer100: fuelKm >= 20 ? round1((fuelL / fuelKm) * 100) : null,
        pendingVins: pending,
      },
      bands,
      statuses,
      topFaults,
      fleets,
      models,
      vehicles: rows,
    };
  }

  // =================== vehicle detail ===================

  async vehicleDetail(uid: string, orgId: string, vehicleId: string) {
    const access = isPlatformUid(uid)
      ? await this.repo.getVehicleFleet(vehicleId)
      : await this.orgs.assertFleetVehicleAccess(uid, vehicleId, 'read');
    if (!access) throw new ForbiddenError('This vehicle is not in any fleet.');
    if (access.orgId !== orgId) throw new ForbiddenError('This vehicle is not in this organization.');
    const vehicle = await this.repo.getVehicle(vehicleId);
    if (!vehicle) throw new NotFoundError('Vehicle not found.');
    const snapshot = await this.repo.getVehicleSnapshot(vehicleId);
    const fleet = await this.repo.getFleet(access.fleetId);

    const tokens = (await this.repo.listVehicleTokens(vehicleId))
      .filter((t) => t.revokedAt === null);
    const history: { recordedAt: string; codes: string[]; reports: DiagnosisReport[] }[] = [];
    const trips: Awaited<ReturnType<PlatformRepository['listTrips']>> = [];
    for (const t of tokens) {
      history.push(...(await this.diagnostics.listDiagnostics(t.token, 20)));
      trips.push(...(await this.repo.listTrips(t.token, 20)));
    }
    history.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
    trips.sort((a, b) => b.endedAt.localeCompare(a.endedAt));
    const recentScans = history.slice(0, 20);
    const latest = recentScans[0] ?? null;

    // Faults that keep coming back: in at least 3 of the recent scans.
    const seen = new Map<string, number>();
    for (const h of recentScans) {
      for (const c of new Set(h.codes)) seen.set(c, (seen.get(c) ?? 0) + 1);
    }
    const recurring = [...seen.entries()]
      .filter(([, n]) => n >= 3)
      .sort((a, b) => b[1] - a[1])
      .map(([code, scans]) => ({ code, scans }));

    return {
      vehicle: {
        vehicleId,
        make: vehicle.make,
        model: vehicle.model,
        year: vehicle.year,
        vin: vehicle.vin,
        fuelType: vehicle.fuelType ?? null,
        fleetId: access.fleetId,
        fleetName: fleet?.name ?? null,
        registeredAt: vehicle.createdAt,
      },
      summary: snapshot ? OrgDashboardService.row(snapshot, fleet?.name ?? null, this.now()) : null,
      totals: snapshot
        ? {
            scans: snapshot.scanCount,
            trips: snapshot.tripCount,
            km: round1(snapshot.tripKm),
            avgLPer100:
              snapshot.fuelKm >= 20 ? round1((snapshot.fuelLitres / snapshot.fuelKm) * 100) : null,
            lastOdometerKm: snapshot.lastOdometerKm,
          }
        : null,
      currentFaults: (latest?.reports ?? []).map((r) => ({
        code: r.code,
        titleAr: r.title_ar,
        descriptionAr: r.description_ar,
        actionAr: r.recommendedAction_ar,
        severity: r.severity,
        severityKnown: r.severityKnown !== false,
        system: r.system ?? null,
      })),
      recurring,
      scans: recentScans.map((h) => {
        const s = this.scorer.compute(h.reports, [], null);
        return {
          recordedAt: h.recordedAt,
          codes: h.codes,
          score: s.score,
          band: s.band,
        };
      }),
      trips: trips.slice(0, 20).map((t) => ({
        endedAt: t.endedAt,
        distanceKm: t.distanceKm,
        avgSpeedKph: t.avgSpeedKph,
        maxSpeedKph: t.maxSpeedKph,
        lPer100:
          t.fuelUsedL !== null && t.distanceKm !== null && t.distanceKm >= 2
            ? round1((t.fuelUsedL / t.distanceKm) * 100)
            : null,
      })),
    };
  }

  // =================== enrollment ===================

  async enroll(
    uid: string,
    orgId: string,
    rawVins: readonly string[],
    fleetId?: string,
  ): Promise<EnrollResult> {
    const m = await this.member(uid, orgId);
    if (!canWriteVehicles(m.role)) {
      throw new ForbiddenError(`Your role (${m.role}) cannot add vehicles.`);
    }
    if (rawVins.length > MAX_ENROLL) {
      throw new BadRequestError(`At most ${MAX_ENROLL} VINs per request.`);
    }
    const fleets = await this.repo.listFleets(orgId);
    const target = fleetId
      ? fleets.find((f) => f.fleetId === fleetId)
      : fleets.find((f) => m.fleetScope.length === 0 || m.fleetScope.includes(f.fleetId));
    if (!target) throw new BadRequestError('No fleet to add the vehicles to.');
    if (m.fleetScope.length > 0 && !m.fleetScope.includes(target.fleetId)) {
      throw new ForbiddenError('That fleet is outside your scope.');
    }

    const result: EnrollResult = { enrolled: [], pending: [], invalid: [], otherOrg: [] };
    const vins = [...new Set(rawVins.map((v) => v.trim().toUpperCase()).filter(Boolean))];
    for (const vin of vins) {
      if (!VIN_PATTERN.test(vin)) {
        result.invalid.push(vin);
        continue;
      }
      const cars = await this.repo.findVehiclesByVin(vin);
      if (cars.length === 0) {
        await this.repo.putPendingEnrollment({
          vin, orgId, fleetId: target.fleetId, createdAt: new Date(this.now()).toISOString(),
        });
        result.pending.push(vin);
        continue;
      }
      let joined = false;
      let blocked = false;
      for (const car of cars) {
        if ((await this.attachVehicle(orgId, target.fleetId, car)) === 'joined') joined = true;
        else blocked = true; // another company's car: never moved
      }
      if (joined) {
        // A waiting entry from an earlier enrollment is now fulfilled.
        await this.repo.deletePendingEnrollment(vin);
        result.enrolled.push(vin);
      } else if (blocked) result.otherOrg.push(vin);
    }
    this.snapCache.delete(orgId);
    return result;
  }

  /**
   * Puts a car in one of the company's fleets (moving it between that
   * company's fleets if needed). A car in ANOTHER company is never moved.
   * Callers have already authorised the action.
   */
  async attachVehicle(
    orgId: string,
    fleetId: string,
    car: VehicleRecord,
  ): Promise<'joined' | 'otherOrg'> {
    const current = await this.repo.getVehicleFleet(car.vehicleId);
    if (current && current.orgId !== orgId) return 'otherOrg';
    if (current && current.fleetId !== fleetId) {
      await this.repo.removeFleetVehicle(current.fleetId, car.vehicleId);
    }
    if (!current || current.fleetId !== fleetId) {
      await this.repo.addFleetVehicle({
        orgId, fleetId, vehicleId: car.vehicleId,
        addedAt: new Date(this.now()).toISOString(),
      });
    }
    await this.snapshots.onEnrolled(car, orgId, fleetId);
    this.snapCache.delete(orgId);
    return 'joined';
  }

  /** Forget the cached summaries of a company (after an outside change). */
  invalidate(orgId: string): void {
    this.snapCache.delete(orgId);
  }

  /**
   * VehicleService listener: a car the company enrolled by VIN before it
   * ever connected joins the fleet the moment it registers. System action
   * on behalf of the enrollment the company already made.
   */
  async onVehicleRegistered(v: VehicleRecord, created: boolean): Promise<void> {
    await this.snapshots.onRegistered(v);
    if (!created || !v.vin) return;
    const p = await this.repo.getPendingEnrollment(v.vin);
    if (!p) return;
    const fleet = await this.repo.getFleet(p.fleetId);
    if (!fleet || fleet.orgId !== p.orgId) return;
    await this.repo.addFleetVehicle({
      orgId: p.orgId, fleetId: p.fleetId, vehicleId: v.vehicleId,
      addedAt: new Date(this.now()).toISOString(),
    });
    await this.snapshots.onEnrolled(v, p.orgId, p.fleetId);
    await this.repo.deletePendingEnrollment(v.vin);
    this.snapCache.delete(p.orgId);
  }
}
