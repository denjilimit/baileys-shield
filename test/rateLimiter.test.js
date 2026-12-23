'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { RateLimiter, resolveRateLimit } = require('../dist/rateLimiter.js');

test('allows a burst then throttles to the configured rate', async () => {
  // 60/min => 1 token per second, burst of 1.
  const rl = new RateLimiter(resolveRateLimit({ maxPerMinute: 60, burst: 1, jitter: false }));
  const t0 = Date.now();
  await rl.acquire(); // consumes the single available token -> fast
  await rl.acquire(); // must wait ~1s for a token to refill
  const elapsed = Date.now() - t0;
  assert.ok(elapsed >= 500, `expected a throttle delay, got ${elapsed}ms`);
});

test('available() reflects consumed tokens', async () => {
  const rl = new RateLimiter(resolveRateLimit({ maxPerMinute: 6000, burst: 3, jitter: false }));
  assert.ok(rl.available <= 3);
  await rl.acquire();
  assert.ok(rl.available < 3);
});

test('jitter spacing delays consecutive sends', async () => {
  const rl = new RateLimiter(
    resolveRateLimit({ maxPerMinute: 100000, burst: 100, jitter: true, minDelayMs: 120, maxDelayMs: 200 })
  );
  const t0 = Date.now();
  await rl.acquire();
  await rl.acquire();
  const elapsed = Date.now() - t0;
  // two sends spaced by >= minDelayMs-ish; generous lower bound
  assert.ok(elapsed >= 80, `expected jitter spacing, got ${elapsed}ms`);
});