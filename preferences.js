'use strict';

const { agentLabels } = require('./usageAgents');
const keys = ['showWalkingPet', 'roam', 'playHissSound', 'trackAgentUsage', 'usageAgent'];
const storageKey = key => 'pendingUserSetting.' + key;

function valid(key, value) {
  return key === 'usageAgent' ? typeof value === 'string' && Object.hasOwn(agentLabels, value) :
    keys.includes(key) && typeof value === 'boolean';
}

function workspaceScope(scope) {
  if (scope?.workspaceFolderValue !== undefined) return 'Workspace Folder';
  if (scope?.workspaceValue !== undefined) return 'Workspace';
}

function unknownSetting(error, key) {
  return error?.message?.endsWith('possumDen.' + key + ' is not a registered configuration.') ||
    (error?.code === 0 && error.message?.includes('possumDen.' + key));
}

function sameChoice(a, b) {
  return a?.value === b?.value && a?.baseline === b?.baseline;
}

function createPreferences(vscode, context, onChange) {
  const settings = () => vscode.workspace.getConfiguration('possumDen');
  const target = vscode.ConfigurationTarget.Global;
  const storage = context.globalState;
  const pending = new Map();
  let disposed = false;
  let lastPublished, transfer;
  let tail = Promise.resolve();

  function readPending() {
    for (const key of keys) {
      const entry = storage.get(storageKey(key));
      if (entry && valid(key, entry.value)) pending.set(key, entry);
      else pending.delete(key);
    }
  }
  readPending();

  async function storePending(key, value) {
    const id = storageKey(key);
    const previous = storage.get(id);
    try {
      await storage.update(id, value);
    } catch (error) {
      // VS Code's memento can expose the new value in memory before the disk
      // write completes. Keep the last confirmed choice on a failed save.
      if (!sameChoice(previous, value) && sameChoice(storage.get(id), value)) {
        try { await storage.update(id, previous); } catch { /* Report the original failure. */ }
      }
      throw error;
    }
    if (value) pending.set(key, value);
    else pending.delete(key);
  }

  // A saved choice made in Dave takes precedence over a preference inherited
  // from an earlier release. The baseline lets a later native Settings edit win.
  function choice(key, config) {
    if (pending.has(key)) return pending.get(key);
    if (key === 'playHissSound') {
      const muted = storage.get('muted');
      if (typeof muted === 'boolean') return { value: !muted };
    }
    if (key === 'trackAgentUsage') {
      const old = config.inspect('watchCodexUsage')?.globalValue;
      if (typeof old === 'boolean') return { value: old };
    }
  }

  function snapshot() {
    const config = settings();
    const values = { nativeOverlay: process.platform === 'darwin' };
    for (const key of keys) {
      const fallback = key === 'usageAgent' ? 'codex' : true;
      const scope = config.inspect(key);
      const saved = choice(key, config);
      let value = config.get(key, fallback);
      if (!workspaceScope(scope)) {
        if (saved && saved.baseline === scope?.globalValue) value = saved.value;
        if (transfer?.key === key && transfer.external) value = transfer.external.value ?? scope?.defaultValue;
      }
      values[key] = valid(key, value) ? value : fallback;
    }
    return values;
  }

  function publish(always = false) {
    const current = snapshot();
    if (!disposed && (always || keys.some(key => current[key] !== lastPublished?.[key]))) {
      lastPublished = current;
      onChange(current);
    }
    return current;
  }

  function enqueue(work) {
    const result = tail.then(work);
    tail = result.catch(() => {});
    return result;
  }

  async function clearChoice(key, config) {
    // Remove legacy preferences first so they cannot reappear after a restart.
    if (key === 'playHissSound' && typeof storage.get('muted') === 'boolean') {
      await storage.update('muted', undefined);
    }
    if (key === 'trackAgentUsage' && config.inspect('watchCodexUsage')?.globalValue !== undefined) {
      await config.update('watchCodexUsage', undefined, target);
    }
    if (pending.has(key)) {
      if (sameChoice(storage.get(storageKey(key)), pending.get(key))) await storePending(key, undefined);
      else readPending();
    }
  }

  async function reconcile(key, saved, config) {
    const scope = config.inspect(key);
    if (scope?.globalValue === saved.baseline && scope?.globalValue !== saved.value) {
      if (scope?.defaultValue === undefined) return;
      transfer = { key, value: saved.value, observed: scope.globalValue };
      try {
        await config.update(key, saved.value, target);
        const actual = settings().inspect(key)?.globalValue;
        // A native edit may have landed while this background write was in flight.
        if (transfer.external && actual === saved.value) {
          await settings().update(key, transfer.external.value, target);
        } else if (!transfer.external && actual !== saved.value) {
          return; // Keep the saved choice until the native setting confirms it.
        }
      } finally { transfer = undefined; }
    }
    await clearChoice(key, config);
    publish();
  }

  function syncChoices(affected = keys) {
    if (!affected.some(key => choice(key, settings()))) return;
    void enqueue(async () => {
      readPending();
      for (const key of affected) {
        if (disposed) return;
        const config = settings();
        const saved = choice(key, config);
        if (!saved) continue;
        try { await reconcile(key, saved, config); }
        catch (error) {
          if (!unknownSetting(error, key)) console.warn('[Dave the Possum] Could not sync ' + key + '.', error.message);
        }
      }
    });
  }

  const subscription = vscode.workspace.onDidChangeConfiguration(event => {
    const affected = keys.filter(key => event.affectsConfiguration('possumDen.' + key) ||
      (key === 'trackAgentUsage' && event.affectsConfiguration('possumDen.watchCodexUsage')));
    if (!affected.length) return;
    if (transfer && affected.includes(transfer.key)) {
      const actual = settings().inspect(transfer.key)?.globalValue;
      if (actual !== transfer.observed && actual !== transfer.value) transfer.external = { value: actual };
      transfer.observed = actual;
    }
    publish(true);
    syncChoices(affected.filter(key => key !== transfer?.key));
  });

  // Other windows can save a choice in this profile while this window is idle.
  const focus = vscode.window?.onDidChangeWindowState(({ focused }) => {
    if (focused) void enqueue(() => {
      if (disposed) return;
      readPending();
      publish();
      syncChoices();
    });
  });
  syncChoices();

  async function update(key, value) {
    if (!valid(key, value)) throw new Error(key === 'usageAgent' ? 'Choose a coding agent from the list.' :
      'Choose an on or off value for a Dave the Possum preference.');
    return enqueue(async () => {
      if (disposed) throw new Error('Reopen Dave the Possum preferences to save changes.');
      readPending();
      const current = snapshot();
      if (current[key] === value) return current;
      const config = settings();
      const scope = config.inspect(key);
      const tab = workspaceScope(scope);
      if (tab) throw new Error('Open VS Code Settings, select ' + tab + ', and change possumDen.' + key + ' there.');

      let registered = scope?.defaultValue !== undefined;
      if (registered) {
        try { await config.update(key, value, target); }
        catch (error) {
          if (!unknownSetting(error, key)) throw error;
          registered = false;
        }
      }
      if (registered) {
        if (settings().inspect(key)?.globalValue !== value) {
          throw new Error('VS Code did not save possumDen.' + key + '. Check User Settings and try again.');
        }
        if (choice(key, config)) await clearChoice(key, config);
      } else {
        await storePending(key, { value, baseline: scope?.globalValue });
      }
      const saved = publish();
      if (saved[key] !== value) throw new Error('Open VS Code Settings and check which scope controls possumDen.' + key + '.');
      return saved;
    });
  }

  return { snapshot, update, dispose() { disposed = true; subscription.dispose(); focus?.dispose(); } };
}

module.exports = { createPreferences };
