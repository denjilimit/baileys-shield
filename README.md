<div align="center">

# 🛡️ baileys-shield

**Reliability & anti-ban layer for Baileys WhatsApp bots**

Keep your bot alive 24/7 — human-like rate limiting, automatic retry with backoff, and connection health monitoring.

[![test](https://github.com/denjilimit/baileys-shield/actions/workflows/test.yml/badge.svg)](https://github.com/denjilimit/baileys-shield/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)]()
[![types included](https://img.shields.io/badge/types-included-blue.svg)]()
[![Node >= 18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)]()

[Quick start](#-quick-start) · [Features](#-features) · [Why](#-why) · [API](#-api) · [Configuration](#%EF%B8%8F-configuration)

</div>

---

WhatsApp bans and rate-limits numbers that send too fast or too mechanically. If you run a Baileys bot, you have probably hit:

- 💀 a number **banned** after a burst of messages
- 🔌 a connection that **drops** with no graceful handling
- 🔁 messages **lost** when a send fails halfway
- 🤖 traffic so **regular** it trips spam filters

`baileys-shield` is a single drop-in layer that fixes all of it.

## ✨ Features

- 🧠 **Human-like rate limiting** — a token bucket plus randomized spacing so your traffic never looks machine-generated.
- 🔁 **Message queue with retry** — exponential / linear / fixed backoff, bounded concurrency, optional de-duplication, and priority ordering.
- 💓 **Health monitoring** — watches the connection lifecycle and automatically **pauses sending** when the number looks banned (`401`/`403`) or disconnected, resuming once it recovers.
- 🩹 **Drop-in** — wrap your existing socket with `wrap()`, or call `shield.sendMessage()` directly.
- 📊 **Observable** — `sent` / `failed` / `retry` / `health` events plus live stats counters.
- 🪶 **Zero dependencies** — lightweight, with first-class TypeScript types.
- ✅ **Tested** — comprehensive suite covering retries, backoff, pausing, dedupe, and health transitions.

## 📦 Installation

```bash
npm install baileys-shield
```

> Peer requirement: [Baileys](https://github.com/WhiskeySockets/Baileys) and Node.js 18+.

## 🚀 Quick start

### Option 1 — drop-in wrapper (easiest)

```js
const makeWASocket = require('@whiskeysockets/baileys').default;
const { createShield } = require('baileys-shield');

const sock = makeWASocket({ /* your usual Baileys config */ });

// Wrap once. Everything else keeps working exactly as before.
const safeSock = createShield(sock).wrap();

// Use it just like `sock` — sendMessage is now rate-limited, queued & protected.
await safeSock.sendMessage(jid, { text: 'Hello!' });
```

### Option 2 — explicit shield

```js
const { createShield } = require('baileys-shield');

const shield = createShield(sock, {
  rateLimit: { maxPerMinute: 20, burst: 5, jitter: true },
  queue: { retries: 3, backoff: 'exponential' },
  health: { autoPause: true },
});

shield.on('health', (state) => console.log('health:', state));
shield.on('failed', ({ jid, error }) => console.error('failed:', jid, error));

await shield.sendMessage(jid, { text: 'Hello!' });
console.log(shield.stats); // { queued, inFlight, sent, failed, retried, health }
```

## ⚙️ Configuration

Every option is optional — the defaults are sane and safe.

```js
createShield(sock, {
  rateLimit: {
    maxPerMinute: 20,   // messages per minute across all chats
    burst: 5,           // token-bucket capacity (max burst)
    jitter: true,       // randomize spacing between sends
    minDelayMs: 1500,   // minimum spacing
    maxDelayMs: 7000,   // maximum spacing
  },
  queue: {
    maxSize: 1000,      // max pending messages
    retries: 3,         // retry attempts per message
    backoff: 'exponential', // 'exponential' | 'linear' | 'fixed'
    baseDelayMs: 2000,  // base delay for backoff
    concurrency: 1,     // parallel sends in flight
    dedupe: false,      // drop duplicate jid+content
    dedupeWindowMs: 5000,
  },
  health: {
    enabled: true,      // watch connection lifecycle
    autoPause: true,    // pause sending while unhealthy
    emitEvents: true,   // emit health changes
  },
  logger: (level, message, meta) => console.log(level, message, meta),
});
```

## 🤔 Why?

Most WhatsApp bans are not random — they are triggered by **patterns**: too many messages too fast, identical timing between sends, and sending into a connection that is already degrading.

`baileys-shield` attacks all three:

1. **It slows you down like a human** (jitter + token bucket), so you do not look like a bot.
2. **It never drops a message** (queue + retry + backoff), so transient failures recover on their own.
3. **It stops before you get banned** (health monitor pauses on `401`/`403`), giving the number time to cool off.

The result: a bot that stays online and keeps delivering, even under load.

## 📚 API

### `createShield(socket, options?) → Shield`

Creates a shield for a Baileys-compatible socket. Throws if the socket has no `sendMessage`.

### `Shield`

| Member | Description |
|---|---|
| `sendMessage(jid, content, options?, priority?)` | Queue a message. Resolves with the send result, rejects on permanent failure. |
| `wrap()` | Returns a drop-in socket replacement (`sendMessage` routed through the shield). |
| `on(event, fn)` | Subscribe to `sent` / `failed` / `retry` / `health`. Returns an unsubscribe function. |
| `stats` | `{ queued, inFlight, sent, failed, retried, health }`. |
| `healthState` | Current `HealthState`. |
| `pause()` / `resume()` | Manually control sending. |
| `dispose()` | Detach listeners and clear the queue. |

### Events

```js
shield.on('sent',   ({ jid, result }) => {});
shield.on('failed', ({ jid, error, attempts }) => {});
shield.on('retry',  ({ jid, attempt, delayMs }) => {});
shield.on('health', (state, meta) => {}); // 'healthy' | 'degraded' | 'unhealthy' | 'paused'
```

## 🧪 Testing

```bash
npm test
```

## 📄 License

[MIT](LICENSE) © 2026 denjilimit

---

<div align="center">
<sub>Built for the WhatsApp bot community. If it saved your number from a ban, ⭐ the repo.</sub>
</div>