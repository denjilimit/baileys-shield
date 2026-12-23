'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const { createShield, Shield } = require('../dist/index.js');

const fastRate = { jitter: false, maxPerMinute: 100000, burst: 100 };

function mockSocket(sendImpl) {
  return {
    ev: new EventEmitter(),
    sendMessage: sendImpl || (async () => ({ id: 'm1' })),
    user: { id: 'bot' },
  };
}

test('throws if no valid socket is provided', () => {
  assert.throws(() => createShield(null), /sendMessage/);
  assert.throws(() => createShield({}), /sendMessage/);
});

test('sendMessage delivers through the underlying socket', async () => {
  const calls = [];
  const sock = mockSocket(async (jid, content) => {
    calls.push({ jid, content });
    return { id: 'm1' };
  });
  const shield = createShield(sock, { rateLimit: fastRate });
  const result = await shield.sendMessage('jid1', { text: 'hello' });
  assert.deepStrictEqual(result, { id: 'm1' });
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(shield.stats.sent, 1);
});

test('emits sent events', async () => {
  const sock = mockSocket();
  const shield = createShield(sock, { rateLimit: fastRate });
  const seen = [];
  shield.on('sent', (info) => seen.push(info.jid));
  await shield.sendMessage('jid1', { text: 'x' });
  assert.deepStrictEqual(seen, ['jid1']);
});

test('retries then reports failure and rejects', async () => {
  let attempts = 0;
  const sock = mockSocket(async () => {
    attempts += 1;
    throw new Error('boom');
  });
  const shield = createShield(sock, {
    rateLimit: fastRate,
    queue: { retries: 2, baseDelayMs: 5, backoff: 'fixed' },
  });
  const retryAttempts = [];
  shield.on('retry', (info) => retryAttempts.push(info.attempt));
  await assert.rejects(() => shield.sendMessage('jid1', { text: 'x' }));
  assert.strictEqual(attempts, 3);
  assert.deepStrictEqual(retryAttempts, [1, 2]);
  assert.strictEqual(shield.stats.failed, 1);
});

test('holds messages while unhealthy and delivers after recovery', async () => {
  let sent = 0;
  const sock = mockSocket(async () => {
    sent += 1;
    return { id: 'm' };
  });
  const shield = createShield(sock, { rateLimit: fastRate });
  sock.ev.emit('connection.update', {
    connection: 'close',
    lastDisconnect: { error: { output: { statusCode: 403 } } },
  });
  assert.strictEqual(shield.healthState, 'unhealthy');
  const p = shield.sendMessage('jid1', { text: 'x' });
  await new Promise((r) => setTimeout(r, 30));
  assert.strictEqual(sent, 0); // held back by auto-pause
  assert.strictEqual(shield.stats.queued, 1);
  sock.ev.emit('connection.update', { connection: 'open' });
  await p;
  assert.strictEqual(sent, 1);
  assert.strictEqual(shield.healthState, 'healthy');
});

test('wrap() routes sendMessage through the shield and proxies the rest', async () => {
  const calls = [];
  const sock = mockSocket(async (_jid, content) => {
    calls.push(content);
    return { id: 'm' };
  });
  const shield = createShield(sock, { rateLimit: fastRate });
  const wrapped = shield.wrap();
  await wrapped.sendMessage('jid1', { text: 'via wrap' });
  assert.strictEqual(calls.length, 1);
  assert.ok(wrapped.ev instanceof EventEmitter); // other props proxied
});

test('dispose detaches and clears', async () => {
  const sock = mockSocket(async () => ({ id: 'm' }));
  const shield = createShield(sock, { rateLimit: fastRate });
  shield.dispose();
  assert.strictEqual(shield.stats.queued, 0);
});