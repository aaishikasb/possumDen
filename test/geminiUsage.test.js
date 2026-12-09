'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { parseGeminiUsage, readGeminiUsage } = require('../geminiUsage');

test('Gemini reports the most-used model and only stops when every bucket is exhausted', () => {
  const result = fractions => ({ buckets: fractions.map((remainingFraction, i) => ({ modelId: 'model-' + i, remainingFraction })) });
  assert.deepEqual(parseGeminiUsage(result([1, .25])), { limited: false, usedPercent: 75 });
  assert.deepEqual(parseGeminiUsage(result([0, .01])), { limited: false, usedPercent: 100 });
  assert.deepEqual(parseGeminiUsage(result([0, 0])), { limited: true, usedPercent: 100 });
  assert.deepEqual(parseGeminiUsage(result([0, null])), { limited: false, usedPercent: 100 });
  assert.deepEqual(parseGeminiUsage(result([0, 2])), { limited: false, usedPercent: 100 });
  assert.deepEqual(parseGeminiUsage(result([.003])), { limited: false, usedPercent: 99 });
  assert.deepEqual(parseGeminiUsage(result([.997])), { limited: false, usedPercent: 1 });
  assert.deepEqual(parseGeminiUsage(result([1])), { limited: false, usedPercent: 0 });
  assert.throws(() => parseGeminiUsage(result([null, -1])), /model quota/);
  assert.throws(() => parseGeminiUsage({ buckets: [{ remainingFraction: 0 }] }), /model quota/);
});

function fakeInstall(t, source, { split = false, shim = false, name = '@google/gemini-cli' } = {}) {
  const prefix = fs.mkdtempSync(path.join(os.tmpdir(), 'dave-gemini-fixture-'));
  t.after(() => fs.rmSync(prefix, { recursive: true, force: true }));
  const root = path.join(prefix, 'node_modules', '@google', 'gemini-cli');
  const bundle = path.join(root, 'bundle');
  fs.mkdirSync(bundle, { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name, type: 'module', bin: { gemini: 'bundle/gemini.js' } }));
  const entry = path.join(bundle, 'gemini.js');
  fs.writeFileSync(entry, "throw new Error('The interactive CLI should never run.');");
  if (split) {
    const core = path.join(root, '..', 'gemini-cli-core');
    fs.mkdirSync(core);
    fs.writeFileSync(path.join(core, 'package.json'), JSON.stringify({ name: '@google/gemini-cli-core', type: 'module', main: 'index.js' }));
    fs.writeFileSync(path.join(core, 'index.js'), source);
  } else fs.writeFileSync(path.join(bundle, 'core-ABC123.js'), source);
  if (!shim) return entry;
  const executable = path.join(prefix, 'gemini.cmd');
  fs.writeFileSync(executable, '@echo off');
  return executable;
}

const quotaCore = `
  export const AuthType = { LOGIN_WITH_GOOGLE: 'google' };
  export async function getOauthClient(type, config) {
    if (type !== 'google' || config.isInteractive() || !config.isBrowserLaunchSuppressed()) throw Error('Interactive mode');
    return { authenticated: true };
  }
  export class CodeAssistServer {
    constructor(client, project) { if (!client.authenticated) throw Error(); this.project = project; }
    async loadCodeAssist({ metadata }) {
      if (metadata.pluginType !== 'GEMINI') throw Error();
      return { cloudaicompanionProject: 'example-project' };
    }
    async retrieveUserQuota({ project }) {
      if (project !== (this.project || 'example-project')) throw Error();
      return { buckets: [{ modelId: 'example-model', remainingFraction: .56 }] };
    }
  }`;

test('the isolated Gemini reader supports bundled npm releases and split-core command shims', async t => {
  for (const options of [{}, { split: true, shim: true }]) {
    const executable = fakeInstall(t, quotaCore, options);
    assert.deepEqual(await readGeminiUsage(executable, new AbortController().signal), { usedPercent: 44, limited: false });
  }
});

test('Gemini rejects other packages, redacts credential errors, and honors cancellation', async t => {
  const impostor = fakeInstall(t, quotaCore, { name: 'some-other-cli' });
  for (const executable of [undefined, impostor]) {
    await assert.rejects(readGeminiUsage(executable), /existing Gemini Code Assist Standard or Enterprise license, install or update @google\/gemini-cli.*choose another coding agent/);
  }
  const signedOut = fakeInstall(t, quotaCore.replace('return { authenticated: true };', "throw new Error('private authentication detail');"));
  await assert.rejects(readGeminiUsage(signedOut), { message: 'Sign in to Gemini CLI with the Google account that has your Gemini Code Assist Standard or Enterprise license, then refresh usage. If you don’t have a license, choose another coding agent.' });
  const controller = new AbortController();
  const pending = readGeminiUsage(signedOut, controller.signal);
  controller.abort();
  await assert.rejects(pending, /canceled/);
  await assert.rejects(readGeminiUsage(signedOut, controller.signal), /canceled/);
});
