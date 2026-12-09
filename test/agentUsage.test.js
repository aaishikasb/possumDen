'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { watchAgentUsage } = require('../agentUsage');
const { agentLabels } = require('../usageAgents');

function setup(t, read) {
  let command;
  const states = [], messages = [];
  const subscription = { dispose() {} };
  const vscode = {
    window: { state: { focused: false }, onDidChangeWindowState: () => subscription,
      showInformationMessage: message => messages.push(message) },
    commands: { registerCommand: (_, fn) => { command = fn; return subscription; } }
  };
  const settings = (usageAgent, trackAgentUsage = true) => ({ usageAgent, trackAgentUsage });
  const watcher = watchAgentUsage(vscode, settings('codex'), state => states.push(state), read);
  t.after(() => watcher.dispose());
  return { states, messages, command, refresh: watcher.refresh,
    configure: (agent, enabled) => watcher.configure(settings(agent, enabled)) };
}

test('each source starts without a percentage, publishes its own label and preserves only its own last reading', async t => {
  const calls = [];
  let result = { limited: true, usedPercent: 100 };
  const { states, messages, command, configure } = setup(t, async agent => {
    calls.push(agent);
    if (result instanceof Error) throw result;
    return result;
  });
  for (const agent of Object.keys(agentLabels)) {
    configure(agent);
    const cleared = states.at(-1);
    assert.deepEqual(cleared, { usageAgent: agent, usageAgentLabel: agentLabels[agent], limited: false, remainingPercent: null, usageError: null, usageStatus: 'waiting' });
    assert.deepEqual(await Promise.all([command(), command()]), [result, result]);
    assert.equal(states.at(-1).remainingPercent, 0);
    assert.match(messages.at(-1), new RegExp(agentLabels[agent] + '.*0% remaining'));
  }
  assert.deepEqual(calls, ['codex', 'claude', 'copilot', 'gemini']);
  result = { limited: false, usedPercent: 84 };
  await command();
  assert.equal(states.at(-1).remainingPercent, 16);
  assert.match(messages.at(-1), /16% remaining/);
  result = { limited: true, usedPercent: 100 };
  await command();
  result = new Error('Temporarily offline.');
  assert.equal(await command(), undefined);
  assert.equal(states.at(-1).limited, true);
  assert.equal(states.at(-1).usageError, result.message);
  assert.match(messages.at(-1), /last confirmed reading was 0% remaining/);
  result = { limited: false, usedPercent: null };
  await command();
  assert.equal(states.at(-1).usageError, null);
  assert.doesNotMatch(messages.at(-1), /%/);
  configure('gemini', false);
  const count = calls.length;
  configure('copilot', false);
  await command();
  assert.equal(calls.length, count);
  assert.match(messages.at(-1), /Enable Track Agent Usage/);
  configure('copilot', true);
  result = { limited: false, usedPercent: 0 };
  await command();
  assert.equal(states.at(-1).remainingPercent, 100);
});

test('rapid switches cancel previous requests and late results cannot overwrite a newer reading for the same agent', async t => {
  const calls = [];
  const { states, messages, configure, command } = setup(t, (agent, signal) => new Promise((resolve, reject) => {
    calls.push({ agent, signal, resolve, reject });
  }));
  const first = command();
  configure('claude');
  const second = command();
  configure('codex');
  const final = command();
  assert.deepEqual(calls.map(call => call.signal.aborted), [true, true, false]);
  calls[2].resolve({ limited: false, usedPercent: 25 });
  await final;
  calls[0].resolve({ limited: true, usedPercent: 100 });
  calls[1].reject(new Error('Old account'));
  await Promise.all([first, second]);
  assert.equal(states.at(-1).remainingPercent, 75);
  assert.equal(states.at(-1).usageError, null);
  assert.equal(messages.length, 1);
  const manual = command();
  configure('codex', false);
  calls[3].resolve({ limited: true, usedPercent: 100 });
  await manual;
  assert.equal(states.at(-1).remainingPercent, null);
});

test('native Settings and the habitat offer the same named agents', () => {
  const config = require('../package.json').contributes.configuration.flatMap(group => Object.entries(group.properties));
  const choice = config.find(([key]) => key === 'possumDen.usageAgent')[1];
  assert.deepEqual(choice.enum, Object.keys(agentLabels));
  assert.deepEqual(choice.enumItemLabels, Object.values(agentLabels));
  assert.equal(choice.default, 'codex');
  const view = require('../webview').getHtml({ asWebviewUri: uri => uri, cspSource: 'example' }, '/extension',
    { Uri: { joinPath: (...parts) => parts.join('/') } });
  for (const [id, label] of Object.entries(agentLabels)) {
    assert.ok(view.includes(`<option value="${id}">${label}</option>`));
  }
});
