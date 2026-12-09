'use strict';

function labelReason(label = '') {
  if (/\b(tests?|pytest|jest|vitest|mocha)\b/i.test(label)) return 'test';
  if (/\b(lint|eslint|clippy|type-?check)\b/i.test(label)) return 'lint';
  if (/\b(build|rebuild|compile|tsc)\b/i.test(label)) return 'build';
}

function commandReason(line) {
  // A compound command has only one final exit status. Don't attribute it
  // to an earlier test or build that may have succeeded.
  if (!line || /[;&|\r\n]/.test(line)) return;
  const words = line.trim().match(/"[^"]*"|'[^']*'|[^\s]+/g) || [];
  const plain = words.map(word => word.replace(/^["']|["']$/g, '').toLowerCase());
  while (plain[0] === 'env' || /^\w+=/.test(plain[0])) plain.shift();
  let command = plain.shift()?.split(/[\\/]/).pop().replace(/\.(exe|cmd|bat)$/, '');
  if (command === 'npx' || command === 'bunx' ||
      (['npm', 'pnpm', 'yarn'].includes(command) && /^(exec|dlx)$/.test(plain[0])) ||
      (command === 'uv' && plain[0] === 'run')) {
    if (!['npx', 'bunx'].includes(command)) plain.shift();
    while (['--yes', '-y', '--'].includes(plain[0])) plain.shift();
    command = plain.shift();
  }
  const [action, target] = plain;
  if (['npm', 'pnpm', 'yarn', 'bun'].includes(command)) {
    const script = action === 'run' || action === 'run-script' ? target : action;
    const match = /^(tests?|build|rebuild|compile|lint|type-?check)(?:[:.-]|$)/.exec(script);
    if (match) return labelReason(match[1]);
  }
  if (['pytest', 'jest', 'vitest', 'mocha', 'ctest'].includes(command)) return 'test';
  if (command === 'node' && action === '--test') return 'test';
  if (/^python(?:3(?:\.\d+)?)?$/.test(command) && action === '-m') {
    if (['pytest', 'unittest'].includes(target)) return 'test';
    if (target === 'build') return 'build';
  }
  if (['go', 'cargo', 'dotnet', 'deno', 'mvn', 'mvnw', 'gradle', 'gradlew', 'make', 'playwright'].includes(command)) {
    if (action === 'test') return 'test';
    if (['lint', 'clippy', 'check', 'vet'].includes(action)) return 'lint';
    if (['build', 'compile', 'package'].includes(action)) return 'build';
  }
  if (['eslint', 'mypy', 'pylint', 'stylelint'].includes(command) ||
      (command === 'ruff' && action === 'check')) return 'lint';
  if (command === 'tsc') return plain.includes('--noemit') ? 'lint' : 'build';
  if ((command === 'cmake' && action === '--build') ||
      (command === 'make' && action === undefined) ||
      (['next', 'vite'].includes(command) && action === 'build')) return 'build';
}

function taskReason(task) {
  if (task.group?.id === 'test') return 'test';
  if (['build', 'rebuild'].includes(task.group?.id)) return 'build';
  const label = labelReason(task.definition?.script) || labelReason(task.name);
  if (label) return label;
  const run = task.execution;
  if (!run) return;
  if (run.commandLine) return commandReason(run.commandLine);
  const value = arg => typeof arg === 'string' ? arg : arg?.value;
  const words = [value(run.process || run.command), ...(run.args || []).map(value)];
  return commandReason(words.filter(Boolean).map(word => /\s/.test(word) ? '"' + word + '"' : word).join(' '));
}

function isFailure(code) {
  // Shells commonly use 130 for Ctrl+C and 143 for termination.
  return Number.isInteger(code) && ![0, 130, 143].includes(code);
}

function registerHabitat(vscode, context, getHtml, { createStatusPet, playNativeHiss, createCodeSignals, watchAgentUsage, createPreferences }) {
  const { window, commands, tasks, languages } = vscode;
  const clients = new Set();
  const taskTerminals = new WeakSet();
  const totals = { test: 0, build: 0, lint: 0, design: 0 };
  const history = [];
  const errorsPerUri = new Map();
  let errors = 0;
  let usageLimited = false;
  let remainingPercent = null;
  let usageAgent, usageAgentLabel, usageError, usageStatus;
  let monitor;
  let pet;
  let settings;
  let soundRevision = 0;
  let pending;
  let nextId = 1;
  let panel;

  const preferences = createPreferences(vscode, context, next => {
    if (settings && settings.playHissSound !== next.playHissSound) soundRevision++;
    settings = next;
    pet?.setPreferences(settings);
    monitor?.configure(settings);
    sync();
  });
  settings = preferences.snapshot();

  function countErrors(uri, diagnostics) {
    const key = uri.toString();
    const count = diagnostics.filter(item => item.severity === vscode.DiagnosticSeverity.Error).length;
    errors += count - (errorsPerUri.get(key) || 0);
    if (count) errorsPerUri.set(key, count);
    else errorsPerUri.delete(key);
  }
  for (const [uri, diagnostics] of languages.getDiagnostics()) countErrors(uri, diagnostics);

  function isVisible(client) {
    return client.ready && client.surface.visible;
  }

  async function sound() {
    if (!settings.playHissSound || usageLimited) return;
    const revision = soundRevision;
    const candidates = [...clients].filter(isVisible);
    const played = await playNativeHiss(context.extensionPath);
    if (played || !settings.playHissSound || usageLimited || revision !== soundRevision) return;
    const available = candidates.filter(client => clients.has(client) && isVisible(client));
    const speaker = available.find(client => client.surface.active) || available[0];
    await speaker?.surface.webview.postMessage({ type: 'sound' });
  }

  pet = createStatusPet(vscode, context, () => {
    if (usageLimited) return;
    pet.hiss('tap');
    for (const client of clients) {
      if (isVisible(client)) client.surface.webview.postMessage({ type: 'hiss', reason: 'tap', audible: false });
    }
    return sound();
  }, settings);
  pet.setErrors(errors);

  function sync(targets = [...clients]) {
    const visible = targets.filter(isVisible);
    if (!visible.length) return;
    const state = { type: 'state', errors, muted: !settings.playHissSound, settings, usageLimited, remainingPercent, usageAgent, usageAgentLabel, usageError, usageStatus, totals: { ...totals }, history: history.slice() };
    const event = pending;
    pending = undefined;
    const reactions = [];
    for (const client of visible) {
      const { surface } = client;
      const webview = surface.webview;
      for (const [key, reply] of client.settingReplies) {
        if (reply.sending) continue;
        reply.sending = true;
        // A hidden webview may miss a save acknowledgement. Keep it for the
        // next ready/visibility event and deliver it before the fresh settings.
        webview.postMessage(reply.message).then(delivered => {
          if (delivered && client.settingReplies.get(key) === reply) client.settingReplies.delete(key);
          reply.sending = false;
        }, () => { reply.sending = false; });
      }
      webview.postMessage(state);
      if (event) {
        reactions.push(webview.postMessage({ type: 'hiss', ...event, audible: false }));
      }
    }
    if (event) {
      // Closing a view while the message crosses the host boundary can drop it.
      Promise.allSettled(reactions).then(results => {
        if (!usageLimited && history[0] === event && !results.some(result => result.value === true)) pending = event;
      });
    }
  }

  function record(reason, rule) {
    if (!reason) return;
    if (!usageLimited) pet.hiss(reason);
    totals[reason]++;
    const event = { id: nextId++, reason, at: Date.now() };
    if (rule) event.rule = rule;
    pending = usageLimited ? undefined : event;
    history.unshift(event);
    if (history.length > 20) history.pop();
    sync();
    void sound();
  }

  function attach(surface) {
    const client = { surface, ready: false, settingReplies: new Map() };
    clients.add(client);
    surface.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')]
    };
    const receive = surface.webview.onDidReceiveMessage(async message => {
      if (message?.type === 'ready') {
        client.ready = true;
        sync([client]);
      } else if (message?.type === 'refreshUsage') {
        await monitor.refresh();
        if (clients.has(client)) sync([client]);
      } else if (message?.type === 'openProblems') {
        commands.executeCommand('workbench.actions.view.problems');
      } else if (message?.type === 'openSettings') {
        await commands.executeCommand('workbench.action.openSettings', '@ext:' + context.extension.id);
      } else if (message?.type === 'setSetting') {
        const { key, value } = message;
        let result;
        try {
          const saved = await preferences.update(key, value);
          result = { type: 'settingResult', key, ok: true, value: saved[key] };
        } catch (error) {
          result = { type: 'settingResult', key, ok: false, message: error.message };
        }
        if (clients.has(client)) {
          client.settingReplies.set(key, { message: result, sending: false });
          sync([client]);
        }
      }
    });
    const onVisibility = surface.onDidChangeVisibility || surface.onDidChangeViewState;
    const visibility = onVisibility.call(surface, () => sync([client]));
    const lifetime = surface.onDidDispose(() => {
      clients.delete(client);
      receive.dispose();
      visibility.dispose();
      lifetime.dispose();
      if (panel === surface) panel = undefined;
    });
    surface.webview.html = getHtml(surface.webview, context.extensionUri, vscode);
  }

  function openSettingsDemo() {
    if (panel) return panel.reveal();
    panel = window.createWebviewPanel('possum.panel', 'Dave the Possum: Settings and Demo', vscode.ViewColumn.Active, {});
    panel.iconPath = vscode.Uri.joinPath(context.extensionUri, 'media', 'icon.png');
    attach(panel);
  }

  monitor = watchAgentUsage(vscode, settings, usage => {
    const sourceChanged = usage.usageAgent !== usageAgent;
    const meterChanged = sourceChanged || usage.limited !== usageLimited || usage.remainingPercent !== remainingPercent;
    if (!meterChanged && usageError === usage.usageError && usageStatus === usage.usageStatus) return;
    if (sourceChanged || usage.limited !== usageLimited) {
      pending = undefined;
      soundRevision++;
    }
    usageLimited = usage.limited;
    remainingPercent = usage.remainingPercent;
    usageAgent = usage.usageAgent;
    usageAgentLabel = usage.usageAgentLabel;
    usageError = usage.usageError;
    usageStatus = usage.usageStatus;
    if (meterChanged) pet.setUsage(usage);
    sync();
  });

  context.subscriptions.push(
    pet,
    preferences,
    createCodeSignals(vscode, {
      onDesign: rule => record('design', rule),
      onEat: () => {
        if (errors || usageLimited) return;
        pet.eat();
        for (const client of clients) {
          if (isVisible(client)) client.surface.webview.postMessage({ type: 'eat' });
        }
      }
    }),
    monitor,
    window.registerWebviewViewProvider('possum.habitat', { resolveWebviewView: attach }),
    commands.registerCommand('possum.open', () => commands.executeCommand('possum.habitat.focus')),
    commands.registerCommand('possum.toggleSound', () => preferences.update('playHissSound', !settings.playHissSound)),
    commands.registerCommand('possum.openSettingsDemo', openSettingsDemo),
    commands.registerCommand('possum.openPanel', openSettingsDemo),
    { dispose: () => panel?.dispose() },
    languages.onDidChangeDiagnostics(({ uris }) => {
      const previous = errors;
      for (const uri of uris) countErrors(uri, languages.getDiagnostics(uri));
      if (errors !== previous) {
        pet.setErrors(errors);
        sync();
      }
    }),
    tasks.onDidStartTaskProcess(({ processId }) => {
      // Task terminals can also emit shell execution events. Match the actual
      // terminal so independent commands with the same label still count.
      for (const terminal of window.terminals) {
        terminal.processId.then(id => {
          if (id === processId) taskTerminals.add(terminal);
        });
      }
    }),
    tasks.onDidEndTaskProcess(({ execution, exitCode }) => {
      if (isFailure(exitCode)) record(taskReason(execution.task));
    }),
    window.onDidEndTerminalShellExecution(async ({ execution, exitCode, terminal }) => {
      if (!isFailure(exitCode)) return;
      const reason = commandReason(execution.commandLine.value);
      if (!reason) return;
      await terminal.processId;
      if (!taskTerminals.has(terminal)) record(reason);
    })
  );
}

function activate(context) {
  registerHabitat(require('vscode'), context, require('./webview').getHtml, {
    ...require('./statusPet'),
    createCodeSignals: require('./signals').createCodeSignals,
    watchAgentUsage: require('./agentUsage').watchAgentUsage,
    createPreferences: require('./preferences').createPreferences
  });
}

module.exports = { activate, registerHabitat, commandReason, taskReason, isFailure };
