const ENV = require('./helpers/env');
// The pay formula starts blank for a new user: pay stays hidden until all four numbers are filled in.
// Someone who already saved their numbers keeps them.
const { chromium } = require('playwright');
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
async function page(b, settings) {
  const ctx = await b.newContext({ viewport: { width: 1200, height: 900 } });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr\.net\/npm\/@supabase/, r => r.abort());
  await ctx.addInitScript(st => { if (!localStorage.getItem('adjusterClaimTracker.v1')) localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [{ id: 'c1', insured: 'Jane Sample', status: 'Scheduled', reserves: '48000' }], settings: st, lastPlan: null })); }, settings);
  const P = await ctx.newPage(); P.errs = []; P.on('pageerror', e => P.errs.push(e.message));
  await P.goto(ENV.APP); await P.waitForTimeout(800);
  await P.evaluate(() => showTab('claims')); await P.waitForTimeout(200);
  return P;
}
(async () => {
  const b = await chromium.launch();
  let P = await page(b, {});
  check('new user: pay formula boxes are empty', (await P.evaluate(() => ['sA', 'sB', 'sC', 'sD'].map(id => document.getElementById(id).value).join(''))) === '');
  check('new user: no pay cards', !/Total pay/.test(await P.textContent('#cards')) && /Total billed/.test(await P.textContent('#cards')));
  check('new user: pay column shows a dash', (await P.evaluate(() => state.claims.map(enrich)[0].pay)) === 0 && /–/.test(await P.textContent('#tab-claims table tbody')) && !/\$0\.00/.test(await P.textContent('#claimsTable tfoot')), await P.textContent('#claimsTable tfoot'));
  await P.evaluate(() => showTab('settings')); await P.waitForTimeout(200);
  check('settings explain how to fill it in', /Fill in all four numbers/.test(await P.textContent('#payCheck')), await P.textContent('#payCheck'));
  for (const [id, v] of [['sA', '0.7'], ['sB', '5'], ['sC', '0.75'], ['sD', '0.95']]) { await P.fill('#' + id, v); await P.press('#' + id, 'Tab'); }
  await P.evaluate(() => showTab('claims')); await P.waitForTimeout(200);
  check('after filling it in: pay shows', /Total pay/.test(await P.textContent('#cards')) && /\$1,111\.14/.test(await P.textContent('#tab-claims table tbody')), await P.textContent('#cards'));
  check('Check line shows example pay', /biller \$1,650 →/.test(await P.textContent('#payCheck')));
  const errs = P.errs.slice();
  P = await page(b, { pay: { a: 0.6, b: 0, c: 1, d: 1 } });
  check('saved numbers are kept', (await P.evaluate(() => S().pay.a)) === 0.6 && /\$1,341/.test(await P.textContent('#tab-claims table tbody')), await P.textContent('#tab-claims table tbody'));
  console.log(`\n${ok} passed, ${bad} failed`, errs.concat(P.errs)); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
