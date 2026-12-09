'use strict';

const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { createInterface } = require('node:readline');
const { findCli } = require('./cliPaths');

const upgrade = 'Update Claude Code to 2.1.261 or later with “claude update”, or update its VS Code extension, then check usage again.';
const signIn = 'Open Claude Code and sign in to a claude.ai plan that reports subscription usage, then check again.';
const validPercent = value => Number.isFinite(value) && value >= 0;

function parseClaudeUsage(result, now = Date.now()) {
  if (result?.rate_limits_available === false) throw new Error(signIn);
  const limits = result?.rate_limits;
  const windows = [limits?.five_hour, limits?.seven_day].filter(window =>
    validPercent(window?.utilization) && !(Date.parse(window.resets_at) <= now));
  if (!windows.length) throw new Error('Claude Code returned no current five-hour or weekly usage window. Check /usage in Claude Code and try again.');
  const used = Math.max(...windows.map(window => {
    // Claude specifies utilization as authoritative for exhaustion. Its more
    // precise display value can remain just below 100 for an exhausted window.
    if (window.utilization >= 100) return 100;
    const value = validPercent(window.utilization_precise) ? window.utilization_precise : window.utilization;
    return value === 0 ? 0 : Math.max(1, Math.min(99, Math.round(value)));
  }));
  const extra = limits.extra_usage;
  const extraSpent = validPercent(extra?.utilization) && extra.utilization >= 100;
  const budgetSpent = Number.isFinite(extra?.monthly_limit) && Number.isFinite(extra?.used_credits) && extra.used_credits >= extra.monthly_limit;
  const extraEnabled = extra?.is_enabled === true && !extraSpent && !budgetSpent;
  return { limited: !extraEnabled && windows.some(window => window.utilization >= 100), usedPercent: used };
}

function findClaude(vscode) {
  const binary = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const extension = vscode.extensions.getExtension('anthropic.claude-code');
  const candidates = [];
  if (extension) {
    const resources = path.join(extension.extensionPath, 'resources');
    candidates.push(path.join(resources, 'native-binary', binary),
      path.join(resources, 'native-binaries', process.platform + '-' + process.arch, binary));
  }
  return findCli(vscode, 'claude', candidates);
}

function readClaudeUsage(signal, { executable, launch = spawn } = {}) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error('Claude Code usage check canceled.'));
    const file = executable || findClaude(require('vscode'));
    if (!file) return reject(new Error('Install Claude Code or its VS Code extension, then check Claude Code usage again.'));

    // Only control messages are sent. Safe mode skips hooks, plugins and local
    // project configuration; skip_behaviors avoids reading conversations.
    const child = launch(file, ['--print', '--safe-mode', '--no-session-persistence', '--tools', '',
      '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'], {
      cwd: os.homedir(), env: { ...process.env, DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1' },
      stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true
    });
    const lines = createInterface({ input: child.stdout });
    const initId = randomUUID(), usageId = randomUUID();
    let finished = false, oldBinary = false;
    const cancel = () => finish(new Error('Claude Code usage check canceled.'));
    const timer = setTimeout(() => finish(new Error('Claude Code did not report usage in time. Check your connection and retry.')), 20_000);
    function finish(error, reading) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      lines.close();
      child.stdin.end();
      child.kill();
      if (error) reject(error);
      else resolve(reading);
    }
    function send(id, request) {
      child.stdin.write(JSON.stringify({ type: 'control_request', request_id: id, request }) + '\n');
    }
    function requestUsage(version) {
      if (finished) return;
      const match = /^(\d+)\.(\d+)\.(\d+)\b/.exec(version);
      if (!match) return finish(new Error(upgrade));
      const [major, minor, patch] = match.slice(1).map(Number);
      // Older get_usage implementations silently ignore skip_behaviors and
      // scan a week of local session transcripts. Never invoke those.
      if (major < 2 || (major === 2 && (minor < 1 || (minor === 1 && patch < 261)))) return finish(new Error(upgrade));
      send(usageId, { subtype: 'get_usage', skip_behaviors: true });
    }
    signal.addEventListener('abort', cancel, { once: true });
    child.on('error', () => finish(new Error('Claude Code could not start. Check the local installation and try again.')));
    child.stdin.on('error', () => { /* A CLI that exits before reading stdin reports its result on close. */ });
    child.stderr.on('data', chunk => {
      if (/unknown option.*--safe-mode/i.test(String(chunk))) oldBinary = true;
    });
    child.once('close', () => finish(new Error(oldBinary ? upgrade : 'Claude Code closed before reporting usage. Check /usage in Claude Code and try again.')));
    lines.on('line', line => {
      let message;
      try { message = JSON.parse(line); } catch { return; }
      const reply = message?.response;
      if (finished || message?.type !== 'control_response' || ![initId, usageId].includes(reply?.request_id)) return;
      if (reply.subtype === 'error') {
        const unavailable = /unknown|unrecognized|unsupported|not supported|not implemented/i.test(reply.error);
        return finish(new Error(unavailable ? upgrade : 'Claude Code could not read subscription usage. Check /usage in Claude Code and try again.'));
      }
      if (reply.subtype !== 'success') return;
      if (reply.request_id === initId) {
        if (reply.response?.claude_code_version) requestUsage(reply.response.claude_code_version);
        else execFile(file, ['--version'], { cwd: os.homedir(), signal, timeout: 5000, windowsHide: true }, (error, stdout) => {
          if (error) finish(new Error('Claude Code could not report its version. Check the local installation and retry.'));
          else requestUsage(stdout.trim());
        });
      } else {
        try { finish(null, parseClaudeUsage(reply.response)); }
        catch (error) { finish(error); }
      }
    });
    send(initId, { subtype: 'initialize' });
  });
}

module.exports = { parseClaudeUsage, readClaudeUsage };
