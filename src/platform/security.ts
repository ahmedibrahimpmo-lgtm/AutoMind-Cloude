/**
 * src/platform/security.ts
 * REQ-SEC-001: Security Services (middleware diagram: Auth, Encryption,
 * IDS/IPS).
 *
 * Honest scope statement, so nobody oversells this:
 *   - Auth:        already enforced in middleware/auth.ts (bearer + roles).
 *   - Encryption:  transport TLS is TERMINATED BY THE PLATFORM (Cloud Run /
 *                  Cloud Functions serve HTTPS). At-rest encryption is
 *                  Firestore's default. This file adds neither, and claims
 *                  neither.
 *   - IDS/IPS:     implemented here, honestly scoped as in-process:
 *       RateLimiter        - token bucket per caller, throttles floods.
 *       IntrusionDetector  - repeated auth failures from one IP => block.
 *     Both are PER-INSTANCE in-memory state. Behind a load balancer with
 *     N instances, a determined attacker gets N budgets. That is a real
 *     limitation; the fix (shared store) is a repository swap, and the
 *     interfaces below already allow it.
 */

export interface RateDecision {
  readonly allowed: boolean;
  readonly retryAfterSeconds: number;
}

/** Token bucket: capacity per window, refilled continuously. */
export class RateLimiter {
  private readonly buckets = new Map<
    string,
    { tokens: number; updatedAt: number }
  >();

  constructor(
    private readonly capacityPerMinute: number = Number.parseInt(
      process.env.RATE_LIMIT_PER_MINUTE ?? '120',
      10,
    ),
  ) {}

  check(key: string): RateDecision {
    const now = Date.now();
    const refillPerMs = this.capacityPerMinute / 60_000;

    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { tokens: this.capacityPerMinute, updatedAt: now };
      this.buckets.set(key, bucket);
    }

    bucket.tokens = Math.min(
      this.capacityPerMinute,
      bucket.tokens + (now - bucket.updatedAt) * refillPerMs,
    );
    bucket.updatedAt = now;

    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      return { allowed: true, retryAfterSeconds: 0 };
    }
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((1 - bucket.tokens) / refillPerMs / 1000),
    };
  }
}

/**
 * IPS-lite: N auth failures from one IP inside the window => the IP is
 * blocked for the cooldown. Successful auth clears the counter.
 */
export class IntrusionDetector {
  private readonly failures = new Map<string, number[]>();
  private readonly blockedUntil = new Map<string, number>();

  constructor(
    private readonly maxFailures: number = Number.parseInt(
      process.env.IDS_MAX_AUTH_FAILURES ?? '10',
      10,
    ),
    private readonly windowMs: number = 60_000,
    private readonly blockMs: number = 15 * 60_000,
  ) {}

  isBlocked(ip: string): boolean {
    const until = this.blockedUntil.get(ip);
    if (until === undefined) return false;
    if (Date.now() >= until) {
      this.blockedUntil.delete(ip);
      this.failures.delete(ip);
      return false;
    }
    return true;
  }

  reportAuthFailure(ip: string): void {
    const now = Date.now();
    const list = (this.failures.get(ip) ?? []).filter(
      (t) => now - t < this.windowMs,
    );
    list.push(now);
    this.failures.set(ip, list);
    if (list.length >= this.maxFailures) {
      this.blockedUntil.set(ip, now + this.blockMs);
    }
  }

  reportAuthSuccess(ip: string): void {
    this.failures.delete(ip);
  }

  get blockedCount(): number {
    return this.blockedUntil.size;
  }
}
