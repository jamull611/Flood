const ENV = require('./helpers/env');
// Older Android WebViews (Chrome 90) have no Array.prototype.at; opening the new-claim form must still work.
const { chromium } = require('playwright'); const fs = require('fs');
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1100, height: 900 } });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|osrm|photon/, r => r.abort());
  await ctx.route('**/supabase-js@*/**', r => r.fulfill({ body: fs.readFileSync(ENV.OUT + '/fake2.js'), contentType: 'text/javascript' }));
  await ctx.addInitScript(() => { delete Array.prototype.at; });
  const P = await ctx.newPage(); P.errs = []; P.on('pageerror', e => P.errs.push(e.message));
  await P.goto(ENV.APP); await P.waitForTimeout(1200);
  const r = await P.evaluate(() => { try { openClaim(null); return { open: document.querySelector('dialog').open }; } catch (e) { return { err: e.message }; } });
  check('new-claim form opens without Array.prototype.at', r.open === true && !r.err, JSON.stringify(r));
  check('no page errors', P.errs.length === 0, P.errs.join('; '));
  console.log(`\n${ok} passed, ${bad} failed`, P.errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
