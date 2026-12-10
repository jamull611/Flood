const ENV = require('./helpers/env');
// AdStrat features show only for accounts allowed in entitlements.adstrat: the Sync button, the Settings panel,
// AdStrat details on a claim, and pasted AdStrat data. Signed out = hidden. The answer is remembered offline.
const { chromium } = require('playwright'); const fs = require('fs');
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
const CLAIM = { id: 'c1', insured: 'Jane Sample', status: 'Inspected', asId: 'A1', asStage: 'Prelim sent', carrier: 'Sample Ins' };
async function page(b, { adstrat = true, signedIn = true } = {}) {
  const ctx = await b.newContext({ viewport: { width: 1100, height: 900 } });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|osrm|photon/, r => r.abort());
  await ctx.route('**/supabase-js@*/**', r => r.fulfill({ body: fs.readFileSync(ENV.OUT + '/fake2.js'), contentType: 'text/javascript' }));
  await ctx.exposeBinding('__db', () => ({ data: [] }));
  await ctx.addInitScript(({ adstrat, signedIn, claim }) => {
    window.__adstrat = adstrat;
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [claim], settings: {}, lastPlan: null }));
    if (!signedIn) return;
    localStorage.setItem('fakeSession', JSON.stringify({ user: { id: 'jim', email: 'jim@x.com' } }));
    localStorage.setItem('adjusterClaimTracker.owner', JSON.stringify({ id: 'jim', email: 'jim@x.com' }));
  }, { adstrat, signedIn, claim: CLAIM });
  const P = await ctx.newPage(); P.errs = []; P.on('pageerror', e => P.errs.push(e.message));
  await P.goto(ENV.APP); await P.waitForTimeout(1200);
  P.ctx = ctx;
  return P;
}
const shown = () => { openClaim('c1', 'details'); const e = document.querySelector('#asInfo'); return [...e.childNodes].filter(n => n.nodeType === 3 || getComputedStyle(n).display !== 'none').map(n => n.textContent).join(' '); };
const seen = P => P.evaluate(() => {
  showTab('claims');
  const vis = s => { const e = document.querySelector(s); return !!e && e.offsetParent !== null; };
  const r = { btn: vis('#syncAdstrat'), stage: [...document.querySelectorAll('[title="Latest AdStrat report"]')].some(e => e.offsetParent !== null) };
  showTab('settings'); r.panel = vis('#asPanel');
  r.text = document.body.innerText.includes('AdStrat');
  return r;
});
const PASTE = 'ADSTRAT-CLAIMS v1' + JSON.stringify({ claims: [{ id: 'A2', insured: 'New Person', claimNo: '99' }], pulled: '2026-12-10T10:00:00Z' });
(async () => {
  const b = await chromium.launch();
  // 1. allowed
  let P = await page(b);
  let s = await seen(P);
  check('allowed: Sync button, settings panel and claim stage show', s.btn && s.panel && s.stage, JSON.stringify(s));
  const info1 = await P.evaluate(shown);
  check('allowed: claim details show the AdStrat line', /AdStrat #A1/.test(info1), info1);
  // 2. not allowed
  P = await page(b, { adstrat: false });
  s = await seen(P);
  check('not allowed: no Sync button, panel or stage', !s.btn && !s.panel && !s.stage, JSON.stringify(s));
  check('not allowed: the word AdStrat appears nowhere on screen', !s.text);
  const info = await P.evaluate(shown);
  check('not allowed: claim details hide the AdStrat line but keep the rest', !/AdStrat/.test(info) && /Sample Ins/.test(info), info);
  await P.keyboard.press('Escape');
  await P.evaluate(t => { document.querySelector('#pasteBox').value = t; document.querySelector('#importPaste').click(); }, PASTE);
  await P.waitForTimeout(200);
  const n = await P.evaluate(() => state.claims.length);
  check('not allowed: pasted AdStrat data adds no claims', n === 1, String(n));
  const r = await P.evaluate(t => runAdstratImport(t), PASTE);
  check('not allowed: the import itself refuses', /isn't turned on/.test(r) && (await P.evaluate(() => state.claims.length)) === 1, r);
  // 3. allowed: pasted AdStrat data imports
  P = await page(b);
  await P.evaluate(t => { document.querySelector('#pasteBox').value = t; document.querySelector('#importPaste').click(); }, PASTE);
  await P.waitForTimeout(200);
  check('allowed: pasted AdStrat data adds the claim', (await P.evaluate(() => state.claims.length)) === 2);
  // 4. remembered offline: server can't answer, last answer (allowed) is kept after reload
  await P.evaluate(() => { const sb = window.cloudSync.client(); const f = sb.from.bind(sb); sb.from = t => t === 'entitlements' ? { select: () => ({ maybeSingle: async () => ({ data: null, error: { message: 'offline' } }) }) } : f(t); window.access.refresh(); });
  await P.waitForTimeout(200);
  check('server error keeps the last answer', await P.evaluate(() => window.access.adstrat()));
  await P.reload(); await P.waitForTimeout(100);
  check('after reload, shows right away from the remembered answer', await P.evaluate(() => document.documentElement.classList.contains('as-ok')));
  // 5. signed out: hidden
  P = await page(b, { signedIn: false });
  s = await seen(P);
  check('signed out: AdStrat hidden', !s.btn && !s.panel && !s.text, JSON.stringify(s));
  const errs = P.errs;
  check('no page errors', !errs.length, errs.join('\n'));
  await b.close();
  console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})();
