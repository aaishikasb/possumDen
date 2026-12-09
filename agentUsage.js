'use strict';

const { agentLabels } = require('./usageAgents');
const { findCli } = require('./cliPaths');
const { findCodex, readCodexUsage } = require('./codexUsage');

function readAgentUsage(vscode, agent, signal) {
  if (agent === 'claude') return require('./claudeUsage').readClaudeUsage(signal);
  if (agent === 'codex') {
    const cli = findCodex(vscode);
    if (!cli) throw new Error('Install the Codex extension or add the Codex CLI to your PATH, then sign in.');
    return readCodexUsage(cli, signal);
  }
  const cli = findCli(vscode, agent);
  if (agent === 'copilot') {
    if (!cli) throw new Error('Install GitHub Copilot CLI and sign in with copilot login.');
    return require('./copilotUsage').readCopilotUsage(cli, signal);
  }
  if (agent === 'gemini') return require('./geminiUsage').readGeminiUsage(cli, signal);
  throw new Error('Choose a coding agent in Dave’s settings.');
}

function percentLeft({ usedPercent }) {
  return Number.isInteger(usedPercent) && usedPercent >= 0 && usedPercent <= 100 ? 100 - usedPercent : null;
}

function watchAgentUsage(vscode, initialSettings, onChange, read = (agent, signal) => readAgentUsage(vscode, agent, signal)) {
  let agent, enabled, reading, usageError, usageStatus;
  let generation = 0;
  let active, timer, disposed = false;
  let nextCheck = 0;

  function publish() {
    onChange({ usageAgent: agent, usageAgentLabel: agentLabels[agent], limited: reading.limited,
      remainingPercent: percentLeft(reading), usageError, usageStatus });
  }

  function schedule() {
    clearTimeout(timer);
    if (!disposed && enabled && !active && vscode.window.state.focused) {
      timer = setTimeout(check, Math.max(0, nextCheck - Date.now()));
    }
  }

  function check(manual = false) {
    if (disposed || !enabled) return;
    if (active) return active.promise;
    const selected = agent;
    const controller = new AbortController();
    const request = { controller };
    active = request;
    if (manual || usageStatus === 'waiting') {
      usageStatus = 'checking';
      publish();
    }
    request.promise = (async () => {
      try {
        const next = await read(selected, controller.signal);
        if (controller.signal.aborted) return;
        const changed = usageStatus !== 'ready' || next.limited !== reading.limited || next.usedPercent !== reading.usedPercent;
        reading = next;
        usageError = null;
        usageStatus = 'ready';
        nextCheck = Date.now() + 60_000;
        if (changed) publish();
        return next;
      } catch (error) {
        if (controller.signal.aborted) return;
        const message = error.message || 'Check your agent sign-in and try again.';
        nextCheck = Date.now() + 300_000;
        if (message !== usageError || usageStatus !== 'error') {
          usageStatus = 'error';
          usageError = message;
          publish();
        }
      } finally {
        if (active === request) {
          active = undefined;
          schedule();
        }
      }
    })();
    return request.promise;
  }

  function configure(settings) {
    const selected = settings.usageAgent;
    if (agent === selected && enabled === settings.trackAgentUsage) return;
    generation++;
    active?.controller.abort();
    active = undefined;
    agent = selected;
    enabled = settings.trackAgentUsage;
    nextCheck = 0;
    reading = { limited: false, usedPercent: null };
    usageError = null;
    usageStatus = enabled ? 'waiting' : 'off';
    publish();
    schedule();
  }

  async function refresh(notify = false) {
    if (disposed) return;
    if (!enabled) {
      if (notify) vscode.window.showInformationMessage('Enable Track Agent Usage in Dave the Possum settings to check your limit.');
      return;
    }
    const start = generation;
    const value = await check(true);
    if (!notify || disposed || !enabled || start !== generation) return value;
    const remaining = percentLeft(value ?? reading);
    if (usageError) {
      const detail = remaining === null ? '' : ' The last confirmed reading was ' + remaining + '% remaining.';
      vscode.window.showInformationMessage(usageError + detail);
    } else if (value) {
      const detail = remaining === null ? '' : ' ' + remaining + '% remaining.';
      vscode.window.showInformationMessage(agentLabels[agent] + (value.limited ? ' usage limit reached.' : ' reports available usage.') + detail);
    }
    return value;
  }

  const subscriptions = [
    vscode.window.onDidChangeWindowState(schedule),
    vscode.commands.registerCommand('possum.refreshCodexUsage', () => refresh(true))
  ];
  configure(initialSettings);
  return { configure, refresh, dispose() {
    disposed = true;
    clearTimeout(timer);
    active?.controller.abort();
    for (const item of subscriptions) item.dispose();
  } };
}

module.exports = { watchAgentUsage, readAgentUsage };
