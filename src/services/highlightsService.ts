/**
 * src/services/highlightsService.ts
 * REQ-HIGHLIGHT-002: the trends worth telling a driver — "battery at rest
 * has been dropping for 3 weeks", "your driving got 24% calmer", "fuel
 * use improved" — found over the car's own history, never against other
 * cars. Deterministic, and silent when the evidence is thin: a highlight
 * needs enough points over enough days, and a real change.
 */

import type { Highlight, HighlightLevel, ReadingRecord } from '../domain/reading';
import type { TripRecord } from '../domain/trip';

const DAY = 86_400_000;

/** Minimum evidence before a trend is claimed. */
export const HIGHLIGHT_RULES = {
  minPoints: 4,
  minSpanDays: 7,
  batteryDropV: 0.15,
  batteryLowV: 12.2,
  healthChange: 5,
  drivingChange: 0.2,
  fuelChange: 0.08,
} as const;

interface Point {
  readonly t: number;
  readonly v: number;
}

const round = (v: number, d: number): number => Number(v.toFixed(d));
const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

/** First third vs last third of a time-ordered series. */
function ends(points: readonly Point[]): { from: number; to: number } {
  const n = Math.max(1, Math.floor(points.length / 3));
  return {
    from: mean(points.slice(0, n).map((p) => p.v)),
    to: mean(points.slice(-n).map((p) => p.v)),
  };
}

/** Evenly thinned to at most [max] values, oldest first. */
function thin(points: readonly Point[], max = 20, digits = 2): number[] {
  if (points.length <= max) return points.map((p) => round(p.v, digits));
  const out: number[] = [];
  for (let i = 0; i < max; i++) {
    const p = points[Math.round((i * (points.length - 1)) / (max - 1))];
    if (p) out.push(round(p.v, digits));
  }
  return out;
}

function enough(points: readonly Point[]): boolean {
  if (points.length < HIGHLIGHT_RULES.minPoints) return false;
  const first = points[0];
  const last = points[points.length - 1];
  return !!first && !!last && last.t - first.t >= HIGHLIGHT_RULES.minSpanDays * DAY;
}

const weeks = (points: readonly Point[]): number => {
  const first = points[0];
  const last = points[points.length - 1];
  return first && last ? Math.max(1, Math.round((last.t - first.t) / (7 * DAY))) : 1;
};

export class HighlightsService {
  build(input: {
    readonly readings: readonly ReadingRecord[];
    readonly trips: readonly TripRecord[];
    readonly now?: number;
  }): Highlight[] {
    const now = input.now ?? Date.now();
    const since = now - 30 * DAY;
    const readings = [...input.readings]
      .filter((r) => Date.parse(r.at) >= since)
      .sort((a, b) => a.at.localeCompare(b.at));
    const trips = [...input.trips]
      .filter((t) => Date.parse(t.endedAt) >= since)
      .sort((a, b) => a.endedAt.localeCompare(b.endedAt));

    const out: Highlight[] = [];
    const battery = this.battery(readings);
    if (battery) out.push(battery);
    const health = this.health(readings);
    if (health) out.push(health);
    const driving = this.driving(trips, now);
    if (driving) out.push(driving);
    const fuel = this.fuel(trips, now);
    if (fuel) out.push(fuel);
    // What needs attention first.
    const order: Record<HighlightLevel, number> = { BAD: 0, WATCH: 1, GOOD: 2 };
    return out.sort((a, b) => order[a.level] - order[b.level]);
  }

  private battery(readings: readonly ReadingRecord[]): Highlight | null {
    const points: Point[] = readings
      .filter((r) => r.restVolts !== null)
      .map((r) => ({ t: Date.parse(r.at), v: r.restVolts as number }));
    if (!enough(points)) return null;
    const { from, to } = ends(points);
    const w = weeks(points);
    const f = round(from, 1).toFixed(1);
    const t = round(to, 1).toFixed(1);
    const base = {
      key: 'BATTERY_REST' as const,
      tagAr: 'البطارية',
      tagEn: 'Battery',
      tagEg: 'البطارية',
      series: thin(points),
      unit: 'V',
    };
    if (to < HIGHLIGHT_RULES.batteryLowV) {
      return {
        ...base,
        level: 'BAD',
        textAr: `جهد البطارية وهي متوقفة وصل إلى ${t} فولت. افحصها قبل أن تخذلك في التشغيل.`,
        textEn: `Battery voltage at rest is down to ${t} V. Have it tested before it fails to start the car.`,
        textEg: `جهد البطارية وهي واقفة وصل ${t} فولت. اكشف عليها قبل ما تعطّلك.`,
      };
    }
    if (from - to >= HIGHLIGHT_RULES.batteryDropV) {
      return {
        ...base,
        level: 'WATCH',
        textAr: `جهد البطارية وهي متوقفة ينخفض منذ ${w} أسابيع — من ${f} إلى ${t} فولت. افحصها قريباً.`,
        textEn: `Battery voltage at rest has been falling for ${w} weeks — from ${f} to ${t} V. Have it checked soon.`,
        textEg: `جهد البطارية وهي واقفة نازل بقاله ${w} أسابيع — من ${f} لـ ${t} فولت. اكشف عليها قريب.`,
      };
    }
    return null;
  }

  private health(readings: readonly ReadingRecord[]): Highlight | null {
    const points: Point[] = readings
      .filter((r) => r.healthScore !== null)
      .map((r) => ({ t: Date.parse(r.at), v: r.healthScore as number }));
    if (!enough(points)) return null;
    const { from, to } = ends(points);
    const delta = Math.round(to - from);
    if (Math.abs(delta) < HIGHLIGHT_RULES.healthChange) return null;
    const up = delta > 0;
    return {
      key: 'HEALTH',
      level: up ? 'GOOD' : 'WATCH',
      tagAr: 'صحة السيارة',
      tagEn: 'Car health',
      tagEg: 'صحة العربية',
      textAr: up
        ? `صحة السيارة تحسّنت ${delta} نقطة خلال آخر ${weeks(points)} أسابيع.`
        : `صحة السيارة انخفضت ${-delta} نقطة خلال آخر ${weeks(points)} أسابيع. راجع خطة التحسين.`,
      textEn: up
        ? `Car health improved by ${delta} points over the last ${weeks(points)} weeks.`
        : `Car health dropped ${-delta} points over the last ${weeks(points)} weeks. See the improvement plan.`,
      textEg: up
        ? `صحة العربية اتحسنت ${delta} نقطة في آخر ${weeks(points)} أسابيع.`
        : `صحة العربية نزلت ${-delta} نقطة في آخر ${weeks(points)} أسابيع. شوف خطة التحسين.`,
      series: thin(points, 20, 0),
      unit: '',
    };
  }

  /** Harsh events per 100 km: the last 7 days against the 23 before. */
  private driving(trips: readonly TripRecord[], now: number): Highlight | null {
    const rated = trips.filter(
      (t) => t.drivingEvents && (t.distanceKm ?? 0) >= 2,
    );
    const split = now - 7 * DAY;
    const recent = rated.filter((t) => Date.parse(t.endedAt) >= split);
    const before = rated.filter((t) => Date.parse(t.endedAt) < split);
    if (recent.length < 2 || before.length < 2) return null;
    const rate = (ts: readonly TripRecord[]): number => {
      const km = ts.reduce((a, t) => a + (t.distanceKm ?? 0), 0);
      const ev = ts.reduce(
        (a, t) => a + (t.drivingEvents?.harshBrakes ?? 0) + (t.drivingEvents?.harshAccels ?? 0),
        0,
      );
      return km > 0 ? (ev / km) * 100 : 0;
    };
    const was = rate(before);
    const now7 = rate(recent);
    if (was <= 0) return null;
    const change = (now7 - was) / was;
    if (Math.abs(change) < HIGHLIGHT_RULES.drivingChange) return null;
    const pct = Math.round(Math.abs(change) * 100);
    const calmer = change < 0;
    return {
      key: 'DRIVING',
      level: calmer ? 'GOOD' : 'WATCH',
      tagAr: 'القيادة',
      tagEn: 'Driving',
      tagEg: 'السواقة',
      textAr: calmer
        ? `الفرملة والتسارع المفاجئ قلّا ${pct}% هذا الأسبوع مقارنة بما قبله.`
        : `الفرملة والتسارع المفاجئ زادا ${pct}% هذا الأسبوع. اترك مسافة أكبر أمامك.`,
      textEn: calmer
        ? `Harsh braking and acceleration fell ${pct}% this week compared with before.`
        : `Harsh braking and acceleration rose ${pct}% this week. Leave more room ahead.`,
      textEg: calmer
        ? `الفرملة والتسارع المفاجئ قلّوا ${pct}% الأسبوع ده عن اللي قبله.`
        : `الفرملة والتسارع المفاجئ زادوا ${pct}% الأسبوع ده. سيب مسافة أكبر قدامك.`,
      series: thin(
        rated.map((t) => ({
          t: Date.parse(t.endedAt),
          v: ((t.drivingEvents?.harshBrakes ?? 0) + (t.drivingEvents?.harshAccels ?? 0)) /
            Math.max(1, t.distanceKm ?? 1) * 100,
        })),
        20,
        1,
      ),
      unit: '/100km',
    };
  }

  /** L/100 km from the engine computer's fuel figure, first trips vs last. */
  private fuel(trips: readonly TripRecord[], now: number): Highlight | null {
    void now;
    const points: Point[] = trips
      .filter((t) => t.fuelUsedL !== null && (t.distanceKm ?? 0) >= 5)
      .map((t) => ({
        t: Date.parse(t.endedAt),
        v: ((t.fuelUsedL as number) / (t.distanceKm as number)) * 100,
      }));
    if (!enough(points)) return null;
    const { from, to } = ends(points);
    if (from <= 0) return null;
    const change = (to - from) / from;
    if (Math.abs(change) < HIGHLIGHT_RULES.fuelChange) return null;
    const better = change < 0;
    const f = round(from, 1).toFixed(1);
    const t = round(to, 1).toFixed(1);
    return {
      key: 'FUEL',
      level: better ? 'GOOD' : 'WATCH',
      tagAr: 'الوقود',
      tagEn: 'Fuel',
      tagEg: 'البنزين',
      textAr: better
        ? `الاستهلاك تحسّن من ${f} إلى ${t} لتر/100 كم.`
        : `الاستهلاك زاد من ${f} إلى ${t} لتر/100 كم. افحص فلتر الهواء وضغط الإطارات.`,
      textEn: better
        ? `Fuel use improved from ${f} to ${t} L/100 km.`
        : `Fuel use rose from ${f} to ${t} L/100 km. Check the air filter and tyre pressure.`,
      textEg: better
        ? `الاستهلاك اتحسن من ${f} لـ ${t} لتر/100 كم.`
        : `الاستهلاك زاد من ${f} لـ ${t} لتر/100 كم. شوف فلتر الهوا ونفخ الكاوتش.`,
      series: thin(points, 20, 1),
      unit: 'L/100km',
    };
  }
}
