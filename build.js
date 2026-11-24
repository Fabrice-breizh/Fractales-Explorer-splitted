#!/usr/bin/env node
// Reassembles src/ into the single offline file fractal-explorer.html.
// Usage: node build.js            (writes fractal-explorer.html)
//        node build.js --check    (exits 1 if fractal-explorer.html is out of date)
//
// src/index.html is the page skeleton. Each marker
//     <!-- @include path/relative/to/src -->
// is replaced by the content of that file, minus ONE final newline if present
// (so a marker alone on its line yields exactly the file's lines). Includes are
// not recursive. No dependencies: Node built-ins only.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'fractal-explorer.html');
const MARKER = /<!-- @include ([^ ]+) -->/g;

function build() {
  const skeleton = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
  const used = [];
  const html = skeleton.replace(MARKER, (_, rel) => {
    const file = path.join(SRC, rel);
    if (!fs.existsSync(file)) throw new Error('Missing include: src/' + rel);
    used.push(rel);
    const text = fs.readFileSync(file, 'utf8');
    return text.endsWith('\n') ? text.slice(0, -1) : text;
  });
  return { html, used };
}

const { html, used } = build();
if (process.argv.includes('--check')) {
  const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : null;
  if (current !== html) {
    console.error('fractal-explorer.html is out of date: run node build.js');
    process.exit(1);
  }
  console.log('fractal-explorer.html is up to date.');
} else {
  fs.writeFileSync(OUT, html);
  console.log('fractal-explorer.html: ' + Buffer.byteLength(html) + ' bytes from ' + used.length + ' files.');
}
