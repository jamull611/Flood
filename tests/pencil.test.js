const ENV = require('./helpers/env');
const { chromium } = require('playwright');
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
(async () => {
  const b = await chromium.launch(); const P = await (await b.newContext()).newPage();
  await P.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr\.net\/npm\/@supabase/, r => r.abort());
  await P.goto('file://' + ENV.ROOT + '/adjuster-claim-tracker.html'); await P.waitForTimeout(800);
  await P.evaluate(() => { window.__n = 0; const bt = document.createElement('button'); bt.id = 'tb'; bt.textContent = 'x'; bt.style.cssText = 'position:fixed;left:10px;top:300px;width:80px;height:40px;z-index:99999'; bt.onclick = () => window.__n++; document.body.appendChild(bt); });
  // 1) app reports a Pencil tap the page never saw -> one click
  await P.evaluate(() => window.__penTap(50, 320)); await P.waitForTimeout(500);
  check('app-reported Pencil tap clicks the button once', await P.evaluate(() => window.__n) === 1);
  // 2) a normal tap where the app also reports it -> still one click
  await P.evaluate(() => { const at = Date.now(); document.getElementById('tb').click(); window.__penTap(50, 320); }); await P.waitForTimeout(500);
  check('tap the page got itself is not doubled', await P.evaluate(() => window.__n) === 2);
  // 3) pen pointerup with no click -> clicked
  await P.evaluate(() => document.getElementById('tb').dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'pen' }))); await P.waitForTimeout(500);
  check('Pencil tap without a click gets clicked', await P.evaluate(() => window.__n) === 3);
  // 4) Pencil tap on an SVG shape (no click() method in some WebViews) -> still clicked, no error
  await P.evaluate(() => { window.__s = 0; const sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); sv.style.cssText = 'position:fixed;left:200px;top:300px;width:80px;height:40px;z-index:99999'; const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect'); r.setAttribute('width', 80); r.setAttribute('height', 40); r.id = 'sr'; r.addEventListener('click', () => window.__s++); sv.appendChild(r); document.body.appendChild(sv); r.click = undefined; Object.defineProperty(r, 'click', { value: undefined }); });
  const errs = []; P.on('pageerror', e => errs.push(e.message));
  await P.waitForTimeout(700); await P.evaluate(() => window.__penTap(240, 320)); await P.waitForTimeout(500);
  check('Pencil tap on an element without click() still clicks it', await P.evaluate(() => window.__s) === 1 && !errs.length, errs.join());
  console.log(`\n${ok} passed, ${bad} failed`); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
