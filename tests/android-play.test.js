const ENV = require('./helpers/env');
// The Google Play version of the Android app can't send texts on its own (no SEND_SMS): the phone opens Messages
// with the text ready, and the page says so instead of "sent".
const { chromium, devices } = require('playwright');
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
        { id: 'c1', insured: 'Jane Sample', phone: '(502) 555-0100', address: '12 Main St, Louisville, KY', lat: 38.25, lng: -85.75, status: 'Scheduled', inspectDate: d, inspectTime: '14:00' }],
        settings: { me: { name: 'Sam', phone: '(502) 555-0199' } }, lastPlan: null }));
    }
    window.__calls = []; window.__trip = { active: false };
    window.Capacitor = {
      isNativePlatform: () => true, getPlatform: () => 'android',
      nativePromise: async (plugin, method, opts) => {
        window.__calls.push({ method, opts });
        if (method === 'info') return { version: '1.0.9', directSms: false, location: true };
        if (method === 'startTrip') { window.__trip = { active: true, claimId: opts.claimId }; return window.__trip; }
        if (method === 'getTrip') return window.__trip;
        if (method === 'takeSentTexts') return { texts: [] };
        if (method === 'sendSms') return { ok: true, opened: true };
        return {};
      }
    };
  });
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message));
  await P.goto('file://' + ENV.ROOT + '/adjuster-claim-tracker.html#tab=today'); await wait(1200);
  // On my way: no auto-text promise
  await P.click('[data-omw="c1"]'); await wait(800);
  check('On my way still starts the trip', (await P.evaluate(() => window.__calls)).some(c => c.method === 'startTrip'));
  const toastText = await P.evaluate(() => [...document.querySelectorAll('.toast, #toast')].map(t => t.textContent).join(' '));
  check('says a notification will pop up to text them', /notification pops up: tap it to text Jane Sample/.test(toastText), toastText);
  check('Today badge says text reminder, not texting', /On my way: text reminder at 20 min out/.test(await P.textContent('#secToday')));
  // Settings panel wording
  await P.evaluate(() => showTab('settings')); await wait(200);
  check('settings explain the notification and Messages', /Messages opens with the text ready/.test(await P.textContent('#omwPanel')), await P.textContent('#omwPanel'));
  // Text button opens Messages
  await P.evaluate(() => showTab('today')); await P.evaluate(() => openText('c1', 'confirm')); await wait(300);
  check('text dialog explains it opens Messages', /Opens Messages/.test(await P.evaluate(() => document.querySelector('#textSms').nextElementSibling.textContent)));
  await P.click('#textSms'); await wait(400);
  const t2 = await P.evaluate(() => [...document.querySelectorAll('.toast, #toast')].map(t => t.textContent).join(' '));
  check('after tapping: "Messages opened", not "sent"', /Messages opened with your text/.test(t2) && !/Text sent/.test(t2), t2);
  check('text logged on the claim', await P.evaluate(() => claimById('c1').contacts.length === 1));
  console.log(`\n${ok} passed, ${bad} failed`, errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
