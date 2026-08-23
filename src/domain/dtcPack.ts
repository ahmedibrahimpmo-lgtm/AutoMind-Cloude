/**
 * src/domain/dtcPack.ts
 * REQ-PACK-001: "Each car has its own DTC file."
 *
 * A pack is one DTC file. Packs are resolved most-specific-first:
 *
 *   mitsubishi.lancer.2008-2016  ->  mitsubishi.shared  ->  generic
 *
 * PROVENANCE IS MANDATORY. A pack declares where its data came from and
 * under what licence. The loader REFUSES to serve an `unverified` pack in
 * production. This is not bureaucracy: `severity` decides whether we tell
 * a human being it is safe to drive. Data of unknown origin must never
 * reach that field silently.
 */

import type { Severity, VehicleSystem } from './types';
import type { ModuleId } from './canTopology';

export type PackScope = 'generic' | 'manufacturer';

export type PackLicense =
  /** Code numbering from the public SAE standard. */
  | 'public-standard'
  /** Commercially licensed service data. */
  | 'licensed'
  /**
   * Open-source community data (e.g. python-OBD). Descriptions are usable
   * but severity is NOT provided and must be reviewed before a driver
   * sees it. Allowed in production for description lookup, but such codes
   * carry no severity and are flagged unreviewed.
   */
  | 'open-source'
  /** Origin unknown or unconfirmed. Blocked in production. */
  | 'unverified';

export type ReviewStatus = 'reviewed' | 'pending';

export interface PackProvenance {
  readonly source: string;
  readonly license: PackLicense;
  readonly revision: string;
  /** ISO date a human confirmed this data, or null. */
  readonly verifiedAt: string | null;
}

export interface DtcDefinition {
  /**
   * Arabic display text. May be null for an imported code that has not
   * been translated yet; callers fall back to `descriptionEn`.
   */
  readonly titleAr: string | null;
  readonly descriptionAr: string | null;
  /**
   * English description. Always present for imported open-source codes;
   * may be null for the original hand-authored Arabic entries.
   */
  readonly descriptionEn?: string | null;
  /**
   * Severity is NULL when no qualified human has assigned it. It is the
   * field that tells a driver whether it is safe to drive, so it is never
   * invented. Imported codes arrive null and stay null until reviewed.
   */
  readonly severity: Severity | null;
  readonly recommendedActionAr: string | null;
  readonly system: VehicleSystem;
  /**
   * The module this fault lives in. For a U-code this is the module that
   * went SILENT, not the one that reported the loss.
   */
  readonly module: ModuleId;
  /** DTCs this fault can trigger downstream. Directed edge, cause -> effect. */
  readonly causes: readonly string[];
  /** 'pending' until a qualified technician signs off on this code. */
  readonly reviewStatus: ReviewStatus;
  /**
   * A manufacturer-scope code with no brand attached is a STRUCTURAL HINT
   * only: P1101 means different things on Ford and Toyota. Such a code must
   * never be presented to a driver as an authoritative diagnosis.
   */
  readonly brandVerified: boolean;
}

export interface DtcPack {
  readonly packId: string;
  readonly scope: PackScope;
  readonly provenance: PackProvenance;
  readonly entries: Readonly<Record<string, DtcDefinition>>;
}

// ---------------------------------------------------------------------
// CAN path analysis (REQ-CAN-010)
// ---------------------------------------------------------------------

export interface RootCause {
  readonly code: string;
  readonly titleAr: string;
  readonly severity: Severity;
  readonly module: ModuleId;
  readonly reasonAr: string;
}

export interface Symptom {
  readonly code: string;
  readonly titleAr: string;
  /** Present codes that explain this one. */
  readonly causedBy: readonly string[];
  readonly explanationAr: string;
}

export interface AffectedModule {
  readonly id: ModuleId;
  readonly nameAr: string;
  readonly safetyCritical: boolean;
  readonly offline: boolean;
  readonly reasonAr: string;
  readonly degradedFunctionAr: string;
}

/**
 * The answer to "what is happening across the whole bus", rather than
 * "here is a list of codes".
 */
export interface CanPathAnalysis {
  readonly vehicleProfileId: string | null;
  readonly topologySource: 'default-obd2' | 'documented';
  /** Packs that were registered and consulted, in resolution order. */
  readonly packsUsed: readonly string[];
  /** Packs this vehicle profile wants but which are not loaded. */
  readonly packsMissing: readonly string[];
  readonly rootCauses: readonly RootCause[];
  readonly symptoms: readonly Symptom[];
  readonly affectedModules: readonly AffectedModule[];
  readonly offlineModules: readonly ModuleId[];
  /** Honest caveats. Never empty when something was assumed. */
  readonly notesAr: readonly string[];
}
