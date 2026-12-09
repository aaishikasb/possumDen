'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function windowsNpmBinaries(dir, name, arch) {
  if (!['codex', 'copilot'].includes(name) || !fs.existsSync(path.join(dir, name + '.cmd'))) return [];
  // Global shims sit alongside node_modules; local shims sit inside node_modules/.bin.
  const parent = path.dirname(dir);
  const localBin = path.basename(dir).toLowerCase() === '.bin' && path.basename(parent).toLowerCase() === 'node_modules';
  const modules = localBin ? parent : path.join(dir, 'node_modules');
  if (name === 'copilot') {
    const binary = path.join('@github', 'copilot-win32-' + arch, 'copilot.exe');
    return [path.join(modules, '@github', 'copilot', 'node_modules', binary), path.join(modules, binary)];
  }

  const cpu = { x64: 'x86_64', arm64: 'aarch64' }[arch];
  if (!cpu) return [];
  const cli = path.join(modules, '@openai', 'codex');
  const platformPackage = path.join('@openai', 'codex-win32-' + arch);
  const packages = [path.join(cli, 'node_modules', platformPackage), path.join(modules, platformPackage), cli];
  return packages.flatMap(pkg => {
    const vendor = path.join(pkg, 'vendor', cpu + '-pc-windows-msvc');
    // Current releases use bin; older npm releases kept the executable under codex.
    return [path.join(vendor, 'bin', 'codex.exe'), path.join(vendor, 'codex', 'codex.exe')];
  });
}

function findCli(vscode, name, preferred = [], runtime = process) {
  const home = os.homedir();
  const dirs = [...(runtime.env.PATH || '').split(path.delimiter), path.join(home, '.local', 'bin')];
  if (runtime.platform === 'darwin') dirs.push('/opt/homebrew/bin', '/usr/local/bin');
  if (runtime.platform === 'win32' && runtime.env.APPDATA) dirs.push(path.join(runtime.env.APPDATA, 'npm'));
  // A Windows npm installation of Gemini is a shim. The reader locates its
  // package from the shim's directory and never executes a command shell.
  const names = runtime.platform === 'win32'
    ? (name === 'gemini' ? ['gemini.cmd', 'gemini.exe'] : [name + '.exe'])
    : [name];
  const files = [...preferred];
  for (const dir of dirs.filter(dir => path.isAbsolute(dir))) {
    for (const entry of names) files.push(path.join(dir, entry));
    if (runtime.platform === 'win32') files.push(...windowsNpmBinaries(dir, name, runtime.arch));
  }
  const inWorkspace = file => vscode.workspace.getWorkspaceFolder(vscode.Uri.file(file));
  for (const file of files) {
    try {
      if (inWorkspace(file) || inWorkspace(fs.realpathSync(file))) continue;
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch { /* Check the next installation. */ }
  }
}

module.exports = { findCli };
