'use strict';

const { spawn } = require('node:child_process');
const os = require('node:os');

function parseCopilotUsage(result) {
  // Premium requests are Copilot's primary paid entitlement. Free plans can
  // report a zero-sized premium entitlement and meter chat or completions.
  const quotas = result?.quotaSnapshots;
  for (const key of ['premium_interactions', 'chat', 'completions']) {
    const quota = quotas?.[key];
    if (!quota) continue;
    const total = quota.entitlementRequests;
    if (quota.isUnlimitedEntitlement === true || total === -1) {
      return { limited: false, usedPercent: null };
    }
    if (total === 0) continue;
    let remaining = quota.remainingPercentage;
    if (!Number.isFinite(remaining) || remaining < 0 || remaining > 100) {
      if (!(Number.isFinite(total) && total > 0 &&
            Number.isFinite(quota.usedRequests) && quota.usedRequests >= 0)) continue;
      remaining = Math.max(0, 100 * (1 - quota.usedRequests / total));
    }
    const usedPercent = remaining === 0 ? 100 : remaining === 100 ? 0 :
      Math.max(1, Math.min(99, Math.round(100 - remaining)));
    const allowed = quota.usageAllowedWithExhaustedQuota === true || quota.overageAllowedWithExhaustedQuota === true;
    return { limited: remaining === 0 && !allowed, usedPercent };
  }
  throw new Error('GitHub Copilot did not report a usable account quota.');
}

// Copilot's SDK transport uses byte-counted JSON-RPC frames. This one-shot
// connection asks for account entitlement and never creates a chat session.
function readCopilotUsage(executable, signal, launch = spawn) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error('Quota check canceled.'));
    const child = launch(executable, ['--headless', '--no-auto-update', '--stdio'], {
      cwd: os.homedir(), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true
    });
    let buffer = Buffer.alloc(0);
    let expectedId = 1;
    let finished = false;
    const cancel = () => finish(new Error('Quota check canceled.'));
    const timer = setTimeout(() => finish(new Error('GitHub Copilot did not respond in time. Try checking again.')), 20_000);

    function finish(error, reading) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      child.stdin.end();
      child.kill();
      if (error) reject(error);
      else resolve(reading);
    }

    function send(packet) {
      const body = JSON.stringify({ jsonrpc: '2.0', ...packet });
      child.stdin.write('Content-Length: ' + Buffer.byteLength(body) + '\r\n\r\n' + body);
    }

    function receive(packet) {
      if (packet.method) {
        // The quota client implements no request handlers. Notifications need no reply.
        if (packet.id !== undefined) {
          send({ id: packet.id, error: { code: -32601, message: 'Method not supported' } });
        }
        return;
      }
      if (packet.id !== expectedId) return;
      if (packet.error) {
        if (packet.error.code === -32601) throw new Error('Update GitHub Copilot CLI to a version that supports account quota.');
        throw new Error('GitHub Copilot could not read your quota. Sign in to Copilot CLI and check again.');
      }
      if (expectedId === 1) {
        expectedId = 2;
        send({ id: 2, method: 'account.getQuota', params: {} });
      } else {
        finish(null, parseCopilotUsage(packet.result));
      }
    }

    child.stdout.on('data', chunk => {
      if (finished) return;
      buffer = Buffer.concat([buffer, chunk]);
      try {
        while (!finished) {
          const separator = buffer.indexOf('\r\n\r\n');
          if (separator < 0 && buffer.length <= 8192) return;
          if (separator < 0 || separator > 8192) throw new Error('Invalid Copilot CLI response header.');
          const match = /^Content-Length:\s*(\d+)\s*$/im.exec(buffer.toString('ascii', 0, separator));
          const length = match && Number(match[1]);
          if (!Number.isSafeInteger(length) || length < 1 || length > 1024 * 1024) {
            throw new Error('Invalid Copilot CLI response size.');
          }
          const offset = separator + 4;
          if (buffer.length < offset + length) return;
          const packet = JSON.parse(buffer.toString('utf8', offset, offset + length));
          buffer = buffer.subarray(offset + length);
          receive(packet);
        }
      } catch (error) {
        finish(error instanceof SyntaxError ? new Error('GitHub Copilot returned an invalid quota response.') : error);
      }
    });
    const disconnected = () => finish(new Error('GitHub Copilot CLI disconnected before reporting usage. Update the CLI and check again.'));
    child.stdout.on('error', disconnected);
    child.stdin.on('error', disconnected);
    child.once('error', () => finish(new Error('Could not launch GitHub Copilot CLI. Install it and sign in, then check again.')));
    child.once('close', disconnected);
    signal.addEventListener('abort', cancel, { once: true });
    send({ id: 1, method: 'connect', params: {} });
  });
}

module.exports = { parseCopilotUsage, readCopilotUsage };
