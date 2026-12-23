/**
 * baileys-shield — reliability & anti-ban layer for Baileys WhatsApp bots.
 *
 * @packageDocumentation
 */
export { Shield, createShield } from './shield';
export type { ShieldEventMap } from './shield';
export { RateLimiter, resolveRateLimit } from './rateLimiter';
export type { ResolvedRateLimit } from './rateLimiter';
export { MessageQueue, resolveQueue } from './queue';
export type { ResolvedQueue, QueueListeners, QueueStats } from './queue';
export { HealthMonitor, resolveHealth } from './health';
export type { ResolvedHealth, HealthListener } from './health';
export * from './types';