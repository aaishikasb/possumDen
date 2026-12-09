'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { agentLabels } = require('./usageAgents');

function overlayState(vscode, errors, usage = { limited: false, remainingPercent: null }, roam = true) {
  const settings = vscode.workspace.getConfiguration();
  const zoom = Math.pow(1.2, settings.get('window.zoomLevel', 0));
  const motion = settings.get('workbench.reduceMotion', 'auto');
  // VS Code's classic bar is 22 CSS px. Its modern layout uses 28, or 26 in compact density.
  const modern = settings.get('workbench.experimental.modernUI', false);
  const compact = settings.get('window.density.layout') === 'compact';
  const height = modern ? (compact ? 26 : 28) : 22;
  return {
    type: 'state',
    focused: vscode.window.state.focused,
    visible: settings.get('workbench.statusBar.visible', true),
    roam,
    reducedMotion: motion === 'auto' ? null : motion === 'on',
    errors,
    usageLimited: usage.limited,
    remainingPercent: usage.remainingPercent,
    usageAgentLabel: usage.usageAgentLabel ?? agentLabels[usage.usageAgent ?? 'codex'],
    zoom,
    barHeight: height * zoom
  };
}

function createStatusPet(vscode, context, onTap, initialPreferences, launch = process.platform === 'darwin' ? spawn : null) {
  let child;
  let errors = 0;
  let usage = { limited: false, remainingPercent: null };
  let retries = 0;
  let retryTimer;
  let disposed = false;
  let { showWalkingPet, roam } = initialPreferences;

  function send(message) {
    if (child?.stdin.writable) child.stdin.write(JSON.stringify(message) + '\n');
  }

  function stop() {
    clearTimeout(retryTimer);
    if (child) {
      const running = child;
      child = undefined;
      running.stdin.end();
      running.kill();
    }
  }

  function sync() {
    if (disposed || !launch) return;
    if (!showWalkingPet) {
      stop();
      retries = 0;
      return;
    }
    const state = overlayState(vscode, errors, usage, roam);
    if (!child && (!state.focused || !state.visible)) return;
    if (!child && retries < 2) {
      const executable = path.join(context.extensionPath, 'native', 'possum-overlay');
      const targetPID = Number(process.env.VSCODE_PID) || process.ppid;
      const args = [String(targetPID), path.join(context.extensionPath, 'media', 'trail.png'), vscode.env.appRoot];
      const running = launch(executable, args, { stdio: ['pipe', 'pipe', 'pipe'] });
      child = running;
      const messages = createInterface({ input: running.stdout });
      messages.on('line', line => {
        try {
          if (running === child && JSON.parse(line).type === 'tap') onTap();
        } catch { /* Only complete overlay messages carry actions. */ }
      });
      running.stderr.on('data', chunk => console.warn('[Dave]', String(chunk).trim()));
      // A closing helper may stop reading just before a focus or diagnostics update.
      running.stdin.on('error', () => {});
      running.on('error', error => console.warn('[Dave]', error.message));
      running.once('close', () => {
        messages.close();
        if (child !== running || disposed) return;
        child = undefined;
        retries++;
        if (retries < 2) retryTimer = setTimeout(sync, 500);
        else vscode.window.showWarningMessage('Dave couldn’t appear above the status bar. Reload the VS Code window to retry, or open Dave’s habitat from the Command Palette.');
      });
    }
    send(state);
  }

  const subscriptions = [
    vscode.commands.registerCommand('possum.tap', onTap),
    vscode.window.onDidChangeWindowState(sync),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (['window.zoomLevel', 'window.density.layout', 'workbench.experimental.modernUI',
        'workbench.reduceMotion', 'workbench.statusBar.visible']
        .some(key => event.affectsConfiguration(key))) sync();
    })
  ];
  sync();
  return {
    setPreferences(next) {
      if (next.showWalkingPet === showWalkingPet && next.roam === roam) return;
      showWalkingPet = next.showWalkingPet;
      roam = next.roam;
      sync();
    },
    setErrors(count) {
      if (count === errors) return;
      errors = count;
      sync();
    },
    setUsage(next) { usage = next; sync(); },
    eat() { send({ type: 'eat' }); },
    hiss(reason) { send({ type: 'hiss', reason }); },
    dispose() {
      disposed = true;
      stop();
      for (const subscription of subscriptions) subscription.dispose();
    }
  };
}

// The desktop pet can hiss with every webview closed. afplay is included in macOS.
let player;
function playNativeHiss(extensionPath) {
  if (process.platform !== 'darwin') return Promise.resolve(false);
  if (player) player.kill();
  return new Promise(resolve => {
    const current = spawn('/usr/bin/afplay', ['-v', '0.45', path.join(extensionPath, 'media', 'hiss.wav')], { stdio: 'ignore' });
    player = current;
    current.once('error', () => resolve(false));
    current.once('close', (code, signal) => {
      if (player === current) player = undefined;
      resolve(code === 0 || Boolean(signal));
    });
  });
}

module.exports = { createStatusPet, overlayState, playNativeHiss };
