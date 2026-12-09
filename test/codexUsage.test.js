'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { parseCodexUsage, readCodexUsage } = require('../codexUsage');

test('reads the highest valid main window independently of credits and hard limits', () => {
  const usage = (p, s, extra) => ({ rateLimits: {
    limitId: 'codex', primary: { usedPercent: p }, secondary: { usedPercent: s }, ...extra
  } });
  const check = (result, limited, usedPercent) => assert.deepEqual(parseCodexUsage(result), { limited, usedPercent });
  check(usage(99.9, 35), false, 99);
  check(usage(16, 47.7), false, 48);
  check(usage(0.2, 0), false, 1);
  check(usage(0, 0), false, 0);
  check(usage(100, 35), true, 100);
  check(usage(35, 105), true, 100);
  check(usage(100, 35, { credits: { hasCredits: true } }), false, 100);
  check(usage(-3, 27), false, 27);
  check(usage(0, 0, { rateLimitReachedType: 'workspace_member_usage_limit_reached' }), true, 0);
  check(usage(undefined, Infinity, { spendControlReached: true }), true, null);
  check(usage(-5, null, { credits: { unlimited: true } }), false, null);
  check(usage(null, NaN, { spendControlReached: false }), false, null);
  check(usage('0', undefined, { individualLimit: { remainingPercent: 84 } }), false, null);
  check({ rateLimits: usage(100, 100).rateLimits, rateLimitsByLimitId: {
    codex: usage(2, 3).rateLimits, other: usage(100, 100).rateLimits
  } }, false, 3);
  assert.throws(() => parseCodexUsage({ rateLimits: { limitId: 'other' } }));
  assert.throws(() => parseCodexUsage(usage(-3, undefined)));
  assert.throws(() => parseCodexUsage({ rateLimits: { rateLimitReachedType: null } }));
});

test('stdio client initializes, reads only rate limits, and closes its helper', async () => {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  let closed = false;
  child.kill = () => { closed = true; };
  const requests = [];
  child.stdin.on('data', data => {
    const packet = JSON.parse(data);
    requests.push(packet.method);
    if (!packet.id) return;
    const result = packet.id === 1 ? {} : { rateLimits: { primary: { usedPercent: 100 } } };
    queueMicrotask(() => child.stdout.write(JSON.stringify({ id: packet.id, result }) + '\n'));
  });
  assert.deepEqual(await readCodexUsage('codex', new AbortController().signal, () => child), { limited: true, usedPercent: 100 });
  assert.deepEqual(requests, ['initialize', 'initialized', 'account/rateLimits/read']);
  assert.equal(closed, true);
});
