#!/usr/bin/env node
// Translation check (Node only, no browser): every translation key exists in the six languages.
// Usage: node tests/i18n-check.js [--verbose]
// Checks, from src/:
//   1. every key of I18N.en is translated in each LOCALE_PATCHES language (fr, es, zh, hi, ar),
//      including the small blocks added after mergeLocale — a missing key silently falls back to English
//      (except the short SAME_AS_ENGLISH list of words identical to English);
//   2. every fractal of FRACTALS has a [name, description] in each of the 5 languages;
//   3. every key used by the page (data-i18n*, "{x.key}", t('…'), ux('…')) exists in I18N.en.
// Keys present in a language but absent from English are listed as warnings.
// Exit code 0 = OK, 1 = at least one missing key.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = path.join(__dirname, '..', 'src');
const VERBOSE = process.argv.includes('--verbose');
const read = rel => fs.readFileSync(path.join(SRC, rel), 'utf8');

// ── Load the dictionaries without a browser ───────────────────────────
// 13-i18n.js is run up to I18N_EXTRA, with one change: each language starts from its
// own patch instead of being merged with English, so the keys it really provides can
// be told apart from those it inherits.
const i18nSrc = read('js/13-i18n.js');
const MERGE = 'for(const code in LOCALE_PATCHES) I18N[code]=mergeLocale(I18N.en,LOCALE_PATCHES[code]);';
const STOP = 'const I18N_EXTRA={};';
if (!i18nSrc.includes(MERGE) || !i18nSrc.includes(STOP)) {
  console.error('13-i18n.js a changé de structure : mets à jour MERGE / STOP dans tests/i18n-check.js');
  process.exit(1);
}
const code = i18nSrc.slice(0, i18nSrc.indexOf(STOP))
  .replace(MERGE, 'for(const code in LOCALE_PATCHES) I18N[code]=__copy(LOCALE_PATCHES[code]);')
  + '\n;({I18N, LOCALE_ORDER});';
// Deep copy that keeps functions (some texts are functions of a count).
const copy = v => Array.isArray(v) ? v.map(copy) : v && typeof v === 'object'
  ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) : v;
const ctx = vm.createContext({ __copy: copy, console });
const { I18N, LOCALE_ORDER } = vm.runInContext(code, ctx, { filename: '13-i18n.js' });

// FRACTALS ids: parsed from the catalogue literal (name/desc in English live there).
const stateSrc = read('js/02-state-config.js');
const catStart = stateSrc.indexOf('const FRACTALS=[');
const catalogue = stateSrc.slice(catStart, stateSrc.indexOf('];', catStart));
const fractals = [...catalogue.matchAll(/\{id:(\d+),name:'((?:[^'\\]|\\.)*)'/g)].map(m => ({ id: m[1], name: m[2] }));

// ── Helpers ────────────────────────────────────────────────────────────
const isObj = v => v && typeof v === 'object';
// Leaf paths of a dictionary (arrays are walked by index; functions count as leaves).
function leaves(node, prefix = '', out = new Map()) {
  for (const k of Object.keys(node)) {
    const p = prefix ? prefix + '.' + k : k;
    if (isObj(node[k])) leaves(node[k], p, out); else out.set(p, node[k]);
  }
  return out;
}
const get = (node, p) => p.split('.').reduce((n, s) => (n == null ? undefined : n[s]), node);

const errors = [], warnings = [];
const langs = LOCALE_ORDER.filter(l => l !== 'en');
// Words that are the same as in English, accepted without a translation (keep this list short:
// anything that a translator would write differently does not belong here).
const SAME_AS_ENGLISH = {
  '*': ['groups.3D', 'x.fps', 'd3.fps', 'x.buddha'],
  fr: ['ui.zoom', 'x.zoomInTitle', 'x.zoomOutTitle', 'ui.navigation', 'ui.helpNav', 'd3.nav', 'ui.palette', 'd3.palette',
       'ui.trapCube', 'd3.trapCube', 'd3.trapType', 'd3.actions', 'effects.distance', 'effects.expShort', 'x.navDrawer',
       'x.languageNames.hi', 'x.exportAAStd'],
  es: ['ui.zoom', 'x.zoomInTitle', 'x.zoomOutTitle', 'ui.fractal', 'd3.fractal', 'ui.real', 'ui.importError',
       'ui.importReadError', 'effects.expShort', 'x.languageNames.hi'],
};
const sameAsEnglish = (lang, p) => SAME_AS_ENGLISH['*'].includes(p) || (SAME_AS_ENGLISH[lang] || []).includes(p);
// Sections whose English text comes from elsewhere (FRACTALS, TOUR_STEPS): checked separately.
const SEPARATE = new Set(['fractals', 'tour']);

// 1. English keys present in each language
const en = leaves(I18N.en);
for (const lang of langs) {
  const dict = I18N[lang];
  if (!dict) { errors.push(`[${lang}] langue absente de LOCALE_PATCHES`); continue; }
  const missing = [];
  for (const p of en.keys()) {
    if (SEPARATE.has(p.split('.')[0])) continue;
    if (get(dict, p) === undefined && !sameAsEnglish(lang, p)) missing.push(p);
  }
  missing.forEach(p => errors.push(`[${lang}] clé manquante : ${p}  (anglais : ${JSON.stringify(String(en.get(p))).slice(0, 70)})`));
  for (const p of leaves(dict).keys()) {
    if (SEPARATE.has(p.split('.')[0])) continue;
    if (get(I18N.en, p) === undefined) warnings.push(`[${lang}] clé absente de l'anglais : ${p}`);
  }
}

// 2. Fractal names and descriptions, tour steps
for (const lang of langs) {
  const tr = (I18N[lang] || {}).fractals || {};
  for (const f of fractals) {
    const e = tr[f.id];
    if (!Array.isArray(e) || !e[0] || !e[1]) errors.push(`[${lang}] fractale ${f.id} (${f.name}) : nom ou description manquant`);
  }
}
const tourLens = langs.map(l => ((I18N[l] || {}).tour || []).length);
if (new Set(tourLens).size > 1) errors.push('visite guidée : nombre d’étapes différent selon la langue (' + langs.map((l, i) => l + '=' + tourLens[i]).join(', ') + ')');

// 3. Keys used by the page exist in English
const used = new Map();   // key → where
const use = (k, where) => { if (!used.has(k)) used.set(k, where); };
const html = read('index.html');
for (const m of html.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)) {
  const spec = m[1];
  if (spec.includes('{')) for (const k of spec.matchAll(/\{([\w.]+)\}/g)) use(k[1], 'index.html');
  else use(spec, 'index.html');
}
for (const file of fs.readdirSync(path.join(SRC, 'js')).filter(f => f.endsWith('.js'))) {
  const js = read('js/' + file).replace(/^\s*\/\/.*$/gm, '');   // skip comment lines
  for (const m of js.matchAll(/\bux\(\s*'([\w]+)'/g)) use('x.' + m[1], file);
  for (const m of js.matchAll(/\bt\(\s*'([a-zA-Z]\w*(?:\.\w+)+)'/g)) use(m[1], file);
  for (const m of js.matchAll(/data-i18n(?:-[a-z-]+)?="([\w.]+)"/g)) use(m[1], file);
}
for (const [k, where] of used) {
  if (get(I18N.en, k) === undefined) errors.push(`[en] clé utilisée mais absente : ${k}  (${where})`);
}

// ── Report ─────────────────────────────────────────────────────────────
console.log(`${en.size} clés anglaises, ${fractals.length} fractales, ${used.size} clés utilisées par la page, langues : ${langs.join(', ')}`);
if (warnings.length) {
  console.log(`\n⚠ ${warnings.length} avertissement(s) (clés en trop, sans effet)` + (VERBOSE ? ' :' : ' — détail avec --verbose'));
  if (VERBOSE) warnings.forEach(w => console.log('  - ' + w));
}
if (errors.length) {
  console.log(`\n✗ ${errors.length} traduction(s) manquante(s) :`);
  errors.forEach(e => console.log('  - ' + e));
  const per = {};
  errors.forEach(e => { const l = (e.match(/^\[(\w+)\]/) || [, 'autre'])[1]; per[l] = (per[l] || 0) + 1; });
  console.log('\nPar langue : ' + Object.entries(per).map(([l, n]) => l + ' ' + n).join(', '));
  process.exit(1);
}
console.log('\n✓ Toutes les clés existent dans les six langues');
