const ENV = require('./helpers/env');
const { chromium } = require('playwright');
const S = ENV.OUT; let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
// One scan across two rooms: 8 x 5 floor, inside wall at x=4 (y 0..5) with a door in it; the bottom outside
// wall was only seen from x=0 to 3 (x 3..8 missing).
const fl = [[0, 0], [8, 0], [8, 5], [0, 5]];
const W = (a, b) => ({ a, b, w: Math.hypot(b[0] - a[0], b[1] - a[1]), h: 2.4 });
const scan = { id: 'm1', name: 'Dining Room', level: 'Main Level', session: 'S1', scannedAt: new Date().toISOString(), floorY: 0, floors: [fl],
  walls: [W([0, 0], [8, 0]), W([8, 0], [8, 5]), W([0, 5], [3, 5]), W([0, 5], [0, 0]), W([4, 0], [4, 5])],
  doors: [{ a: [4, 2], b: [4, 2.9], w: 0.9, h: 2 }], windows: [], openings: [], objects: [] };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1000, height: 1000 } });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr\.net\/npm\/@supabase/, r => r.abort());
  await ctx.addInitScript(r => { if (!localStorage.getItem('adjusterClaimTracker.v1')) localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [{ id: 'c1', insured: 'Jane Sample', status: 'Inspected', sketch: { rooms: [r] } }], settings: {}, lastPlan: null })); }, scan);
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message));
  const answers = []; P.on('dialog', d => { answers.shift(); d.accept(); });
  await P.goto('file://' + ENV.ROOT + '/adjuster-claim-tracker.html'); await P.waitForTimeout(800);
  await P.evaluate(() => window.sketch.open('c1')); await P.waitForTimeout(300);
  const dash = await P.$$eval('line[stroke="#f97316"]', l => l.map(x => [+x.getAttribute('x1'), +x.getAttribute('y1'), +x.getAttribute('x2'), +x.getAttribute('y2')]));
  const tot = dash.reduce((s, d) => s + Math.abs(d[0] - d[2]), 0);
  check('missing bottom wall marked with orange dashes (x 3 to 8, broken where the inside wall meets it)', dash.length >= 1 && tot > 3 && dash.every(d => d[1] === 5 && d[3] === 5), JSON.stringify(dash));
  check('hint shown', /no wall found/.test(await P.textContent('#skBody')));
  await P.screenshot({ path: S + '/gaps.png' });
  await P.click('#skEdit'); await P.dispatchEvent('svg.sk-plan polygon[data-room="m1"] >> nth=0', 'pointerdown'); await P.waitForTimeout(200);
  let r = await P.evaluate(() => claimById('c1').sketch.rooms[0]);
  check('edit keeps the inside walls (2) and the door stays on the inside wall', r.edit.inner.length === 1 && r.edit.doors[0].e === r.edit.poly.length, JSON.stringify(r.edit));
  const m = await P.evaluate(() => window.sketch.metrics(claimById('c1').sketch.rooms[0]));
  check('missing outside wall closed: 4 outside + 1 inside wall drawn', (await P.evaluate(() => window.sketch.geom(claimById('c1').sketch.rooms[0]).walls.length)) === 5, JSON.stringify(m));
  check('no orange dashes once edited', (await P.$$('line[stroke="#f97316"]')).length === 0);
  // ＋ Wall: from near (6, 0.05) to near (6.1, 4.9): snaps to the outside walls and straightens
  await P.click('[data-add="wall"]'); await P.waitForTimeout(100);
  const at = (x, y) => P.evaluate(([x, y]) => { const sv = document.querySelector('svg.sk-plan'), p = new DOMPoint(x, y).matrixTransform(sv.getScreenCTM()); return [p.x, p.y]; }, [x, y]);
  await P.mouse.click(...await at(6, 0.12)); await P.waitForTimeout(150);
  check('green start dot shown', (await P.$$('circle[fill="#16a34a"]')).length === 1);
  await P.mouse.click(...await at(6.15, 4.85)); await P.waitForTimeout(200);
  r = await P.evaluate(() => claimById('c1').sketch.rooms[0]);
  const nw = r.edit.inner[1];
  check('new wall snapped to both outside walls and made straight', nw && Math.abs(nw.a[0] - 6) < 0.01 && Math.abs(nw.b[0] - 6) < 0.01 && Math.abs(nw.a[1] - 0) < 0.01 && Math.abs(nw.b[1] - 5) < 0.01, JSON.stringify(nw));
  // remove the wall just added: the door on the other inside wall stays put
  const n = r.edit.poly.length;
  await P.click(`line[data-tag="wall-${n + 1}"]`, { force: true }); await P.waitForTimeout(200); await P.click('[data-wact="del"]'); await P.waitForTimeout(200);
  r = await P.evaluate(() => claimById('c1').sketch.rooms[0]);
  const g = await P.evaluate(() => window.sketch.geom(claimById('c1').sketch.rooms[0]).doors[0]);
  check('remove the added wall: door still at x 4, y 2 to 2.9', r.edit.inner.length === 1 && g && Math.abs(g.a[0] - 4) < 0.01 && Math.abs(Math.min(g.a[1], g.b[1]) - 2) < 0.02, JSON.stringify(g));
  await P.mouse.click(...await at(4, 4.3)); await P.waitForTimeout(200); await P.click('[data-wact="del"]'); await P.waitForTimeout(200);
  r = await P.evaluate(() => claimById('c1').sketch.rooms[0]);
  check('remove the inside wall with the door: the door goes with it', r.edit.inner.length === 0 && r.edit.doors.length === 0, JSON.stringify(r.edit.doors));
  await P.screenshot({ path: S + '/walls.png' });
  console.log(`\n${ok} passed, ${bad} failed`, errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
