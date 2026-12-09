'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { createStatusPet, overlayState } = require('../statusPet');

test('Dave tracks window focus, status bar visibility, zoom, and diagnostics', () => {
  const values = new Map();
  const vscode = {
    window: { state: { focused: true } },
    workspace: { getConfiguration: () => ({ get: (key, fallback) => values.get(key) ?? fallback }) }
  };
  assert.deepEqual(overlayState(vscode, 2), {
    type: 'state', visible: true, focused: true, roam: true, reducedMotion: null, errors: 2, usageLimited: false, remainingPercent: null, usageAgentLabel: 'Codex', zoom: 1, barHeight: 22
  });
  values.set('window.zoomLevel', 2);
  values.set('workbench.statusBar.visible', false);
  values.set('workbench.reduceMotion', 'on');
  vscode.window.state.focused = false;
  const state = overlayState(vscode, 0, { limited: true, remainingPercent: 0 }, false);
  assert.equal(state.remainingPercent, 0);
  assert.equal(state.usageLimited, true);
  assert.equal(state.barHeight, 22 * 1.2 ** 2);
  assert.ok(!state.visible && !state.focused && !state.roam && state.reducedMotion);
  assert.equal(state.errors, 0);
  values.set('workbench.experimental.modernUI', true);
  assert.equal(overlayState(vscode, 0).barHeight, 28 * state.zoom);
  values.set('window.density.layout', 'compact');
  assert.equal(overlayState(vscode, 0).barHeight, 26 * state.zoom);
  values.set('workbench.reduceMotion', 'off');
  assert.equal(overlayState(vscode, 0).reducedMotion, false);
});

function fakeChild(messages) {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = () => { child.killed = true; child.emit('close'); };
  child.stdin.on('data', chunk => messages.push(JSON.parse(chunk)));
  return child;
}

test('the native bridge keeps actual, unknown, and capped readings in sync and sends eating as a single event', t => {
  const messages = [];
  const listen = () => ({ dispose() {} });
  const vscode = {
    env: { appRoot: '/Code' },
    commands: { registerCommand: listen },
    window: { state: { focused: true }, onDidChangeWindowState: listen },
    workspace: {
      getConfiguration: () => ({ get: (_key, fallback) => fallback }),
      onDidChangeConfiguration: listen
    }
  };
  const preferences = { showWalkingPet: true, roam: true };
  const pet = createStatusPet(vscode, { extensionPath: '/extension' }, () => {}, preferences, () => fakeChild(messages));
  t.after(() => pet.dispose());
  pet.setUsage({ limited: false, remainingPercent: 0 });
  pet.setUsage({ limited: false, remainingPercent: 73 });
  pet.setUsage({ usageAgent: 'claude', limited: false, remainingPercent: null });
  pet.setUsage({ usageAgent: 'claude', usageAgentLabel: 'Claude Code', limited: true, remainingPercent: 0 });
  pet.setErrors(2);
  pet.setUsage({ limited: false, remainingPercent: null });
  pet.setErrors(0);
  pet.setUsage({ usageAgent: 'copilot', limited: false, remainingPercent: 99 });
  pet.setUsage({ usageAgent: 'gemini', limited: false, remainingPercent: null });
  pet.eat();

  assert.deepEqual(messages.filter(message => message.type === 'state')
    .map(({ usageAgentLabel, usageLimited, remainingPercent, errors }) => [usageAgentLabel, usageLimited, remainingPercent, errors]), [
      ['Codex', false, null, 0], ['Codex', false, 0, 0], ['Codex', false, 73, 0],
      ['Claude Code', false, null, 0], ['Claude Code', true, 0, 0], ['Claude Code', true, 0, 2],
      ['Codex', false, null, 2], ['Codex', false, null, 0],
      ['GitHub Copilot', false, 99, 0], ['Gemini CLI', false, null, 0]
    ]);
  assert.deepEqual(messages.filter(message => message.type === 'eat'), [{ type: 'eat' }]);
});

test('effective preferences drive native visibility and roaming independently of VS Code settings events', t => {
  const messages = [], children = [];
  const values = new Map();
  const disposable = { dispose() {} };
  let onConfiguration, onFocus;
  const vscode = {
    env: { appRoot: '/Code' },
    commands: { registerCommand: () => disposable },
    window: {
      state: { focused: true },
      onDidChangeWindowState(listener) { onFocus = listener; return disposable; }
    },
    workspace: {
      getConfiguration(section) {
        assert.equal(section, undefined);
        return { get(key, fallback) {
          assert.ok(!key.startsWith('possumDen.'), 'preferences come from the preference provider');
          return values.get(key) ?? fallback;
        } };
      },
      onDidChangeConfiguration(listener) { onConfiguration = listener; return disposable; }
    }
  };
  const update = key => onConfiguration({ affectsConfiguration: candidate => candidate === key });
  const pet = createStatusPet(vscode, { extensionPath: '/extension' }, () => {},
    { showWalkingPet: false, roam: false }, () => {
      const child = fakeChild(messages);
      children.push(child);
      return child;
    });
  t.after(() => pet.dispose());
  assert.equal(children.length, 0);
  pet.setPreferences({ showWalkingPet: true, roam: false });
  assert.equal(children.length, 1);
  assert.equal(messages.at(-1).roam, false);
  pet.setPreferences({ showWalkingPet: true, roam: true });
  assert.equal(messages.at(-1).roam, true);
  pet.setPreferences({ showWalkingPet: true, roam: true, playHissSound: false });
  update('possumDen.roam');
  pet.setErrors(0);
  assert.equal(messages.length, 2);
  values.set('window.zoomLevel', 1);
  update('window.zoomLevel');
  assert.equal(messages.at(-1).zoom, 1.2);
  vscode.window.state.focused = false;
  onFocus();
  assert.equal(messages.at(-1).focused, false);
  pet.setPreferences({ showWalkingPet: false, roam: false });
  assert.ok(children[0].killed);
  pet.setErrors(2);
  pet.setPreferences({ showWalkingPet: true, roam: false });
  assert.equal(children.length, 1);
  vscode.window.state.focused = true;
  onFocus();
  assert.equal(children.length, 2);
  assert.equal(messages.at(-1).roam, false);
  assert.equal(messages.at(-1).errors, 2);
});
