/**
 * src/knowledge/packs/communityPackImporter.ts
 * REQ-PACK-011: Import the uploaded community DTC pack format.
 *
 * The uploaded file (dtc-core-pack-v1.json) has a different shape from a
 * brand pack: a top-level `codes[]` array, `description`/`category` field
 * names, per-code provenance, `severity: null`, `reviewStatus: pending`.
 *
 * We do NOT force that file to match the brand-pack format. This importer
 * translates it, and enforces the two-tier safety policy the data demands:
 *
 *   scope=generic       -> a real fallback pack. English descriptions,
 *                          NO severity, brandVerified=true (generic codes
 *                          are brand-universal), reviewStatus=pending.
 *
 *   scope=manufacturer  -> STRUCTURAL HINTS ONLY. These codes have no
 *                          brand attached, and P1101 differs across brands.
 *                          brandVerified=false, so the resolver will never
 *                          present them to a driver as authoritative.
 *
 * Splitting into two packs (not one) means each gets its own provenance
 * and the manufacturer tier can be enabled or disabled independently.
 */

import type {
  DtcDefinition,
  DtcPack,
  PackLicense,
  PackProvenance,
  ReviewStatus,
} from '../../domain/dtcPack';
import type { Severity, VehicleSystem } from '../../domain/types';
import { moduleForCode } from '../causalGraph';
import { PackValidationError } from './registry';

export const COMMUNITY_GENERIC_PACK_ID = 'community.core.generic.v1';
export const COMMUNITY_MANUFACTURER_PACK_ID = 'community.core.manufacturer.v1';

const DTC_PATTERN = /^[PCBU][0-3][0-9A-F]{3}$/;
const SYSTEMS: readonly string[] = ['powertrain', 'chassis', 'body', 'network'];
const SEVERITIES: readonly string[] = ['CRITICAL', 'WARNING', 'INFO'];

interface RawCommunityCode {
  code: string;
  description: string;
  category: string;
  scope: string;
  severity: string | null;
  reviewStatus: string;
  provenance?: { source?: string; license?: string; retrievedAt?: string };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Maps the file's `category` to our VehicleSystem. They already align, but
 * we validate rather than trust, and fall back to the code letter.
 */
function systemFor(code: string, category: string): VehicleSystem {
  if (SYSTEMS.includes(category)) return category as VehicleSystem;
  const first = code[0];
  if (first === 'P') return 'powertrain';
  if (first === 'C') return 'chassis';
  if (first === 'B') return 'body';
  return 'network';
}

function toDefinition(raw: RawCommunityCode, brandVerified: boolean): DtcDefinition {
  const code = raw.code.toUpperCase();

  // Severity is accepted ONLY if the file actually provides a valid one.
  // The uploaded pack has null for every row; we never invent it.
  let severity: Severity | null = null;
  if (raw.severity !== null && raw.severity !== undefined) {
    const s = String(raw.severity).toUpperCase();
    if (SEVERITIES.includes(s)) severity = s as Severity;
  }

  const reviewStatus: ReviewStatus =
    raw.reviewStatus === 'reviewed' ? 'reviewed' : 'pending';

  return {
    // No Arabic yet: these arrive English-only and await translation.
    titleAr: null,
    descriptionAr: null,
    descriptionEn: raw.description.trim(),
    severity,
    recommendedActionAr: null,
    system: systemFor(code, raw.category),
    module: moduleForCode(code),
    // We do not import causal edges from community data; ours are curated.
    causes: [],
    reviewStatus,
    brandVerified,
  };
}

export interface ImportedPacks {
  readonly generic: DtcPack;
  readonly manufacturer: DtcPack;
  readonly stats: {
    readonly totalIn: number;
    readonly generic: number;
    readonly manufacturer: number;
    readonly skippedMalformed: number;
  };
}

/**
 * REQ-PACK-011: parse the uploaded pack into two validated DtcPacks.
 * Malformed rows are skipped and counted, never silently included.
 */
export function importCommunityPack(raw: unknown): ImportedPacks {
  if (!isRecord(raw) || !Array.isArray(raw.codes)) {
    throw new PackValidationError(
      'Community pack must be an object with a "codes" array.',
    );
  }

  const license: PackLicense = 'open-source';
  const retrievedAt =
    typeof raw.generatedAt === 'string' ? raw.generatedAt : null;

  const genericProv: PackProvenance = {
    source:
      'python-OBD (brendan-w/python-OBD) via community core pack; ' +
      'English descriptions, NO severity, unreviewed',
    license,
    revision: typeof raw.packId === 'string' ? raw.packId : 'community-v1',
    verifiedAt: null,
  };

  const manufacturerProv: PackProvenance = {
    source:
      'mytrile/obd-trouble-codes via community core pack; ' +
      'NO brand attached, indicative only, MUST be brand-verified',
    license,
    revision: typeof raw.packId === 'string' ? raw.packId : 'community-v1',
    verifiedAt: null,
  };

  const genericEntries: Record<string, DtcDefinition> = {};
  const manufacturerEntries: Record<string, DtcDefinition> = {};
  let skipped = 0;

  for (const item of raw.codes as RawCommunityCode[]) {
    if (
      !isRecord(item) ||
      typeof item.code !== 'string' ||
      typeof item.description !== 'string' ||
      item.description.trim().length === 0
    ) {
      skipped++;
      continue;
    }

    const code = item.code.toUpperCase();
    if (!DTC_PATTERN.test(code)) {
      skipped++;
      continue;
    }

    if (item.scope === 'generic') {
      // Generic codes are brand-universal.
      genericEntries[code] = toDefinition(item, true);
    } else {
      // Manufacturer codes: no brand attached -> structural hint only.
      manufacturerEntries[code] = toDefinition(item, false);
    }
  }

  return {
    generic: {
      packId: COMMUNITY_GENERIC_PACK_ID,
      scope: 'generic',
      provenance: genericProv,
      entries: genericEntries,
    },
    manufacturer: {
      packId: COMMUNITY_MANUFACTURER_PACK_ID,
      scope: 'manufacturer',
      provenance: manufacturerProv,
      entries: manufacturerEntries,
    },
    stats: {
      totalIn: (raw.codes as unknown[]).length,
      generic: Object.keys(genericEntries).length,
      manufacturer: Object.keys(manufacturerEntries).length,
      skippedMalformed: skipped,
    },
  };
}
