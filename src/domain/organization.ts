/**
 * src/domain/organization.ts
 * REQ-ORG-001: Fleet operator tenancy — the Uber case.
 *
 * The categorization, top down:
 *   Organization  — the operator (Uber Cairo). Owns fleets + members.
 *   Fleet         — a named group of vehicles (a depot, a city, a shift).
 *   Membership    — a staff user's SCOPED role inside the org.
 *   FleetVehicle  — a vehicle's membership in a fleet (many-to-one).
 *
 * This sits ABOVE the existing owner model, which is untouched. A car
 * still has one owner and one token; being in a fleet is an ADDITIONAL
 * access grant, not a replacement. That is the whole design: fleet access
 * is layered, never a rewrite of ownership.
 */

export type OrgRole =
  /** Full control of the org: members, fleets, settings. */
  | 'org_admin'
  /** Manage vehicles + maintenance within assigned fleets. */
  | 'fleet_manager'
  /** Read-only health/status within assigned fleets. */
  | 'fleet_viewer'
  /** Record/close maintenance only; no membership control. */
  | 'maintenance_manager';

export const ORG_ROLES: readonly OrgRole[] = [
  'org_admin', 'fleet_manager', 'fleet_viewer', 'maintenance_manager',
];

export interface Organization {
  readonly orgId: string;
  readonly name: string;
  readonly createdAt: string;
  readonly createdByUid: string;
}

export interface Fleet {
  readonly fleetId: string;
  readonly orgId: string;
  readonly name: string;
  readonly createdAt: string;
}

export interface Membership {
  readonly orgId: string;
  readonly uid: string;
  readonly role: OrgRole;
  /**
   * Fleets this member may see. Empty = ALL fleets in the org (used for
   * org_admin). Non-empty = scoped to exactly those fleet ids.
   */
  readonly fleetScope: readonly string[];
  readonly addedAt: string;
}

/** A vehicle's membership in a fleet. A vehicle is in at most one fleet. */
export interface FleetVehicle {
  readonly orgId: string;
  readonly fleetId: string;
  readonly vehicleId: string;
  readonly addedAt: string;
}

export function canManageOrg(role: OrgRole): boolean {
  return role === 'org_admin';
}
export function canWriteVehicles(role: OrgRole): boolean {
  return role === 'org_admin' || role === 'fleet_manager';
}
export function canWriteMaintenance(role: OrgRole): boolean {
  return role === 'org_admin' || role === 'fleet_manager' || role === 'maintenance_manager';
}
/** Every org role can at least read health within its scope. */
export function canReadFleet(_role: OrgRole): boolean {
  return true;
}

/** Does this membership's scope include the given fleet? */
export function scopeIncludes(m: Membership, fleetId: string): boolean {
  return m.fleetScope.length === 0 || m.fleetScope.includes(fleetId);
}
