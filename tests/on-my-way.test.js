const ENV = require('./helpers/env');
const { chromium, devices } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = ENV.ROOT;
http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' }); r.end(d); }); }).listen(8780);
const tables = { claims: [], tracker_settings: [], snapshots: [], reminders: [], push_subscriptions: [] }; let n = 0;
async function handle(q) {
  const t = tables[q.table]; if (!t) return { data: [] };
  const match = r => q.f.every(([op, c, v]) => op !== 'eq' || String(r[c]) === String(v));
  if (q.op === 'insert' || q.op === 'upsert') { const rows = q.rows.map(r => ({ id: 'r' + (++n), user_id: q.user, ...r })); if (q.table === 'push_subscriptions') { tables.push_subscriptions = t.filter(x => x.endpoint !== rows[0].endpoint); tables.push_subscriptions.push(...rows); } else t.push(...rows); return { data: rows }; }
  if (q.op === 'update') { const r = t.filter(match); r.forEach(x => Object.assign(x, q.patch)); return { data: r }; }
  return { data: t.filter(match) };
}
let routeMin = 47;
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  ' + x)); };
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await chromium.launch();
  async function phone(opts = {}) {
    const ctx = await b.newContext({ ...devices['Pixel 7'], permissions: ['geolocation', ...(opts.notify === false ? [] : ['notifications'])], geolocation: { latitude: 38.2, longitude: -85.7 } });
    await ctx.route('**/supabase-js@*/**', r => r.fulfill({ body: fs.readFileSync(ENV.OUT + '/fake3.js'), contentType: 'text/javascript' }));
    await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr\.net\/npm\/(?!@supabase)|photon/, r => r.abort());
    await ctx.route(/router\.project-osrm\.org\/route/, r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 'Ok', routes: [{ duration: routeMin * 60 / 1.1 }] }) }));
    await ctx.route(/functions\/v1\/reminders/, r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ publicKey: 'BJJK6mkH3ckCUbl-ihaENNV9atonwdt74tCyAUZ8zQu6q42ZZ6lyNO7KMkWbtu_mct2NeXCg8iU7YxODpUZAgwE' }) }));
    await ctx.exposeBinding('__db', (_, q) => handle(q));
    await ctx.addInitScript(({ signedIn, notify }) => {
      // Headless test browsers always report notifications as blocked; stand in for the phone's answer.
      if (window.Notification) { Object.defineProperty(Notification, 'permission', { get: () => notify ? 'granted' : 'denied' }); Notification.requestPermission = async () => notify ? 'granted' : 'denied'; }
      if (!localStorage.getItem('adjusterClaimTracker.v1')) {
        const t = new Date(); const d = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
        localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [{ id: 'c1', insured: 'Jane Doe', phone: '(502) 555-0100', address: '12 Main St, Louisville, KY 40202', lat: 38.25, lng: -85.75, status: 'Scheduled', inspectDate: d, inspectTime: '14:00', appt: 'scheduled' }], settings: { me: { name: 'Josh', phone: '' } }, lastPlan: null }));
        if (signedIn) { localStorage.setItem('fakeSession', JSON.stringify({ user: { id: 'u1', email: 'me@x.com' } })); localStorage.setItem('adjusterClaimTracker.owner', JSON.stringify({ id: 'u1', email: 'me@x.com' })); }
      }
      // A real push service isn't reachable from the test browser: stand in for the subscription.
      if (window.PushManager) { PushManager.prototype.getSubscription = async () => null; PushManager.prototype.subscribe = async () => ({ toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/test', keys: { p256dh: 'pk', auth: 'au' } }) }); }
    }, { signedIn: opts.signedIn !== false, notify: opts.notify !== false });
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
    await p.goto(opts.url || 'http://localhost:8780/adjuster-claim-tracker.html#tab=today'); await wait(1500);
    return p;
  }
  // 1. Long drive, signed in, notifications allowed -> cloud reminder
  let P = await phone();
  check('On my way button on today\'s inspection', await P.isVisible('[data-omw="c1"]'));
  await P.click('[data-omw="c1"]'); await wait(1500);
  const txt1 = (await P.textContent('#omwBody')).replace(/\s+/g, ' ');
  console.log('   dialog:', txt1.slice(0, 200));
  check('shows drive time and arrival', /About 47 min away · arrive around/.test(txt1), txt1);
  check('reminder set 20 min before arrival (in 27 min)', /Reminder set for/.test(txt1) && /even while you're in Google Maps/.test(txt1), txt1);
  const rem = tables.reminders[0];
  check('reminder saved to the cloud for the right time', rem && rem.claim_id === 'c1' && Math.abs(Date.parse(rem.fire_at) - (Date.now() + 27 * 60000)) < 90000 && /omw=c1/.test(rem.url), JSON.stringify(rem));
  check('phone signed up for notifications', tables.push_subscriptions.length === 1);
  const nav = await P.getAttribute('[data-omw-nav]', 'href');
  check('Start Google Maps opens turn-by-turn directions to the address', /google\.com\/maps\/dir\/\?api=1.*dir_action=navigate.*12%20Main%20St/.test(nav), nav);
  await P.click('[data-omw-close]'); await wait(300);
  check('Today shows the pending reminder', /🔔 text at/.test(await P.textContent('#secToday')));
  // cancel from Today
  await P.click('[data-omw-cancel="c1"]'); await wait(400);
  check('cancel removes it and cancels in the cloud', !/🔔 text at/.test(await P.textContent('#secToday')) && tables.reminders[0].cancelled === true);
  // 2. Short drive -> send now
  routeMin = 15; await P.click('[data-omw="c1"]'); await wait(1500);
  const txt2 = (await P.textContent('#omwBody')).replace(/\s+/g, ' ');
  check('within 20 min: offers to text now, no reminder', /already about 20 minutes out/.test(txt2) && tables.reminders.length === 1, txt2);
  await P.click('#omwBody [data-omw-text]'); await wait(400);
  const body2 = await P.inputValue('#textBody');
  check('text says the real minutes', /about 15 minutes/.test(body2) && /Josh/.test(body2) && /12 Main St/.test(body2), body2);
  const sms = await P.getAttribute('#textSms', 'href');
  check('Open in Messages link has number and text', /^sms:\+15025550100\?body=.*15%20minutes/.test(sms), sms);
  check('Open in Messages visible on phone, scan code hidden', await P.isVisible('#textSms') && !(await P.isVisible('.qr-wrap')));
  await P.click('#textSent'); await wait(300);
  check('logging the text records it on the claim', await P.evaluate(() => claimById('c1').contacts.some(x => x.note === 'On my way')));
  // 3. Tapping the notification (?omw=c1) opens the text ready to send
  routeMin = 47; await P.click('[data-omw="c1"]'); await wait(1500); await P.click('[data-omw-close]');
  await P.goto('http://localhost:8780/adjuster-claim-tracker.html?omw=c1#tab=today'); await wait(1600);
  check('tapping the notification opens the On my way text', await P.evaluate(() => document.querySelector('#textDlg').open) && /about 2\d minutes/.test(await P.inputValue('#textBody')), await P.inputValue('#textBody'));
  check('...and clears the reminder badge', !/🔔 text at/.test(await P.textContent('#secToday')));
  check('address in the web address is removed after opening', !(await P.evaluate(() => location.search)).includes('omw'));
  console.log('   page errors:', P.errs);
  // 4. Not signed in, no notifications -> in-app fallback; reminder fires when due
  const Q = await phone({ signedIn: false, notify: false, url: 'file://' + ENV.ROOT + '/adjuster-claim-tracker.html#tab=today' });
  await Q.click('[data-omw="c1"]'); await wait(1500);
  const txt4 = (await Q.textContent('#omwBody')).replace(/\s+/g, ' ');
  check('without cloud/notifications: explains it only works with the app open', /only works while this app stays open/.test(txt4), txt4);
  // Make the reminder due, then reopen the app. The new page gets the saved reminder from an init script: with file://
  // pages Chromium can reload before the old page's localStorage writes reach disk (seen on busy test machines).
  const due = await Q.evaluate(() => { const k = 'adjusterClaimTracker.omw', p = JSON.parse(localStorage.getItem(k)); p.c1.fireAt = new Date(Date.now() - 1000).toISOString(); localStorage.setItem(k, JSON.stringify(p)); return JSON.stringify(p); });
  await Q.context().addInitScript(v => localStorage.setItem('adjusterClaimTracker.omw', v), due);
  await Q.reload(); await Q.waitForFunction(() => document.querySelector('#textDlg').open, null, { timeout: 5000 }).catch(() => { });
  const st4 = await Q.evaluate(() => ({ open: document.querySelector('#textDlg').open, tpl: (document.querySelector('#tplPick .active') || {}).textContent, pending: localStorage.getItem('adjusterClaimTracker.omw'), omwDlg: document.querySelector('#omwDlg').open }));
  check('in-app reminder fires when due and opens the text', st4.open && /On my way/.test(st4.tpl || ''), JSON.stringify(st4));
  // 5. Location blocked -> clear message
  const ctxNoGeo = await b.newContext({ ...devices['Pixel 7'] }); const R = await ctxNoGeo.newPage();
  await ctxNoGeo.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr/, r => r.abort());
  await R.addInitScript(() => { navigator.geolocation.getCurrentPosition = (ok, err) => err({ code: 1 }); });
  await R.goto(Q.url()); await wait(800);
  await R.evaluate(() => { state.claims.push(normalizeClaim({ id: 'c9', insured: 'X', address: '1 A St', status: 'Scheduled', inspectDate: todayISO(), lat: 1, lng: 1 })); save(); renderToday(); });
  await R.click('[data-omw="c9"]'); await wait(800);
  check('location turned off: says how to fix it', /Location is turned off/.test(await R.textContent('#omwBody')));
  await P.evaluate(() => { document.querySelectorAll('dialog[open]').forEach(d => d.close()); showTab('settings'); }); const before = tables.reminders.length;
  await P.click('#omwTest'); await wait(1200);
  const tr = tables.reminders[tables.reminders.length - 1];
  check('test reminder button sets a reminder ~30s out', tables.reminders.length === before + 1 && /Test reminder/.test(tr.title) && Date.parse(tr.fire_at) - Date.now() < 40000, await P.textContent('#omwTestNote'));
  await P.screenshot({ path: ENV.OUT + '/omw-text.png' });
  await P.reload(); await wait(1500); await P.click('[data-omw="c1"]'); await wait(1500); await P.screenshot({ path: ENV.OUT + '/omw-dialog.png' });
  console.log(`\n${ok} passed, ${bad} failed. Errors:`, [...P.errs, ...Q.errs]);
  await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
