'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { commandReason, taskReason, isFailure, registerHabitat } = require('../extension');

test('recognizes common test, build and lint commands without matching unrelated arguments', () => {
  const examples = [
    ['npm test', 'test'], ['pnpm run test:unit', 'test'], ['node --test', 'test'],
    ['CI=1 npx --yes vitest run', 'test'], ['python3 -m unittest', 'test'],
    ['"/opt/My Tools/bin/cargo" test', 'test'], ['uv run pytest', 'test'],
    ['npm.cmd run build', 'build'], ['pnpm exec vite build', 'build'], ['npm run build:test', 'build'],
    ['cmake --build out', 'build'], ['dotnet build', 'build'],
    ['yarn lint', 'lint'], ['ruff check .', 'lint'], ['tsc --noEmit', 'lint'],
    ['git show build', undefined], ['npm install jest', undefined],
    ['node print.js --test', undefined], ['npm test && echo done', undefined]
  ];
  for (const [line, expected] of examples) assert.equal(commandReason(line), expected, line);
});

test('task groups take precedence while scripts and underlying commands cover ungrouped tasks', () => {
  assert.equal(taskReason({ group: { id: 'test' }, name: 'Build fixtures' }), 'test');
  assert.equal(taskReason({ group: { id: 'rebuild' }, name: 'Assemble' }), 'build');
  assert.equal(taskReason({ definition: { script: 'lint:ci' } }), 'lint');
  assert.equal(taskReason({ name: 'Verify', execution: { process: '/opt/My Bin/node', args: ['--test'] } }), 'test');
  assert.equal(taskReason({ name: 'Verify', execution: { commandLine: 'go test ./...' } }), 'test');
  assert.equal(taskReason({ name: 'Preview website' }), undefined);
  for (const exitCode of [0, undefined, 130, 143]) assert.equal(isFailure(exitCode), false);
  assert.equal(isFailure(1), true);
});

function emitter() {
  const listeners = new Set();
  return {
    listen(callback) {
      listeners.add(callback);
      return { dispose: () => listeners.delete(callback) };
    },
    fire(event) { return Promise.all([...listeners].map(callback => callback(event))); }
  };
}

function surface() {
  const receive = emitter(), visibility = emitter(), close = emitter();
  const messages = [];
  return {
    visible: true, messages, receive, visibility,
    webview: {
      onDidReceiveMessage: receive.listen,
      postMessage: async message => { messages.push(message); return true; }
    },
    onDidChangeVisibility: visibility.listen,
    onDidDispose: close.listen,
    dispose: close.fire
  };
}

test('the walking pet and habitats share errors and reactions, with one sound per event', async () => {
  const sidebar = surface(), panel = surface();
  const commands = new Map(), diagnostics = new Map([['file:a', [{ severity: 0 }, { severity: 1 }]]]);
  const invokedCommands = [];
  let settings = { showWalkingPet: true, roam: true, trackAgentUsage: true, usageAgent: 'codex', playHissSound: true, nativeOverlay: true };
  let externalEdit;
  const diagnosticChange = emitter(), taskStart = emitter(), taskEnd = emitter(), shellEnd = emitter();
  const taskTerminal = { processId: Promise.resolve(1234) }, shell = { processId: Promise.resolve(5678) };
  const petHisses = [], petErrors = [], petSettings = [];
  let tap, signals, setUsage, nativePlays = 0, nativeAvailable = false;
  const readings = [];
  let snacks = 0;
  let resolveSidebar;
  registerHabitat({
    commands: {
      registerCommand: (id, callback) => commands.set(id, callback),
      executeCommand: (id, ...args) => { invokedCommands.push([id, ...args]); return commands.get(id)?.(...args); }
    },
    languages: {
      getDiagnostics: uri => uri ? diagnostics.get(uri) || [] : [...diagnostics],
      onDidChangeDiagnostics: diagnosticChange.listen
    },
    window: {
      terminals: [taskTerminal, shell],
      registerWebviewViewProvider: (id, provider) => { resolveSidebar = provider.resolveWebviewView; },
      createWebviewPanel: () => panel,
      onDidEndTerminalShellExecution: shellEnd.listen
    },
    tasks: { onDidStartTaskProcess: taskStart.listen, onDidEndTaskProcess: taskEnd.listen },
    Uri: { joinPath: (...parts) => parts.join('/') },
    DiagnosticSeverity: { Error: 0 }, ViewColumn: { Active: -1 }
  }, {
    subscriptions: [], extensionUri: '/extension', extension: { id: 'aaishika.possumden' }
  }, () => '<html></html>', {
    createPreferences(_, context, onChange) {
      externalEdit = changes => { settings = { ...settings, ...changes }; onChange(settings); };
      return {
        snapshot: () => settings, dispose() {},
        async update(key, value) {
          if (key === 'roam') throw new Error('Open VS Code Settings to change the workspace override.');
          externalEdit({ [key]: value });
          return settings;
        }
      };
    },
    createStatusPet(vscode, context, onTap, initialPreferences) {
      tap = onTap;
      petSettings.push(initialPreferences);
      return {
        hiss: reason => petHisses.push(reason), setErrors: count => petErrors.push(count),
        setUsage: value => readings.push(value), setPreferences: value => petSettings.push(value),
        eat: () => snacks++, dispose() {}
      };
    },
    createCodeSignals(_, callbacks) { signals = callbacks; return { dispose() {} }; },
    watchAgentUsage(_, current, callback) {
      setUsage = reading => callback({ usageAgent: current.usageAgent, usageAgentLabel: 'Codex', usageError: null, ...reading });
      return { configure() {}, refresh() {}, dispose() {} };
    },
    async playNativeHiss() { nativePlays++; return nativeAvailable; }
  });

  const run = (label, exitCode) => taskEnd.fire({ execution: { task: { name: label } }, exitCode });
  const state = view => view.messages.filter(message => message.type === 'state').at(-1);
  const hisses = view => view.messages.filter(message => message.type === 'hiss');
  const sounds = () => [...sidebar.messages, ...panel.messages].filter(message => message.type === 'sound').length;
  assert.deepEqual(petErrors, [1]);
  assert.deepEqual(petSettings, [settings]);
  taskStart.fire({ processId: 1234 });
  run('Build', 1);
  shellEnd.fire({ execution: { commandLine: { value: 'npm run build' } }, exitCode: 1, terminal: taskTerminal });
  await Promise.resolve();
  resolveSidebar(sidebar);
  sidebar.receive.fire({ type: 'ready' });
  assert.equal(state(sidebar).errors, 1);
  assert.equal(state(sidebar).remainingPercent, null);
  assert.equal(hisses(sidebar)[0].reason, 'build');
  assert.equal(hisses(sidebar)[0].audible, false);
  assert.equal(sounds(), 0);
  commands.get('possum.openSettingsDemo')();
  panel.receive.fire({ type: 'ready' });
  assert.equal(state(panel).history.length, 1);
  assert.equal(hisses(panel).length, 0);
  setUsage({ limited: false, remainingPercent: 100 });
  setUsage({ limited: false, remainingPercent: 37 });
  setUsage({ limited: false, remainingPercent: 37 });
  assert.deepEqual(readings.map(reading => reading.remainingPercent), [100, 37]);
  assert.equal(state(panel).remainingPercent, 37);
  assert.equal(state(sidebar).remainingPercent, 37);

  run('Run tests', 0);
  run('Run tests', undefined);
  run('Run tests', 1);
  assert.deepEqual(state(sidebar).totals, { build: 1, test: 1, lint: 0, design: 0 });
  assert.deepEqual(state(sidebar), state(panel));
  assert.deepEqual(petHisses, ['build', 'test']);
  await Promise.resolve();
  assert.equal(nativePlays, 2);
  assert.equal(sounds(), 1);

  nativeAvailable = true;
  await tap();
  assert.equal(petHisses.at(-1), 'tap');
  assert.equal(hisses(sidebar).at(-1).reason, 'tap');
  assert.equal(hisses(panel).at(-1).reason, 'tap');
  assert.equal(state(panel).history.length, 2);
  assert.equal(sounds(), 1);

  await panel.receive.fire({ type: 'setSetting', key: 'playHissSound', value: false });
  assert.equal(state(sidebar).settings.playHissSound, false);
  assert.deepEqual(panel.messages.filter(m => m.type === 'settingResult').at(-1),
    { type: 'settingResult', key: 'playHissSound', ok: true, value: false });
  assert.equal(state(sidebar).muted, true);
  shellEnd.fire({ execution: { commandLine: { value: 'npx eslint .' } }, exitCode: 1, terminal: shell });
  await Promise.resolve();
  assert.equal(hisses(sidebar).at(-1).audible, false);
  assert.equal(state(panel).history[0].reason, 'lint');
  assert.equal(nativePlays, 3);

  await commands.get('possum.toggleSound')();
  assert.equal(state(panel).muted, false);
  nativeAvailable = false;
  const inProgress = tap();
  await panel.receive.fire({ type: 'setSetting', key: 'playHissSound', value: false });
  await inProgress;
  assert.equal(sounds(), 1);

  sidebar.visible = false;
  panel.dispose();
  for (let i = 0; i < 22; i++) run('Build', 1);
  setUsage({ limited: false, remainingPercent: 64 });
  diagnostics.delete('file:a');
  diagnosticChange.fire({ uris: ['file:a'] });
  sidebar.visible = true;
  sidebar.visibility.fire();
  assert.equal(state(sidebar).errors, 0);
  assert.equal(state(sidebar).remainingPercent, 64);
  assert.deepEqual(petErrors, [1, 0]);
  assert.equal(state(sidebar).history.length, 20);
  assert.equal(state(sidebar).totals.build, 23);
  assert.equal(hisses(sidebar).length, 6);
  assert.equal(hisses(sidebar).at(-1).id, state(sidebar).history[0].id);
  await Promise.resolve();
  sidebar.receive.fire({ type: 'ready' });
  assert.equal(hisses(sidebar).length, 6);
  signals.onDesign('jsx-a11y/alt-text');
  assert.equal(hisses(sidebar).at(-1).rule, 'jsx-a11y/alt-text');
  assert.equal(state(sidebar).totals.design, 1);
  signals.onEat(2);
  assert.equal(snacks, 1);
  assert.equal(sidebar.messages.at(-1).type, 'eat');
  setUsage({ limited: true, remainingPercent: 0 });
  assert.equal(state(sidebar).usageLimited, true);
  const lastHiss = petHisses.length;
  await tap();
  signals.onDesign('eslint/complexity');
  signals.onEat(1);
  assert.equal(petHisses.length, lastHiss);
  assert.equal(snacks, 1);
  assert.equal(state(sidebar).history[0].reason, 'design');
  setUsage({ limited: false, remainingPercent: null });
  assert.deepEqual(readings.map(reading => reading.remainingPercent), [100, 37, 64, 0, null]);
  assert.equal(state(sidebar).remainingPercent, null);
  assert.equal(state(sidebar).usageLimited, false);
  signals.onEat(1);
  assert.equal(snacks, 2);

  setUsage({ limited: false, remainingPercent: 4, usageAgent: 'claude', usageAgentLabel: 'Claude Code' });
  setUsage({ limited: false, remainingPercent: 4, usageAgent: 'gemini', usageAgentLabel: 'Gemini CLI' });
  assert.equal(state(sidebar).usageAgent, 'gemini');
  assert.equal(readings.at(-1).usageAgentLabel, 'Gemini CLI');
  setUsage({ limited: false, remainingPercent: null, usageAgent: 'gemini', usageAgentLabel: 'Gemini CLI', usageError: 'Sign in.' });
  assert.equal(state(sidebar).usageError, 'Sign in.');
  const beforeRefresh = sidebar.messages.length;
  await sidebar.receive.fire({ type: 'refreshUsage' });
  assert.ok(sidebar.messages.length > beforeRefresh);
  externalEdit({ showWalkingPet: false, roam: false });
  assert.equal(state(sidebar).settings.showWalkingPet, false);
  assert.equal(petSettings.at(-1), state(sidebar).settings);
  // This preference provider publishes saves without a VS Code configuration event.
  await sidebar.receive.fire({ type: 'setSetting', key: 'showWalkingPet', value: true });
  assert.equal(petSettings.at(-1).showWalkingPet, true);
  assert.equal(petSettings.at(-1).roam, false);
  externalEdit({ roam: true });
  const failedSave = sidebar.receive.fire({ type: 'setSetting', key: 'roam', value: false });
  sidebar.visible = false;
  await failedSave;
  assert.equal(sidebar.messages.some(m => m.type === 'settingResult' && m.key === 'roam'), false);
  sidebar.visible = true;
  await sidebar.visibility.fire();
  assert.deepEqual(sidebar.messages.at(-2), {
    type: 'settingResult', key: 'roam', ok: false, message: 'Open VS Code Settings to change the workspace override.'
  });
  assert.equal(sidebar.messages.at(-1).settings.roam, true);
  await sidebar.receive.fire({ type: 'openSettings' });
  assert.deepEqual(invokedCommands.at(-1), ['workbench.action.openSettings', '@ext:aaishika.possumden']);
});
