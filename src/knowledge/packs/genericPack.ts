/**
 * src/knowledge/packs/genericPack.ts
 * REQ-PACK-006: The generic pack.
 *
 * This file does NOT restate the 71 curated codes. It projects the
 * existing KNOWLEDGE_BASE into the pack format and layers on the two
 * things the flat map never had: owning module, and causal edges.
 *
 * knowledgeBase.ts remains the single source of truth for Arabic text.
 */

import type { DtcPack, DtcDefinition, PackProvenance } from '../../domain/dtcPack';
import { KNOWLEDGE_BASE } from '../knowledgeBase';
import { causesOf, moduleForCode } from '../causalGraph';

export const GENERIC_PACK_ID = 'generic.sae-j2012';

function buildEntries(): Record<string, DtcDefinition> {
  const entries: Record<string, DtcDefinition> = {};

  for (const [code, kb] of Object.entries(KNOWLEDGE_BASE)) {
    entries[code] = {
      titleAr: kb.titleAr,
      descriptionAr: kb.descriptionAr,
      descriptionEn: null,
      severity: kb.severity,
      recommendedActionAr: kb.recommendedActionAr,
      system: kb.system,
      module: moduleForCode(code),
      causes: causesOf(code),
      // Our original 71: authored in-house, severity is engineering
      // judgment, still awaiting a technician sign-off (verifiedAt=null).
      reviewStatus: 'pending',
      // Generic codes are brand-universal by definition.
      brandVerified: true,
    };
  }

  return entries;
}

/**
 * REQ-PACK-008: Honest provenance for the generic pack.
 *
 * Read this carefully before trusting a `severity` value.
 *
 *   - The CODE ASSIGNMENTS (P0301 = cylinder 1 misfire) come from the
 *     public SAE J2012 standard. That part is `public-standard`.
 *
 *   - The ARABIC TEXT was authored in-house. It is not a translation of
 *     any authoritative document.
 *
 *   - The SEVERITY RATINGS ARE ENGINEERING JUDGMENT. SAE J2012 does NOT
 *     define severity. Nobody standardised "CRITICAL". We chose it.
 *     Severity is the field that tells a human being whether it is safe
 *     to drive their car.
 *
 *   - The CAUSAL EDGES are likewise judgment, drawn from well-established
 *     generic OBD-II relationships, but reviewed by no one.
 *
 * `verifiedAt` is therefore null. It stays null until a qualified
 * technician signs off on the severity column. Do not set this date
 * because the pack "looks finished".
 */
const GENERIC_PROVENANCE: PackProvenance = {
  source:
    'SAE J2012 code assignments (public standard). ' +
    'Arabic text, severity ratings and causal edges authored in-house ' +
    'and NOT reviewed by a qualified technician.',
  license: 'public-standard',
  revision: '2026.07',
  verifiedAt: null,
};

export const GENERIC_PACK: DtcPack = Object.freeze({
  packId: GENERIC_PACK_ID,
  scope: 'generic' as const,
  provenance: GENERIC_PROVENANCE,
  entries: Object.freeze(buildEntries()),
});
