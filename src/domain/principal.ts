/**
 * src/domain/principal.ts
 *
 * REQ-AUTH-001: The authenticated caller. Every request that passes the
 * auth middleware carries exactly one Principal.
 *
 * Role meanings:
 *   user    - an end user acting on their own resources
 *   service - a trusted backend or the mobile app holding AUTOMIND_API_KEY.
 *             Bypasses per-vehicle ownership (it is the platform itself).
 *             Explicitly NOT admin: the phone must never reach admin APIs.
 *   admin   - operator. Requires a Firebase admin claim or ADMIN_API_KEY.
 */

export type Role = 'admin' | 'service' | 'user';

/** orgkey = a company dashboard key (REQ-FLEETDASH-005). */
export type AuthMethod = 'firebase' | 'apikey' | 'adminkey' | 'orgkey' | 'dev';

export interface Principal {
  readonly uid: string;
  readonly roles: readonly Role[];
  readonly method: AuthMethod;
}

export function hasRole(p: Principal, role: Role): boolean {
  return p.roles.includes(role);
}

/** Service and admin callers skip per-owner checks. */
export function isPrivileged(p: Principal): boolean {
  return hasRole(p, 'admin') || hasRole(p, 'service');
}
