const ENV = require('./helpers/env');
// Sketching without a scanner (phone or computer): add rooms by their size, then edit and join them.
const { chromium, devices } = require('playwright');
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['Pixel 7'] });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr\.net\/npm\/@supabase/, r => r.abort());
  await ctx.addInitScript(() => { if (!localStorage.getItem('adjusterClaimTracker.v1')) localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [{ id: 'c1', insured: 'Jane Sample', status: 'Inspected' }], settings: {}, lastPlan: null })); });
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message)); P.on('dialog', d => d.accept());
  await P.goto(ENV.APP); await P.waitForTimeout(800);
  await P.evaluate(() => window.sketch.open('c1')); await P.waitForTimeout(300);
  check('on a phone with no rooms: Add a room is open and explained', await P.isVisible('#arName') && /rooms by their size/i.test(await P.textContent('#skScanBox')));
  await P.fill('#arName', 'Kitchen'); await P.fill('#arLen', `14' 0"`); await P.fill('#arWid', `12' 6"`); await P.fill('#arH', `9'`);
  await P.click('#arAdd'); await P.waitForTimeout(300);
  let rs = await P.evaluate(() => claimById('c1').sketch.rooms);
  let m = await P.evaluate(() => window.sketch.metrics(claimById('c1').sketch.rooms[0]));
  check('Kitchen 14\' x 12\' 6": 175 SF floor, 53 LF, 9\' ceiling, wall SF 477', rs.length === 1 && rs[0].name === 'Kitchen' && Math.round(m.floor) === 175 && Math.round(m.perim) === 53 && Math.abs(m.height * 3.28084 - 9) < 0.01 && Math.round(m.walls) === 477, JSON.stringify(m));
  check('status confirms and the plan shows it', /Added Kitchen/.test(await P.textContent('#skStatus')) && (await P.$$('svg.sk-plan')).length === 1);
  // second room with Enter
  await P.fill('#arName', 'Hall'); await P.fill('#arLen', '10'); await P.fill('#arWid', '3.5'); await P.press('#arWid', 'Enter'); await P.waitForTimeout(300);
  rs = await P.evaluate(() => claimById('c1').sketch.rooms);
  const lay = await P.evaluate(() => window.sketch.layout(claimById('c1').sketch.rooms).items.map(t => t.box));
  check('second room added beside the first, not on top', rs.length === 2 && lay[1].x0 > lay[0].x1, JSON.stringify(lay));
  check('rooms fill the photo-labeling room list', (await P.evaluate(() => claimById('c1').sketchRooms)) === 'Main Level: Kitchen, Hall');
  // edit tools work on an added room: add a door to the hall's left wall and the kitchen's right wall, then join
  await P.click('#skEdit'); await P.dispatchEvent(`svg.sk-plan polygon[data-room="${rs[0].id}"] >> nth=0`, 'pointerdown'); await P.waitForTimeout(200);
  const kRight = await P.evaluate(id => { const g = window.sketch.geom(claimById('c1').sketch.rooms.find(r => r.id === id)); let b = 0; g.walls.forEach((w, i) => { if (w.a[0] + w.b[0] > g.walls[b].a[0] + g.walls[b].b[0]) b = i; }); return b; }, rs[0].id);
  await P.click(`line[data-room="${rs[0].id}"][data-tag="wall-${kRight}"]`, { force: true }); await P.waitForTimeout(150);
  await P.click('[data-wact="door"]'); await P.waitForTimeout(150);
  await P.dispatchEvent(`svg.sk-plan polygon[data-room="${rs[1].id}"] >> nth=0`, 'pointerdown'); await P.waitForTimeout(200);
  const hLeft = await P.evaluate(id => { const g = window.sketch.geom(claimById('c1').sketch.rooms.find(r => r.id === id)); let b = 0; g.walls.forEach((w, i) => { if (w.a[0] + w.b[0] < g.walls[b].a[0] + g.walls[b].b[0]) b = i; }); return b; }, rs[1].id);
  await P.click(`line[data-room="${rs[1].id}"][data-tag="wall-${hLeft}"]`, { force: true }); await P.waitForTimeout(150);
  await P.click('[data-wact="door"]'); await P.waitForTimeout(150);
  await P.click('#skEdit'); await P.click('#skMove'); await P.click('[data-join]'); await P.waitForTimeout(150);
  await P.dispatchEvent(`circle[data-room="${rs[0].id}"][data-tag="door-0"]`, 'pointerdown'); await P.waitForTimeout(150);
  await P.dispatchEvent(`circle[data-room="${rs[1].id}"][data-tag="door-0"]`, 'pointerdown'); await P.waitForTimeout(200);
  const L2 = await P.evaluate(() => window.sketch.layout(claimById('c1').sketch.rooms).items.map(t => ({ box: t.box, d: t.doors[0] })));
  const mid = d => [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2];
  const da = mid(L2[0].d), db = mid(L2[1].d);
  check('added rooms get doors and join at them like scanned rooms', Math.abs(Math.hypot(db[0] - da[0], db[1] - da[1]) - 0.12) < 0.01 && L2[1].box.x0 >= L2[0].box.x1 - 0.01, JSON.stringify([da, db, L2.map(x => x.box)]));
  check('floor plan PDF button works with added rooms', !(await P.isDisabled('#skPdf')));
  console.log(`\n${ok} passed, ${bad} failed`, errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
