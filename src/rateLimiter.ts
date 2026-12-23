import { RateLimitOptions } from './types';
import { sleep, jitterDelay } from './utils';

export interface ResolvedRateLimit {
  maxPerMinute: number;
  burst: number;
  jitter: boolean;
  minDelayMs: number;
  maxDelayMs: number;
}

/** Merge user options with sensible, safe defaults. */
export function resolveRateLimit(opts: RateLimitOptions = {}): ResolvedRateLimit {
  return {
    maxPerMinute: opts.maxPerMinute ?? 20,
    burst: opts.burst ?? 5,
    jitter: opts.jitter ?? true,
    minDelayMs: opts.minDelayMs ?? 1500,
    maxDelayMs: opts.maxDelayMs ?? 7000,
  };
}

/**
 * Token-bucket rate limiter with optional human-like jitter.
 *
 * Tokens refill at `maxPerMinute / 60` per second up to a capacity of `burst`.
 * Every send consumes one token. When jitter is enabled, consecutive sends are
 * also spaced by a randomised delay so traffic does not look machine-generated.
 */
export class RateLimiter {
  private tokens: number;
  private lastRefill: number;
  private lastSendAt = 0;
  private readonly cfg: ResolvedRateLimit;

  constructor(cfg: ResolvedRateLimit = resolveRateLimit()) {
    this.cfg = cfg;
    this.tokens = cfg.burst;
    this.lastRefill = Date.now();
  }

  private refill(): void {
    const now = Date.now();
    const elapsedSec = (now - this.lastRefill) / 1000;
    const perSec = this.cfg.maxPerMinute / 60;
    this.tokens = Math.min(this.cfg.burst, this.tokens + elapsedSec * perSec);
    this.lastRefill = now;
  }

  /** Resolves once this send is allowed to proceed (spacing + token available). */
  async acquire(): Promise<void> {
    // 1) Human-like spacing between consecutive sends.
    if (this.cfg.jitter && this.lastSendAt > 0) {
      const mean = (this.cfg.minDelayMs + this.cfg.maxDelayMs) / 2;
      const spread = (this.cfg.maxDelayMs - this.cfg.minDelayMs) / 4;
      const delay = jitterDelay(mean, spread, this.cfg.minDelayMs, this.cfg.maxDelayMs);
      const since = Date.now() - this.lastSendAt;
      if (since < delay) {
        await sleep(delay - since);
      }
    }

    // 2) Token bucket: wait until a token is available.
    for (;;) {
      this.refill();
      if (this.tokens >= 1) {
        this.tokens -= 1;
        break;
      }
      const perSec = this.cfg.maxPerMinute / 60;
      const waitMs = Math.ceil(((1 - this.tokens) / perSec) * 1000);
      await sleep(Math.max(50, waitMs));
    }

    this.lastSendAt = Date.now();
  }

  /** Current token balance (fractional), useful for diagnostics. */
  get available(): number {
    this.refill();
    return this.tokens;
  }
}