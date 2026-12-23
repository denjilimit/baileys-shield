'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { MessageQueue, resolveQueue } = require('../dist/queue.js');

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

test('delivers a message successfully', async () => {
  const calls = [];
  const sendFn = async (jid, content) => {
    calls.push({ jid, content });
    return { ok: true };
  };
  const q = new MessageQueue(sendFn, resolveQueue({ baseDelayMs: 10 }));
  const result = await q.enqueue('jid1', { text: 'hi' });
  assert.deepStrictEqual(result, { ok: true });
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(q.queued, 0);
});

test('retries a failing send then succeeds', async () => {
  let attempts = 0;
  const sendFn = async () => {
    attempts += 1;
    if (attempts < 3) throw new Error('transient');
    return { ok: true };
  };
  const retries = [];
  const q = new MessageQueue(
    sendFn,
    resolveQueue({ retries: 3, baseDelayMs: 5, backoff: 'fixed' }),
    { retry: (_item, attempt) => retries.push(attempt) }
  );
  const result = await q.enqueue('jid1', { text: 'hi' });
  assert.deepStrictEqual(result, { ok: true });
  assert.strictEqual(attempts, 3);
  assert.deepStrictEqual(retries, [1, 2]);
});

test('rejects permanently after retries are exhausted', async () => {
  let attempts = 0;
  const sendFn = async () => {
    attempts += 1;
    throw new Error('always');
  };
  const q = new MessageQueue(sendFn, resolveQueue({ retries: 2, baseDelayMs: 5, backoff: 'fixed' }));
  await assert.rejects(() => q.enqueue('jid1', { text: 'hi' }));
  assert.strictEqual(attempts, 3); // 1 initial + 2 retries
});

test('dedupe drops duplicates within the window', async () => {
  const sendFn = async () => ({ ok: true });
  const q = new MessageQueue(sendFn, resolveQueue({ dedupe: true, dedupeWindowMs: 1000, baseDelayMs: 5 }));
  await q.enqueue('jid1', { text: 'same' });
  await assert.rejects(() => q.enqueue('jid1', { text: 'same' }), /duplicate/);
});

test('higher priority messages are delivered first', async () => {
  const order = [];
  const sendFn = async (_jid, content) => {
    order.push(content.tag);
    return { ok: true };
  };
  const q = new MessageQueue(sendFn, resolveQueue({ concurrency: 1, baseDelayMs: 5 }));
  q.pause();
  const p1 = q.enqueue('a', { tag: 'low' }, undefined, 0);
  const p2 = q.enqueue('b', { tag: 'high' }, undefined, 10);
  const p3 = q.enqueue('c', { tag: 'mid' }, undefined, 5);
  q.resume();
  await Promise.all([p1, p2, p3]);
  assert.deepStrictEqual(order, ['high', 'mid', 'low']);
});

test('pause holds messages and resume processes them', async () => {
  let sent = 0;
  const sendFn = async () => {
    sent += 1;
    return { ok: true };
  };
  const q = new MessageQueue(sendFn, resolveQueue({ baseDelayMs: 5 }));
  q.pause();
  const p = q.enqueue('jid', { text: 'x' });
  await delay(30);
  assert.strictEqual(sent, 0);
  assert.strictEqual(q.queued, 1);
  q.resume();
  await p;
  assert.strictEqual(sent, 1);
});

test('queue full rejects new messages', async () => {
  let release;
  const gate = new Promise((res) => { release = res; });
  const sendFn = async () => { await gate; return { ok: true }; };
  const q = new MessageQueue(sendFn, resolveQueue({ maxSize: 1, baseDelayMs: 5 }));
  const first = q.enqueue('a', { n: 1 }); // worker picks this up and blocks on the gate
  await delay(10);
  const second = q.enqueue('b', { n: 2 }); // waits in the queue (worker busy)
  await delay(10);
  await assert.rejects(() => q.enqueue('c', { n: 3 }), /queue is full/);
  release(); // let the worker finish so pending promises settle cleanly
  await Promise.all([first, second]);
});