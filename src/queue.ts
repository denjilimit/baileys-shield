import { QueueOptions, QueueItem, SendFn } from './types';
import { uid } from './utils';

export interface ResolvedQueue {
  maxSize: number;
  retries: number;
  backoff: 'linear' | 'exponential' | 'fixed';
  baseDelayMs: number;
  concurrency: number;
  dedupe: boolean;
  dedupeWindowMs: number;
}

/** Merge user options with sensible, safe defaults. */
export function resolveQueue(opts: QueueOptions = {}): ResolvedQueue {
  return {
    maxSize: opts.maxSize ?? 1000,
    retries: opts.retries ?? 3,
    backoff: opts.backoff ?? 'exponential',
    baseDelayMs: opts.baseDelayMs ?? 2000,
    concurrency: opts.concurrency ?? 1,
    dedupe: opts.dedupe ?? false,
    dedupeWindowMs: opts.dedupeWindowMs ?? 5000,
  };
}

export interface QueueStats {
  queued: number;
  inFlight: number;
}

export interface QueueListeners {
  change?: (stats: QueueStats) => void;
  retry?: (item: QueueItem, attempt: number, delayMs: number) => void;
  fail?: (item: QueueItem, error: any) => void;
  sent?: (item: QueueItem, result: any) => void;
}

/**
 * A small priority message queue with retry/backoff, bounded concurrency and
 * optional de-duplication.
 *
 * The queue is transport-agnostic: it calls the injected `sendFn` for every
 * delivery attempt. `baileys-shield` wires a rate-limited send into it, but the
 * queue itself has no WhatsApp dependency (handy for testing).
 */
export class MessageQueue {
  private readonly sendFn: SendFn;
  private readonly cfg: ResolvedQueue;
  private items: QueueItem[] = [];
  private inFlight = 0;
  private paused = false;
  private readonly dedupeMap = new Map<string, number>();
  private readonly listeners: QueueListeners;

  constructor(sendFn: SendFn, cfg: ResolvedQueue = resolveQueue(), listeners: QueueListeners = {}) {
    this.sendFn = sendFn;
    this.cfg = cfg;
    this.listeners = listeners;
  }

  get queued(): number {
    return this.items.length;
  }

  get pending(): number {
    return this.inFlight;
  }

  get stats(): QueueStats {
    return { queued: this.items.length, inFlight: this.inFlight };
  }

  /** Pause picking up new items (in-flight work is allowed to finish). */
  pause(): void {
    this.paused = true;
  }

  /** Resume processing. */
  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.kick();
  }

  get isPaused(): boolean {
    return this.paused;
  }

  /**
   * Enqueue a message. Resolves with the send result once delivered, or rejects
   * if it permanently fails (or is dropped by dedupe / queue-full).
   */
  enqueue(jid: string, content: any, options?: any, priority = 0): Promise<any> {
    if (this.items.length >= this.cfg.maxSize) {
      return Promise.reject(new Error('baileys-shield: queue is full'));
    }

    if (this.cfg.dedupe) {
      const key = this.dedupeKey(jid, content);
      const last = this.dedupeMap.get(key);
      if (last !== undefined && Date.now() - last < this.cfg.dedupeWindowMs) {
        return Promise.reject(new Error('baileys-shield: duplicate dropped'));
      }
      this.dedupeMap.set(key, Date.now());
    }

    return new Promise((resolve, reject) => {
      const item: QueueItem = {
        id: uid(),
        jid,
        content,
        options,
        priority,
        attempts: 0,
        enqueuedAt: Date.now(),
        resolve,
        reject,
      };
      this.insertSorted(item);
      this.emitChange();
      this.kick();
    });
  }

  /** Drop all pending items (in-flight work continues). */
  clear(): number {
    const dropped = this.items.splice(0);
    for (const item of dropped) item.reject(new Error('baileys-shield: queue cleared'));
    this.emitChange();
    return dropped.length;
  }

  // --- internals -----------------------------------------------------------

  private insertSorted(item: QueueItem): void {
    // Higher priority first; FIFO within the same priority.
    let i = this.items.length;
    while (i > 0 && this.items[i - 1].priority < item.priority) i -= 1;
    this.items.splice(i, 0, item);
  }

  private dedupeKey(jid: string, content: any): string {
    let hash: string;
    try {
      hash = JSON.stringify(content);
    } catch {
      hash = String(content);
    }
    return `${jid}|${hash}`;
  }

  private emitChange(): void {
    this.listeners.change?.(this.stats);
  }

  private kick(): void {
    if (this.paused) return;
    while (this.inFlight < this.cfg.concurrency && this.items.length > 0) {
      const item = this.items.shift()!;
      this.inFlight += 1;
      this.emitChange();
      void this.runItem(item);
    }
  }

  private async runItem(item: QueueItem): Promise<void> {
    item.attempts += 1;
    try {
      const result = await this.sendFn(item.jid, item.content, item.options);
      this.inFlight -= 1;
      this.emitChange();
      this.listeners.sent?.(item, result);
      item.resolve(result);
    } catch (error) {
      if (item.attempts <= this.cfg.retries) {
        const delay = this.backoffDelay(item.attempts);
        this.listeners.retry?.(item, item.attempts, delay);
        // Release the worker slot, then re-queue after the backoff delay.
        this.inFlight -= 1;
        this.emitChange();
        setTimeout(() => {
          this.insertSorted(item);
          this.emitChange();
          this.kick();
        }, delay);
      } else {
        this.inFlight -= 1;
        this.emitChange();
        this.listeners.fail?.(item, error);
        item.reject(error);
      }
    }
    this.kick();
  }

  private backoffDelay(attempt: number): number {
    switch (this.cfg.backoff) {
      case 'fixed':
        return this.cfg.baseDelayMs;
      case 'linear':
        return this.cfg.baseDelayMs * attempt;
      case 'exponential':
      default:
        return this.cfg.baseDelayMs * Math.pow(2, attempt - 1);
    }
  }
}