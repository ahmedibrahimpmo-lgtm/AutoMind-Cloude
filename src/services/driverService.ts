/**
 * src/services/driverService.ts
 * REQ-DRIVER-003: the company's driver list meets the drivers' phones.
 *
 *   uploadRoster  company uploads numbers. A number already signed in to
 *                 the app brings its car into the company at once; the
 *                 rest wait and join the moment that driver signs in.
 *   linkDriver    the app sends a verified phone sign-in plus the car's
 *                 vehicle token. One active phone per car (a new phone
 *                 replaces the old one). If the number is on a company's
 *                 list, the car joins that company with the number.
 *   removeDriver  the company drops a number: the number disappears from
 *                 its dashboard; the car stays in the fleet.
 *
 * A number on another company's list, or a car already in another
 * company, is never moved silently: it is reported back.
 */

import type { DriverAccount, OrgDriver } from '../domain/driver';
import { normalizePhone } from '../domain/driver';
import { canWriteVehicles } from '../domain/organization';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
} from '../domain/errors';
import type { VehicleRecord } from '../domain/vehicle';
import type { PlatformRepository } from '../repositories/platform';
import type { OrgDashboardService } from './orgDashboardService';
import { isPlatformUid } from './orgDashboardService';
import type { PhoneVerifier } from './phoneVerifier';

const MAX_ROSTER = 5000;

export interface RosterRow {
  readonly phone: string;
  readonly name?: string | null;
}

export interface RosterResult {
  /** Numbers whose car is now in the company. */
  readonly joined: string[];
  /** Numbers saved, waiting for the driver to sign in. */
  readonly waiting: string[];
  /** Entries that are not phone numbers. */
  readonly invalid: string[];
  /** Numbers already on another company's list (not moved). */
  readonly otherOrg: string[];
}

export class DriverService {
  constructor(
    private readonly repo: PlatformRepository,
    private readonly dashboards: OrgDashboardService,
    private readonly verifier: PhoneVerifier | null,
    private readonly now: () => number = Date.now,
  ) {}

  private iso(): string {
    return new Date(this.now()).toISOString();
  }

  private async writer(uid: string, orgId: string): Promise<void> {
    if (isPlatformUid(uid)) {
      if (!(await this.repo.getOrganization(orgId))) throw new NotFoundError('Organization not found.');
      return;
    }
    const m = await this.repo.getMembership(orgId, uid);
    if (!m) throw new ForbiddenError('You are not a member of this organization.');
    if (!canWriteVehicles(m.role)) throw new ForbiddenError(`Your role (${m.role}) cannot manage drivers.`);
  }

  private async reader(uid: string, orgId: string): Promise<void> {
    if (isPlatformUid(uid)) return;
    if (!(await this.repo.getMembership(orgId, uid))) {
      throw new ForbiddenError('You are not a member of this organization.');
    }
  }

  /** Puts the car in the company and shows the driver on it. */
  private async attach(d: OrgDriver, car: VehicleRecord): Promise<boolean> {
    const r = await this.dashboards.attachVehicle(d.orgId, d.fleetId, car);
    if (r !== 'joined') return false;
    await this.repo.mergeVehicleSnapshot(car.vehicleId, {
      driverPhone: d.phone,
      driverName: d.name,
      updatedAt: this.iso(),
    });
    this.dashboards.invalidate(d.orgId);
    return true;
  }

  // ------------------------------------------------------------ roster

  async uploadRoster(
    uid: string,
    orgId: string,
    rows: readonly RosterRow[],
    fleetId?: string,
  ): Promise<RosterResult> {
    await this.writer(uid, orgId);
    if (rows.length > MAX_ROSTER) throw new BadRequestError(`At most ${MAX_ROSTER} numbers per upload.`);
    const fleets = await this.repo.listFleets(orgId);
    const fleet = fleetId ? fleets.find((f) => f.fleetId === fleetId) : fleets[0];
    if (!fleet) throw new BadRequestError('No fleet to add the drivers to.');

    const out: RosterResult = { joined: [], waiting: [], invalid: [], otherOrg: [] };
    const seen = new Set<string>();
    for (const row of rows) {
      const phone = normalizePhone(row.phone);
      if (!phone) {
        if (row.phone.trim()) out.invalid.push(row.phone.trim());
        continue;
      }
      if (seen.has(phone)) continue;
      seen.add(phone);

      const existing = await this.repo.getOrgDriver(phone);
      if (existing && existing.orgId !== orgId) {
        out.otherOrg.push(phone);
        continue;
      }
      const d: OrgDriver = {
        phone,
        orgId,
        fleetId: fleet.fleetId,
        name: row.name?.trim() || existing?.name || null,
        addedAt: existing?.addedAt ?? this.iso(),
      };
      await this.repo.putOrgDriver(d);

      const account = await this.repo.getDriverAccount(phone);
      let joined = false;
      for (const vehicleId of account?.vehicleIds ?? []) {
        const car = await this.repo.getVehicle(vehicleId);
        if (car && (await this.attach(d, car))) joined = true;
      }
      (joined ? out.joined : out.waiting).push(phone);
    }
    this.dashboards.invalidate(orgId);
    return out;
  }

  async listRoster(uid: string, orgId: string) {
    await this.reader(uid, orgId);
    const rows = await this.repo.listOrgDrivers(orgId);
    const out = [];
    for (const d of rows) {
      const account = await this.repo.getDriverAccount(d.phone);
      const cars: { vehicleId: string; label: string }[] = [];
      for (const vehicleId of account?.vehicleIds ?? []) {
        const fv = await this.repo.getVehicleFleet(vehicleId);
        if (fv?.orgId !== orgId) continue;
        const v = await this.repo.getVehicle(vehicleId);
        if (v) cars.push({ vehicleId, label: `${v.make} ${v.model} ${v.year}` });
      }
      out.push({
        phone: d.phone,
        name: d.name,
        fleetId: d.fleetId,
        addedAt: d.addedAt,
        status: cars.length ? 'joined' : 'waiting',
        signedInAt: account?.linkedAt ?? null,
        cars,
      });
    }
    return out.sort((a, b) => a.status.localeCompare(b.status) || (a.name ?? '').localeCompare(b.name ?? ''));
  }

  async removeDriver(uid: string, orgId: string, rawPhone: string): Promise<void> {
    await this.writer(uid, orgId);
    const phone = normalizePhone(rawPhone);
    const d = phone ? await this.repo.getOrgDriver(phone) : null;
    if (!d || d.orgId !== orgId) throw new NotFoundError('Driver not found.');
    await this.repo.deleteOrgDriver(d.phone);
    const account = await this.repo.getDriverAccount(d.phone);
    for (const vehicleId of account?.vehicleIds ?? []) {
      const snap = await this.repo.getVehicleSnapshot(vehicleId);
      if (snap?.driverPhone === d.phone) {
        await this.repo.mergeVehicleSnapshot(vehicleId, {
          driverPhone: null, driverName: null, updatedAt: this.iso(),
        });
      }
    }
    this.dashboards.invalidate(orgId);
  }

  // ------------------------------------------------------------ app side

  async linkDriver(idToken: string, vehicleToken: string): Promise<{
    phone: string;
    company: string | null;
    joined: boolean;
    reasonAr: string;
  }> {
    if (!this.verifier) throw new ServiceUnavailableError('Phone sign-in is not configured on this server.');
    if (typeof idToken !== 'string' || idToken.length < 20) throw new BadRequestError('"idToken" is required.');
    const { uid, phone } = await this.verifier.verify(idToken);

    const t = await this.repo.resolveVehicleToken(vehicleToken);
    if (!t || t.revokedAt !== null) throw new NotFoundError('Unknown vehicle token.');
    const car = await this.repo.getVehicle(t.vehicleId);
    if (!car) throw new NotFoundError('Vehicle not found.');

    // One active phone per car: a new phone replaces the old one.
    const previous = await this.repo.findDriverAccountByVehicle(car.vehicleId);
    if (previous && previous.phone !== phone) {
      await this.repo.putDriverAccount({
        ...previous,
        vehicleIds: previous.vehicleIds.filter((id) => id !== car.vehicleId),
        updatedAt: this.iso(),
      });
    }
    const mine = await this.repo.getDriverAccount(phone);
    const account: DriverAccount = {
      phone,
      uid,
      vehicleIds: [...new Set([...(mine?.vehicleIds ?? []), car.vehicleId])],
      linkedAt: mine?.linkedAt ?? this.iso(),
      updatedAt: this.iso(),
    };
    await this.repo.putDriverAccount(account);

    const d = await this.repo.getOrgDriver(phone);
    if (!d) {
      // Not on any company's list (a private driver). A car that was
      // shown with someone else's number no longer shows it.
      const snap = await this.repo.getVehicleSnapshot(car.vehicleId);
      if (snap?.driverPhone && snap.driverPhone !== phone) {
        await this.repo.mergeVehicleSnapshot(car.vehicleId, { driverPhone: null, driverName: null });
      }
      return { phone, company: null, joined: false, reasonAr: 'تم ربط رقمك بسيارتك.' };
    }
    const org = await this.repo.getOrganization(d.orgId);
    const joined = await this.attach(d, car);
    return {
      phone,
      company: org?.name ?? null,
      joined,
      reasonAr: joined
        ? `تم ربط سيارتك بأسطول ${org?.name ?? 'شركتك'}.`
        : 'سيارتك مسجّلة في أسطول شركة أخرى. تواصل مع شركتك.',
    };
  }
}
