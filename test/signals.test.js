'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { createCodeSignals, designRule, markerCount } = require('../signals');

function issue(code, source = 'eslint', severity = 1) {
  return { code, source, severity, message: 'Reported by a linter' };
}

test('only actionable design, accessibility and architecture rules trigger', () => {
  for (const diagnostic of [
    issue({ value: 'jsx-a11y/alt-text' }), issue('color-named', 'Stylelint'), issue('color-contrast', 'axe'),
    issue('import/no-cycle'), issue('complexity'), issue('lint/a11y/useAltText', 'biome')
  ]) assert.ok(designRule(diagnostic));
  for (const diagnostic of [
    issue('no-unused-vars'), issue('complexity', 'unrelated'), issue(2322, 'ts', 0),
    issue('CssSyntaxError', 'stylelint'), issue('jsx-a11y/alt-text', 'eslint', 2),
    { source: 'ts', message: 'Please consider improving the design', severity: 0 }
  ]) assert.equal(designRule(diagnostic), undefined);
});

test('counts debt tags in source comments, including multiline blocks and trailing comments', () => {
  const js = [
    'const fixture = "// TODO: text in a fixture";',
    'const quote = \x60/* HACK: example */',
    '// FIXME: more example text\x60;',
    'const result = value; // TODO(owner): simplify',
    '/* FIXME avoid this branch',
    ' * HACK: temporary shim */',
    '// This explanation mentions TODO in passing.',
    '// TODOING is a name.'
  ].join('\n');
  assert.equal(markerCount('typescript', js), 3);
  assert.equal(markerCount('python', '"""# TODO: example\n# HACK: example"""\nx = "# FIXME"\n# TODO(owner): refactor'), 1);
  assert.equal(markerCount('swift', 'let example = """\n// TODO: sample\n"""\n// HACK: replace'), 1);
  assert.equal(markerCount('cpp', 'auto fixture = R"tag(" // TODO: string\n)tag"; // HACK: replace'), 1);
  assert.equal(markerCount('css', '.a { content: "/* FIXME dummy */"; } /* TODO: refactor */'), 1);
  assert.equal(markerCount('html', '<a title="<!-- HACK: sample -->">TODO</a>\n<!-- FIXME: label -->'), 1);
  assert.equal(markerCount('markdown', '// TODO: example'), 0);
});

function emitter() {
  const listeners = new Set();
  return {
    register(callback) {
      listeners.add(callback);
      return { dispose: () => listeners.delete(callback) };
    },
    fire(value) { for (const listener of listeners) listener(value); }
  };
}

function doc(path, text, languageId = 'typescript') {
  return {
    uri: { scheme: 'file', toString: () => path }, text, languageId,
    get lineCount() { return this.text.split('\n').length; },
    lineAt(line) { return { range: { end: { line, character: this.text.split('\n')[line].length } } }; },
    offsetAt() { return this.text.length; },
    getText() { return this.text; }
  };
}

function session(documents, reports) {
  const open = emitter(), change = emitter(), close = emitter(), save = emitter(), diagnose = emitter();
  const designs = [], meals = [];
  const signals = createCodeSignals({
    languages: {
      getDiagnostics: uri => uri ? reports.get(uri) || [] : [...reports],
      onDidChangeDiagnostics: diagnose.register
    },
    workspace: {
      textDocuments: documents, onDidOpenTextDocument: open.register, onDidCloseTextDocument: close.register,
      onDidChangeTextDocument: change.register, onDidSaveTextDocument: save.register
    }
  }, { onDesign: rule => designs.push(rule), onEat: amount => meals.push(amount) });
  return {
    open, change, close, save, meals, signals, designs,
    publish(document, rules) {
      reports.set(document.uri, rules);
      diagnose.fire({ uris: [document.uri] });
    }
  };
}

test('diagnostics seed silently, coalesce across files, and ignore republishing and movement', async t => {
  const a = doc('a.ts', ''), b = doc('b.tsx', '');
  const original = issue('complexity'), second = issue('jsx-a11y/alt-text');
  const events = session([a], new Map([[a.uri, [original]]]));
  t.after(() => events.signals.dispose());
  events.open.fire(b);
  events.publish(b, [second]); // Initial lint of an existing file.
  events.publish(a, [{ ...original, range: { start: { line: 17 } } }]);
  await delay(200);
  assert.deepEqual(events.designs, []);

  events.publish(a, []);
  events.publish(a, [original]);
  await delay(200);
  assert.deepEqual(events.designs, []);
  events.publish(a, [original, original]);
  events.publish(b, [second, issue('import/no-cycle')]);
  await delay(200);
  assert.deepEqual(events.designs, ['eslint/complexity']);

  const c = doc('c.tsx', '');
  events.open.fire(c);
  events.change.fire({ document: c, contentChanges: [{ text: '<img />' }] });
  events.publish(c, [second]);
  await delay(200);
  assert.deepEqual(events.designs, ['eslint/complexity', 'jsx-a11y/alt-text']);
  events.publish(c, [second, second]);
  events.signals.dispose();
  await delay(200);
  assert.deepEqual(events.designs, ['eslint/complexity', 'jsx-a11y/alt-text']);
});

test('eats only the net decrease between saved versions in the same open source document', () => {
  const a = doc('a.ts', '// TODO: simplify\n// HACK: remove workaround');
  const b = doc('b.ts', '// FIXME: replace');
  const events = session([a], new Map());
  events.open.fire(b);
  a.text = '/* TODO: still here */';
  events.change.fire({ document: a, contentChanges: [{ text: a.text }] });
  events.save.fire(b);
  assert.deepEqual(events.meals, []);
  events.save.fire(a);
  events.save.fire(a);
  assert.deepEqual(events.meals, [1]);
  events.close.fire(a);
  a.text = '';
  events.open.fire(a);
  events.save.fire(a);
  assert.deepEqual(events.meals, [1]);
  b.text = '// TODO: fix\n// FIXME: clean up\n// HACK: shim';
  events.save.fire(b);
  b.text = '';
  events.save.fire(b);
  assert.deepEqual(events.meals, [1, 3]);
  events.signals.dispose();
});

test('skips oversized sources before reading their text and seeds again when they shrink', () => {
  const source = doc('generated.cpp', '// TODO: remove');
  const events = session([source], new Map());
  const read = source.getText;
  source.getText = () => assert.fail('oversized source was read');
  source.text = 'a'.repeat(1024 * 1024 + 1);
  events.save.fire(source);
  source.text = '\n'.repeat(20_000);
  events.save.fire(source);
  source.text = '// HACK: replace';
  source.getText = read;
  events.save.fire(source);
  assert.deepEqual(events.meals, []);
  source.text = '';
  events.save.fire(source);
  assert.deepEqual(events.meals, [1]);
  events.signals.dispose();
});
