/**
 * src/services/organizationService.ts
 * REQ-ORG-003: Org lifecycle + THE fleet authorization gate.
 *
 * Security design (the part that must not be gotten wrong):
 * an org member can touch a vehicle ONLY IF the vehicle is in a fleet
 * within that member's scope. This is a SECOND, independent gate that
 * sits beside the existing owner gate — it never widens owner access,
 * it adds a parallel path for fleet staff. A member of Uber Cairo cannot
 * see a car that isn't in an Uber Cairo fleet, and a fleet_viewer cannot
 * see a fleet outside their scope even within their own org.
 */

import { randomUUID } from 'node:crypto';

import {
  canManageOrg, canWriteMaintenance, canWriteVehicles, scopeIncludes,
  type Fleet, type FleetVehicle, type Membership, type OrgRole,
  type Organization, ORG_ROLES,
} from '../domain/organization';
import type { OrganizationRepository, VehicleRepository } from '../repositories/platform';
import { BadRequestError, ForbiddenError, NotFoundError } from '../domain/errors';

export type FleetAccessLevel = 'read' | 'writeVehicles' | 'writeMaintenance' | 'manageOrg';

export class OrganizationService {
  constructor(
    private readonly repo: OrganizationRepository,
    private readonly vehicles: VehicleRepository,
  ) {}

  // ---- lifecycle ----

  /** Creator becomes org_admin with org-wide scope automatically. */
  async createOrg(creatorUid: string, name: string): Promise<Organization> {
    if (!name || name.trim().length < 2) {
      throw new BadRequestError('Organization name is required (min 2 chars).');
    }
    const org: Organization = {
      orgId: randomUUID(), name: name.trim(),
      createdAt: new Date().toISOString(), createdByUid: creatorUid,
    };
    await this.repo.createOrganization(org);
    await this.repo.putMembership({
      orgId: org.orgId, uid: creatorUid, role: 'org_admin',
      fleetScope: [], addedAt: new Date().toISOString(),
    });
    return org;
  }

  async createFleet(actorUid: string, orgId: string, name: string): Promise<Fleet> {
    await this.requireRole(actorUid, orgId, canManageOrg);
    if (!name || name.trim().length < 2) {
      throw new BadRequestError('Fleet name is required (min 2 chars).');
    }
    const fleet: Fleet = {
      fleetId: randomUUID(), orgId, name: name.trim(),
      createdAt: new Date().toISOString(),
    };
    await this.repo.createFleet(fleet);
    return fleet;
  }

  async listFleets(actorUid: string, orgId: string): Promise<Fleet[]> {
    const m = await this.requireMember(actorUid, orgId);
    const all = await this.repo.listFleets(orgId);
    // Scoped members see only their fleets.
    return m.fleetScope.length === 0
      ? all
      : all.filter((f) => m.fleetScope.includes(f.fleetId));
  }

  async addMember(
    actorUid: string, orgId: string, uid: string,
    role: OrgRole, fleetScope: string[],
  ): Promise<Membership> {
    await this.requireRole(actorUid, orgId, canManageOrg);
    if (!ORG_ROLES.includes(role)) {
      throw new BadRequestError(`role must be one of ${ORG_ROLES.join(' | ')}`);
    }
    // Validate scope fleets belong to this org.
    for (const fid of fleetScope) {
      const f = await this.repo.getFleet(fid);
      if (!f || f.orgId !== orgId) {
        throw new BadRequestError(`Fleet ${fid} is not in this organization.`);
      }
    }
    const m: Membership = {
      orgId, uid, role, fleetScope, addedAt: new Date().toISOString(),
    };
    await this.repo.putMembership(m);
    return m;
  }

  async assignVehicle(
    actorUid: string, orgId: string, fleetId: string, vehicleId: string,
  ): Promise<FleetVehicle> {
    await this.requireRole(actorUid, orgId, canWriteVehicles);
    const fleet = await this.repo.getFleet(fleetId);
    if (!fleet || fleet.orgId !== orgId) throw new NotFoundError('Fleet not found in org.');
    const vehicle = await this.vehicles.getVehicle(vehicleId);
    if (!vehicle) throw new NotFoundError('Vehicle not found.');

    // A vehicle can only belong to one fleet at a time.
    const existing = await this.repo.getVehicleFleet(vehicleId);
    if (existing && existing.fleetId !== fleetId) {
      await this.repo.removeFleetVehicle(existing.fleetId, vehicleId);
    }
    const fv: FleetVehicle = {
      orgId, fleetId, vehicleId, addedAt: new Date().toISOString(),
    };
    await this.repo.addFleetVehicle(fv);
    return fv;
  }

  // ---- authorization ----

  private async requireMember(uid: string, orgId: string): Promise<Membership> {
    const m = await this.repo.getMembership(orgId, uid);
    if (!m) throw new ForbiddenError('You are not a member of this organization.');
    return m;
  }

  private async requireRole(
    uid: string, orgId: string, predicate: (r: OrgRole) => boolean,
  ): Promise<Membership> {
    const m = await this.requireMember(uid, orgId);
    if (!predicate(m.role)) {
      throw new ForbiddenError(`Your role (${m.role}) is not permitted to do this.`);
    }
    return m;
  }

  /**
   * REQ-ORG-004: the fleet-side vehicle access gate. Returns the org role
   * the actor holds over this vehicle, or throws. Used by fleet read/write
   * paths. Independent of, and never a substitute for, owner access.
   */
  async assertFleetVehicleAccess(
    uid: string, vehicleId: string, level: FleetAccessLevel,
  ): Promise<{ orgId: string; fleetId: string; role: OrgRole }> {
    const fv = await this.repo.getVehicleFleet(vehicleId);
    if (!fv) throw new ForbiddenError('This vehicle is not in any fleet.');

    const m = await this.repo.getMembership(fv.orgId, uid);
    if (!m) throw new ForbiddenError('You are not a member of this vehicle\'s organization.');
    if (!scopeIncludes(m, fv.fleetId)) {
      throw new ForbiddenError('This vehicle\'s fleet is outside your scope.');
    }

    const ok =
      level === 'read' ? true
      : level === 'writeVehicles' ? canWriteVehicles(m.role)
      : level === 'writeMaintenance' ? canWriteMaintenance(m.role)
      : canManageOrg(m.role);
    if (!ok) throw new ForbiddenError(`Your role (${m.role}) cannot perform: ${level}.`);

    return { orgId: fv.orgId, fleetId: fv.fleetId, role: m.role };
  }

  /**
   * REQ-ORG-006: the fleet-READ gate, keyed by fleet rather than vehicle.
   * Resolves the fleet's org, confirms the caller is a member, and confirms
   * the fleet is within their scope. This is what /v1/fleets/:id/health
   * calls BEFORE returning any rollup. Throws 403/404 otherwise.
   */
  async assertFleetReadAccess(
    uid: string, fleetId: string,
  ): Promise<{ orgId: string; role: OrgRole }> {
    const fleet = await this.repo.getFleet(fleetId);
    if (!fleet) throw new NotFoundError('Fleet not found.');

    const m = await this.repo.getMembership(fleet.orgId, uid);
    if (!m) throw new ForbiddenError('You are not a member of this fleet\'s organization.');
    if (!scopeIncludes(m, fleetId)) {
      throw new ForbiddenError('This fleet is outside your scope.');
    }
    return { orgId: fleet.orgId, role: m.role };
  }

  async myOrganizations(uid: string): Promise<Membership[]> {
    return this.repo.listMembershipsForUser(uid);
  }
}
