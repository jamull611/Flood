const ENV = require('./helpers/env');
// Label with AI is a paid feature: a user without access sees the free way instead, and nothing is sent to Claude.
// If the function refuses (402) anyway, labeling stops cleanly and the photos stay unlabeled (not "failed").
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const { makeImages } = require('./helpers/images');
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
async function page(b, ai, fnStatus) {
  const ctx = await b.newContext({ viewport: { width: 1100, height: 900 } });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|osrm|photon/, r => r.abort());
  await ctx.route('**/supabase-js@*/**', r => r.fulfill({ body: fs.readFileSync(ENV.OUT + '/fake2.js'), contentType: 'text/javascript' }));
  await ctx.exposeBinding('__db', () => ({ data: [] }));
  const calls = [];
  await ctx.route('**/functions/v1/photo-labels', r => { calls.push(1); r.fulfill({ status: fnStatus, contentType: 'application/json', body: JSON.stringify(fnStatus === 402 ? { error: 'Label with AI is part of the paid plan. Use "Export for labeling in chat" to label for free.', notPaid: true } : { photos: [] }) }); });
  await ctx.addInitScript(ai => {
    window.__aiLabels = ai;
    if (localStorage.getItem('fakeSession')) return;
    localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [{ id: 'c1', insured: 'Jane Sample', status: 'Inspected' }], settings: {}, lastPlan: null }));
    localStorage.setItem('fakeSession', JSON.stringify({ user: { id: 'jim', email: 'jim@x.com' } }));
    localStorage.setItem('adjusterClaimTracker.owner', JSON.stringify({ id: 'jim', email: 'jim@x.com' }));
  }, ai);
  const P = await ctx.newPage(); P.errs = []; P.on('pageerror', e => P.errs.push(e.message)); P.calls = calls;
  await P.goto(ENV.APP); await P.waitForTimeout(1200);
  await P.evaluate(() => { const sb = window.cloudSync.client(); sb.auth.getSession = async () => ({ data: { session: { access_token: 'jwt' } } }); window.photos.open('c1'); });
  await P.waitForTimeout(400);
  const files = fs.readdirSync(ENV.OUT + '/phimg').sort().slice(0, 3).map(f => path.join(ENV.OUT, 'phimg', f));
  await P.setInputFiles('#phPick', files); await P.waitForFunction(() => document.querySelectorAll('.ph-row').length === 3, null, { timeout: 60000 });
  return P;
}
(async () => {
  await makeImages();
  const b = await chromium.launch();
  // 1. no access
  let P = await page(b, false, 200);
  check('no access: the button says it\'s the paid plan', /paid plan/.test(await P.textContent('#phLabel')), await P.textContent('#phLabel'));
  await P.click('#phLabel'); await P.waitForTimeout(300);
  const st = await P.textContent('#phStatus');
  check('tapping it explains and points to the free way', /paid plan/.test(st) && /Export for labeling in chat/.test(st), st);
  check('nothing sent to Claude', P.calls.length === 0, P.calls.length);
  check('photos left unlabeled, not failed', (await P.$$('.ph-row.error, .ph-row [data-status="error"]')).length === 0);
  // 2. app thinks it has access, but the server says no (402)
  P = await page(b, true, 402);
  check('with access: the usual Label 3 with AI button', (await P.textContent('#phLabel')).trim() === '✨ Label 3 with AI', await P.textContent('#phLabel'));
  await P.click('#phLabel'); await P.waitForTimeout(800);
  const st2 = await P.textContent('#phStatus');
  check('server refuses: stops after one try with the paid-plan note', P.calls.length === 1 && /paid plan/.test(st2), JSON.stringify([P.calls.length, st2]));
  check('...and the button now says paid plan', /paid plan/.test(await P.textContent('#phLabel')));
  const errsReported = await P.evaluate(() => window.errlog.pending());
  check('not reported as an app error', errsReported === 0, errsReported);
  console.log(`\n${ok} passed, ${bad} failed`, P.errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
