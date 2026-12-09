'use strict';

(() => {
  const vscode = acquireVsCodeApi();
  const byId = id => document.getElementById(id);
  const scene = byId('scene');
  const forest = byId('forest');
  const pet = byId('pet');
  const sprite = byId('sprite');
  const ctx = sprite.getContext('2d');
  const speech = byId('speech');
  const callouts = byId('callouts');
  const usage = byId('usage');
  const audio = byId('hiss-audio');
  const art = window.PossumArt;
  const { currentPose, escapeTarget } = window.PossumBehavior;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const reduceMotion = () => motion.matches || document.body.classList.contains('vscode-reduce-motion');
  const labels = { test: 'Test failed', build: 'Build failed', lint: 'Lint failed', design: 'Design issue' };
  const demoText = {
    test: 'Dave hisses when a test fails.',
    build: 'Dave hisses when a build fails.',
    lint: 'Dave hisses when a lint task fails.',
    design: 'Dave hisses when a design rule flags an issue.',
    eat: 'Dave eats a scrap of paper when you clear tech debt.',
    dead: 'Dave plays dead until your code errors clear.'
  };
  const settingInputs = new Map([...document.querySelectorAll('[data-setting]')]
    .map(input => [input.dataset.setting, input]));
  const pendingSettings = new Map();
  const agentSelect = byId('usage-agent');
  const agents = new Map([...agentSelect.options].map(option => [option.value, option.textContent]));
  let savedSettings = {};
  let usageSource = 'codex';
  let sourceLabel = agents.get('codex');
  let remainingPercent = null;
  let usageError = '';
  let usageStatus = 'waiting';
  let refreshing = false;
  const mood = { idle: 'At ease', hiss: 'Hissing!', flee: 'Making a getaway', dead: 'Playing dead', eat: 'Eating tech debt' };
  const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  const number = new Intl.NumberFormat();
  const countForm = new Intl.PluralRules('en');

  let errors = 0;
  let muted = true;
  let usageLimited = false;
  let demo = null;
  let demoTimer;
  let needsGesture = false;
  let reaction = null;
  let reason = '';
  let pose = 'idle';
  let position = .52;
  let facing = 1;
  let lowLane = false;
  let frame = 0;
  let reactionTimer;
  let frameTimer;
  let previousPointer;
  let chaseDistance = 0;
  let lastEscape = -Infinity;

  sprite.width = art.width;
  sprite.height = art.height;
  audio.volume = .45;
  function updateSoundControl() {
    byId('enable-audio').hidden = !needsGesture || muted || usageLimited;
    if (muted || usageLimited) audio.pause();
  }

  async function playHiss() {
    if (muted || usageLimited || document.hidden) return;
    try {
      audio.currentTime = 0;
      await audio.play();
      needsGesture = false;
    } catch (error) {
      if (error.name === 'NotAllowedError') needsGesture = true;
    }
    updateSoundControl();
  }

  function paintPet() {
    ctx.clearRect(0, 0, sprite.width, sprite.height);
    ctx.save();
    if (facing < 0 && pose !== 'hiss') {
      ctx.translate(sprite.width, 0);
      ctx.scale(-1, 1);
    }
    art.draw(ctx, pose, reduceMotion() ? 0 : frame);
    ctx.restore();
  }

  function placePet() {
    const { clientWidth: w, clientHeight: h } = scene;
    if (!w || !h) return;
    const scale = Math.min(w / art.width, Math.max(1, Math.min(3.5, w / 170, h / 125)));
    const pw = Math.round(art.width * scale);
    const ph = Math.round(art.height * scale);
    const hissing = pose === 'hiss';
    speech.hidden = !hissing;
    callouts.hidden = usage.hidden && speech.hidden;
    const feet = Math.round(h * (hissing ? .94 : lowLane ? .87 : .81));
    // Reserve enough space for the label and hiss, including when they wrap.
    const zoom = hissing ? Math.min(1.85, w / pw, .80 * h / ph, (feet - callouts.offsetHeight - 14) / ph) : 1;
    const x = Math.round((w - pw) * (hissing ? .5 : position));
    pet.style.width = pw + 'px';
    pet.style.height = ph + 'px';
    pet.style.transform = `translate(${x}px, ${feet - ph}px) scale(${zoom})`;
    if (callouts.hidden) return;
    // The ears move in the 72 × 48 artwork when Dave eats, rolls over, or turns.
    const earX = hissing ? 40 : pose === 'eat' ? 45 : 52;
    const headX = x + pw / 2 + (hissing || facing > 0 ? 1 : -1) * (earX / art.width - .5) * pw * zoom;
    const earY = pose === 'dead' ? 18 : pose === 'flee' ? 7 : 3;
    const headTop = feet - ph * zoom + (pet.matches(':focus-visible') ? 0 : earY / art.height * ph * zoom);
    const label = usage.hidden ? speech : usage;
    const left = Math.max(5, Math.min(w - callouts.offsetWidth - 5, headX - label.offsetLeft - label.offsetWidth / 2));
    const top = Math.max(5, headTop - callouts.offsetHeight - 7);
    callouts.className = pet.className;
    callouts.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }

  function showRemainingQuota(value, provider) {
    usage.hidden = !(Number.isInteger(value) && value >= 0 && value <= 100);
    pet.setAttribute('aria-describedby', usage.hidden ? 'description' : 'description usage-label');
    if (usage.hidden) return;
    byId('usage-label').textContent = `${provider} ${value}% left`;
    byId('usage-fill').style.width = value + '%';
    usage.setAttribute('aria-valuenow', String(value));
    usage.setAttribute('aria-label', `${provider} quota`);
    usage.setAttribute('aria-valuetext', `${value}% remaining`);
  }

  function render() {
    const selectedIsLimited = usageLimited && agentSelect.value === usageSource && settingInputs.get('trackAgentUsage').checked;
    pose = currentPose(errors, reaction, selectedIsLimited, demo?.pose);
    const limitDescription = `${sourceLabel} usage limit reached. Dave will get up when the limit resets and any code errors clear.`;
    const descriptions = {
      idle: 'Tap Dave to make him hiss, or follow him with your pointer to make him run.',
      hiss: reason,
      flee: 'Dave spotted your pointer and made a run for it.',
      eat: 'Dave found a scrap of tech debt to chew on.',
      dead: selectedIsLimited ? limitDescription :
        errors ? 'Dave will get back up when the errors clear.' : 'Dave will peek out again in a moment.'
    };
    const heading = demo ? `Demo · ${mood[pose]}` : mood[pose];
    if (byId('mood').textContent !== heading) byId('mood').textContent = heading;
    byId('description').textContent = demo?.kind === 'limit'
      ? `Dave plays dead when you reach your ${agents.get(agentSelect.value)} limit.`
      : demo ? demoText[demo.kind] : descriptions[pose];
    pet.className = pose === 'flee' ? 'run' : pose === 'hiss' ? 'lunge' : '';
    const errorLabel = countForm.select(errors) === 'one' ? `${number.format(errors)} error` : `${number.format(errors)} errors`;
    byId('error-count').textContent = errorLabel;
    byId('problems').setAttribute('aria-label', `Open Problems, ${errorLabel}`);
    pet.dataset.pose = pose;
    placePet();
    paintPet();
  }

  function clearReaction() {
    clearTimeout(reactionTimer);
    reaction = null;
  }

  function react(next, duration, description = '') {
    if (usageLimited || (next === 'eat' && (errors || reaction === 'hiss'))) return false;
    clearReaction();
    reaction = next;
    reason = description;
    frame = 0;
    render();
    reactionTimer = setTimeout(() => {
      clearReaction();
      render();
    }, duration);
    return true;
  }

  function hiss(message, audible = true) {
    if (react('hiss', 1550, message) && audible) void playHiss();
  }

  function resize() {
    // The habitat draws on its own pixel grid, independently of display density.
    forest.width = Math.max(1, scene.clientWidth);
    forest.height = Math.max(1, scene.clientHeight);
    window.PossumHabitat.draw(forest.getContext('2d'), forest.width, forest.height);
    placePet();
  }
  new ResizeObserver(resize).observe(scene);

  function animate() {
    clearInterval(frameTimer);
    paintPet();
    if (!document.hidden && !reduceMotion()) {
      frameTimer = setInterval(() => {
        frame++;
        paintPet();
      }, 200);
    }
  }
  document.addEventListener('visibilitychange', animate);
  motion.addEventListener('change', animate);
  new MutationObserver(animate).observe(document.body, { attributes: true, attributeFilter: ['class'] });

  scene.addEventListener('pointerleave', () => { previousPointer = null; chaseDistance = 0; });
  scene.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch' || event.buttons) return;
    const prev = previousPointer;
    previousPointer = { x: event.clientX, y: event.clientY };
    if (!prev || (pose !== 'idle' && pose !== 'flee')) return;
    const now = performance.now();
    const rect = pet.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height * .6;
    const distance = Math.hypot(event.clientX - cx, event.clientY - cy);
    const approach = Math.hypot(prev.x - cx, prev.y - cy) - distance;
    if (distance > Math.max(52, rect.width * .86) || approach <= 0) {
      chaseDistance = 0;
      return;
    }
    chaseDistance += Math.min(approach, 12);
    if (chaseDistance < 15 || now - lastEscape < 400) return;
    lastEscape = now;
    chaseDistance = 0;
    const target = escapeTarget(position, event.clientX < cx);
    facing = target > position ? 1 : -1;
    position = target;
    lowLane = !lowLane;
    react('flee', 680);
  });

  pet.addEventListener('click', () => hiss('You got a little too close.'));
  pet.addEventListener('focus', placePet);
  pet.addEventListener('blur', placePet);
  byId('enable-audio').addEventListener('click', playHiss);
  byId('problems').addEventListener('click', () => vscode.postMessage({ type: 'openProblems' }));
  byId('open-settings').addEventListener('click', () => vscode.postMessage({ type: 'openSettings' }));
  byId('refresh-usage').addEventListener('click', () => {
    refreshing = true;
    syncSettings();
    vscode.postMessage({ type: 'refreshUsage' });
  });
  byId('demo').addEventListener('submit', event => {
    event.preventDefault();
    const kind = byId('reaction').value;
    const pose = Object.hasOwn(labels, kind) ? 'hiss' : kind === 'eat' ? 'eat' : 'dead';
    clearTimeout(demoTimer);
    demo = { kind, pose };
    frame = 0;
    render();
    if (pose === 'hiss') void playHiss();
    demoTimer = setTimeout(() => {
      demo = null;
      render();
    }, 2400);
  });

  function syncSettings() {
    for (const [key, input] of settingInputs) {
      const value = pendingSettings.get(key)?.desired ?? savedSettings[key];
      if (input === agentSelect) input.value = value ?? 'codex';
      else input.checked = value ?? false;
    }
    byId('native-settings').hidden = !savedSettings.nativeOverlay;
    byId('settings-fields').disabled = typeof savedSettings.playHissSound !== 'boolean';
    muted = !savedSettings.playHissSound || pendingSettings.get('playHissSound')?.desired === false;
    const watching = settingInputs.get('trackAgentUsage').checked;
    const currentSource = watching && agentSelect.value === usageSource;
    byId('agent-eligibility').textContent = agentSelect.value === 'gemini' && !(currentSource && usageStatus === 'error')
      ? 'Gemini CLI quota requires an existing Gemini Code Assist Standard or Enterprise license.' : '';
    showRemainingQuota(currentSource ? remainingPercent : null, sourceLabel);
    const feedback = byId('usage-feedback');
    let detail = usageError;
    if (refreshing || usageStatus === 'checking') detail = 'Checking usage…';
    else if (usageStatus === 'waiting') detail = 'Waiting to check usage.';
    else if (usageStatus === 'ready' && remainingPercent == null) {
      detail = usageLimited ? 'Limit reached. The agent did not report a remaining percentage.' : 'The agent did not report a remaining quota percentage.';
    }
    feedback.textContent = currentSource ? detail : '';
    feedback.classList.toggle('error', currentSource && !refreshing && usageStatus === 'error');
    byId('refresh-usage').hidden = !watching;
    byId('refresh-usage').disabled = !currentSource || refreshing || usageStatus === 'checking' || pendingSettings.has('usageAgent') || pendingSettings.has('trackAgentUsage');
    updateSoundControl();
    render();
  }

  function sendSetting(key, value) {
    const feedback = byId(key + '-message');
    const timer = setTimeout(() => { feedback.textContent = 'Saving…'; }, 400);
    pendingSettings.set(key, { sent: value, desired: value, timer });
    vscode.postMessage({ type: 'setSetting', key, value });
  }

  for (const [key, input] of settingInputs) {
    input.addEventListener('change', () => {
      const feedback = byId(key + '-message');
      feedback.textContent = '';
      feedback.classList.remove('error');
      const pending = pendingSettings.get(key);
      const value = input === agentSelect ? input.value : input.checked;
      if (pending) pending.desired = value;
      else sendSetting(key, value);
      syncSettings();
    });
  }

  function acknowledgeSetting(result) {
    const { key } = result;
    if (!settingInputs.has(key)) return;
    const pending = pendingSettings.get(key);
    if (pending) {
      clearTimeout(pending.timer);
      pendingSettings.delete(key);
    }
    if (result.ok && (key === 'usageAgent' ? agents.has(result.value) : typeof result.value === 'boolean')) {
      savedSettings[key] = result.value;
    }
    const feedback = byId(key + '-message');
    feedback.textContent = '';
    feedback.classList.remove('error');
    if (pending && pending.desired !== pending.sent && pending.desired !== savedSettings[key]) {
      sendSetting(key, pending.desired);
    } else if (!result.ok && (!pending || pending.desired !== savedSettings[key])) {
      feedback.textContent = result.message || 'Could not save this setting. Try again or open VS Code Settings.';
      feedback.classList.add('error');
    }
    syncSettings();
  }

  function issueLabel(event) {
    const rule = typeof event.rule === 'string' ? event.rule.trim() : '';
    return event.reason === 'design' && rule ? `${labels.design} · ${rule}` : labels[event.reason];
  }

  function updateHistory(history, totals) {
    byId('event-count').textContent = totals.test + totals.build + totals.lint + (totals.design ?? 0);
    byId('empty-log').hidden = history.length > 0;
    const rows = history.map(event => {
      const row = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = issueLabel(event);
      const time = document.createElement('time');
      const date = new Date(event.at);
      time.dateTime = date.toISOString();
      time.textContent = clock.format(date);
      row.append(label, time);
      return row;
    });
    byId('event-list').replaceChildren(...rows);
  }

  window.addEventListener('message', ({ data }) => {
    if (data?.type === 'state') {
      errors = data.errors;
      savedSettings = data.settings ?? { playHissSound: !data.muted, trackAgentUsage: true };
      usageSource = data.usageAgent ?? savedSettings.usageAgent ?? 'codex';
      sourceLabel = data.usageAgentLabel || agents.get(usageSource) || 'Agent';
      remainingPercent = data.remainingPercent;
      usageStatus = data.usageStatus ?? (data.usageError ? 'error' : 'ready');
      usageError = typeof data.usageError === 'string' ? data.usageError : '';
      refreshing = false;
      if (typeof data.usageLimited === 'boolean') usageLimited = data.usageLimited;
      if (usageLimited) {
        clearReaction();
        audio.pause();
      } else if (errors && (reaction === 'flee' || reaction === 'eat')) clearReaction();
      updateHistory(data.history, data.totals);
      syncSettings();
    } else if (data?.type === 'settingResult') {
      acknowledgeSetting(data);
    } else if (data?.type === 'hiss' && Object.hasOwn(labels, data.reason)) {
      hiss(issueLabel(data) + '.', data.audible !== false);
    } else if (data?.type === 'hiss' && data.reason === 'tap') {
      hiss('You got a little too close.', false);
    } else if (data?.type === 'sound') {
      void playHiss();
    } else if (data?.type === 'eat') {
      react('eat', 1450);
    }
  });

  render();
  resize();
  animate();
  vscode.postMessage({ type: 'ready' });
})();
