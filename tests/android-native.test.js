const ENV = require('./helpers/env');
const { chromium, devices } = require('playwright'); const fs = require('fs');
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  ' + x)); };
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['Pixel 7'] });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr|photon|osrm/, r => r.abort());
  await ctx.addInitScript(() => {
    if (!localStorage.getItem('adjusterClaimTracker.v1')) {
      const t = new Date(); const d = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
      localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [
        { id: 'c1', insured: 'Jane Doe', phone: '(502) 555-0100', address: '12 Main St, Louisville, KY', lat: 38.25, lng: -85.75, status: 'Scheduled', inspectDate: d, inspectTime: '14:00' },
        { id: 'c2', insured: 'No Phone', address: '9 Elm St', lat: 38.2, lng: -85.7, status: 'Scheduled', inspectDate: d }],
        settings: { me: { name: 'Josh', phone: '(502) 555-0199' } }, lastPlan: null }));
    }
    // Stand-in for the Android app's native side.
    window.__calls = []; window.__deny = null; window.__sent = [];
    window.__trip = { active: false };
    window.Capacitor = {
      isNativePlatform: () => true, getPlatform: () => 'android',
      nativePromise: async (plugin, method, opts) => {
        window.__calls.push({ plugin, method, opts });
        if (method === 'startTrip') { if (window.__deny) { const e = new Error('Location permission was not allowed'); e.code = window.__deny; throw e; } window.__trip = { active: true, claimId: opts.claimId }; return window.__trip; }
        if (method === 'getTrip') return window.__trip;
        if (method === 'stopTrip') { window.__trip = { active: false }; return {}; }
        if (method === 'takeSentTexts') { const t = window.__sent; window.__sent = []; return { texts: t }; }
        if (method === 'sendSms') return { ok: true };
        return {};
      }
    };
  });
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message));
  await P.goto('file://' + ENV.ROOT + '/adjuster-claim-tracker.html#tab=today'); await wait(1200);
  const calls = () => P.evaluate(() => window.__calls);
  // On my way
  await P.click('[data-omw="c1"]'); await wait(800);
  let cs = await calls();
  const st = cs.find(c => c.method === 'startTrip');
  check('On my way starts a native trip', st && st.opts.claimId === 'c1' && st.opts.phone === '(502) 555-0100' && st.opts.lat === 38.25 && st.opts.leadMin === 20 && st.opts.delaySec === 10, JSON.stringify(st));
  check('trip message keeps {minutes} for the phone to fill in', st && /about \{minutes\} minutes/.test(st.opts.message) && /Josh/.test(st.opts.message), st && st.opts.message);
  check('Google Maps navigation opened', cs.some(c => c.method === 'openNavigation' && c.opts.lat === 38.25));
  check('no dialog to deal with', !(await P.evaluate(() => document.querySelector('#omwDlg').open)));
  check('Today shows the trip with cancel', /On my way: texting at 20 min out/.test(await P.textContent('#secToday')));
  // App sent the text while driving; coming back to the tracker logs it
  await P.evaluate(() => { window.__sent = [{ claimId: 'c1', to: '+15025550100', body: "Hi Jane, ... about 19 minutes.", ok: true, at: Date.now() }]; window.__trip = { active: false }; document.dispatchEvent(new Event('visibilitychange')); });
  await wait(600);
  check('auto-sent text is logged on the claim', await P.evaluate(() => claimById('c1').contacts.some(x => /sent automatically/.test(x.note))));
  check('trip badge cleared after the text went out', !/On my way: texting/.test(await P.textContent('#secToday')));
  // Cancel a trip
  await P.click('[data-omw="c1"]'); await wait(800);
  await P.click('[data-omw-cancel="c1"]'); await wait(400);
  check('cancel stops the native trip', (await calls()).some(c => c.method === 'stopTrip'));
  // No phone number
  await P.click('[data-omw="c2"]'); await wait(500);
  check('no phone number: says so, no trip', !(await calls()).some(c => c.method === 'startTrip' && c.opts.claimId === 'c2'));
  // Permission denied
  await P.evaluate(() => { window.__deny = 'location'; });
  await P.click('[data-omw="c1"]'); await wait(800);
  check('location not allowed: explains and offers settings', await P.evaluate(() => document.querySelector('#omwDlg').open) && /needs <b>location<\/b> permission/.test(await P.innerHTML('#omwBody')));
  await P.click('[data-omw-settings]'); await wait(200);
  check('Open app settings works', (await calls()).some(c => c.method === 'openAppSettings'));
  await P.evaluate(() => { window.__deny = null; });
  // Text dialog sends directly
  await P.evaluate(() => openText('c1', 'confirm')); await wait(300);
  check('Text dialog shows "Send text"', (await P.textContent('#textSms')).includes('Send text'));
  const before = await P.evaluate(() => claimById('c1').contacts.length);
  await P.click('#textSms'); await wait(500);
  const sms = (await calls()).filter(c => c.method === 'sendSms').pop();
  check('Send text sends from the phone', sms && sms.opts.to === '(502) 555-0100' && /Confirming your inspection/.test(sms.opts.body), JSON.stringify(sms));
  check('...logs it and closes', (await P.evaluate(() => claimById('c1').contacts.length)) === before + 1 && !(await P.evaluate(() => document.querySelector('#textDlg').open)));
  // Settings test text
  await P.evaluate(() => showTab('settings')); await P.click('#omwTest'); await wait(400);
  const tst = (await calls()).filter(c => c.method === 'sendSms').pop();
  check('Settings test text goes to your own number', tst.opts.to === '(502) 555-0199' && /test/.test(tst.opts.body) && /Sent/.test(await P.textContent('#omwTestNote')));
  // Texting blocked by Android (sideloaded app)
  await P.evaluate(() => { const orig = window.Capacitor.nativePromise; window.Capacitor.nativePromise = async (pl, m, o) => { if (m === 'sendSms') { window.__calls.push({ method: m }); const e = new Error('Texting permission was not allowed'); e.code = 'denied'; throw e; } return orig(pl, m, o); }; });
  await P.click('#omwTest'); await P.waitForTimeout(400);
  check('blocked texting: shows the Allow restricted settings steps', await P.evaluate(() => document.querySelector('#omwDlg').open) && /Allow restricted settings/.test(await P.textContent('#omwBody')));
  await P.click('[data-omw-settings]'); await P.waitForTimeout(200);
  check('...with a working Open app settings button', (await calls()).filter(c => c.method === 'openAppSettings').length >= 2);
  await P.evaluate(() => showTab('today')); await P.screenshot({ path: ENV.OUT + '/native-today.png' });
  console.log(`\n${ok} passed, ${bad} failed. Errors:`, errs);
  await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
