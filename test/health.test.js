'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const { HealthMonitor, resolveHealth } = require('../dist/health.js');

function mockSocket() {
  return { ev: new EventEmitter(), sendMessage: async () => ({}) };
}

test('starts healthy and allows sending', () => {
  const hm = new HealthMonitor(mockSocket(), resolveHealth({}));
  assert.strictEqual(hm.current, 'healthy');
  assert.strictEqual(hm.canSend(), true);
});

test('maps connection lifecycle to health states', () => {
  const sock = mockSocket();
  const hm = new HealthMonitor(sock, resolveHealth({}));
  sock.ev.emit('connection.update', { connection: 'connecting' });
  assert.strictEqual(hm.current, 'degraded');
  sock.ev.emit('connection.update', { connection: 'open' });
  assert.strictEqual(hm.current, 'healthy');
  sock.ev.emit('connection.update', {
    connection: 'close',
    lastDisconnect: { error: { output: { statusCode: 403 } } },
  });
  assert.strictEqual(hm.current, 'unhealthy');
  assert.strictEqual(hm.canSend(), false); // autoPause kicks in
});

test('non-auth disconnect is degraded, not unhealthy', () => {
  const sock = mockSocket();
  const hm = new HealthMonitor(sock, resolveHealth({}));
  const states = [];
  hm.onState((s) => states.push(s));
  sock.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 410 } } } });
  assert.strictEqual(hm.current, 'degraded');
  assert.deepStrictEqual(states, ['degraded']);
});

test('external pause overrides health', () => {
  const hm = new HealthMonitor(mockSocket(), resolveHealth({}));
  assert.strictEqual(hm.canSend(), true);
  hm.setPaused(true);
  assert.strictEqual(hm.canSend(), false);
  hm.setPaused(false);
  assert.strictEqual(hm.canSend(), true);
});

test('detach stops listening', () => {
  const sock = mockSocket();
  const hm = new HealthMonitor(sock, resolveHealth({}));
  hm.detach();
  const states = [];
  hm.onState((s) => states.push(s));
  sock.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 403 } } } });
  assert.deepStrictEqual(states, []); // handler detached -> no state change events
  assert.strictEqual(hm.current, 'healthy');
});