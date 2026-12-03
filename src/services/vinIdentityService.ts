/**
 * src/services/vinIdentityService.ts
 * REQ-VIN-001: "When the app receives the VIN, it must know the car."
 *
 * A VIN alone names the make (WMI, chars 1-3) and the model year
 * (char 10). The MODEL, body and engine are in the manufacturer's
 * descriptor (chars 4-8), whose meaning is published only by the
 * manufacturer. So the model is resolved from, in order:
 *
 *   1. learned  — a VIN pattern a driver already confirmed. Every car of
 *                 the same make / descriptor / year shares chars 1-8+10,
 *                 so one confirmation identifies every identical car
 *                 after it. This is how Egypt- and Gulf-market cars,
 *                 which no public database covers, become known.
 *   2. nhtsa    — the US NHTSA vPIC database (free, official). Complete
 *                 for cars built for North America, partial elsewhere.
 *   3. vin      — make + year from the published tables only.
 *
 * GP-1: this is the platform's job; the phone only reads the VIN.
 * The result always says which source answered, so the app can trust a
 * learned/NHTSA model and still ask when only the make is known.
 */

export type BodyType = 'sedan' | 'suv' | 'hatchback';

export interface VinIdentity {
  readonly vin: string;
  readonly make?: string;
  readonly model?: string;
  readonly year?: number;
  readonly body?: BodyType;
  /** Engine displacement in litres, e.g. "1.6". */
  readonly engine?: string;
  readonly source: 'learned' | 'nhtsa' | 'vin' | 'none';
}

export interface ConfirmedIdentity {
  readonly make: string;
  readonly model: string;
  readonly year: number;
  readonly body?: BodyType;
  readonly engine?: string;
}

/** Durable storage for confirmed patterns (Firestore in production). */
export interface VinPatternStore {
  get(key: string): Promise<ConfirmedIdentity | null>;
  set(key: string, id: ConfirmedIdentity): Promise<void>;
}

export type FetchFn = (url: string, init?: { signal?: AbortSignal }) => Promise<{
  ok: boolean;
  json(): Promise<unknown>;
}>;

const VIN = /^[A-HJ-NPR-Z0-9]{17}$/;

/** Same WMI table as the app (weighted toward the Egyptian market). */
const WMI: Readonly<Record<string, string>> = {
  JA3: 'Mitsubishi', JA4: 'Mitsubishi', JMB: 'Mitsubishi', JMY: 'Mitsubishi',
  MMB: 'Mitsubishi', MMC: 'Mitsubishi',
  JT2: 'Toyota', JT3: 'Toyota', JTD: 'Toyota', JTE: 'Toyota', JTM: 'Toyota',
  JTN: 'Toyota', MR0: 'Toyota', MR1: 'Toyota', MR2: 'Toyota', NMT: 'Toyota',
  SB1: 'Toyota', '4T1': 'Toyota',
  KMH: 'Hyundai', KMF: 'Hyundai', TMA: 'Hyundai', NLH: 'Hyundai', MAL: 'Hyundai',
  KNA: 'Kia', KND: 'Kia', KNE: 'Kia', U5Y: 'Kia',
  JN1: 'Nissan', JN8: 'Nissan', SJN: 'Nissan', VSK: 'Nissan', MDH: 'Nissan',
  KL1: 'Chevrolet', KLA: 'Chevrolet', '1G1': 'Chevrolet',
  VF1: 'Renault', UU1: 'Renault',
  TMB: 'Skoda', WVW: 'Volkswagen', WV1: 'Volkswagen', WV2: 'Volkswagen',
  VF3: 'Peugeot', VR3: 'Peugeot', VF7: 'Citroen',
  ZFA: 'Fiat', W0L: 'Opel', W0V: 'Opel',
  JS2: 'Suzuki', JS3: 'Suzuki', TSM: 'Suzuki', MA3: 'Suzuki',
  JHM: 'Honda', SHH: 'Honda', JM1: 'Mazda',
  WBA: 'BMW', WDD: 'Mercedes-Benz', WDB: 'Mercedes-Benz', WAU: 'Audi',
  VSS: 'Seat', LVV: 'Chery', LB3: 'Geely', LSJ: 'MG', LGX: 'BYD',
  JSA: 'Suzuki', LNN: 'Chery', LVT: 'Jetour', LGW: 'Haval', LS6: 'Changan',
  LFB: 'Hongqi', LSK: 'Maxus', LK6: 'Wuling', L6T: 'Geely', NM4: 'Fiat',
  NM0: 'Ford', LFV: 'Volkswagen', LSV: 'Volkswagen', MMT: 'Mitsubishi',
  MNT: 'Nissan', VNK: 'Toyota', WDC: 'Mercedes-Benz', W1K: 'Mercedes-Benz',
};

/**
 * Makers whose VINs carry no model year at position 10 (a fixed or
 * internal code there): Renault, Dacia, Fiat Italy. No year is better
 * than a wrong one; the driver is asked instead.
 */
const NO_YEAR_CODE = new Set(['VF1', 'UU1', 'ZFA']);

const YEAR_CODES = 'ABCDEFGHJKLMNPRSTVWXY123456789';

/**
 * Model year from position 10 on its 30-year cycle.
 * North America: position 7 alphabetic => 2010-2039, numeric => 1980-2009.
 * Elsewhere position 7 says nothing about the cycle, so the most recent
 * cycle that is not in the future is taken (OBD-II cars are 1996+).
 */
export function modelYearOf(vin: string, now = new Date()): number | undefined {
  if (NO_YEAR_CODE.has(vin.slice(0, 3))) return undefined;
  const idx = YEAR_CODES.indexOf(vin[9] ?? '');
  if (idx < 0) return undefined;
  const latest = now.getFullYear() + 1;
  const older = 1980 + idx;
  const newer = 2010 + idx;
  if ('12345'.includes(vin[0]!)) {
    const y = /[0-9]/.test(vin[6] ?? '') ? older : newer;
    return y <= latest ? y : older;
  }
  return newer <= latest ? newer : older;
}

/** Pattern keys, most specific first: descriptor + year, then descriptor. */
export function patternKeys(vin: string): [string, string] {
  return [`${vin.slice(0, 8)}|${vin[9]}`, vin.slice(0, 8)];
}

function bodyFrom(bodyClass: string): BodyType | undefined {
  const b = bodyClass.toLowerCase();
  if (b.includes('sport utility') || b.includes('suv') || b.includes('crossover')) return 'suv';
  if (b.includes('hatchback')) return 'hatchback';
  if (b.includes('sedan') || b.includes('saloon')) return 'sedan';
  return undefined;
}

function str(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t.length === 0 || t === 'Not Applicable' ? undefined : t;
}

/** Title-cases NHTSA's upper-case makes ("MITSUBISHI" → "Mitsubishi"). */
function makeName(raw: string): string {
  const known = Object.values(WMI).find((m) => m.toLowerCase() === raw.toLowerCase());
  if (known) return known;
  return raw
    .toLowerCase()
    .split(/([ -])/)
    .map((w) => (w.length > 1 ? w[0]!.toUpperCase() + w.slice(1) : w))
    .join('');
}

export class VinIdentityService {
  /** Confirmed patterns: this map is the cache, [store] the record. */
  private readonly learned = new Map<string, ConfirmedIdentity>();
  private readonly cache = new Map<string, VinIdentity>();

  constructor(
    private readonly fetchFn: FetchFn | null = typeof fetch === 'function'
      ? (fetch as unknown as FetchFn)
      : null,
    private readonly timeoutMs = 6000,
    private readonly store: VinPatternStore | null = null,
  ) {}

  async identify(rawVin: string): Promise<VinIdentity> {
    const vin = rawVin.trim().toUpperCase();
    if (!VIN.test(vin)) return { vin, source: 'none' };

    const make = WMI[vin.slice(0, 3)];
    const year = modelYearOf(vin);

    // 1. A driver already confirmed this exact kind of car.
    for (const key of patternKeys(vin)) {
      let hit = this.learned.get(key);
      if (!hit && this.store) {
        try {
          hit = (await this.store.get(key)) ?? undefined;
          if (hit) this.learned.set(key, hit);
        } catch {
          // Store unreachable: fall through to NHTSA / tables.
        }
      }
      if (hit) {
        return {
          vin,
          make: hit.make,
          model: hit.model,
          year: key.includes('|') ? hit.year : (year ?? hit.year),
          body: hit.body,
          engine: hit.engine,
          source: 'learned',
        };
      }
    }

    const cached = this.cache.get(vin);
    if (cached) return cached;

    // 2. NHTSA vPIC.
    const nhtsa = await this.fromNhtsa(vin);
    const result: VinIdentity =
      nhtsa?.model !== undefined
        ? {
            vin,
            make: nhtsa.make ?? make,
            model: nhtsa.model,
            year: nhtsa.year ?? year,
            body: nhtsa.body,
            engine: nhtsa.engine,
            source: 'nhtsa',
          }
        : {
            // 3. Tables only: make + year, never a guessed model. NHTSA's
            // engine / body for a VIN it cannot name are guesses: dropped.
            vin,
            make: make ?? nhtsa?.make,
            year,
            source: make || nhtsa?.make ? 'vin' : 'none',
          };

    if (this.cache.size > 2000) this.cache.clear();
    this.cache.set(vin, result);
    return result;
  }

  /**
   * A driver confirmed what this car is. Every car with the same
   * make / descriptor (chars 1-8) and year code is identified from now on.
   */
  async learn(rawVin: string, id: ConfirmedIdentity): Promise<void> {
    const vin = rawVin.trim().toUpperCase();
    if (!VIN.test(vin)) return;
    const [withYear, descriptor] = patternKeys(vin);
    const descriptorKnown = this.learned.has(descriptor);
    this.learned.set(withYear, id);
    if (!descriptorKnown) this.learned.set(descriptor, id);
    for (const [k, v] of this.cache) {
      if (k.startsWith(vin.slice(0, 8))) this.cache.delete(k);
      void v;
    }
    if (this.store) {
      await this.store.set(withYear, id);
      if (!descriptorKnown && !(await this.store.get(descriptor))) {
        await this.store.set(descriptor, id);
      }
    }
  }

  get learnedCount(): number {
    return this.learned.size;
  }

  private async fromNhtsa(vin: string): Promise<Partial<VinIdentity> | null> {
    if (!this.fetchFn) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await this.fetchFn(
        `https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${vin}?format=json`,
        { signal: ctrl.signal },
      );
      if (!res.ok) return null;
      const body = (await res.json()) as { Results?: Array<Record<string, unknown>> };
      const r = body.Results?.[0];
      if (!r) return null;
      const rawMake = str(r.Make);
      const yearNum = Number(str(r.ModelYear));
      const litres = Number(str(r.DisplacementL));
      return {
        make: rawMake ? makeName(rawMake) : undefined,
        model: str(r.Model),
        year: Number.isInteger(yearNum) && yearNum > 1980 ? yearNum : undefined,
        body: bodyFrom(str(r.BodyClass) ?? ''),
        engine: Number.isFinite(litres) && litres > 0 ? litres.toFixed(1) : undefined,
      };
    } catch {
      return null; // offline / timeout: fall back to the tables
    } finally {
      clearTimeout(timer);
    }
  }
}

export function parseConfirmation(v: unknown): ConfirmedIdentity | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const make = typeof o.make === 'string' ? o.make.trim() : '';
  const model = typeof o.model === 'string' ? o.model.trim() : '';
  const year = typeof o.year === 'number' && Number.isInteger(o.year) ? o.year : NaN;
  if (!make || !model || make.length > 40 || model.length > 60) return null;
  if (!(year >= 1980 && year <= 2040)) return null;
  const body =
    o.body === 'sedan' || o.body === 'suv' || o.body === 'hatchback' ? o.body : undefined;
  const engine =
    typeof o.engine === 'string' && /^\d(\.\d)?\+?$/.test(o.engine) ? o.engine : undefined;
  return { make, model, year, body, engine };
}
