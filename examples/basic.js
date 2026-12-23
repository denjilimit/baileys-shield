'use strict';
/**
 * baileys-shield — basic usage example.
 *
 * This example uses a fake socket so you can run it without a real WhatsApp
 * connection: `node examples/basic.js`
 *
 * To use with a real Baileys socket, see the README quick start.
 */
const { createShield } = require('../dist/index.js');

// --- A minimal fake socket that mimics the parts of Baileys we use ---------
const { EventEmitter } = require('node:events');
function makeFakeSocket() {
  return {
    ev: new EventEmitter(),
    user: { id: '12345@s.whatsapp.net' },
    async sendMessage(jid, content) {
      // Simulate a transient failure on the first attempt to showcase retry.
      if (!makeFakeSocket._failedOnce) {
        makeFakeSocket._failedOnce = true;
        throw new Error('simulated transient failure');
      }
      console.log(`[socket] sent to ${jid}:`, content);
      return { id: 'FAKE_MSG_ID', from: 'me', body: content };
    },
  };
}

async function main() {
  const sock = makeFakeSocket();

  const shield = createShield(sock, {
    rateLimit: { maxPerMinute: 1000, burst: 10, jitter: false },
    queue: { retries: 3, backoff: 'fixed', baseDelayMs: 50 },
    logger: (level, msg) => console.log(`[${level}]`, msg),
  });

  shield.on('sent', ({ jid }) => console.log('✅ delivered to', jid));
  shield.on('retry', ({ attempt, delayMs }) => console.log(`🔁 retry #${attempt} in ${delayMs}ms`));
  shield.on('health', (state) => console.log('💓 health:', state));

  // Simulate the connection dropping and recovering.
  sock.ev.emit('connection.update', { connection: 'open' });

  const result = await shield.sendMessage('6281234567890@s.whatsapp.net', {
    text: 'Hello from baileys-shield! 🛡️',
  });

  console.log('Result:', result);
  console.log('Stats:', shield.stats);

  shield.dispose();
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});