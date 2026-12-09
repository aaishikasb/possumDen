'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { parseClaudeUsage, readClaudeUsage } = require('../claudeUsage');

function quota(five, seven, other = {}) {
  return { rate_limits_available: true, rate_limits: { five_hour: five, seven_day: seven, ...other } };
}

test('Claude reads account-wide windows and uses reported exhaustion separately from precise display', () => {
  assert.deepEqual(parseClaudeUsage(quota({ utilization: 15 }, { utilization: 65 })), { limited: false, usedPercent: 65 });
  assert.deepEqual(parseClaudeUsage(quota({ utilization: 99, utilization_precise: 99.9 })), { limited: false, usedPercent: 99 });
  assert.deepEqual(parseClaudeUsage(quota(null, { utilization: 100, utilization_precise: 99.8 })), { limited: true, usedPercent: 100 });
  assert.deepEqual(parseClaudeUsage(quota({ utilization: 0 }, null, { seven_day_opus: { utilization: 100 } })), { limited: false, usedPercent: 0 });
  assert.deepEqual(parseClaudeUsage(quota({ utilization: 100 }, null, { extra_usage: { is_enabled: true, utilization: 20 } })), { limited: false, usedPercent: 100 });
  assert.deepEqual(parseClaudeUsage(quota({ utilization: 100 }, null, { extra_usage: { is_enabled: true, monthly_limit: 10, used_credits: 10 } })), { limited: true, usedPercent: 100 });
  assert.deepEqual(parseClaudeUsage(quota({ utilization: 100, resets_at: '2020-01-01T00:00:00Z' }, { utilization: 5 })), { limited: false, usedPercent: 5 });
  assert.throws(() => parseClaudeUsage({ rate_limits_available: false }), /sign in/);
  assert.throws(() => parseClaudeUsage(quota({ utilization: null }, { utilization: -2 })), /no current/);
});

function processFixture(response) {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
    killed: false, kill() { this.killed = true; }
  });
  const requests = [];
  child.stdin.on('data', data => {
    const frame = JSON.parse(data);
    requests.push(frame);
    if (!response) return;
    queueMicrotask(() => child.stdout.write(JSON.stringify({
      type: 'control_response', response: { request_id: frame.request_id, ...response(frame.request.subtype) }
    }) + '\n'));
  });
  return { child, requests, launch: (_file, args) => {
    assert.ok(args.includes('--safe-mode'));
    assert.ok(args.includes('--no-session-persistence'));
    return child;
  } };
}

test('reads structured Claude usage with two control messages and closes the process', async () => {
  const { child, launch, requests } = processFixture(subtype => ({
    subtype: 'success', response: subtype === 'initialize' ? { claude_code_version: '2.1.261' } : quota({ utilization: 25 })
  }));
  const reading = await readClaudeUsage(new AbortController().signal, { executable: '/claude', launch });
  assert.deepEqual(reading, { limited: false, usedPercent: 25 });
  assert.deepEqual(requests.map(frame => [frame.type, frame.request]), [
    ['control_request', { subtype: 'initialize' }],
    ['control_request', { subtype: 'get_usage', skip_behaviors: true }]
  ]);
  assert.equal(child.killed, true);
});

test('handles older Claude versions, unsupported plans and cancellation without a fabricated reading', async () => {
  const unsupported = processFixture(subtype => subtype === 'initialize'
    ? { subtype: 'success', response: { claude_code_version: '2.1.337' } } : { subtype: 'error', error: 'unknown control request subtype' });
  await assert.rejects(readClaudeUsage(new AbortController().signal, { executable: '/claude', launch: unsupported.launch }), /Update Claude Code/);
  const old = processFixture();
  const pending = readClaudeUsage(new AbortController().signal, { executable: '/claude', launch: old.launch });
  old.child.stderr.write("error: unknown option '--safe-mode'");
  old.child.emit('close', 1);
  await assert.rejects(pending, /Update Claude Code/);
  const beforeQuotaOnly = processFixture(() => ({ subtype: 'success', response: { claude_code_version: '2.1.260' } }));
  await assert.rejects(readClaudeUsage(new AbortController().signal, { executable: '/claude', launch: beforeQuotaOnly.launch }), /Update Claude Code/);
  assert.deepEqual(beforeQuotaOnly.requests.map(frame => frame.request.subtype), ['initialize']);
  const unauth = processFixture(subtype => ({ subtype: 'success',
    response: subtype === 'initialize' ? { claude_code_version: '2.1.337' } : { rate_limits_available: false } }));
  await assert.rejects(readClaudeUsage(new AbortController().signal, { executable: '/claude', launch: unauth.launch }), /sign in/);
  const controller = new AbortController(), delayed = processFixture();
  const canceled = readClaudeUsage(controller.signal, { executable: '/claude', launch: delayed.launch });
  controller.abort();
  await assert.rejects(canceled, /canceled/);
  assert.equal(delayed.child.killed, true);
});
