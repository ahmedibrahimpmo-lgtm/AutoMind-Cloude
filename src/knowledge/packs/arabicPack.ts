/**
 * src/knowledge/packs/arabicPack.ts
 * REQ-PACK-015: The Arabic overlay pack.
 *
 * Loads `arabic-dtc-pack-v1.json`, the maintainer's Arabic text for ~2,070
 * codes, through the SAME strict loader every pack uses. No new schema, no
 * special case: `loadPackFromJson` validates every entry.
 *
 * Where it sits in the chain (see vehicleProfiles.ts):
 *
 *   mitsubishi.lancer (if loaded) -> generic.sae-j2012 (curated 71)
 *     -> automind.arabic-core.v1   <- this pack
 *     -> community.core.generic.v1 -> community.core.manufacturer.v1
 *
 * It sits BELOW the curated 71 on purpose: those carry reviewed-in-spirit
 * severity and causal edges, which this pack does not have. It sits ABOVE
 * the community tiers because it adds the one thing they lack: Arabic.
 *
 * What it does NOT do (REQ-PACK-012/013 still hold):
 *   - It never supplies a severity. Every entry is severity=null, so the
 *     phone keeps showing severityKnown=false for these codes.
 *   - brandVerified is copied from the community pack's own classification.
 *     A manufacturer-range code stays a hint, never an authoritative
 *     diagnosis, even though it now has Arabic text.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import type { DtcPack } from '../../domain/dtcPack';
import { loadPackFromJson } from './registry';

export const ARABIC_PACK_ID = 'automind.arabic-core.v1';
export const ARABIC_PACK_FILE = 'arabic-dtc-pack-v1.json';

/**
 * Reads and validates the Arabic pack from `dataDir`. Throws on a missing
 * or malformed file; the caller (app.ts) turns that into a logged
 * degradation, so the platform still runs on the community tiers alone.
 */
export function loadArabicPack(dataDir: string): DtcPack {
  const raw = fs.readFileSync(path.join(dataDir, ARABIC_PACK_FILE), 'utf8');
  const pack = loadPackFromJson(JSON.parse(raw));

  // The file's own packId must match the id the profiles request. A drift
  // here would make every chain silently skip the pack.
  if (pack.packId !== ARABIC_PACK_ID) {
    throw new Error(
      `${ARABIC_PACK_FILE} declares packId "${pack.packId}", ` +
        `expected "${ARABIC_PACK_ID}".`,
    );
  }
  return pack;
}
