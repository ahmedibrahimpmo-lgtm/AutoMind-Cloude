/**
 * src/services/canPathAnalyzer.ts
 * REQ-CAN-010..014: Whole-bus analysis.
 *
 * Turns "here are 4 codes" into "here is 1 root cause, 3 consequences,
 * and these modules are degraded".
 *
 * Fully deterministic. No AI. No probability. Every claim is traceable to
 * a causal edge or a topology dependency, both of which are data you can
 * read and argue with.
 */

import {
  moduleById,
  transitiveDependents,
  type CanModule,
  type ModuleId,
} from '../domain/canTopology';
import type {
  AffectedModule,
  CanPathAnalysis,
  RootCause,
  Symptom,
} from '../domain/dtcPack';
import { SEVERITY_RANK, type Severity } from '../domain/types';
import type { VehicleProfile } from '../knowledge/vehicleProfiles';
import { DEFAULT_PROFILE } from '../knowledge/vehicleProfiles';
import type { PackAvailability, ResolvedDtc } from './dtcResolver';
import { effectiveSeverity, displayTitle } from '../knowledge/dtcPresentation';

interface ModuleHit {
  offline: boolean;
  reasons: string[];
}

export class CanPathAnalyzer {
  /**
   * @param resolved every DTC present in this scan, already resolved
   * @param profile  the vehicle's profile (topology + pack order)
   * @param packs    which requested packs were actually loaded
   */
  analyze(
    resolved: readonly ResolvedDtc[],
    profile: VehicleProfile = DEFAULT_PROFILE,
    packs: PackAvailability = { used: [], missing: [] },
  ): CanPathAnalysis {
    const topology = profile.topology;
    const present = new Set(resolved.map((r) => r.code));
    const byCode = new Map(resolved.map((r) => [r.code, r]));

    // ---- 1. Causal edges between codes that are actually present ----
    const causedBy = new Map<string, string[]>();
    for (const r of resolved) {
      for (const effect of r.definition.causes) {
        if (!present.has(effect)) continue;
        const list = causedBy.get(effect) ?? [];
        list.push(r.code);
        causedBy.set(effect, list);
      }
    }

    const notesAr: string[] = [];

    // ---- 2. Split roots from symptoms ----
    let rootCodes = resolved
      .filter((r) => (causedBy.get(r.code) ?? []).length === 0)
      .map((r) => r.code);

    /**
     * Defensive: a badly authored pack could introduce a cycle, leaving
     * every code with an incoming edge and no root. Rather than report
     * "no root cause", fall back to the most severe code and say so.
     */
    if (rootCodes.length === 0 && resolved.length > 0) {
      const worst = [...resolved].sort(
        (a, b) =>
          SEVERITY_RANK[effectiveSeverity(b.definition)] -
          SEVERITY_RANK[effectiveSeverity(a.definition)],
      )[0];
      if (worst) {
        rootCodes = [worst.code];
        notesAr.push(
          'تم رصد ترابط دائري بين الأكواد؛ تم اختيار الأشد خطورة كسبب جذري.',
        );
      }
    }

    const rootCauses: RootCause[] = rootCodes.map((code) => {
      const r = byCode.get(code) as ResolvedDtc;
      const downstream = r.definition.causes.filter((c) => present.has(c));
      return {
        code,
        titleAr: displayTitle(r.definition, code),
        severity: effectiveSeverity(r.definition),
        module: r.definition.module,
        reasonAr:
          downstream.length > 0
            ? `سبب جذري: هذا العطل يفسّر ظهور ${downstream.join('، ')}.`
            : 'سبب جذري: لا يوجد عطل آخر في هذا الفحص يفسّر ظهوره.',
      };
    });

    const symptoms: Symptom[] = resolved
      .filter((r) => (causedBy.get(r.code) ?? []).length > 0)
      .map((r) => {
        const parents = causedBy.get(r.code) as string[];
        return {
          code: r.code,
          titleAr: displayTitle(r.definition, r.code),
          causedBy: parents,
          explanationAr:
            `غالباً نتيجة لـ ${parents.join('، ')} وليس عطلاً مستقلاً. ` +
            'عالج السبب الجذري أولاً قبل استبدال أي قطعة.',
        };
      });

    // ---- 3. Offline modules (network faults name the silent module) ----
    const offlineModules: ModuleId[] = [];
    for (const r of resolved) {
      if (r.definition.system === 'network' && r.definition.module !== 'UNKNOWN') {
        if (!offlineModules.includes(r.definition.module)) {
          offlineModules.push(r.definition.module);
        }
      }
    }

    // ---- 4. Propagate across the bus ----
    const hits = new Map<ModuleId, ModuleHit>();

    const touch = (id: ModuleId, reason: string, offline: boolean): void => {
      const existing = hits.get(id);
      if (existing) {
        if (offline) existing.offline = true;
        if (!existing.reasons.includes(reason)) existing.reasons.push(reason);
        return;
      }
      hits.set(id, { offline, reasons: [reason] });
    };

    for (const r of resolved) {
      if (r.definition.module === 'UNKNOWN') continue;
      touch(r.definition.module, 'يوجد عطل مسجَّل في هذه الوحدة.', false);
    }

    for (const offline of offlineModules) {
      touch(offline, 'هذه الوحدة غير متصلة بشبكة CAN.', true);
      for (const dependent of transitiveDependents(topology, offline)) {
        const upstream = moduleById(topology, offline);
        touch(
          dependent,
          `تعتمد على ${upstream?.nameAr ?? offline} وهي غير متصلة.`,
          false,
        );
      }
    }

    const affectedModules: AffectedModule[] = [];
    for (const [id, hit] of hits) {
      const meta = moduleById(topology, id);
      if (!meta) continue;
      affectedModules.push({
        id,
        nameAr: meta.nameAr,
        safetyCritical: meta.safetyCritical,
        offline: hit.offline,
        reasonAr: hit.reasons.join(' '),
        degradedFunctionAr: meta.degradedFunctionAr,
      });
    }

    affectedModules.sort((a, b) => {
      if (a.offline !== b.offline) return a.offline ? -1 : 1;
      if (a.safetyCritical !== b.safetyCritical) return a.safetyCritical ? -1 : 1;
      return a.id.localeCompare(b.id);
    });

    // ---- 5. Honest caveats. Never silent about an assumption. ----
    if (profile.profileId === DEFAULT_PROFILE.profileId) {
      notesAr.push(
        'لم يتم التعرف على طراز السيارة، لذلك تم استخدام قاعدة الأكواد العامة فقط.',
      );
    }
    if (packs.missing.length > 0) {
      notesAr.push(
        `ملفات أكواد خاصة بالمصنّع غير محمّلة: ${packs.missing.join('، ')}. ` +
          'الأكواد الخاصة بالمصنّع ستُحلَّل هيكلياً فقط.',
      );
    }
    if (profile.topologySource === 'default-obd2') {
      notesAr.push(
        'مخطط شبكة CAN المستخدم هو المخطط القياسي الافتراضي وليس مخططاً موثّقاً لهذا الطراز.',
      );
    }

    const safetyHits = affectedModules.filter((m) => m.safetyCritical);
    if (safetyHits.length > 0) {
      notesAr.push(
        `أنظمة سلامة متأثرة: ${safetyHits.map((m) => m.nameAr).join('، ')}.`,
      );
    }

    return {
      vehicleProfileId:
        profile.profileId === DEFAULT_PROFILE.profileId ? null : profile.profileId,
      topologySource: profile.topologySource,
      packsUsed: packs.used,
      packsMissing: packs.missing,
      rootCauses,
      symptoms,
      affectedModules,
      offlineModules,
      notesAr,
    };
  }
}

/** Exposed for tests. */
export function worstOf(severities: readonly Severity[]): Severity | null {
  let worst: Severity | null = null;
  for (const s of severities) {
    if (worst === null || SEVERITY_RANK[s] > SEVERITY_RANK[worst]) worst = s;
  }
  return worst;
}
