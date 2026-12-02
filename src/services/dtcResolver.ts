/**
 * src/services/dtcResolver.ts
 * REQ-PACK-007: Vehicle-scoped resolution chain.
 *
 *   mitsubishi.lancer.2008-2016  ->  generic.sae-j2012  ->  arabic overlay
 *     ->  community generic  ->  community manufacturer  ->  structural decode
 *
 * The phone is untouched by any of this. It sends an opaque code and an
 * opaque token. The cloud maps token -> vehicle -> profile -> packs.
 * That is GP-1 paying for itself.
 */

import type { DtcDefinition } from '../domain/dtcPack';
import type { VehicleProfile } from '../knowledge/vehicleProfiles';
import { DEFAULT_PROFILE } from '../knowledge/vehicleProfiles';
import { decodeStructure, describeInferred } from '../knowledge/saeDecoder';
import { moduleForCode } from '../knowledge/causalGraph';
import type { PackRegistry } from '../knowledge/packs/registry';

/**
 * REQ-PACK-016: appended to the Arabic text of a brandless hint so the
 * driver is never shown it as an authoritative, brand-confirmed diagnosis.
 * The phone does not render `brandVerified`, so the caveat travels in the
 * text itself.
 */
const HINT_CAVEAT_AR =
  'هذا الوصف إرشادي وغير مؤكد لماركة سيارتك؛ راجع دليل الصيانة أو فنياً معتمداً.';

export interface ResolvedDtc {
  readonly code: string;
  readonly definition: DtcDefinition;
  /** null when the code was decoded structurally rather than looked up. */
  readonly packId: string | null;
  readonly inferred: boolean;
}

export interface PackAvailability {
  readonly used: string[];
  readonly missing: string[];
}

export class DtcResolver {
  constructor(private readonly registry: PackRegistry) {}

  /** Which of the profile's requested packs are actually loaded. */
  availability(profile: VehicleProfile = DEFAULT_PROFILE): PackAvailability {
    const used: string[] = [];
    const missing: string[] = [];
    for (const id of profile.dtcPackIds) {
      if (this.registry.has(id)) used.push(id);
      else missing.push(id);
    }
    return { used, missing };
  }

  /**
   * Never throws, never returns undefined. An unknown code produces an
   * honest structural decode flagged `inferred`, never a guess.
   *
   * Policy (REQ-PACK-012): a manufacturer-scope code with no brand
   * attached (`brandVerified=false`) is NOT authoritative — P1101 means
   * different things across brands. We still surface it, but flagged as a
   * hint, and we prefer a structural decode's honesty when the hint adds
   * nothing a driver can rely on. A generic or brand-verified entry is
   * always preferred over structural decode.
   */
  resolve(
    rawCode: string,
    profile: VehicleProfile = DEFAULT_PROFILE,
  ): ResolvedDtc {
    const code = rawCode.toUpperCase();

    let hint: { definition: DtcDefinition; packId: string } | null = null;

    for (const packId of profile.dtcPackIds) {
      const pack = this.registry.get(packId);
      if (!pack) continue;
      const definition = pack.entries[code];
      if (!definition) continue;

      // Authoritative entry: generic, or a brand-verified manufacturer code.
      if (definition.brandVerified) {
        return { code, definition, packId, inferred: false };
      }

      // First brandless manufacturer hint seen: remember it, keep looking
      // for something authoritative in a lower-priority pack.
      if (hint === null) hint = { definition, packId };
    }

    // REQ-CLOUD-021: structural fallback. Honest, not invented.
    const structure = decodeStructure(code);
    if (structure) {
      const text = describeInferred(code, structure);

      // If we have a brandless hint AND a structural decode, merge: use the
      // hint's own text for extra context, but keep the honest
      // "not brand-verified" framing and null severity.
      //
      // REQ-PACK-016: a hint that carries ARABIC text keeps it. Previously
      // this merge replaced the hint's Arabic with the generic structural
      // sentence, so a manufacturer-range code with a real Arabic name
      // reached the driver as English-only. The structural recommended
      // action is still used, because a hint has none of its own.
      if (hint) {
        return {
          code,
          packId: hint.packId,
          inferred: true,
          definition: {
            titleAr: hint.definition.titleAr ?? null,
            descriptionAr:
              hint.definition.descriptionAr === null
                ? text.descriptionAr
                : `${hint.definition.descriptionAr}. ${HINT_CAVEAT_AR}`,
            descriptionEn: hint.definition.descriptionEn ?? null,
            severity: null,
            recommendedActionAr: text.recommendedActionAr,
            system: hint.definition.system,
            module: hint.definition.module,
            causes: [],
            reviewStatus: 'pending',
            brandVerified: false,
          },
        };
      }

      return {
        code,
        packId: null,
        inferred: true,
        definition: {
          titleAr: text.titleAr,
          descriptionAr: text.descriptionAr,
          descriptionEn: null,
          severity: structure.severity,
          recommendedActionAr: text.recommendedActionAr,
          system: structure.system,
          module: moduleForCode(code),
          // We do not know the causal edges of an uncurated code.
          causes: [],
          reviewStatus: 'pending',
          brandVerified: false,
        },
      };
    }

    // A brandless hint with no structural decode: surface it as a hint.
    if (hint) {
      return { code, packId: hint.packId, definition: hint.definition, inferred: true };
    }

    // parseAcpMessage rejects malformed codes upstream; this keeps
    // resolve() total.
    return {
      code,
      packId: null,
      inferred: true,
      definition: {
        titleAr: `كود غير معروف: ${code}`,
        descriptionAr:
          'صيغة هذا الكود لا تطابق المعيار القياسي، ولا يمكن تحليله.',
        descriptionEn: null,
        severity: 'WARNING',
        recommendedActionAr:
          'راجع فنياً مختصاً لقراءة الكود بجهاز فحص متقدم.',
        system: 'powertrain',
        module: 'UNKNOWN',
        causes: [],
        reviewStatus: 'pending',
        brandVerified: false,
      },
    };
  }
}
