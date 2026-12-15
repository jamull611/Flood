// Data plate (make / model / serial) checklist: equipment from the LiDAR scan and photo labels, data plate photos tick it off.
const ENV = require('./helpers/env');
const { chromium } = require('playwright');
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
function room(id, name, objects) {
  const c = [[0, 0], [4, 0], [4, 3.5], [0, 3.5]];
  return { id, name, level: 'Main Level', scannedAt: '2026-12-01T10:00:00Z', walls: c.map((a, i) => ({ a, b: c[(i + 1) % 4], w: [4, 3.5, 4, 3.5][i], h: 2.4, y: 0 })), floors: [c], doors: [], windows: [], openings: [],
    objects: objects.map(type => ({ type, corners: [[1, 1], [1.8, 1], [1.8, 1.7], [1, 1.7]], h: 1.7, y: -1.2 })), floorY: -1.2 };
}
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1000, height: 1000 } });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr\.net\/npm\/@supabase/, r => r.abort());
  const claim = { id: 'c1', insured: 'Jane Sample', claimNo: '123', status: 'Inspected',
    sketch: { rooms: [room('r1', 'Kitchen', ['refrigerator', 'stove', 'oven', 'sink']), room('r2', 'Laundry', ['washerDryer'])] },
    photoLabels: {
      'a.jpg|1|1': { section: 'interior', level: 'Main Level', room: 'Utility Room', title: 'Utility Room - Water Heater Damaged - Inspect and Test', caption: 'Water heater damaged; inspect and test.' },
      'b.jpg|2|2': { section: 'documents', level: 'Main Level', room: 'Garage', title: 'Garage - Water Heater Data Plate', caption: 'Water heater data plate.', grp: 'plate' },
      'c.jpg|3|3': { section: 'interior', level: 'Main Level', room: 'Hallway', title: 'Hallway - Air Handler', caption: 'Air handler in the hall closet.' },
      'd.jpg|4|4': { section: 'interior', level: 'Main Level', room: 'Den', title: 'Den - View - Outside Verified Inundation Zone', caption: 'Microwave on the counter; outside the verified inundation zone; building damage not shown.' } } };
  await ctx.addInitScript(cl => { if (!localStorage.getItem('adjusterClaimTracker.v1')) localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [cl], settings: {}, lastPlan: null })); }, claim);
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message));
  await P.goto(ENV.APP); await P.waitForTimeout(800);

  // the word rules
  const t = await P.evaluate(() => { const T = window.plateRules.typesIn; return {
    fridge: T('Kitchen - Refrigerator/Freezer Data Plate'), micro: T('Microwave oven damaged'), wd: T('Washer and dryer flood exposed'),
    dw: T('Dishwasher data plate'), ac: T('Rear Risk - A/C unit condenser'), wh: T('Hot water tank'), hood: T('Range hood'), none: T('Drywall damaged; replace') }; });
  check('fridge/freezer is one refrigerator', t.fridge.join() === 'fridge', t.fridge);
  check('microwave oven is a microwave, not a range', t.micro.join() === 'microwave', t.micro);
  check('washer and dryer are two items', t.wd.join() === 'washer,dryer', t.wd);
  check('dishwasher is not a washer', t.dw.join() === 'dishwasher', t.dw);
  check('A/C condenser, hot water tank found; range hood and drywall are not equipment', t.ac.join() === 'ac' && t.wh.join() === 'waterheater' && !t.hood.length && !t.none.length, JSON.stringify(t));

  // Report tab: the checklist fills itself from the scan and the labels
  await P.evaluate(() => openClaim('c1', 'report')); await P.waitForTimeout(300);
  const box = await P.textContent('#pane-report');
  check('Report tab flags the missing data plates', /Data plates/.test(box) && /5 data plates still needed/.test(box) && /Refrigerator \(Kitchen\)/.test(box) && /Air handler/.test(box), box.slice(0, 400));
  let list = await P.evaluate(() => claimById('c1').plates.map(x => `${x.type}|${x.room}|${x.status}|${x.source}`).sort());
  check('scan adds fridge, range (stove + oven once), washer, dryer; photos add water heater (done by its plate) and air handler; microwave outside the zone is left off',
    JSON.stringify(list) === JSON.stringify(['airhandler|Hallway|needed|photo', 'dryer|Laundry|needed|scan', 'fridge|Kitchen|needed|scan', 'range|Kitchen|needed|scan', 'washer|Laundry|needed|scan', 'waterheater|Utility Room|done|photo']), JSON.stringify(list));
  // claims list flag
  await P.evaluate(() => { document.querySelector('#dlg').close(); renderClaims(); });
  const flag = await P.evaluate(() => { const m = (document.querySelector("#claimsTable tbody").textContent + document.querySelector("#claimCards").textContent).match(/🔌 \d+ MMS/); return m && m[0]; });
  check('claims list shows a 🔌 MMS flag', flag === '🔌 5 MMS', flag);

  // checklist screen: clear one, tick one by hand, snap one
  await P.evaluate(() => window.plates.open('c1')); await P.waitForTimeout(200);
  const rowOf = async type => P.evaluate(ty => claimById('c1').plates.find(x => x.type === ty).id, type);
  await P.click(`[data-pid="${await rowOf('dryer')}"] [data-pa="na"]`);
  await P.click(`[data-pid="${await rowOf('range')}"] [data-pa="done"]`);
  const jpeg = await P.evaluate(() => { const cv = document.createElement('canvas'); cv.width = 64; cv.height = 48; const g = cv.getContext('2d'); g.fillStyle = '#888'; g.fillRect(0, 0, 64, 48); return cv.toDataURL('image/jpeg', 0.9).split(',')[1]; });
  const [fc] = await Promise.all([P.waitForEvent('filechooser'), P.click(`[data-pid="${await rowOf('fridge')}"] [data-pa="snap"]`)]);
  await fc.setFiles({ name: 'plate.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') });
  await P.waitForTimeout(1200);
  const st = await P.textContent('#plStatus');
  check('snapped photo is confirmed', /Refrigerator data plate added to Photos/.test(st), st);
  const fr = await P.evaluate(() => { const c = claimById('c1'), x = c.plates.find(y => y.type === 'fridge'); return { x, l: c.photoLabels[x.photo] }; });
  check('fridge is done and linked to a photo labeled as its data plate', fr.x.status === 'done' && fr.l && fr.l.grp === 'plate' && fr.l.room === 'Kitchen' && /Kitchen - Refrigerator Data Plate/.test(fr.l.title), JSON.stringify(fr));
  const note = await P.textContent('#plStatus');
  list = await P.evaluate(() => claimById('c1').plates.filter(x => x.status === 'needed').map(x => x.type).sort());
  check('still needed: air handler and washer', list.join() === 'airhandler,washer', list.join());
  // add one by hand
  await P.click('#plAdd [data-add="ac"]'); await P.fill('#plBody input:focus', 'Rear Risk'); await P.press('#plBody input:focus', 'Tab');
  const ac = await P.evaluate(() => claimById('c1').plates.find(x => x.type === 'ac'));
  check('equipment added by hand with its room', ac && ac.room === 'Rear Risk' && ac.status === 'needed' && ac.source === 'manual', JSON.stringify(ac));
  // the photo goes away: the fridge goes back on the list
  await P.evaluate(() => { const c = claimById('c1'), x = c.plates.find(y => y.type === 'fridge'); delete c.photoLabels[x.photo]; window.plates.sync(c); });
  const back = await P.evaluate(() => claimById('c1').plates.find(x => x.type === 'fridge').status);
  check('removing the plate photo puts the fridge back on the list', back === 'needed', back);
  // cleared items stay cleared on the next sync
  const dry = await P.evaluate(() => { const c = claimById('c1'); window.plates.sync(c); return c.plates.find(x => x.type === 'dryer').status; });
  check('a cleared item stays cleared', dry === 'na', dry);
  // Check against the guide lists them
  const pl = await P.evaluate(() => window.plates.summary(claimById('c1')));
  check('summary for the photo screen and guide check', /^4 data plates still needed: /.test(pl) && /AC unit/.test(pl), pl);
  console.log(`\n${ok} passed, ${bad} failed`, errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
