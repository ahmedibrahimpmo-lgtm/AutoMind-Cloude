/**
 * src/knowledge/packs/registry.ts
 * REQ-PACK-002..005: Pack registry, JSON loader, provenance enforcement.
 *
 * A licensed manufacturer DTC file is a JSON document. Dropping it in
 * requires ZERO code changes:
 *
 *   registry.register(loadPackFromJson(JSON.parse(fileContents)));
 *
 * The loader validates every field. In production it REFUSES packs whose
 * licence is `unverified`, because `severity` decides whether we tell a
 * human being it is safe to drive their car.
 */

import type {
  DtcDefinition,
  DtcPack,
  PackLicense,
  PackProvenance,
  PackScope,
} from '../../domain/dtcPack';
import type { ModuleId } from '../../domain/canTopology';
import type { Severity, VehicleSystem } from '../../domain/types';
import { moduleForCode } from '../causalGraph';

export class PackValidationError extends Error {
  public readonly statusCode = 400;
}

const DTC_PATTERN = /^[PCBU][0-3][0-9A-F]{3}$/;
const SEVERITIES: readonly string[] = ['CRITICAL', 'WARNING', 'INFO'];
const SYSTEMS: readonly string[] = ['powertrain', 'chassis', 'body', 'network'];
const SCOPES: readonly string[] = ['generic', 'manufacturer'];
const LICENSES: readonly string[] = [
  'public-standard', 'licensed', 'open-source', 'unverified',
];
const MODULES: readonly string[] = [
  'ECM', 'TCM', 'ABS', 'SRS', 'BCM', 'IPC', 'EPS', 'UNKNOWN',
];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v: unknown, field: string): string {
  if (typeof v !== 'string' || v.trim().length === 0) {
    throw new PackValidationError(`"${field}" must be a non-empty string.`);
  }
  return v.trim();
}

function strArray(v: unknown, field: string): string[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) {
    throw new PackValidationError(`"${field}" must be an array.`);
  }
  return v.map((x, i) => str(x, `${field}[${i}]`));
}

function parseProvenance(raw: unknown): PackProvenance {
  if (!isRecord(raw)) {
    throw new PackValidationError('"provenance" is required on every pack.');
  }
  const license = str(raw.license, 'provenance.license');
  if (!LICENSES.includes(license)) {
    throw new PackValidationError(
      `provenance.license must be one of ${LICENSES.join(' | ')}`,
    );
  }
  const verifiedAt =
    raw.verifiedAt === null || raw.verifiedAt === undefined
      ? null
      : str(raw.verifiedAt, 'provenance.verifiedAt');

  return {
    source: str(raw.source, 'provenance.source'),
    license: license as PackLicense,
    revision: str(raw.revision, 'provenance.revision'),
    verifiedAt,
  };
}

function parseDefinition(code: string, raw: unknown): DtcDefinition {
  if (!isRecord(raw)) {
    throw new PackValidationError(`entries.${code} must be an object.`);
  }

  // Severity may be null: an imported code whose severity no human has
  // assigned yet. It is never fabricated to satisfy the type.
  let severity: Severity | null = null;
  if (raw.severity !== null && raw.severity !== undefined) {
    const s = str(raw.severity, `entries.${code}.severity`);
    if (!SEVERITIES.includes(s)) {
      throw new PackValidationError(
        `entries.${code}.severity must be one of ${SEVERITIES.join(' | ')} or null`,
      );
    }
    severity = s as Severity;
  }

  const system = str(raw.system, `entries.${code}.system`);
  if (!SYSTEMS.includes(system)) {
    throw new PackValidationError(
      `entries.${code}.system must be one of ${SYSTEMS.join(' | ')}`,
    );
  }

  // `module` is optional in the file; derive it from the code when absent.
  let moduleId: ModuleId;
  if (raw.module === undefined) {
    moduleId = moduleForCode(code);
  } else {
    const m = str(raw.module, `entries.${code}.module`);
    if (!MODULES.includes(m)) {
      throw new PackValidationError(
        `entries.${code}.module must be one of ${MODULES.join(' | ')}`,
      );
    }
    moduleId = m as ModuleId;
  }

  const causes = strArray(raw.causes, `entries.${code}.causes`);
  for (const c of causes) {
    if (!DTC_PATTERN.test(c)) {
      throw new PackValidationError(
        `entries.${code}.causes contains a malformed DTC: "${c}"`,
      );
    }
  }

  const reviewStatus =
    raw.reviewStatus === 'reviewed' ? 'reviewed' : 'pending';

  return {
    titleAr:
      raw.titleAr === undefined || raw.titleAr === null
        ? null
        : str(raw.titleAr, `entries.${code}.titleAr`),
    descriptionAr:
      raw.descriptionAr === undefined || raw.descriptionAr === null
        ? null
        : str(raw.descriptionAr, `entries.${code}.descriptionAr`),
    descriptionEn:
      typeof raw.descriptionEn === 'string' ? raw.descriptionEn.trim() : null,
    severity,
    recommendedActionAr:
      raw.recommendedActionAr === undefined || raw.recommendedActionAr === null
        ? null
        : str(raw.recommendedActionAr, `entries.${code}.recommendedActionAr`),
    system: system as VehicleSystem,
    module: moduleId,
    causes,
    reviewStatus,
    brandVerified: raw.brandVerified === true,
  };
}

/** REQ-PACK-003: strict validation. A malformed pack never loads. */
export function loadPackFromJson(raw: unknown): DtcPack {
  if (!isRecord(raw)) {
    throw new PackValidationError('Pack must be a JSON object.');
  }

  const scope = str(raw.scope, 'scope');
  if (!SCOPES.includes(scope)) {
    throw new PackValidationError(`scope must be one of ${SCOPES.join(' | ')}`);
  }

  if (!isRecord(raw.entries)) {
    throw new PackValidationError('"entries" must be an object.');
  }

  const entries: Record<string, DtcDefinition> = {};
  for (const [rawCode, def] of Object.entries(raw.entries)) {
    const code = rawCode.toUpperCase();
    if (!DTC_PATTERN.test(code)) {
      throw new PackValidationError(`Malformed DTC key: "${rawCode}"`);
    }
    entries[code] = parseDefinition(code, def);
  }

  return {
    packId: str(raw.packId, 'packId'),
    scope: scope as PackScope,
    provenance: parseProvenance(raw.provenance),
    entries,
  };
}

export class PackRegistry {
  private readonly packs = new Map<string, DtcPack>();

  constructor(private readonly isProduction: boolean) {}

  /**
   * REQ-PACK-004: unverified data cannot reach a driver in production.
   * This is the code-level enforcement of the provenance argument.
   */
  register(pack: DtcPack): void {
    if (this.isProduction && pack.provenance.license === 'unverified') {
      throw new PackValidationError(
        `Pack "${pack.packId}" has license=unverified and cannot be ` +
          'served in production. Its severity ratings would be untrusted.',
      );
    }

    /**
     * REQ-PACK-009: a null verifiedAt means no qualified human has signed
     * off on this pack's severity column. `severity` is what tells a
     * driver whether it is safe to drive. Silence here would let an
     * unreviewed pack look identical to a reviewed one, so we say it
     * out loud on every boot rather than let it pass unnoticed.
     */
    if (pack.provenance.verifiedAt === null) {
      console.warn(
        `[packs] "${pack.packId}" is UNREVIEWED (verifiedAt=null). ` +
          'Its severity ratings are engineering judgment, not signed off ' +
          'by a qualified technician.',
      );
    }

    this.packs.set(pack.packId, pack);
  }

  /** Packs whose severity column no human has signed off on. */
  get unreviewedPackIds(): string[] {
    return Array.from(this.packs.values())
      .filter((p) => p.provenance.verifiedAt === null)
      .map((p) => p.packId)
      .sort();
  }

  get(packId: string): DtcPack | undefined {
    return this.packs.get(packId);
  }

  has(packId: string): boolean {
    return this.packs.has(packId);
  }

  get packIds(): string[] {
    return Array.from(this.packs.keys()).sort();
  }

  get size(): number {
    return this.packs.size;
  }
}

/**
 * REQ-PACK-014: total DISTINCT codes across all registered packs, and the
 * pack id list. Used by /healthz so operators see real coverage.
 */
export function summarizeRegistry(registry: PackRegistry): {
  totalCodes: number;
  packs: string[];
} {
  const codes = new Set<string>();
  for (const id of registry.packIds) {
    const pack = registry.get(id);
    if (!pack) continue;
    for (const code of Object.keys(pack.entries)) codes.add(code);
  }
  return { totalCodes: codes.size, packs: registry.packIds };
}
