const ENV = require('./helpers/env');
// App Store / Google Play requirements: Delete my account (calls delete-account, signs out, clears the device),
// a privacy policy link, and no "paid plan" wording inside the store apps.
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const { makeImages } = require('./helpers/images');
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
async function page(b, { native = false, ai = true, delStatus = 200 } = {}) {
  const ctx = await b.newContext({ viewport: { width: 1100, height: 900 } });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|osrm|photon/, r => r.abort());
  await ctx.route('**/supabase-js@*/**', r => r.fulfill({ body: fs.readFileSync(ENV.OUT + '/fake2.js'), contentType: 'text/javascript' }));
  await ctx.exposeBinding('__db', () => ({ data: [] }));
  const calls = [];
  await ctx.route('**/functions/v1/delete-account', r => { calls.push(r.request().headers().authorization); r.fulfill({ status: delStatus, contentType: 'application/json', body: JSON.stringify(delStatus === 200 ? { deleted: true } : { error: 'boom' }) }); });
  await ctx.route('**/functions/v1/photo-labels', r => r.fulfill({ status: 402, contentType: 'application/json', body: JSON.stringify({ error: 'Label with AI is part of the paid plan.' }) }));
  await ctx.addInitScript(({ native, ai }) => {
    window.__aiLabels = ai;
    if (native) window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', nativePromise: async () => ({}) };
    if (localStorage.getItem('fakeSession') || sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [{ id: 'c1', insured: 'Jane Sample', status: 'Inspected' }], settings: {}, lastPlan: null }));
    localStorage.setItem('fakeSession', JSON.stringify({ user: { id: 'jim', email: 'jim@x.com' } }));
    localStorage.setItem('adjusterClaimTracker.owner', JSON.stringify({ id: 'jim', email: 'jim@x.com' }));
  }, { native, ai });
  const P = await ctx.newPage(); P.errs = []; P.on('pageerror', e => P.errs.push(e.message)); P.calls = calls;
  P.dialogs = []; P.on('dialog', d => { P.dialogs.push(d.message()); d.accept(); });
  await P.goto(ENV.APP); await P.waitForTimeout(1200);
  await P.evaluate(() => { const sb = window.cloudSync.client(); sb.auth.getSession = async () => ({ data: { session: { access_token: 'jwt' } } }); showTab('settings'); });
  await P.waitForTimeout(200);
  return P;
}
(async () => {
  await makeImages();
  const b = await chromium.launch();
  // 1. Delete my account
  let P = await page(b);
  check('Delete my account button is there when signed in', await P.isVisible('#csDelAcct'));
  await P.click('#csDelAcct'); await P.waitForTimeout(800);
  check('asks twice before deleting', P.dialogs.length === 2 && /Delete your account/.test(P.dialogs[0]), JSON.stringify(P.dialogs));
  check('calls delete-account with the sign-in token', P.calls.length === 1 && P.calls[0] === 'Bearer jwt', JSON.stringify(P.calls));
  const after = await P.evaluate(() => ({ user: window.cloudSync.user && window.cloudSync.user(), claims: JSON.parse(localStorage.getItem('adjusterClaimTracker.v1') || '{"claims":[]}').claims.length, note: document.querySelector('#csNote').textContent }));
  check('signed out and claims cleared from the device', !after.user && after.claims === 0, JSON.stringify(after));
  check('says it was deleted', /deleted/.test(after.note), after.note);
  const errs1 = P.errs.slice();
  // 2. server error: nothing removed locally
  P = await page(b, { delStatus: 500 });
  await P.click('#csDelAcct'); await P.waitForTimeout(800);
  const kept = await P.evaluate(() => ({ user: !!(window.cloudSync.user && window.cloudSync.user()), claims: JSON.parse(localStorage.getItem('adjusterClaimTracker.v1')).claims.length, note: document.querySelector('#csNote').textContent }));
  check('server error: still signed in, claims kept, says nothing was deleted', kept.user && kept.claims === 1 && /Nothing was deleted/.test(kept.note), JSON.stringify(kept));
  // 3. privacy policy link + page
  check('About has a privacy policy link', (await P.getAttribute('#privacyLink', 'href')) === 'privacy.html');
  const priv = fs.readFileSync(path.join(ENV.ROOT, 'privacy.html'), 'utf8');
  check('privacy page explains deleting the account', /Delete my account/.test(priv));
  check('privacy page has a support email', /mailto:[^"]+@/.test(priv));
  // 4. store app: no paid-plan wording
  P = await page(b, { native: true, ai: false });
  await P.evaluate(() => window.photos.open('c1')); await P.waitForTimeout(400);
  const files = fs.readdirSync(ENV.OUT + '/phimg').sort().slice(0, 2).map(f => path.join(ENV.OUT, 'phimg', f));
  await P.setInputFiles('#phPick', files); await P.waitForFunction(() => document.querySelectorAll('.ph-row').length === 2, null, { timeout: 60000 });
  const btn = await P.textContent('#phLabel');
  check('store app: button doesn\'t mention a paid plan', !/paid/i.test(btn) && /not on this account/.test(btn), btn);
  await P.click('#phLabel'); await P.waitForTimeout(300);
  const st = await P.textContent('#phStatus');
  check('store app: note points to the free way, no paid plan', !/paid/i.test(st) && /Label by tapping/.test(st), st);
  console.log(`\n${ok} passed, ${bad} failed`, errs1.concat(P.errs)); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
