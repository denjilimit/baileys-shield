import { HealthOptions, HealthState, ShieldSocket } from './types';

export interface ResolvedHealth {
  enabled: boolean;
  autoPause: boolean;
  emitEvents: boolean;
}

/** Merge user options with sensible, safe defaults. */
export function resolveHealth(opts: HealthOptions = {}): ResolvedHealth {
  return {
    enabled: opts.enabled ?? true,
    autoPause: opts.autoPause ?? true,
    emitEvents: opts.emitEvents ?? true,
  };
}

export type HealthListener = (state: HealthState, meta?: any) => void;

/**
 * Watches the underlying socket's connection lifecycle and reports an overall
 * health state. It subscribes to Baileys' `connection.update` event and maps
 * disconnect reasons (including 401/403 "logged out / banned") to a state.
 */
export class HealthMonitor {
  private state: HealthState = 'healthy';
  private readonly cfg: ResolvedHealth;
  private readonly socket: ShieldSocket;
  private readonly listeners: HealthListener[] = [];
  private externalPause = false;
  private lastUpdate: any = null;
  private boundHandler?: (update: any) => void;

  constructor(socket: ShieldSocket, cfg: ResolvedHealth = resolveHealth()) {
    this.socket = socket;
    this.cfg = cfg;
    if (this.cfg.enabled) this.attach();
  }

  private attach(): void {
    const ev = this.socket?.ev;
    if (!ev || typeof ev.on !== 'function') return;
    this.boundHandler = (update: any) => {
      this.lastUpdate = update;
      this.evaluate(update);
    };
    ev.on('connection.update', this.boundHandler);
  }

  /** Detach from the socket events (call on teardown). */
  detach(): void {
    if (this.boundHandler && this.socket?.ev?.off) {
      this.socket.ev.off('connection.update', this.boundHandler);
    }
    this.boundHandler = undefined;
  }

  private evaluate(update: any): void {
    const connection = update?.connection as string | undefined;
    const lastDisconnect = update?.lastDisconnect;
    let next: HealthState = this.state;

    if (connection === 'connecting' || connection === 'reconnecting') {
      next = 'degraded';
    } else if (connection === 'open' || connection === 'connected') {
      next = 'healthy';
    } else if (connection === 'close' || connection === 'lost') {
      const code = lastDisconnect?.error?.output?.statusCode as number | undefined;
      // 401/403 usually mean the number was logged out or banned.
      if (code === 401 || code === 403) {
        next = 'unhealthy';
      } else {
        next = 'degraded';
      }
    }

    if (next !== this.state) {
      this.setState(next, { connection, lastDisconnect });
    }
  }

  private setState(next: HealthState, meta?: any): void {
    this.state = next;
    if (this.cfg.emitEvents) {
      for (const fn of this.listeners) fn(next, meta);
    }
  }

  /** Subscribe to health state changes. */
  onState(fn: HealthListener): void {
    this.listeners.push(fn);
  }

  /** Remove a previously registered listener. */
  offState(fn: HealthListener): void {
    const i = this.listeners.indexOf(fn);
    if (i >= 0) this.listeners.splice(i, 1);
  }

  get current(): HealthState {
    return this.state;
  }

  /** Externally pause/resume sending (independent of connection health). */
  setPaused(paused: boolean): void {
    this.externalPause = paused;
  }

  /** Whether sending should currently proceed. */
  canSend(): boolean {
    if (this.externalPause) return false;
    if (!this.cfg.autoPause) return true;
    return this.state !== 'unhealthy';
  }

  get lastConnectionUpdate(): any {
    return this.lastUpdate;
  }
}