import {
  ShieldOptions,
  ShieldSocket,
  ShieldStats,
  HealthState,
  SendFn,
} from './types';
import { RateLimiter, resolveRateLimit } from './rateLimiter';
import { MessageQueue, resolveQueue } from './queue';
import { HealthMonitor, resolveHealth } from './health';

/** Events emitted by the {@link Shield}. */
export interface ShieldEventMap {
  /** Connection health changed. */
  health: (state: HealthState, meta?: any) => void;
  /** A message was delivered successfully. */
  sent: (info: { jid: string; result: any }) => void;
  /** A message permanently failed after all retries. */
  failed: (info: { jid: string; error: any; attempts: number }) => void;
  /** A message failed and will be retried. */
  retry: (info: { jid: string; attempt: number; delayMs: number }) => void;
}

type Listener<K extends keyof ShieldEventMap> = ShieldEventMap[K];
type AnyListener = (...args: any[]) => void;

/**
 * The reliability + anti-ban layer for a Baileys socket.
 *
 * Wrap your socket once, then send messages through `shield.sendMessage()`
 * (or use `shield.wrap()` for a drop-in replacement). Messages are spaced like
 * a human, queued with retry/backoff, and held back automatically while the
 * connection is unhealthy.
 */
export class Shield {
  private readonly socket: ShieldSocket;
  private readonly rateLimiter: RateLimiter;
  private readonly queue: MessageQueue;
  private readonly health: HealthMonitor;
  private readonly logger: NonNullable<ShieldOptions['logger']>;
  private readonly autoPause: boolean;

  private sentCount = 0;
  private failedCount = 0;
  private retriedCount = 0;

  private readonly listeners: Partial<Record<keyof ShieldEventMap, AnyListener[]>> = {};

  constructor(socket: ShieldSocket, options: ShieldOptions = {}) {
    if (!socket || typeof socket.sendMessage !== 'function') {
      throw new TypeError('baileys-shield: a socket with a sendMessage() method is required');
    }
    this.socket = socket;
    this.logger = options.logger ?? (() => {});

    const rateCfg = resolveRateLimit(options.rateLimit);
    const queueCfg = resolveQueue(options.queue);
    const healthCfg = resolveHealth(options.health);
    this.autoPause = healthCfg.autoPause;

    this.rateLimiter = new RateLimiter(rateCfg);

    // The queue calls this for every delivery attempt: rate-limit, then send.
    const sendFn: SendFn = async (jid, content, opts) => {
      await this.rateLimiter.acquire();
      return this.socket.sendMessage(jid, content, opts);
    };

    this.queue = new MessageQueue(sendFn, queueCfg, {
      retry: (item, attempt, delayMs) => {
        this.retriedCount += 1;
        this.logger('warn', `Retrying message to ${item.jid} (attempt ${attempt}) in ${delayMs}ms`);
        this.emit('retry', { jid: item.jid, attempt, delayMs });
      },
      fail: (item, error) => {
        this.failedCount += 1;
        this.logger('error', `Failed to send to ${item.jid} after ${item.attempts} attempt(s): ${describeError(error)}`);
        this.emit('failed', { jid: item.jid, error, attempts: item.attempts });
      },
      sent: (item, result) => {
        this.sentCount += 1;
        this.emit('sent', { jid: item.jid, result });
      },
    });

    this.health = new HealthMonitor(socket, healthCfg);
    this.health.onState((state) => {
      this.logger('info', `Connection health: ${state}`);
      if (this.autoPause) {
        if (state === 'unhealthy') this.queue.pause();
        else this.queue.resume();
      }
      this.emit('health', state, this.health.lastConnectionUpdate);
    });
  }

  /**
   * Send a message through the rate limiter and queue. Resolves with the
   * underlying send result, or rejects if the message permanently fails.
   */
  sendMessage(jid: string, content: any, options?: any, priority = 0): Promise<any> {
    return this.queue.enqueue(jid, content, options, priority);
  }

  /** Subscribe to a shield event. Returns a function that removes the listener. */
  on<K extends keyof ShieldEventMap>(event: K, fn: Listener<K>): () => void {
    if (!this.listeners[event]) this.listeners[event] = [];
    const arr = this.listeners[event]!;
    const wrapped = fn as AnyListener;
    arr.push(wrapped);
    return () => {
      const i = arr.indexOf(wrapped);
      if (i >= 0) arr.splice(i, 1);
    };
  }

  private emit(event: keyof ShieldEventMap, ...args: any[]): void {
    const arr = this.listeners[event];
    if (!arr) return;
    for (const fn of arr.slice()) {
      try {
        fn(...args);
      } catch {
        /* a throwing listener must not break the shield */
      }
    }
  }

  /** Counters + current health, useful for monitoring. */
  get stats(): ShieldStats {
    const q = this.queue.stats;
    return {
      queued: q.queued,
      inFlight: q.inFlight,
      sent: this.sentCount,
      failed: this.failedCount,
      retried: this.retriedCount,
      health: this.health.current,
    };
  }

  /** Current connection health state. */
  get healthState(): HealthState {
    return this.health.current;
  }

  /** Manually pause sending (health-based pausing is overridden while paused). */
  pause(): void {
    this.health.setPaused(true);
    this.queue.pause();
  }

  /** Resume sending after a manual {@link Shield.pause}. */
  resume(): void {
    this.health.setPaused(false);
    this.queue.resume();
  }

  /**
   * A drop-in replacement for the original socket. `sendMessage` is routed
   * through the shield; every other property is proxied to the original socket.
   */
  wrap(): ShieldSocket {
    const shield = this;
    return new Proxy(this.socket, {
      get(target, prop) {
        if (prop === 'sendMessage') {
          return (jid: string, content: any, options?: any) =>
            shield.sendMessage(jid, content, options);
        }
        const value = Reflect.get(target, prop);
        return typeof value === 'function' ? (value as AnyListener).bind(target) : value;
      },
    }) as ShieldSocket;
  }

  /** Detach health listeners and drop pending messages. */
  dispose(): void {
    this.health.detach();
    this.queue.clear();
  }
}

function describeError(error: any): string {
  if (error instanceof Error) return error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

/** Create a {@link Shield} for the given socket. */
export function createShield(socket: ShieldSocket, options?: ShieldOptions): Shield {
  return new Shield(socket, options);
}