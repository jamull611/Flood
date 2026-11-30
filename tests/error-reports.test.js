const ENV = require('./helpers/env');
// Error reports: a sync failure and a crash are queued on the device and sent to the app_errors table.
const { chromium } = require('playwright'); const fs = require('fs');
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
const inserts = []; let failSync = false, failMsg = 'JWT expired';
async function handle(q) {
  if (q.table === 'app_errors') { inserts.push(...q.rows); return { data: [] }; }
  if (failSync && q.table === 'claims') return { error: { message: failMsg } };
  return { data: [] };
}
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1100, height: 900 } });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|osrm|photon/, r => r.abort());
  await ctx.route('**/supabase-js@*/**', r => r.fulfill({ body: fs.readFileSync(ENV.OUT + '/fake2.js'), contentType: 'text/javascript' }));
  await ctx.exposeBinding('__db', (_, q) => handle(q));
  await ctx.addInitScript(() => {
    if (localStorage.getItem('fakeSession')) return;
    localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [{ id: 'a', insured: 'Adams', status: 'Need to Contact' }], settings: {}, lastPlan: null }));
    localStorage.setItem('fakeSession', JSON.stringify({ user: { id: 'jim', email: 'jim@x.com' } }));
    localStorage.setItem('adjusterClaimTracker.owner', JSON.stringify({ id: 'jim', email: 'jim@x.com' }));
  });
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message));
  await P.goto(ENV.APP); await P.waitForTimeout(1500);
  failSync = true;
  await P.evaluate(() => window.cloudSync.syncNow()); await P.waitForTimeout(500);
  failSync = false;
  await P.evaluate(() => setTimeout(() => { throw new Error('test crash'); }, 0)); await P.waitForTimeout(200);
  await P.evaluate(() => window.errlog.flush()); await P.waitForTimeout(800);
  const kinds = inserts.map(r => r.kind + ':' + r.message);
  check('sync failure reported with the message', inserts.some(r => r.kind === 'sync' && /JWT expired/.test(r.message)), JSON.stringify(kinds));
  check('crash reported with where it happened', inserts.some(r => r.kind === 'error' && /test crash/.test(r.message) && r.detail && r.detail.stack), JSON.stringify(kinds));
  check('reports carry the version and device', inserts.every(r => r.version >= 51 && /browser/.test(r.platform)), JSON.stringify(inserts[0]));
  check('queue emptied after sending', (await P.evaluate(() => window.errlog.pending())) === 0);
  const n = inserts.length;
  failSync = true; await P.evaluate(() => window.cloudSync.syncNow()); failSync = false; await P.evaluate(() => window.errlog.flush()); await P.waitForTimeout(500);
  check('the same error isn\'t reported twice within 10 minutes', inserts.length === n, JSON.stringify(inserts.map(r => r.kind)));
  // dropped connections: only the third failure in a row is reported
  const n2 = inserts.length; failMsg = 'TypeError: Load failed'; failSync = true;
  for (let i = 0; i < 2; i++) await P.evaluate(() => window.cloudSync.syncNow());
  await P.evaluate(() => window.errlog.flush()); await P.waitForTimeout(500);
  check('one or two dropped connections are not reported', inserts.length === n2, JSON.stringify(inserts.slice(n2)));
  await P.evaluate(() => window.cloudSync.syncNow()); await P.evaluate(() => window.errlog.flush()); await P.waitForTimeout(500);
  failSync = false;
  check('the third in a row is reported', inserts.length === n2 + 1 && /3 syncs in a row/.test(inserts[n2].message), JSON.stringify(inserts.slice(n2)));
  console.log(`\n${ok} passed, ${bad} failed`); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
