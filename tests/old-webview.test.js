const ENV = require('./helpers/env');
// Old Android WebView (Chrome 90) has no Array.prototype.at. Opening "new claim" used events.at(-1) and crashed.
const { chromium } = require('playwright'); const fs = require('fs');
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1100, height: 900 } });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|osrm|photon/, r => r.abort());
  await ctx.route('**/supabase-js@*/**', r => r.fulfill({ body: fs.readFileSync(ENV.OUT + '/fake2.js'), contentType: 'text/javascript' }));
  await ctx.exposeBinding('__db', () => ({ data: [] }));
  await ctx.addInitScript(() => { delete Array.prototype.at; });
  const P = await ctx.newPage(); P.errs = []; P.on('pageerror', e => P.errs.push(e.message));
  await P.goto(ENV.APP); await P.waitForTimeout(1200);
  check('Array.prototype.at is gone (simulated old WebView)', await P.evaluate(() => typeof [].at === 'undefined'));
  await P.evaluate(() => openClaim(null));
  await P.waitForTimeout(200);
  check('new claim form opens', await P.evaluate(() => document.querySelector('dialog').open));
  check('no page errors', !P.errs.length, P.errs.join('\n'));
  await b.close();
  console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})();
