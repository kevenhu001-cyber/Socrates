// @ts-check
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { installHttpListenerWatchdog } from '../src/boot/lifecycle.js';
import { shutdownPubsub } from '../src/lib/pubsub.js';

after(async () => {
  await shutdownPubsub();
});

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function close(server) {
  return new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test('HTTP listener watchdog stays quiet while the port accepts local connections', async () => {
  const server = http.createServer((req, res) => res.end('ok'));
  const port = await listen(server);
  const exits = [];
  const stop = installHttpListenerWatchdog(server, port, {
    intervalMs: 10,
    probeTimeoutMs: 100,
    failureThreshold: 2,
    exit: (code) => exits.push(code),
  });

  await delay(55);
  stop();
  await close(server);
  assert.deepEqual(exits, []);
});

test('HTTP listener watchdog terminates the process after repeated local probe failures', async () => {
  const server = http.createServer((req, res) => res.end('ok'));
  const port = await listen(server);
  const exits = [];
  const stop = installHttpListenerWatchdog(server, port, {
    intervalMs: 10,
    probeTimeoutMs: 100,
    failureThreshold: 2,
    exit: (code) => exits.push(code),
  });

  await close(server);
  for (let i = 0; i < 30 && exits.length === 0; i += 1) await delay(10);
  stop();
  assert.deepEqual(exits, [1]);
});
