'use strict';

const architectureRules = new Set([
  'complexity', 'max-depth', 'max-nested-callbacks', 'sonarjs/cognitive-complexity',
  'import/no-cycle', 'import/no-restricted-paths', 'boundaries/element-types'
]);

function designRule(diagnostic) {
  if (diagnostic.severity !== 0 && diagnostic.severity !== 1) return;
  const source = (diagnostic.source || '').toLowerCase();
  const code = typeof diagnostic.code === 'object' ? diagnostic.code?.value : diagnostic.code;
  if (typeof code !== 'string' || !code) return;
  const rule = code.toLowerCase();
  if (/^jsx-a11y\/[\w-]+$/.test(rule) || /^lint\/a11y\/[\w-]+$/.test(rule)) return rule;
  if (/^axe(?:[- ](?:accessibility[- ])?linter)?$/.test(source)) return 'axe/' + rule;
  if (source === 'eslint' && architectureRules.has(rule)) return 'eslint/' + rule;
  if (source === 'biome' && rule === 'lint/complexity/noexcessivecognitivecomplexity') return rule;
  // These rules address a stylesheet's presentation or specificity. Syntax
  // errors, configuration messages and purely typographic lint go elsewhere.
  if (source === 'stylelint' && /^(?:color-|font(?:-family|-weight)?-|selector-max-|declaration-no-important$)/.test(rule)) {
    return 'stylelint/' + rule;
  }
}

function ruleCounts(diagnostics) {
  const counts = new Map();
  for (const diagnostic of diagnostics) {
    const rule = designRule(diagnostic);
    if (rule) counts.set(rule, (counts.get(rule) || 0) + 1);
  }
  return counts;
}

// Consume quoted text as a whole before looking for a comment opener.
const quotes = /"(?:\\[\s\S]|[^"\\\r\n])*(?:"|(?=[\r\n]|$))|'(?:\\[\s\S]|[^'\\\r\n])*(?:'|(?=[\r\n]|$))/.source;
const backticks = /\x60(?:\\[\s\S]|[^\x60\\])*(?:\x60|$)/.source;
const tripleQuotes = /"""(?:\\[\s\S]|"(?!"")|[^"\\])*(?:"""|$)|'''(?:\\[\s\S]|'(?!'')|[^'\\])*(?:'''|$)/.source;
const blockComment = /\/\*[\s\S]*?(?:\*\/|$)/.source;
const slashComments = new RegExp([quotes, backticks, '(?<comment>\\/\\/[^\\r\\n]*|' + blockComment + ')'].join('|'), 'g');
const cppRawString = /R"(?<delimiter>[^\s()\\]{0,16})\([\s\S]*?(?:\)\k<delimiter>"|$)/.source;
const cppComments = new RegExp(cppRawString + '|' + slashComments.source, 'g');
const textBlockComments = new RegExp(tripleQuotes + '|' + slashComments.source, 'g');
const cssComments = new RegExp(quotes + '|(?<comment>' + blockComment + ')', 'g');
const pythonComments = new RegExp([tripleQuotes, quotes, '(?<comment>#[^\\r\\n]*)'].join('|'), 'g');
const htmlComments = /(?<comment><!--[\s\S]*?(?:-->|$))|<(?:[^"'<>]|"[^"]*"|'[^']*')*>/g;
const grammars = new Map();
for (const id of ['javascript', 'javascriptreact', 'typescript', 'typescriptreact', 'jsonc', 'go', 'c', 'scss', 'less']) {
  grammars.set(id, slashComments);
}
grammars.set('css', cssComments);
grammars.set('cpp', cppComments);
grammars.set('java', textBlockComments);
grammars.set('swift', textBlockComments);
grammars.set('python', pythonComments);
grammars.set('html', htmlComments);

function markerCount(language, text) {
  const grammar = grammars.get(language);
  if (!grammar || !/\b(?:TODO|FIXME|HACK)\b/.test(text)) return 0;
  let count = 0;
  for (const token of text.matchAll(grammar)) {
    if (!token.groups.comment) continue;
    const body = token.groups.comment.replace(/^(?:\/{2,}|\/\*+|#+|<!--)/, '');
    for (const line of body.split(/\r\n?|\n/)) {
      if (/^\s*\*?\s*(?:TODO|FIXME|HACK)\b/.test(line)) count++;
    }
  }
  return count;
}

function documentMarkers(document) {
  // Avoid joining and tokenizing large generated sources on the extension host.
  if (document.lineCount > 20_000) return;
  const end = document.lineAt(document.lineCount - 1).range.end;
  if (document.offsetAt(end) > 1024 * 1024) return;
  return markerCount(document.languageId, document.getText());
}

function createCodeSignals(vscode, { onDesign, onEat }) {
  const { workspace, languages } = vscode;
  const savedMarkers = new WeakMap();
  const baselines = new Map();
  const waitingForFirstReport = new Set();
  const pending = new Map();
  let timer;

  function storeRules(key, counts) {
    if (counts.size) baselines.set(key, counts);
    else baselines.delete(key);
  }

  function open(document) {
    const key = document.uri.toString();
    const diagnostics = languages.getDiagnostics(document.uri);
    storeRules(key, ruleCounts(diagnostics));
    if (!diagnostics.length) waitingForFirstReport.add(key);
    if (['file', 'vscode-remote', 'untitled'].includes(document.uri.scheme) && grammars.has(document.languageId)) {
      savedMarkers.set(document, documentMarkers(document));
    }
  }

  function flush() {
    let firstNewRule;
    for (const [key, uri] of pending) {
      const current = ruleCounts(languages.getDiagnostics(uri));
      const previous = baselines.get(key);
      if (!firstNewRule && !waitingForFirstReport.has(key)) {
        for (const [rule, count] of current) {
          if (count > (previous?.get(rule) || 0)) {
            firstNewRule = rule;
            break;
          }
        }
      }
      if (current.size) waitingForFirstReport.delete(key);
      storeRules(key, current);
    }
    pending.clear();
    if (firstNewRule) onDesign(firstNewRule);
  }

  for (const [uri, diagnostics] of languages.getDiagnostics()) storeRules(uri.toString(), ruleCounts(diagnostics));
  for (const document of workspace.textDocuments) open(document);
  const subscriptions = [
    workspace.onDidOpenTextDocument(open),
    workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
      if (contentChanges.length) waitingForFirstReport.delete(document.uri.toString());
    }),
    workspace.onDidCloseTextDocument(document => {
      const key = document.uri.toString();
      savedMarkers.delete(document);
      waitingForFirstReport.delete(key);
      pending.delete(key);
    }),
    workspace.onDidSaveTextDocument(document => {
      if (!savedMarkers.has(document)) return;
      const previous = savedMarkers.get(document);
      const current = documentMarkers(document);
      savedMarkers.set(document, current);
      if (current !== undefined && previous !== undefined && current < previous) onEat(previous - current);
    }),
    languages.onDidChangeDiagnostics(({ uris }) => {
      for (const uri of uris) pending.set(uri.toString(), uri);
      clearTimeout(timer);
      timer = setTimeout(flush, 160);
    })
  ];
  return {
    dispose() {
      clearTimeout(timer);
      for (const subscription of subscriptions) subscription.dispose();
    }
  };
}

module.exports = { createCodeSignals, designRule, markerCount };
