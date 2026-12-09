'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { setImmediate: nextTurn } = require('node:timers/promises');
const { createPreferences } = require('../preferences');
const manifestDefaults = new Map(
  [require('../package.json').contributes.configuration].flat().flatMap(group =>
    Object.entries(group.properties).map(([id, spec]) => [id.slice('possumDen.'.length), spec.default]))
);

function setup({ muted, globalValues = {}, workspaceValues = {}, folderValues = {}, missing = [] } = {}) {
  const scopes = { globalValue: { ...globalValues }, workspaceValue: { ...workspaceValues }, workspaceFolderValue: { ...folderValues } };
  const unavailable = new Set(missing);
  const writes = [], changes = [], listeners = new Set(), focusListeners = new Set();
  const legacy = new Map(muted === undefined ? [] : [['muted', muted]]);
  function changed(key) {
    const id = 'possumDen.' + key;
    for (const fn of listeners) fn({ affectsConfiguration: name => id === name || id.startsWith(name + '.') });
  }
  function edit(key, value, scope = 'globalValue') {
    if (value === undefined) delete scopes[scope][key];
    else scopes[scope][key] = value;
    changed(key);
  }
  const config = {
    get(key, fallback) {
      return scopes.workspaceFolderValue[key] ?? scopes.workspaceValue[key] ?? scopes.globalValue[key] ??
        (unavailable.has(key) ? undefined : manifestDefaults.get(key)) ?? fallback;
    },
    inspect(key) {
      return { ...Object.fromEntries(Object.entries(scopes).map(([scope, values]) => [scope, values[key]])),
        defaultValue: unavailable.has(key) ? undefined : manifestDefaults.get(key) };
    },
    async update(key, value, target) {
      assert.equal(target, 1);
      writes.push([key, value]);
      await nextTurn();
      // Use a localized rejection so structural detection is tested.
      if (value !== undefined && unavailable.has(key)) throw new Error('Diese Einstellung ist nicht registriert.');
      edit(key, value);
    }
  };
  const vscode = {
    ConfigurationTarget: { Global: 1 },
    window: {
      onDidChangeWindowState(fn) {
        focusListeners.add(fn);
        return { dispose: () => focusListeners.delete(fn) };
      }
    },
    workspace: {
      getConfiguration(section) { assert.equal(section, 'possumDen'); return config; },
      onDidChangeConfiguration(fn) {
        listeners.add(fn);
        return { dispose: () => listeners.delete(fn) };
      }
    }
  };
  const globalState = {
    keys: () => [...legacy.keys()],
    get: (key, fallback) => structuredClone(legacy.has(key) ? legacy.get(key) : fallback),
    update: async (key, value) => {
      if (value === undefined) legacy.delete(key);
      else legacy.set(key, structuredClone(value));
    }
  };
  const start = () => createPreferences(vscode, { globalState }, snapshot => changes.push(snapshot));
  let preferences = start();
  return {
    get preferences() { return preferences; }, config, legacy, globalState, writes, changes, edit, scopes,
    register(key) { unavailable.delete(key); changed(key); },
    focus() { for (const fn of focusListeners) fn({ focused: true }); },
    restart() { preferences.dispose(); preferences = start(); return preferences; },
    async settle() {
      await preferences.update('showWalkingPet', preferences.snapshot().showWalkingPet);
      await nextTurn();
    }
  };
}

test('reads the legacy sound synchronously, migrates once, and respects later reset', async () => {
  const { preferences, legacy, writes, changes, edit } = setup({ muted: true });
  assert.deepEqual(preferences.snapshot(), {
    nativeOverlay: process.platform === 'darwin', showWalkingPet: true,
    roam: true, playHissSound: false, trackAgentUsage: true, usageAgent: 'codex'
  });
  await preferences.update('roam', true);
  assert.deepEqual(writes, [['playHissSound', false]]);
  assert.equal(legacy.has('muted'), false);
  edit('playHissSound', undefined);
  assert.equal(changes.at(-1).playHissSound, true);
});

test('an explicit sound preference wins before or during migration startup', async () => {
  for (const setBeforeCreation of [true, false]) {
    const { preferences, writes, legacy, edit } = setup({
      muted: true, globalValues: setBeforeCreation ? { playHissSound: true } : {}
    });
    if (!setBeforeCreation) edit('playHissSound', true);
    await preferences.update('playHissSound', true);
    assert.equal(preferences.snapshot().playHissSound, true);
    assert.equal(legacy.has('muted'), false);
    assert.deepEqual(writes, []);
  }
});

test('an explicit edit arriving while a migration write is in flight wins', async () => {
  const { preferences, writes, changes, edit } = setup({ muted: true });
  await Promise.resolve();
  assert.deepEqual(writes, [['playHissSound', false]]);
  edit('playHissSound', true);
  await preferences.update('roam', true);
  assert.equal(preferences.snapshot().playHissSound, true);
  assert.ok(changes.every(state => state.playHissSound));
  assert.deepEqual(writes, [['playHissSound', false], ['playHissSound', true]]);
});

test('a failed migration preserves the old mute until a later explicit edit succeeds', async t => {
  t.mock.method(console, 'warn', () => {});
  const { preferences, config, legacy } = setup({ muted: true });
  const update = config.update;
  config.update = async () => { throw new Error('User settings are temporarily read-only'); };
  await preferences.update('roam', true);
  assert.equal(preferences.snapshot().playHissSound, false);
  assert.equal(legacy.get('muted'), true);
  config.update = update;
  await preferences.update('playHissSound', true);
  assert.equal(preferences.snapshot().playHissSound, true);
  assert.equal(legacy.has('muted'), false);
});

test('writes user settings in order and publishes effective external edits', async () => {
  const { preferences, writes, changes, edit } = setup();
  const first = preferences.update('roam', false);
  const second = preferences.update('roam', true);
  assert.equal((await first).roam, false);
  assert.equal((await second).roam, true);
  assert.deepEqual(writes, [['roam', false], ['roam', true]]);
  assert.deepEqual(changes.map(state => state.roam), [false, true]);
  edit('showWalkingPet', false);
  edit('trackAgentUsage', false);
  assert.equal(changes.at(-1).showWalkingPet, false);
  assert.equal(changes.at(-1).trackAgentUsage, false);
  const n = changes.length;
  edit('unrelated', true);
  preferences.dispose();
  edit('showWalkingPet', true);
  assert.equal(changes.length, n);
  await assert.rejects(preferences.update('roam', false), /Reopen/);
});

test('honors workspace overrides and explains where to change them', async () => {
  const { preferences, writes, changes, edit } = setup({
    workspaceValues: { roam: false }, folderValues: { showWalkingPet: false }
  });
  await assert.rejects(preferences.update('roam', true), /select Workspace,.*possumDen\.roam/);
  await assert.rejects(preferences.update('showWalkingPet', true), /select Workspace Folder,.*possumDen\.showWalkingPet/);
  await assert.rejects(preferences.update('nativeOverlay', false), /preference/);
  await assert.rejects(preferences.update('roam', 'false'), /on or off/);
  assert.deepEqual(writes, []);
  edit('roam', true);
  assert.equal(changes.at(-1).roam, false);
  edit('roam', undefined, 'workspaceValue');
  assert.equal(changes.at(-1).roam, true);
  await preferences.update('roam', false);
  assert.deepEqual(writes, [['roam', false]]);
});

test('agent selection persists, follows native settings, and accepts only the four IDs', async () => {
  const { preferences, writes, changes, edit } = setup();
  for (const agent of ['claude', 'copilot', 'gemini', 'codex']) {
    assert.equal((await preferences.update('usageAgent', agent)).usageAgent, agent);
  }
  assert.equal(writes.length, 4);
  await assert.rejects(preferences.update('usageAgent', 'constructor'), /Choose a coding agent/);
  await assert.rejects(preferences.update('usageAgent', true), /Choose a coding agent/);
  edit('usageAgent', 'claude');
  assert.equal(changes.at(-1).usageAgent, 'claude');
  edit('usageAgent', 'unrecognized');
  assert.equal(preferences.snapshot().usageAgent, 'codex');
});

test('an existing Codex opt-out stays effective throughout migration and user reset', async () => {
  const { preferences, changes, writes, scopes, edit } = setup({ globalValues: { watchCodexUsage: false } });
  assert.equal(preferences.snapshot().trackAgentUsage, false);
  await preferences.update('usageAgent', 'gemini');
  assert.deepEqual(writes, [['trackAgentUsage', false], ['watchCodexUsage', undefined], ['usageAgent', 'gemini']]);
  assert.equal(scopes.globalValue.watchCodexUsage, undefined);
  assert.ok(changes.every(state => !state.trackAgentUsage));
  edit('trackAgentUsage', undefined);
  assert.equal(preferences.snapshot().trackAgentUsage, true);
});

test('an explicit new tracking preference supersedes an earlier Codex opt-out', async () => {
  const { preferences, writes } = setup({ globalValues: { watchCodexUsage: false, trackAgentUsage: true } });
  assert.equal((await preferences.update('trackAgentUsage', true)).trackAgentUsage, true);
  assert.deepEqual(writes, [['watchCodexUsage', undefined]]);
});

test('missing contributions keep choices effective across restart and publish them to native settings when available', async () => {
  const app = setup({ missing: ['usageAgent', 'trackAgentUsage'] });
  assert.equal((await app.preferences.update('usageAgent', 'claude')).usageAgent, 'claude');
  assert.equal((await app.preferences.update('trackAgentUsage', false)).trackAgentUsage, false);
  assert.equal(app.changes.at(-1).usageAgent, 'claude');
  assert.equal(app.changes.at(-1).trackAgentUsage, false);
  assert.equal(app.scopes.globalValue.usageAgent, undefined);
  assert.equal(app.scopes.globalValue.trackAgentUsage, undefined);
  assert.equal(app.restart().snapshot().usageAgent, 'claude');
  assert.equal(app.preferences.snapshot().trackAgentUsage, false);
  app.register('usageAgent');
  app.register('trackAgentUsage');
  await app.settle();
  assert.equal(app.scopes.globalValue.usageAgent, 'claude');
  assert.equal(app.scopes.globalValue.trackAgentUsage, false);
  app.edit('usageAgent', undefined);
  app.edit('trackAgentUsage', undefined);
  assert.equal(app.restart().snapshot().usageAgent, 'codex');
  assert.equal(app.preferences.snapshot().trackAgentUsage, true);
  await app.settle();
  assert.equal(app.scopes.globalValue.usageAgent, undefined);
});

test('a new choice can return to the default while the registry is stale', async () => {
  const app = setup({ missing: ['usageAgent'], globalValues: { usageAgent: 'gemini' } });
  await app.preferences.update('usageAgent', 'copilot');
  assert.equal((await app.preferences.update('usageAgent', 'codex')).usageAgent, 'codex');
  app.restart();
  assert.equal(app.preferences.snapshot().usageAgent, 'codex');
  app.register('usageAgent');
  await app.settle();
  assert.equal(app.preferences.snapshot().usageAgent, 'codex');
  assert.notEqual(app.scopes.globalValue.usageAgent, 'gemini');
});

test('a conflicting newer native choice and a workspace override keep precedence over a pending choice', async () => {
  const app = setup({ missing: ['usageAgent', 'roam'], globalValues: { usageAgent: 'gemini' } });
  await app.preferences.update('usageAgent', 'claude');
  await app.preferences.update('roam', false);
  app.preferences.dispose();
  app.edit('usageAgent', 'copilot');
  app.edit('roam', true, 'workspaceValue');
  app.register('usageAgent');
  app.register('roam');
  app.restart();
  await app.settle();
  assert.equal(app.preferences.snapshot().usageAgent, 'copilot');
  assert.equal(app.scopes.globalValue.usageAgent, 'copilot');
  assert.equal(app.preferences.snapshot().roam, true);
  assert.equal(app.scopes.workspaceValue.roam, true);
  await assert.rejects(app.preferences.update('roam', false), /Workspace/);
});

test('an unknown-key write failure is recoverable even if inspect already sees the default', async () => {
  const app = setup();
  const update = app.config.update;
  app.config.update = async () => { throw new Error('Unable to write to User Settings because possumDen.usageAgent is not a registered configuration.'); };
  assert.equal((await app.preferences.update('usageAgent', 'copilot')).usageAgent, 'copilot');
  app.config.update = update;
  app.restart();
  await app.settle();
  assert.equal(app.scopes.globalValue.usageAgent, 'copilot');
});

test('an unknown-key error about another setting cannot acknowledge a choice', async () => {
  const app = setup();
  app.config.update = async () => { throw new Error('Unable to write to User Settings because possumDen.roam is not a registered configuration.'); };
  await assert.rejects(app.preferences.update('usageAgent', 'claude'), /possumDen\.roam/);
  assert.equal(app.preferences.snapshot().usageAgent, 'codex');
  assert.equal(app.restart().snapshot().usageAgent, 'codex');
});

test('editing the native setting while the definition is missing supersedes the pending choice immediately', async () => {
  const app = setup({ missing: ['usageAgent'], globalValues: { usageAgent: 'gemini' } });
  await app.preferences.update('usageAgent', 'claude');
  app.edit('usageAgent', 'copilot');
  assert.equal(app.preferences.snapshot().usageAgent, 'copilot');
  assert.equal(app.changes.at(-1).usageAgent, 'copilot');
  app.register('usageAgent');
  await app.settle();
  assert.equal(app.scopes.globalValue.usageAgent, 'copilot');
  app.edit('usageAgent', undefined);
  assert.equal(app.restart().snapshot().usageAgent, 'codex');
});

test('failed native writes and failed fallback persistence do not acknowledge or resurrect unsaved choices', async () => {
  const registered = setup();
  registered.config.update = async () => { throw new Error('Native settings file is read-only'); };
  await assert.rejects(registered.preferences.update('usageAgent', 'gemini'), /read-only/);
  assert.equal(registered.restart().snapshot().usageAgent, 'codex');

  const stale = setup({ missing: ['usageAgent'] });
  let storageAttempts = 0;
  stale.globalState.update = async () => {
    storageAttempts++;
    throw new Error('Preference storage is read-only');
  };
  await assert.rejects(stale.preferences.update('usageAgent', 'claude'));
  assert.ok(storageAttempts > 0);
  assert.equal(stale.preferences.snapshot().usageAgent, 'codex');
  assert.ok(stale.changes.every(state => state.usageAgent === 'codex'));
  assert.equal(stale.restart().snapshot().usageAgent, 'codex');
});

test('a native write without readback retains the recoverable choice for the next activation', async () => {
  const app = setup({ missing: ['usageAgent'] });
  await app.preferences.update('usageAgent', 'claude');
  app.preferences.dispose();
  app.register('usageAgent');
  const update = app.config.update;
  app.config.update = async () => {}; // Simulate a resolved write that never reached user settings.
  app.restart();
  await app.settle();
  assert.equal(app.scopes.globalValue.usageAgent, undefined);
  assert.equal(app.preferences.snapshot().usageAgent, 'claude');
  app.config.update = update;
  app.restart();
  await app.settle();
  assert.equal(app.scopes.globalValue.usageAgent, 'claude');
});

test('a rejected Memento write that changed its in-memory value preserves the last saved choice on refocus', async () => {
  const app = setup({ missing: ['usageAgent'] });
  await app.preferences.update('usageAgent', 'claude');
  const persist = app.globalState.update;
  app.globalState.update = async (key, value) => {
    await persist(key, value);
    throw new Error('Could not persist preference storage');
  };
  await assert.rejects(app.preferences.update('usageAgent', 'gemini'));
  app.globalState.update = persist;
  app.focus();
  await app.settle();
  assert.equal(app.preferences.snapshot().usageAgent, 'claude');
  assert.equal(app.restart().snapshot().usageAgent, 'claude');
  await app.settle();
});

test('an unconfirmed replacement cannot discard a choice previously saved during an upgrade', async () => {
  const app = setup({ missing: ['usageAgent'] });
  await app.preferences.update('usageAgent', 'claude');
  app.config.update = async () => {};
  app.register('usageAgent');
  await app.settle();
  await assert.rejects(app.preferences.update('usageAgent', 'copilot'));
  assert.equal(app.preferences.snapshot().usageAgent, 'claude');
  assert.equal(app.restart().snapshot().usageAgent, 'claude');
  await app.settle();
});

test('a newer sound or tracking choice survives migration of legacy values after registration', async t => {
  t.mock.method(console, 'warn', () => {});
  const app = setup({
    missing: ['playHissSound', 'trackAgentUsage'], muted: true, globalValues: { watchCodexUsage: false }
  });
  assert.equal(app.preferences.snapshot().playHissSound, false);
  assert.equal(app.preferences.snapshot().trackAgentUsage, false);
  await app.preferences.update('playHissSound', true);
  await app.preferences.update('trackAgentUsage', true);
  app.preferences.dispose();
  app.register('playHissSound');
  app.register('trackAgentUsage');
  app.restart();
  await app.settle();
  assert.equal(app.preferences.snapshot().playHissSound, true);
  assert.equal(app.preferences.snapshot().trackAgentUsage, true);
  assert.equal(app.scopes.globalValue.watchCodexUsage, undefined);
  assert.equal(app.legacy.has('muted'), false);
});
