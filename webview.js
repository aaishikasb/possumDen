'use strict';

const { randomBytes } = require('node:crypto');
const { agentLabels } = require('./usageAgents');

function getHtml(webview, extensionUri, vscode) {
  const asset = name => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', name));
  const nonce = randomBytes(18).toString('base64');
  const scripts = ['habitat.js', 'possum.js', 'behavior.js', 'den.js']
    .map(name => `<script defer nonce="${nonce}" src="${asset(name)}"></script>`).join('\n');

  function setting(key, label, hint = '') {
    const description = hint ? `${key}-hint ${key}-message` : `${key}-message`;
    return `<div class="setting">
      <label><input type="checkbox" data-setting="${key}" aria-describedby="${description}"><span>${label}</span></label>
      ${hint ? `<p class="hint" id="${key}-hint">${hint}</p>` : ''}
      <p class="setting-message" id="${key}-message" role="status"></p>
    </div>`;
  }

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource}; style-src ${webview.cspSource}; media-src ${webview.cspSource}; script-src 'nonce-${nonce}'">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Dave the Possum</title>
  <link rel="stylesheet" href="${asset('den.css')}">
  ${scripts}
</head>
<body>
  <main>
    <header><h1>Dave the Possum</h1></header>
    <div class="content">
      <section class="habitat" aria-label="Habitat and demo">
        <div id="scene" role="group" aria-label="Dave’s moonlit forest habitat">
          <canvas id="forest" aria-hidden="true"></canvas>
          <button id="pet" aria-label="Tap Dave" aria-describedby="description">
            <canvas id="sprite" width="72" height="48" aria-hidden="true"></canvas>
          </button>
          <div id="callouts" hidden>
            <div id="usage" role="meter" aria-label="Remaining agent quota" aria-valuemin="0" aria-valuemax="100" hidden>
              <span id="usage-label" dir="auto"></span>
              <span class="usage-track" aria-hidden="true"><span id="usage-fill"></span></span>
            </div>
            <span id="speech" dir="auto" hidden aria-hidden="true">HISSS!</span>
          </div>
        </div>
        <section class="status" aria-label="Dave’s status">
          <div class="mood">
            <h2 id="mood" dir="auto" role="status">At ease</h2>
            <p id="description" dir="auto">Tap Dave to make him hiss, or follow him with your pointer to make him run.</p>
          </div>
          <button id="problems" class="quiet" title="Open the Problems panel">
            <svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="m9.5 9.5 5 5m0-5-5 5"/></svg>
            <span id="error-count" dir="auto">0 errors</span>
          </button>
        </section>
        <form id="demo" aria-label="Reaction demo">
          <label for="reaction">Reaction</label>
          <div class="demo-controls">
            <select id="reaction">
              <option value="test">Test failure</option>
              <option value="build">Build failure</option>
              <option value="lint">Lint failure</option>
              <option value="design">Design issue</option>
              <option value="eat">Tech debt cleared</option>
              <option value="limit">Agent usage limit</option>
              <option value="dead">Code errors</option>
            </select>
            <button class="primary" type="submit">Play demo</button>
          </div>
        </form>
      </section>
      <section class="settings" aria-labelledby="settings-title">
        <h2 id="settings-title">Settings</h2>
        <fieldset id="settings-fields" aria-labelledby="settings-title" disabled>
          <div id="native-settings" class="setting-group" hidden>
            ${setting('showWalkingPet', 'Show Dave above the status bar')}
            ${setting('roam', 'Let Dave walk along the status bar')}
          </div>
          <div class="setting-group">
            ${setting('playHissSound', 'Play a sound when Dave hisses')}
            <button id="enable-audio" class="text-action" type="button" hidden>Enable habitat audio</button>
            ${setting('trackAgentUsage', 'Show remaining agent quota above Dave', 'Dave plays dead when you reach the selected agent’s limit.')}
            <div class="usage-source">
              <label for="usage-agent">Coding agent</label>
              <select id="usage-agent" data-setting="usageAgent" aria-describedby="agent-eligibility usageAgent-message usage-feedback">
                ${Object.entries(agentLabels).map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}
              </select>
              <p id="agent-eligibility" class="setting-message"></p>
              <p id="usageAgent-message" class="setting-message" role="status"></p>
              <p id="usage-feedback" class="setting-message" role="status"></p>
              <button id="refresh-usage" class="text-action" type="button" hidden>Refresh usage</button>
            </div>
          </div>
        </fieldset>
        <button id="open-settings" class="text-action" type="button">Open VS Code Settings</button>
      </section>
      <details id="events">
        <summary>Recent issues <span class="count" id="event-count">0</span></summary>
        <p id="empty-log">No issues recorded. Run a test, build, or lint task to check your code.</p>
        <ol id="event-list"></ol>
      </details>
    </div>
    <audio id="hiss-audio" preload="auto" src="${asset('hiss.wav')}"></audio>
  </main>
</body>
</html>`;
}

module.exports = { getHtml };
