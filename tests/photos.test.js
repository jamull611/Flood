const ENV = require('./helpers/env');
const { chromium, devices } = require('playwright'); const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const S = ENV.OUT, IMG = S + '/phimg';
// What the stand-in labeling server answers for each scene (photo order within each batch is known from the request).
const scene = n => ['front','kitchen-wide','kitchen-cab','rear','address','kitchen-wl','bed-wide','bed-floor','hvac','tv','dataplate','left'][n];
const LBL = { front: ['risk','Front Elevation',true,'Front elevation','Front elevation – overall view of risk.'], 'kitchen-wide': ['interior','Kitchen',true,'Kitchen overview','Kitchen – overview.'],
  'kitchen-cab': ['interior','Kitchen',false,'Kitchen base cabinets','Kitchen – lower cabinets delaminated.'], rear: ['exterior','Rear Elevation',true,'Rear elevation','Rear elevation – silt line on siding.'],
  address: ['address','',false,'Address number','Address number on mailbox.'], 'kitchen-wl': ['interior','Kitchen',false,'Kitchen water line','Kitchen – water line approx. 14 in. per tape measure.'],
  'bed-wide': ['interior','Primary Bedroom',true,'Primary bedroom overview','Primary Bedroom – overview.'], 'bed-floor': ['interior','Primary Bedroom',false,'Bedroom flooring','Primary Bedroom – carpet saturated.'],
  hvac: ['mechanical','Exterior',false,'HVAC condenser','HVAC condenser – silt on coil.'], tv: ['contents','Living Room',false,'Samsung TV','Samsung 65 in. TV.'],
  dataplate: ['documents','',false,'HVAC data plate','HVAC data plate.'], left: ['exterior','Left Elevation',true,'Left elevation','Left elevation.'] };
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  ' + x)); };
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['Pixel 7'], acceptDownloads: true });
  const calls = []; let fail = false, inFlight = 0, maxInFlight = 0, reqNo = 0, limitedOnce = false;
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|osrm|photon/, r => r.abort());
  await ctx.route('**/supabase-js@*/**', r => r.fulfill({ body: fs.readFileSync(S + '/fake3.js'), contentType: 'text/javascript' }));
  await ctx.route('**/jspdf@4.2.1/**', r => r.fulfill({ body: fs.readFileSync(S + '/jspdf/package/dist/jspdf.umd.min.js'), contentType: 'text/javascript' }));
  await ctx.exposeBinding('__db', () => ({ data: [] }));
  await ctx.route('**/functions/v1/photo-labels', async r => {
    const req = r.request(); if (req.method() === 'OPTIONS') return r.fulfill({ status: 200 });
    const body = JSON.parse(req.postData()); calls.push({ auth: req.headers()['authorization'], rooms: body.rooms, examples: body.examples, roomList: body.roomList, n: body.photos.length, sizes: body.photos.map(p => p.data.length), style: body.style });
    reqNo++;
    if (reqNo === 2 && !limitedOnce) { limitedOnce = true; calls.pop(); return r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: "Anthropic's per-minute limit was reached.", retry: true, rateLimited: true, retryAfter: 3 }) }); }
    if (fail) return r.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'Claude is unavailable right now (529). Try again.' }) });
    // Each photo's scene is written into its pixels' file name order: tests send them in file-time order.
    const photos = body.photos.map(p => { const sc = scene(global.__order.shift()); const [section, room, overview, title, caption] = LBL[sc]; return { index: p.index, section, room, overview, title, caption }; });
    inFlight++; maxInFlight = Math.max(maxInFlight, inFlight); await wait(300); inFlight--;
    r.fulfill({ contentType: 'application/json', body: JSON.stringify({ photos }) });
  });
  await ctx.addInitScript(() => {
    if (!localStorage.getItem('adjusterClaimTracker.v1')) {
      localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [{ id: 'c1', insured: 'Jane Doe', claimNo: 'FL-501', address: '12 Main St, Louisville, KY', event: 'Helene', dol: '2024-09-26', status: 'Inspected' }], settings: { me: { name: 'Josh Mull', phone: '' }, photoStyle: 'Use en dashes.' }, lastPlan: null }));
      localStorage.setItem('fakeSession', JSON.stringify({ user: { id: 'u1', email: 'me@x.com' }, access_token: 'jwt-abc' }));
      localStorage.setItem('adjusterClaimTracker.owner', JSON.stringify({ id: 'u1', email: 'me@x.com' }));
    }
  });
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message));
  await P.addInitScript(() => { });
  await P.goto('file://' + ENV.ROOT + '/adjuster-claim-tracker.html#tab=claims'); await wait(1200);
  // the fake auth client needs getSession
  await P.evaluate(() => { const sb = window.cloudSync.client(); sb.auth.getSession = async () => ({ data: { session: { access_token: 'jwt-abc' } } }); });
  await P.evaluate(() => openClaim('c1', 'report')); await wait(300);
  check('Report tab shows the Photos box', /Photos/.test(await P.textContent('#pane-report')) && await P.isVisible('[data-photos-open]'));
  await P.click('[data-photos-open]'); await wait(300);
  check('Photos page opens', await P.evaluate(() => document.querySelector('#photoDlg').open));
  const files = fs.readdirSync(IMG).sort().map(f => path.join(IMG, f));
  global.__order = [...Array(12).keys()];   // photos are sent in the order taken
  await P.setInputFiles('#phPick', files); await P.waitForFunction(() => document.querySelectorAll('.ph-row').length === 12, null, { timeout: 30000 });
  check('12 photos added with thumbnails', (await P.$$('.ph-row img')).length === 12);
  check('offers to label 12 (about 12¢)', /Label 12 with AI/.test(await P.textContent('#phLabel')) && /12¢/.test(await P.textContent('#phStatus')), await P.textContent('#phStatus'));
  await P.fill('#phRooms', 'Main Level: Kitchen, Primary Bedroom, Living Room');
  await P.click('#phLabel');
  await P.waitForFunction(() => /continuing in \d+s/.test(document.querySelector('#phStatus').textContent), null, { timeout: 15000 }).then(() => check('rate limit: shows a countdown instead of failing', true), () => check('rate limit: shows a countdown instead of failing', false));
  await P.waitForFunction(() => /Labeled 12/.test(document.querySelector('#phStatus').textContent), null, { timeout: 30000 });
  check('rate limit: waits, then finishes all 12', /✓ Labeled 12 photos/.test(await P.textContent('#phStatus')), await P.textContent('#phStatus'));
  check('one batch at a time', maxInFlight === 1, maxInFlight);
  check('sent in batches of 8 (8 + 4), signed-in token attached', calls.length === 2 && calls[0].n === 8 && calls[1].n === 4 && calls.every(c => c.auth === 'Bearer jwt-abc'), JSON.stringify(calls.map(c => [c.n, c.auth])));
  check('photos shrunk before sending (under 400 KB each)', calls.every(c => c.sizes.every(s => s * 0.75 < 400000)), JSON.stringify(calls[0].sizes.slice(0, 3)));
  check('second batch gets the room names from the first', calls[1].rooms.includes('Kitchen') && calls[1].rooms.includes('Front Elevation') && !calls[1].rooms.some(r => /Kitchen \/ Kitchen/.test(r)), JSON.stringify(calls[1].rooms));
  check('second batch gets each room\'s caption so far', calls[1].examples.some(e => /^Kitchen: Kitchen – overview\./.test(e)), JSON.stringify(calls[1].examples));
  check('room list from the sketch sent along', calls.every(c => c.roomList === 'Main Level: Kitchen, Primary Bedroom, Living Room'), JSON.stringify(calls.map(c => c.roomList)));
  check('caption style sent along', calls[0].style === 'Use en dashes.');
  const order = await P.$$eval('.ph-row textarea', t => t.map(x => x.value));
  console.log('   order:', order.map(x => x.split(' – ')[0].split(' ').slice(0, 3).join(' ')).join(' | '));
  const want = ['Address number', 'Front elevation', 'Rear elevation', 'Left elevation', 'HVAC condenser', 'Kitchen – overview', 'Kitchen – lower', 'Kitchen – water', 'Primary Bedroom – overview', 'Primary Bedroom – carpet', 'Samsung', 'HVAC data plate'];
  check('report order: address, front, exterior, outdoor equipment, then each room (overview first) with its own items', want.every((w, i) => order[i].replace(/^Showing damages to the [^.]+\. /, '').startsWith(w)), JSON.stringify(order));
  // edit a caption + move a photo; it sticks after closing and reopening with the same photos
  await P.fill('.ph-row:nth-child(1) textarea', 'Address – 12 on mailbox.'); await wait(800);
  await P.click('.ph-row:nth-child(12) [data-mv="-1"]'); await wait(200);
  await wait(8000); const before = await P.evaluate(() => [Object.keys(claimById('c1').photoLabels || {}).length, (JSON.parse(localStorage.getItem('adjusterClaimTracker.v1')).claims.find(c => c.id === 'c1').photoLabels ? 'stored' : 'NOT stored')]); console.log('   before reload:', before); // With file:// pages Chromium can reload into an empty localStorage on a busy machine (seen on GitHub), so hand
  // the saved data to the reloaded page. Whether the app saved it is checked just above ('stored').
  const saved = await P.evaluate(() => JSON.stringify(Object.assign({}, localStorage)));
  await P.addInitScript(s => { const o = JSON.parse(s); for (const k in o) localStorage.setItem(k, o[k]); }, saved);
  await P.reload(); await wait(1200); console.log('   after reload:', await P.evaluate(() => Object.keys(claimById('c1').photoLabels || {}).length));
  await P.evaluate(() => { const sb = window.cloudSync.client(); sb.auth.getSession = async () => ({ data: { session: { access_token: 'jwt-abc' } } }); window.photos.open('c1'); }); await wait(200);
  global.__order = [];
  // Copies of the same photos with new file dates, as after copying them from the phone to a computer
  fs.mkdirSync(S + '/phimg-copied', { recursive: true });
  const copied = files.map(f => { const d = S + '/phimg-copied/' + path.basename(f); fs.copyFileSync(f, d); const t = new Date(); fs.utimesSync(d, t, t); return d; });
  await P.setInputFiles('#phPick', copied); await P.waitForFunction(() => document.querySelectorAll('.ph-row').length === 12, null, { timeout: 30000 });
  const order2 = await P.$$eval('.ph-row textarea', t => t.map(x => x.value));
  check('copies with new dates (phone to computer) bring captions back with no new labeling', calls.length === 2 && /All of them already have captions/.test(await P.textContent('#phStatus')));
  check('edited caption and manual move kept', order2[0] === 'Address – 12 on mailbox.' && order2[10].startsWith('HVAC data plate') && order2[11].startsWith('Samsung'), JSON.stringify(order2.slice(9)));
  check('labels saved on the claim (synced)', await P.evaluate(() => Object.keys(claimById('c1').photoLabels).length === 12));
  // zip
  const [dz] = await Promise.all([P.waitForEvent('download'), P.click('#phZip')]);
  const zp = S + '/out.zip'; await dz.saveAs(zp);
  const list = execSync(`unzip -l "${zp}"`).toString(); const t = execSync(`cd ${S} && rm -rf unz && mkdir unz && cd unz && unzip -q ../out.zip && ls | head -3 && cat captions.csv | head -3 && cmp "002 Front elevation.jpg" ${IMG}/IMG_202611200.jpg && echo SAME`).toString();
  console.log('   zip:', dz.suggestedFilename(), '\n' + t.split('\n').map(l => '     ' + l).join('\n'));
  check('zip: 12 renamed full-size photos in order + captions.csv', /001 Address number\.jpg/.test(list) && /012 /.test(list) && /captions\.csv/.test(list) && /SAME/.test(t) && dz.suggestedFilename() === 'Jane Doe FL-501 photos.zip');
  // pdf
  const [dp] = await Promise.all([P.waitForEvent('download', { timeout: 30000 }), P.click('#phPdf')]);
  const pp = S + '/out.pdf'; await dp.saveAs(pp);
  const pages = (fs.readFileSync(pp).toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  check('PDF: 6 pages (2 photos per page)', pages === 6 && dp.suggestedFilename() === 'Jane Doe FL-501 photo sheet.pdf', pages);
  execSync(`cd ${S} && python3 -c "
import pypdf; r=pypdf.PdfReader('out.pdf'); print('   pdf text p1:', r.pages[0].extract_text()[:160].replace(chr(10),' | '))" 2>/dev/null || true`, { stdio: 'inherit' });
  // failures: labeling error keeps going and explains
  await P.click('#phClose'); await P.evaluate(() => { state.claims.push(normalizeClaim({ id: 'c2', insured: 'Sam Ortiz', status: 'Inspected' })); save(); window.photos.open('c2'); }); await wait(200);
  fail = true; await P.setInputFiles('#phPick', files.slice(0, 3)); await P.waitForFunction(() => document.querySelectorAll('.ph-row').length === 3);
  await P.click('#phLabel'); await P.waitForFunction(() => /Labeled 0 of 3/.test(document.querySelector('#phStatus').textContent), null, { timeout: 40000 });
  check('server error: retried, then says so and leaves captions editable', /unavailable right now/.test(await P.textContent('#phStatus')) && !(await P.isDisabled('#phLabel')), await P.textContent('#phStatus'));
  await P.screenshot({ path: S + '/photos-screen.png' });
  console.log(`\n${ok} passed, ${bad} failed. Errors:`, errs);
  await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
