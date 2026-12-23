/**
 * Minimal structural interface for a Baileys (or compatible) WhatsApp socket.
 *
 * `baileys-shield` only depends on the members listed here, so any object that
 * provides them will work. You do NOT need to import Baileys types — pass your
 * existing socket and it will satisfy this interface structurally.
 */
export interface ShieldSocket {
  /** Baileys send API. Returns a promise resolving to the sent message. */
  sendMessage(jid: string, content: any, options?: any): Promise<any>;
  /** Baileys event emitter (used for connection.update, etc.). */
  ev: {
    on(type: string, fn: (...args: any[]) => void): any;
    off?(type: string, fn: (...args: any[]) => void): any;
    removeAllListeners?(type: string): any;
    listenerCount?(type: string): number;
  };
  /** Underlying websocket (optional, for introspection). */
  ws?: { readyState?: number; close?: () => void } | null;
  /** Close the connection (optional). */
  end?: (error?: Error) => void;
  /** Logged-in user info (optional). */
  user?: { id?: string } | null;
}

/** Overall connection health as seen by the shield. */
export type HealthState = 'healthy' | 'degraded' | 'unhealthy' | 'paused';

export interface RateLimitOptions {
  /** Maximum messages per minute across all chats. Default: `20`. */
  maxPerMinute?: number;
  /** Token-bucket capacity (max burst). Default: `5`. */
  burst?: number;
  /** Add human-like randomised spacing between sends. Default: `true`. */
  jitter?: boolean;
  /** Minimum spacing (ms) between sends when jitter is enabled. Default: `1500`. */
  minDelayMs?: number;
  /** Maximum spacing (ms) between sends when jitter is enabled. Default: `7000`. */
  maxDelayMs?: number;
}

export interface QueueOptions {
  /** Maximum pending messages before new ones are rejected. Default: `1000`. */
  maxSize?: number;
  /** Retry attempts for a failed send before giving up. Default: `3`. */
  retries?: number;
  /** Backoff strategy used between retries. Default: `'exponential'`. */
  backoff?: 'linear' | 'exponential' | 'fixed';
  /** Base delay (ms) used to compute the first retry backoff. Default: `2000`. */
  baseDelayMs?: number;
  /** How many sends may be in flight at once. Default: `1`. */
  concurrency?: number;
  /** Drop duplicate messages (same jid + content) inside the dedupe window. Default: `false`. */
  dedupe?: boolean;
  /** Time window (ms) for deduplication. Default: `5000`. */
  dedupeWindowMs?: number;
}

export interface HealthOptions {
  /** Enable connection health monitoring. Default: `true`. */
  enabled?: boolean;
  /** Pause sending automatically while the connection is unhealthy. Default: `true`. */
  autoPause?: boolean;
  /** Emit health state changes to listeners. Default: `true`. */
  emitEvents?: boolean;
}

export interface ShieldOptions {
  rateLimit?: RateLimitOptions;
  queue?: QueueOptions;
  health?: HealthOptions;
  /** Optional logger invoked for retry / failure / health events. */
  logger?: (level: 'info' | 'warn' | 'error', message: string, meta?: any) => void;
}

/** Internal representation of a queued message. */
export interface QueueItem {
  id: string;
  jid: string;
  content: any;
  options?: any;
  priority: number;
  attempts: number;
  enqueuedAt: number;
  resolve: (value: any) => void;
  reject: (reason?: any) => void;
}

/** Snapshot of shield counters, useful for monitoring dashboards. */
export interface ShieldStats {
  queued: number;
  inFlight: number;
  sent: number;
  failed: number;
  retried: number;
  health: HealthState;
}

/** The actual send function the queue invokes (rate limiting is applied by the caller). */
export type SendFn = (jid: string, content: any, options?: any) => Promise<any>;