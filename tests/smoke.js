#!/usr/bin/env node
// Logic smoke test (fast, no GPU needed): runs the page in test mode (?test=1:
// no home animation, no anti-aliasing, no progressive refinement, no benchmark)
// and checks state, not pictures: no error, right fractal, right zoom, complete
// gallery, 3D engine starting. It never waits for a finished image.
// Usage: node tests/smoke.js [--shots]   (--shots saves screenshots to tests/shots/)
// Exit code 0 = OK, 1 = at least one error (page error, console error, network request, failed check).
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const FILE = 'file://' + path.resolve(__dirname, '..', 'fractal-explorer.html') + '?test=1';
const SHOTS = process.argv.includes('--shots');
const SHOT_DIR = path.join(__dirname, 'shots');

(async () => {
  const errors = [];
  const t0 = Date.now();
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--use-gl=angle',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 });
    Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 });
    try { localStorage.setItem('fractal-interface-tour-seen-v3', '1'); } catch (e) {}
  });
  page.on('pageerror', e => errors.push('[pageerror] ' + (e.stack || e.message)));
  page.on('console', m => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
  page.on('requestfailed', r => errors.push('[request] ' + r.url().slice(0, 120) + ' ' + (r.failure() || {}).errorText));
  page.on('request', r => { if (!/^(file|data|blob):/.test(r.url())) errors.push('[network] requête externe : ' + r.url().slice(0, 120)); });

  if (SHOTS) fs.mkdirSync(SHOT_DIR, { recursive: true });
  const shot = async name => { if (SHOTS) await page.screenshot({ path: path.join(SHOT_DIR, name + '.png'), timeout: 15000 }); };
  const step = async (name, fn) => {
    const t = Date.now();
    try { await fn(); console.log(`  ok  ${name} (${Date.now() - t} ms)`); await shot(name); }
    catch (e) { errors.push(`[étape ${name}] ` + e.message.split('\n')[0]); console.log(`  ÉCHEC ${name}`); await shot(name).catch(() => {}); }
  };
  const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
  const wait = (fn, arg, timeout = 15000) => page.waitForFunction(fn, arg, { timeout, polling: 100 });
  // Click without waiting for the page to finish handling it: the first render after a click can block
  // the page for several seconds under SwiftShader. Playwright still checks that the element is clickable
  // (visible, enabled, not covered) with a trial click; the step then waits for the expected state.
  const click = async locator => {
    await locator.click({ trial: true, timeout: 10000 });
    await locator.evaluate(el => setTimeout(() => el.click(), 0));
  };

  await step('accueil', async () => {
    await page.goto(FILE, { waitUntil: 'load' });
    await wait(() => typeof bootApp === 'function' && document.body.classList.contains('at-home')
      && document.querySelector('#homeStrip [data-launch="0"]'));
    await page.waitForTimeout(300);   // the home animation would start within two frames
    const r = await page.evaluate(() => ({ test: TEST_MODE, aa: AA.enabled, mini: !!miniState.running }));
    expect(r.test === true, 'mode test non activé par ?test=1');
    expect(r.aa === false, 'anticrénelage actif en mode test');
    expect(r.mini === false, "animation d'accueil lancée en mode test");
  });

  await step('mandelbrot', async () => {
    await click(page.locator('#homeStrip [data-launch="0"]'));
    await wait(() => document.getElementById('splash').classList.contains('out')
      && state.ftype === 0 && !document.body.classList.contains('at-home'), null, 40000);
    const r = await page.evaluate(() => ({ name: fractMeta(state.ftype).name, zoom: currentZoom(), bench: !!BENCH2D.running || !!BENCH2D.gips }));
    expect(r.name === 'Mandelbrot', 'fractale inattendue : ' + r.name);
    expect(r.zoom > 0.3 && r.zoom < 3, 'zoom de départ inattendu : ' + r.zoom);
    await page.waitForTimeout(600);   // the 2D benchmark would start 400 ms after opening
    // The opening view settles a moment after launch: wait until it stops changing.
    await wait(() => { const s = String(state.scale) + state.cx + state.cy, same = s === window.__lastView;
      window.__lastView = s; return same && !runtime.interacting; }, null, 20000);
    expect(!(await page.evaluate(() => !!BENCH2D.running || !!BENCH2D.gips)), 'benchmark 2D lancé en mode test');
  });

  await step('zoom', async () => {
    // Zoom ×4 around an off-centre point: the zoom level must follow, and that
    // point must keep its place on screen (new centre = w + f·(c − w)).
    const r = await page.evaluate(() => {
      const z0 = currentZoom();
      window.__preZoomScale = state.scale;
      const w = { x: state.cx.plus(state.scale * 0.2), y: state.cy.minus(state.scale * 0.1) };
      const before = { dx: w.x.minus(state.cx).div(state.scale), dy: w.y.minus(state.cy).div(state.scale) };
      Actions.zoomAt(w, 0.25, { push: true, end: true });
      const after = { dx: w.x.minus(state.cx).div(state.scale), dy: w.y.minus(state.cy).div(state.scale) };
      window.__postZoomScale = state.scale;
      return { ratio: currentZoom() / z0, ddx: before.dx.minus(after.dx).abs().toNumber(), ddy: before.dy.minus(after.dy).abs().toNumber() };
    });
    expect(Math.abs(r.ratio - 4) < 1e-9, 'facteur de zoom ' + r.ratio + ' au lieu de 4');
    expect(r.ddx < 1e-12 && r.ddy < 1e-12, 'le point visé a bougé à l’écran (' + r.ddx + ', ' + r.ddy + ')');
    await wait(() => !runtime.interacting, null, 30000);
    const kept = await page.evaluate(() => state.scale === window.__postZoomScale);
    expect(kept, 'la vue a changé toute seule après le zoom');
    const back = await page.evaluate(() => { undo(); return state.scale === window.__preZoomScale; });
    expect(back, 'annuler ne revient pas au zoom précédent');
  });

  await step('galerie', async () => {
    await click(page.locator('#topFractalName'));
    await wait(() => document.getElementById('galleryModal').classList.contains('open'));
    const r = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('#galleryContent .gallery-card')];
      return { cards: cards.length, fractals: FRACTALS.length, empty: cards.filter(c => !c.textContent.trim()).length };
    });
    expect(r.cards === r.fractals, `galerie incomplète : ${r.cards} cartes pour ${r.fractals} fractales`);
    expect(r.empty === 0, r.empty + ' carte(s) sans texte');
  });

  await step('mandelbulb', async () => {
    await click(page.locator('#galleryContent .gallery-card', { hasText: 'Mandelbulb' }).first());
    await wait(() => state.ftype === 40 && isFractal3D(state.ftype) && document.body.classList.contains('mode3d')
      && !document.getElementById('galleryModal').classList.contains('open'));
    await wait(() => Fractal3D._running && typeof gl3 !== 'undefined' && !!gl3, null, 10000);
    await page.waitForTimeout(500);   // let the first 3D frame start: shader errors show up here
  });

  await browser.close();
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  if (errors.length) {
    console.log(`\n✗ ${errors.length} erreur(s) en ${secs} s :`);
    errors.forEach(e => console.log('  - ' + e.slice(0, 400)));
    process.exit(1);
  }
  console.log(`\n✓ Aucune erreur (${secs} s)` + (SHOTS ? ` — captures dans ${SHOT_DIR}` : ''));
})().catch(e => { console.error('Erreur du test :', e); process.exit(1); });
