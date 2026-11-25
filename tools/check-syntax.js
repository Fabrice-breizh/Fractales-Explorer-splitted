#!/usr/bin/env node
// Syntax check of the inline scripts of the assembled file (acorn, ES2022, script mode).
// Usage: node tools/check-syntax.js [file.html]   (default: fractal-explorer.html)
// Exit code 0 = every <script> parses, 1 = syntax error (location printed).
'use strict';
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');

const file = path.resolve(process.argv[2] || path.join(__dirname, '..', 'fractal-explorer.html'));
const html = fs.readFileSync(file, 'utf8');
const re = /<script\b[^>]*>([\s\S]*?)<\/script>/g;
let m, n = 0, failed = 0;
while ((m = re.exec(html))) {
  n++;
  const code = m[1];
  if (!code.trim()) continue;
  const startLine = html.slice(0, m.index).split('\n').length;
  try {
    acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script' });
    console.log(`  ok  script #${n} (${code.length} car., ligne ${startLine})`);
  } catch (e) {
    failed++;
    const line = e.loc ? startLine + e.loc.line - 1 : '?';
    const src = e.loc ? code.split('\n')[e.loc.line - 1] || '' : '';
    console.log(`  ÉCHEC script #${n} : ${e.message} → ${path.basename(file)} ligne ${line}`);
    if (src) console.log('        ' + src.slice(Math.max(0, e.loc.column - 80), e.loc.column + 80));
  }
}
if (failed) { console.log(`\n✗ ${failed} script(s) en erreur`); process.exit(1); }
console.log(`\n✓ Syntaxe correcte (${n} scripts)`);
