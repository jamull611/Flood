const ENV = require('./helpers/env');
const { chromium } = require('playwright'); const fs = require('fs');
const S = ENV.OUT, IMG = [S + '/sheetimg/IMG_1.jpg', S + '/sheetimg/IMG_2.jpg'];
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  ' + x)); };
const wait = ms => new Promise(r => setTimeout(r, ms));
async function run(mode) {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1100, height: 900 } });
  const log = { downloads: [], proxy: 0, deleted: 0, auth: new Set(), polls: 0 };
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com\/maps|osrm|photon/, r => r.abort());
  await ctx.route('**/supabase-js@*/**', r => r.fulfill({ body: fs.readFileSync(S + '/fake3.js'), contentType: 'text/javascript' }));
  await ctx.exposeBinding('__db', () => ({ data: [] }));
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, DELETE' };
  await ctx.route('https://photospicker.googleapis.com/**', async r => {
    const req = r.request(), u = new URL(req.url());
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    log.auth.add(req.headers()['authorization']);
    const J = o => r.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(o) });
    if (req.method() === 'POST' && u.pathname === '/v1/sessions') return J({ id: 's1', pickerUri: 'https://photos.google.com/picker/s1', pollingConfig: { pollInterval: '1s', timeoutIn: '60s' }, mediaItemsSet: false });
    if (req.method() === 'GET' && u.pathname === '/v1/sessions/s1') { log.polls++; return J({ id: 's1', mediaItemsSet: log.polls >= 2 }); }
    if (req.method() === 'DELETE') { log.deleted++; return J({}); }
    if (u.pathname === '/v1/mediaItems') {
      const item = (id, name, t, type = 'PHOTO') => ({ id, createTime: t, type, mediaFile: { baseUrl: 'https://lh3.googleusercontent.com/ppa/' + id, mimeType: type === 'VIDEO' ? 'video/mp4' : 'image/jpeg', filename: name } });
      if (!u.searchParams.get('pageToken')) return J({ mediaItems: [item('a', 'IMG_1.jpg', '2025-04-14T14:30:00Z'), item('v', 'VID_1.mp4', '2025-04-14T14:31:00Z', 'VIDEO')], nextPageToken: 'p2' });
      return J({ mediaItems: [item('b', 'IMG_2.jpg', '2025-04-14T14:32:00Z'), item('a', 'IMG_1.jpg', '2025-04-14T14:30:00Z')] });
    }
    r.fulfill({ status: 404 });
  });
  await ctx.route('https://lh3.googleusercontent.com/**', async r => {
    const req = r.request();
    if (mode !== 'direct') return r.abort('failed');   // the browser isn't allowed to download from Google directly
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const id = new URL(req.url()).pathname.split('/').pop().replace('=d', '');
    log.downloads.push({ id, auth: req.headers()['authorization'], url: req.url() });
    r.fulfill({ status: 200, headers: { ...(mode === 'direct' ? cors : {}), 'content-type': 'image/jpeg' }, body: fs.readFileSync(IMG[id === 'a' ? 0 : 1]) });
  });
  await ctx.route('**/functions/v1/photo-proxy', async r => {
    const req = r.request(); if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    log.proxy++;
    if (mode === 'noproxy') return r.fulfill({ status: 404, headers: cors, body: '{"error":"not found"}' });
    const body = JSON.parse(req.postData()); const id = body.url.split('/').pop().replace('=d', '');
    log.proxyAuth = req.headers()['authorization']; log.proxyG = body.googleToken;
    r.fulfill({ status: 200, headers: { ...cors, 'content-type': 'image/jpeg' }, body: fs.readFileSync(IMG[id === 'a' ? 0 : 1]) });
  });
  await ctx.route('https://photos.google.com/**', r => r.fulfill({ contentType: 'text/html', body: '<html><body>Google Photos picker (stand-in)</body></html>' }));
  await ctx.addInitScript(() => {
    const size = 0; // filled by test below
    localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [{ id: 'c1', insured: 'Jane Sample', status: 'Inspected', photoLabels: window.__preLabels || {} }], settings: {}, lastPlan: null }));
    localStorage.setItem('fakeSession', JSON.stringify({ user: { id: 'u1', email: 'me@x.com' } }));
    localStorage.setItem('adjusterClaimTracker.owner', JSON.stringify({ id: 'u1', email: 'me@x.com' }));
    window.google = { accounts: { oauth2: { initTokenClient: c => ({ requestAccessToken() { window.__gAsked = (window.__gAsked || 0) + 1; setTimeout(() => c.callback({ access_token: 'gtok', expires_in: 3600 }), 50); } }) } } };
  });
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message));
  await P.goto('file://' + ENV.ROOT + '/adjuster-claim-tracker.html'); await wait(900);
  await P.evaluate(sz => { const c = claimById('c1'); c.photoLabels = { [`IMG_1.jpg|${sz}|12345`]: { section: 'risk', level: 'Exterior', room: 'Front Elevation', caption: 'Front overview of risk.' } }; save(); window.cloudSync.client().auth.getSession = async () => ({ data: { session: { access_token: 'jwt-abc' } } }); window.photos.open('c1'); }, fs.statSync(IMG[0]).size);
  check(`[${mode}] Google Photos button shown`, await P.isVisible('#phGoogle'));
  await P.click('#phGoogle'); await P.waitForSelector('#phGoOpen', { timeout: 5000 });
  check(`[${mode}] signs in, then offers "Open Google Photos"`, await P.evaluate(() => window.__gAsked === 1));
  const [popup] = await Promise.all([ctx.waitForEvent('page'), P.click('#phGoOpen')]);
  check(`[${mode}] opens the picker in its own window (with /autoclose)`, /photos\.google\.com\/picker\/s1\/autoclose$/.test(popup.url()), popup.url());
  await P.waitForFunction(() => document.querySelectorAll('.ph-row').length >= 2 || /couldn't be downloaded/.test(document.querySelector('#phStatus').textContent), null, { timeout: 20000 }).catch(() => { });
  const rows = await P.$$eval('.ph-row', r => r.length), st = await P.textContent('#phStatus');
  if (mode === 'noproxy') {
    check(`[${mode}] browser blocked + helper not deployed: clear message`, rows === 0 && /Deploy the photo-proxy helper/.test(st), st);
  } else {
    check(`[${mode}] 2 photos added (video skipped, duplicate pick ignored)`, rows === 2, rows + ' ' + st);
    check(`[${mode}] waited for "done" in the picker (polled)`, log.polls >= 2);
    check(`[${mode}] Google token sent on every Google call`, [...log.auth].every(a => a === 'Bearer gtok'), [...log.auth].join());
    check(`[${mode}] picker session deleted afterwards`, log.deleted >= 1);
    if (mode === 'direct') check(`[${mode}] originals downloaded straight from Google (=d, with token)`, log.downloads.length === 2 && log.downloads.every(d => d.auth === 'Bearer gtok' && /=d$/.test(d.url)) && log.proxy === 0, JSON.stringify(log.downloads));
    else check(`[${mode}] browser blocked: helper used, with sign-in and Google token`, log.proxy === 2 && log.proxyAuth === 'Bearer jwt-abc' && log.proxyG === 'gtok', JSON.stringify({ proxy: log.proxy, a: log.proxyAuth, g: log.proxyG }));
    const caps = await P.$$eval('.ph-row textarea', t => t.map(x => x.value));
    check(`[${mode}] already-labeled photo keeps its caption`, caps.includes('Front overview of risk.'), JSON.stringify(caps));
    const taken = await P.evaluate(() => new Date(JSON.parse(JSON.stringify(document.querySelectorAll('.ph-row').length)) && 0).getTime());
    check(`[${mode}] says how many need labeling`, /Label 1 new photo/.test(st) || /label 1 new photo/i.test(st), st);
  }
  if (errs.length) console.log('   page errors:', errs);
  await b.close();
}
(async () => { for (const m of ['direct', 'proxy', 'noproxy']) await run(m); console.log(`\n${ok} passed, ${bad} failed`); process.exit(0); })().catch(e => { console.error(e); process.exit(1); });
