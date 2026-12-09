'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { parseCopilotUsage, readCopilotUsage } = require('../copilotUsage');

test('reads the main Copilot entitlement, free-plan quotas, overage and unlimited access', () => {
  const read = quota => parseCopilotUsage({ quotaSnapshots: { premium_interactions: quota } });
  assert.deepEqual(read({ remainingPercentage: 63.7 }), { usedPercent: 36, limited: false });
  assert.deepEqual(read({ remainingPercentage: 0.2 }), { usedPercent: 99, limited: false });
  assert.deepEqual(read({ remainingPercentage: 0 }), { usedPercent: 100, limited: true });
  for (const flag of ['overageAllowedWithExhaustedQuota', 'usageAllowedWithExhaustedQuota']) {
    assert.deepEqual(read({ remainingPercentage: 0, [flag]: true }), { usedPercent: 100, limited: false });
  }
  assert.deepEqual(read({ entitlementRequests: -1, remainingPercentage: 100 }), { usedPercent: null, limited: false });
  assert.deepEqual(read({ isUnlimitedEntitlement: true }), { usedPercent: null, limited: false });
  assert.deepEqual(parseCopilotUsage({ quotaSnapshots: {
    premium_interactions: { entitlementRequests: 0, remainingPercentage: 0 },
    chat: { entitlementRequests: 100, usedRequests: 10 }, completions: { remainingPercentage: 1 }
  } }), { usedPercent: 10, limited: false });
  assert.throws(() => read({ remainingPercentage: null }), /usable account quota/);
});

test('Copilot uses only server-level connect and getQuota with fragmented byte-counted frames', async () => {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  let killed = false;
  child.kill = () => { killed = true; };
  const sent = [];
  child.stdin.on('data', chunk => sent.push(JSON.parse(chunk.toString().split('\r\n\r\n')[1])));
  function frame(packet) {
    const data = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...packet }));
    return Buffer.concat([Buffer.from('Content-Length: ' + data.length + '\r\n\r\n'), data]);
  }
  const pending = readCopilotUsage('/copilot', new AbortController().signal, (exe, args) => {
    assert.equal(exe, '/copilot');
    assert.deepEqual(args, ['--headless', '--no-auto-update', '--stdio']);
    return child;
  });
  const packets = Buffer.concat([
    frame({ method: 'example.notification', params: { text: 'ç' } }),
    frame({ id: 1, result: { protocolVersion: 4 } }),
    frame({ id: 2, result: { quotaSnapshots: { premium_interactions: { remainingPercentage: 31 } } } })
  ]);
  for (let i = 0; i < packets.length; i += 7) child.stdout.write(packets.subarray(i, i + 7));
  assert.deepEqual(await pending, { usedPercent: 69, limited: false });
  assert.deepEqual(sent.map(({ method, params }) => [method, params]), [['connect', {}], ['account.getQuota', {}]]);
  assert.ok(killed);
});

test('canceling the Copilot check closes the process without requesting a model', async () => {
  const controller = new AbortController();
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  let killed = false;
  child.kill = () => { killed = true; };
  const pending = readCopilotUsage('/copilot', controller.signal, () => child);
  controller.abort();
  await assert.rejects(pending, /canceled/);
  assert.ok(killed);
});
