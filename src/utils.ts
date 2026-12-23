/** Resolve after `ms` milliseconds. */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Clamp `n` into the inclusive range `[min, max]`. */
export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

let counter = 0;
/** Monotonic, collision-resistant id generator (good enough for queue items). */
export function uid(prefix = 'msg'): string {
  counter += 1;
  return `${prefix}_${Date.now().toString(36)}_${counter.toString(36)}`;
}

/** Standard-normal random variable via the Box–Muller transform. */
export function gaussian(): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

/**
 * A delay clustered around `mean` with the given `spread`, clamped to
 * `[min, max]`. Used to space outgoing messages like a human would.
 */
export function jitterDelay(mean: number, spread: number, min: number, max: number): number {
  const value = mean + gaussian() * spread;
  return Math.round(clamp(value, min, max));
}