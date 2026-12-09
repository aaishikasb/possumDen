'use strict';

const { fork } = require('node:child_process');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const errors = {
  install: 'If you have an existing Gemini Code Assist Standard or Enterprise license, install or update @google/gemini-cli with npm and refresh usage. Otherwise, choose another coding agent.',
  auth: 'Sign in to Gemini CLI with the Google account that has your Gemini Code Assist Standard or Enterprise license, then refresh usage. If you don’t have a license, choose another coding agent.',
  project: 'Set GOOGLE_CLOUD_PROJECT to the ID of your organization’s Code Assist project in the environment used to launch VS Code. Restart VS Code and refresh usage.',
  quota: 'Gemini CLI did not report model quota. Check /stats model in Gemini CLI and refresh usage.',
  request: 'Could not read Gemini CLI quota. Check your connection and confirm that your Google account has Code Assist Standard or Enterprise access to the selected Cloud project. Then refresh usage.',
  canceled: 'Quota check canceled.',
  timeout: 'Gemini CLI did not respond in time. Refresh usage to try again.'
};

function parseGeminiUsage(result) {
  const buckets = Array.isArray(result?.buckets) ? result.buckets : [];
  const known = buckets.filter(bucket => typeof bucket?.modelId === 'string' && bucket.modelId.trim() &&
    Number.isFinite(bucket.remainingFraction) && bucket.remainingFraction >= 0 && bucket.remainingFraction <= 1);
  if (!known.length) throw new Error(errors.quota);
  const remaining = Math.min(...known.map(bucket => bucket.remainingFraction));
  const usedPercent = remaining === 0 ? 100 : remaining === 1 ? 0 :
    Math.max(1, Math.min(99, Math.round((1 - remaining) * 100)));
  // Another model can remain usable after one bucket runs out. Missing quota
  // is also insufficient evidence to put Dave to sleep.
  const limited = known.length === buckets.length && known.every(bucket => bucket.remainingFraction === 0);
  return { limited, usedPercent };
}

function packageAt(directory, name) {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
    return manifest.name === name ? manifest : null;
  } catch { return null; }
}

function ownerOf(file, name) {
  for (let dir = path.dirname(file); dir !== path.dirname(dir); dir = path.dirname(dir)) {
    if (packageAt(dir, name)) return dir;
  }
  return null;
}

function coreEntry(executable) {
  const target = fs.realpathSync(executable);
  let root = ownerOf(target, '@google/gemini-cli');
  if (root) {
    const manifest = packageAt(root, '@google/gemini-cli');
    const entry = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.gemini;
    if (!entry || fs.realpathSync(path.resolve(root, entry)) !== target) throw new Error(errors.install);
  } else if (path.basename(target).toLowerCase() === 'gemini.cmd') {
    // npm creates command shims beside node_modules on Windows, or under .bin.
    const dir = path.dirname(target);
    const modules = path.basename(dir) === '.bin' ? path.dirname(dir) : path.join(dir, 'node_modules');
    root = path.join(modules, '@google', 'gemini-cli');
    if (!packageAt(root, '@google/gemini-cli')) throw new Error(errors.install);
  } else throw new Error(errors.install);

  const bundle = path.join(root, 'bundle');
  if (fs.existsSync(bundle)) {
    const file = fs.readdirSync(bundle).sort().find(name => /^core-[a-z0-9]+\.js$/i.test(name));
    if (file) return path.join(bundle, file);
  }
  // Earlier npm releases ship the core as a dependency of the CLI.
  const bundledRequire = createRequire(path.join(root, 'package.json'));
  const core = bundledRequire.resolve('@google/gemini-cli-core');
  if (!ownerOf(fs.realpathSync(core), '@google/gemini-cli-core')) throw new Error(errors.install);
  return core;
}

async function probe(executable) {
  let core;
  try {
    core = await import(pathToFileURL(coreEntry(executable)).href);
    if (!core.AuthType?.LOGIN_WITH_GOOGLE || typeof core.getOauthClient !== 'function' ||
        typeof core.CodeAssistServer !== 'function') return { error: 'install' };
  } catch { return { error: 'install' }; }

  let client;
  try {
    client = await core.getOauthClient(core.AuthType.LOGIN_WITH_GOOGLE, {
      getProxy: () => undefined, isBrowserLaunchSuppressed: () => true, isInteractive: () => false
    });
  } catch { return { error: 'auth' }; }

  try {
    let project = process.env.GOOGLE_CLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT_ID;
    const server = new core.CodeAssistServer(client, project);
    if (!project) {
      const account = await server.loadCodeAssist({
        metadata: { ideType: 'IDE_UNSPECIFIED', platform: 'PLATFORM_UNSPECIFIED', pluginType: 'GEMINI' }
      });
      project = account?.cloudaicompanionProject;
    }
    if (typeof project !== 'string' || !project.trim()) return { error: 'project' };
    const quota = await server.retrieveUserQuota({ project });
    try { return { reading: parseGeminiUsage(quota) }; }
    catch { return { error: 'quota' }; }
  } catch { return { error: 'request' }; }
}

// Isolate Gemini's ESM bundle and its authentication caches from VS Code's
// extension host. Only two quota fields or a fixed error code cross IPC.
function readGeminiUsage(executable, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error(errors.canceled));
    if (!executable || !path.isAbsolute(executable)) return reject(new Error(errors.install));
    const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', NO_BROWSER: 'true', NODE_OPTIONS: '', NODE_PATH: '' };
    delete env.CODE_ASSIST_ENDPOINT;
    delete env.CODE_ASSIST_API_VERSION;
    const child = fork(__filename, [executable], {
      cwd: path.parse(executable).root, execArgv: [], env, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true
    });
    let finished = false;
    const cancel = () => finish({ error: 'canceled' });
    const timer = setTimeout(() => finish({ error: 'timeout' }), 20_000);
    function finish(packet) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      child.kill();
      const reading = packet?.reading;
      if (typeof reading?.limited === 'boolean' && Number.isInteger(reading.usedPercent) &&
          reading.usedPercent >= 0 && reading.usedPercent <= 100) {
        resolve({ limited: reading.limited, usedPercent: reading.usedPercent });
      } else {
        const reason = Object.hasOwn(errors, packet?.error) ? packet.error : 'request';
        reject(new Error(errors[reason]));
      }
    }
    child.once('message', finish);
    child.once('error', () => finish({ error: 'install' }));
    child.once('exit', () => finish({ error: 'request' }));
    signal?.addEventListener('abort', cancel, { once: true });
  });
}

if (require.main === module && process.send) {
  probe(process.argv[2]).then(packet => process.send(packet, () => process.exit(0)));
}

module.exports = { parseGeminiUsage, readGeminiUsage };
