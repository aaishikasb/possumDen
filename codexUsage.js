'use strict';

const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');



function parseCodexUsage(result) {
  const snapshot = result?.rateLimitsByLimitId?.codex ?? result?.rateLimits;
  if (!snapshot || (snapshot.limitId && snapshot.limitId !== 'codex')) {
    throw new Error('Codex did not return a main account quota.');
  }
  const percentages = [snapshot.primary?.usedPercent, snapshot.secondary?.usedPercent]
    .filter(value => Number.isFinite(value) && value >= 0);
  const highest = percentages.length ? Math.max(...percentages) : null;
  let usedPercent = highest;
  if (highest >= 100) usedPercent = 100;
  else if (highest > 0) usedPercent = Math.min(99, Math.max(1, Math.round(highest)));

  if (snapshot.rateLimitReachedType || snapshot.spendControlReached === true) return { limited: true, usedPercent };
  if (snapshot.credits?.unlimited || snapshot.credits?.hasCredits) return { limited: false, usedPercent };
  if (highest !== null) return { limited: highest >= 100, usedPercent };
  if (snapshot.spendControlReached === false || snapshot.individualLimit?.remainingPercent > 0) {
    return { limited: false, usedPercent };
  }
  throw new Error('Codex did not return a usable account quota.');
}

function findCodex(vscode) {
  const binary = process.platform === 'win32' ? 'codex.exe' : 'codex';
  const extension = vscode.extensions.getExtension('openai.chatgpt');
  const platform = { darwin: 'macos', win32: 'windows', linux: 'linux' }[process.platform];
  const arch = { arm64: 'aarch64', x64: 'x86_64' }[process.arch];
  const paths = [];
  if (extension && platform && arch) {
    paths.push(path.join(extension.extensionPath, 'bin', platform + '-' + arch, binary));
  }
  if (process.platform === 'darwin') {
    paths.push('/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex',
      '/Applications/Codex.app/Contents/Resources/codex');
  }
  return require('./cliPaths').findCli(vscode, 'codex', paths);
}

// One short-lived stdio connection. Only initialize and read the signed-in account's quota.
function readCodexUsage(executable, signal, launch = spawn) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error('Quota check canceled.'));
    const child = launch(executable, ['app-server'], {
      cwd: os.homedir(), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true
    });
    const lines = createInterface({ input: child.stdout });
    const cancel = () => finish(new Error('Quota check canceled.'));
    const timer = setTimeout(() => finish(new Error('Codex did not respond in time. Try checking again.')), 20_000);
    let finished = false;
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
    const send = packet => child.stdin.write(JSON.stringify(packet) + '\n');
    signal.addEventListener('abort', cancel, { once: true });
    child.on('error', () => finish(new Error('Could not start the Codex app server.')));
    child.stdin.on('error', () => finish(new Error('The connection to Codex closed.')));
    child.once('close', () => finish(new Error('Codex closed before reporting its quota.')));
    lines.on('line', line => {
      let response;
      try { response = JSON.parse(line); } catch { return; }
      if (finished || (response?.id !== 1 && response?.id !== 2)) return;
      if (response.error) return finish(new Error('Codex could not read its quota. Check your Codex sign-in and connection, then try again.'));
      if (response.id === 1) {
        send({ method: 'initialized' });
        send({ id: 2, method: 'account/rateLimits/read', params: { excludeResetCreditDetails: true } });
      } else {
        try { finish(null, parseCodexUsage(response.result)); }
        catch (error) { finish(error); }
      }
    });
    send({ id: 1, method: 'initialize', params: {
      clientInfo: { name: 'possum_den', title: 'Dave the Possum', version: require('./package.json').version }, capabilities: null
    } });
  });
}

module.exports = { parseCodexUsage, readCodexUsage, findCodex };
