'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { findCli } = require('../cliPaths');

function installFixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dave-cli-paths-')));
  const workspace = path.join(root, 'workspace');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const vscode = {
    Uri: { file: file => file },
    workspace: { getWorkspaceFolder: file => {
      // Only fixture installations are eligible, even on a machine with a CLI installed.
      if (!file.startsWith(root + path.sep) || file.startsWith(workspace + path.sep)) return { uri: file };
    } }
  };
  function file(...parts) {
    const target = path.join(root, ...parts);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, '', { mode: 0o700 });
    return target;
  }
  function find(name, dir, arch = 'x64', appData) {
    return findCli(vscode, name, [], { platform: 'win32', arch, env: { PATH: dir, APPDATA: appData } });
  }
  return { root, file, find };
}

test('finds official nested and hoisted Windows Copilot packages from the global npm prefix', t => {
  const { root, file, find } = installFixture(t);
  const appData = path.join(root, 'roaming');
  const prefix = path.join(appData, 'npm');
  file('roaming', 'npm', 'copilot.cmd');
  const nested = file('roaming', 'npm', 'node_modules', '@github', 'copilot', 'node_modules', '@github', 'copilot-win32-x64', 'copilot.exe');
  const hoisted = file('roaming', 'npm', 'node_modules', '@github', 'copilot-win32-arm64', 'copilot.exe');
  assert.equal(find('copilot', prefix), nested);
  assert.equal(find('copilot', '', 'arm64', appData), hoisted);
  const direct = file('roaming', 'npm', 'copilot.exe');
  assert.equal(find('copilot', prefix), direct);
});

test('handles local npm bin directories, keeps Gemini shims and skips a lone Copilot shim', t => {
  const { root, file, find } = installFixture(t);
  const bin = path.join(root, 'tools', 'node_modules', '.bin');
  file('tools', 'node_modules', '.bin', 'copilot.cmd');
  const gemini = file('tools', 'node_modules', '.bin', 'gemini.cmd');
  assert.equal(find('copilot', bin), undefined);
  assert.equal(find('gemini', bin), gemini);
  const native = file('tools', 'node_modules', '@github', 'copilot-win32-x64', 'copilot.exe');
  assert.equal(find('copilot', bin), native);
});

test('resolves a Windows Codex npm shim to its nested or hoisted native package', t => {
  const { root, file, find } = installFixture(t);
  const appData = path.join(root, 'roaming');
  const prefix = path.join(appData, 'npm');
  const modules = path.join('roaming', 'npm', 'node_modules');
  const nested = file(modules, '@openai', 'codex', 'node_modules', '@openai', 'codex-win32-x64',
    'vendor', 'x86_64-pc-windows-msvc', 'bin', 'codex.exe');
  const hoisted = file(modules, '@openai', 'codex-win32-arm64', 'vendor', 'aarch64-pc-windows-msvc', 'bin', 'codex.exe');
  assert.equal(find('codex', prefix), undefined);
  file('roaming', 'npm', 'codex.cmd');
  assert.equal(find('codex', prefix), nested);
  assert.equal(find('codex', '', 'arm64', appData), hoisted);
  assert.equal(find('codex', prefix, 'ia32'), undefined);
  const direct = file('roaming', 'npm', 'codex.exe');
  assert.equal(find('codex', prefix), direct);
});

test('resolves older Windows Codex packages with split or bundled vendor directories', t => {
  const { root, file, find } = installFixture(t);
  const modules = path.join('tools', 'node_modules');
  const bin = path.join(root, modules, '.bin');
  file(modules, '.bin', 'codex.cmd');
  assert.equal(find('codex', bin), undefined);
  const bundled = file(modules, '@openai', 'codex', 'vendor', 'x86_64-pc-windows-msvc', 'codex', 'codex.exe');
  assert.equal(find('codex', bin), bundled);
  const split = file(modules, '@openai', 'codex-win32-x64', 'vendor', 'x86_64-pc-windows-msvc', 'codex', 'codex.exe');
  assert.equal(find('codex', bin), split);
});

test('skips Codex npm binaries stored inside a workspace, including through a junction', t => {
  const { root, file, find } = installFixture(t);
  file('workspace', 'npm', 'codex.cmd');
  const modules = path.join('node_modules', '@openai');
  file('workspace', 'npm', modules, 'codex-win32-x64', 'vendor', 'x86_64-pc-windows-msvc', 'bin', 'codex.exe');
  assert.equal(find('codex', path.join(root, 'workspace', 'npm')), undefined);
  file('npm', 'codex.cmd');
  fs.symlinkSync(path.join(root, 'workspace', 'npm', 'node_modules'), path.join(root, 'npm', 'node_modules'), 'junction');
  assert.equal(find('codex', path.join(root, 'npm')), undefined);
});

test('excludes native Copilot binaries reached through a workspace symlink', t => {
  const { root, file, find } = installFixture(t);
  file('npm', 'copilot.cmd');
  const inside = file('workspace', 'untrusted', 'copilot.exe');
  const modules = path.join(root, 'npm', 'node_modules', '@github');
  fs.mkdirSync(modules, { recursive: true });
  fs.symlinkSync(path.dirname(inside), path.join(modules, 'copilot-win32-x64'), 'junction');
  assert.equal(find('copilot', path.join(root, 'npm')), undefined);
});
