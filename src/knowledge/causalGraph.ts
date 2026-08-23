/**
 * src/knowledge/causalGraph.ts
 * REQ-CAN-004: The cause -> effect edges between DTCs.
 *
 * These are well-established generic OBD-II relationships, not guesses.
 * The single most valuable one:
 *
 *   misfire (P0300-P0312)  ->  catalyst efficiency (P0420 / P0430)
 *
 * Unburnt fuel from a misfire destroys the catalytic converter. A shop
 * reading P0420 alone replaces a catalyst. A shop reading P0301 + P0420
 * fixes the ignition and saves the customer the catalyst. Same two codes.
 * The edge is the entire difference.
 *
 * Nothing here is layered on top of a manufacturer-specific claim. Every
 * edge holds for any OBD-II vehicle.
 */

import type { ModuleId } from '../domain/canTopology';

/** cause -> effects it can trigger */
const EXPLICIT_CAUSES: Readonly<Record<string, readonly string[]>> = {
  // Bad air metering skews fuel trim in both directions.
  P0101: ['P0171', 'P0172'],
  P0102: ['P0172'],
  P0103: ['P0171'],

  // A lean mixture starves combustion.
  P0171: ['P0300'],
  P0174: ['P0300'],

  // A rich mixture cooks the catalyst.
  P0172: ['P0420'],
  P0175: ['P0430'],

  // A dead or lazy upstream O2 sensor breaks closed-loop fuel control,
  // which in turn ruins the catalyst.
  P0133: ['P0420'],
  P0135: ['P0420'],
  P0141: ['P0420'],

  // Lose the crank reference and the engine cannot time a spark.
  P0335: ['P0300'],
  P0016: ['P0300'],
  P0011: ['P0300'],

  // Bus-level: when a module goes silent, others report it downstream.
  U0100: ['P0700', 'U0155'],
  U0101: ['P0700'],
};

/** REQ-CAN-005: every misfire code destroys both catalyst banks. */
function misfireCauses(): Record<string, readonly string[]> {
  const out: Record<string, readonly string[]> = {};
  for (let cyl = 0; cyl <= 12; cyl++) {
    const code = `P${(300 + cyl).toString().padStart(4, '0')}`;
    out[code] = ['P0420', 'P0430'];
  }
  return out;
}

export const CAUSAL_GRAPH: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    ...misfireCauses(),
    ...EXPLICIT_CAUSES,
  });

export function causesOf(code: string): readonly string[] {
  return CAUSAL_GRAPH[code.toUpperCase()] ?? [];
}

// ---------------------------------------------------------------------
// Module ownership (REQ-CAN-006)
// ---------------------------------------------------------------------

/**
 * For a U-code, the module named is the one that went SILENT. U0100 means
 * "lost communication WITH the ECM" — so the ECM is the offline module,
 * even though some other module reported the code.
 */
const U_CODE_TARGET: Readonly<Record<string, ModuleId>> = {
  U0100: 'ECM',
  U0101: 'TCM',
  U0121: 'ABS',
  U0140: 'BCM',
  U0155: 'IPC',
};

const B_CODE_OWNER: Readonly<Record<string, ModuleId>> = {
  B0001: 'SRS',
  B0010: 'SRS',
};

export function moduleForCode(code: string): ModuleId {
  const c = code.toUpperCase();
  const first = c[0];

  if (first === 'U') return U_CODE_TARGET[c] ?? 'UNKNOWN';
  if (first === 'C') return 'ABS';
  if (first === 'B') return B_CODE_OWNER[c] ?? 'BCM';

  if (first === 'P') {
    // P07xx-P09xx are transmission ranges in SAE J2012.
    const second = c[1];
    const third = c[2];
    if (second === '0' && third !== undefined && '789'.includes(third)) {
      return 'TCM';
    }
    return 'ECM';
  }

  return 'UNKNOWN';
}
