/**
 * src/knowledge/dtcPresentation.ts
 * REQ-PACK-010: One place that decides what text a driver actually sees,
 * and how severity degrades when it is unknown.
 *
 * A DtcDefinition may now be:
 *   - fully authored (Arabic + severity)      -> our original 71
 *   - imported open-source (English, no sev)  -> the 4,654 pack
 *   - a manufacturer hint with no brand       -> structural only
 *
 * These helpers keep every consumer honest without duplicating the rules.
 */

import type { DtcDefinition } from '../domain/dtcPack';
import type { Severity } from '../domain/types';

/**
 * The severity we are willing to ACT on. Null severity is never upgraded
 * to a real value. When we do not know, we say WARNING as a display
 * placeholder ONLY through this function, and callers can tell it apart
 * via `severityKnown`.
 */
export function effectiveSeverity(def: DtcDefinition): Severity {
  return def.severity ?? 'WARNING';
}

export function severityKnown(def: DtcDefinition): boolean {
  return def.severity !== null;
}

/** Best available title. Arabic if authored, else English, else the code. */
export function displayTitle(def: DtcDefinition, code: string): string {
  if (def.titleAr) return def.titleAr;
  if (def.descriptionEn) return def.descriptionEn;
  return code;
}

/** Best available description. Arabic if authored, else English. */
export function displayDescription(def: DtcDefinition): string {
  if (def.descriptionAr) return def.descriptionAr;
  if (def.descriptionEn) return def.descriptionEn;
  return '';
}

/**
 * True when this definition is safe to present to a driver as an
 * authoritative diagnosis: it has been reviewed, and if it is a
 * manufacturer code, a brand has been confirmed.
 */
export function isDriverAuthoritative(def: DtcDefinition): boolean {
  return def.reviewStatus === 'reviewed' && def.brandVerified;
}
