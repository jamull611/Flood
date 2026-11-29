const ENV = require('./helpers/env');
const { chromium } = require('playwright');
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
const deg = Math.PI / 180;
// A living room scanned 3° off, longest wall 7 m; a fake 0.6 m strip sticks out on the right side.
const R = (p, a = 3 * deg) => [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)];
const fl = [[0, 0], [7, 0], [7, 2], [7.6, 2], [7.6, 5], [0, 5]].map(p => R(p));
const W = (a, b) => ({ a, b, w: Math.hypot(b[0] - a[0], b[1] - a[1]), h: 2.4 });
// drift: short walls a bit more crooked than the long one
const walls = fl.map((a, i) => W(a, fl[(i + 1) % fl.length]));
const scan = { id: 'L', name: 'Living Room', level: 'Main Level', session: 'S1', scannedAt: '2026-11-29T10:00:00Z', floorY: 0, floors: [fl], walls,
  doors: [{ a: R([2, 5]), b: R([2.9, 5]), w: 0.9, h: 2 }], windows: [], openings: [], objects: [] };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1000, height: 1000 } });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr\.net\/npm\/@supabase/, r => r.abort());
  await ctx.addInitScript(r => { if (!localStorage.getItem('adjusterClaimTracker.v1')) localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [{ id: 'c1', insured: 'Jane Sample', status: 'Inspected', sketch: { rooms: [r] } }], settings: {}, lastPlan: null })); }, scan);
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message)); P.on('dialog', d => d.accept());
  await P.goto('file://' + ENV.ROOT + '/adjuster-claim-tracker.html'); await P.waitForTimeout(800);
  await P.evaluate(() => window.sketch.open('c1')); await P.waitForTimeout(300);
  const lw = await P.evaluate(() => { const t = window.sketch.layout(claimById('c1').sketch.rooms).items[0]; const w = t.walls.reduce((m, x) => !m || x.w > m.w ? x : m, null); return Math.atan2(w.b[1] - w.a[1], w.b[0] - w.a[0]) * 180 / Math.PI; });
  check('first room drawn with its longest wall exactly level', Math.abs(((lw % 90) + 90) % 90) < 0.01 || Math.abs((((lw % 90) + 90) % 90) - 90) < 0.01, lw);
  // straighten after a 2° nudge
  await P.click('#skMove'); await P.dispatchEvent('svg.sk-plan polygon[data-room="L"] >> nth=0', 'pointerdown'); await P.dispatchEvent('svg.sk-plan', 'pointerup').catch(() => { });
  await P.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup'))); await P.waitForTimeout(200);
  await P.click('[data-turn="2"]'); await P.waitForTimeout(150); await P.click('[data-turn="level"]'); await P.waitForTimeout(200);
  const lw2 = await P.evaluate(() => { const t = window.sketch.layout(claimById('c1').sketch.rooms).items[0]; const w = t.walls.reduce((m, x) => !m || x.w > m.w ? x : m, null); return Math.atan2(w.b[1] - w.a[1], w.b[0] - w.a[0]) * 180 / Math.PI; });
  const off = ((lw2 % 90) + 90) % 90;
  check('⊾ Straighten puts it back exactly level', off < 0.01 || off > 89.99, lw2);
  // edit: remove the strip's two outer corners
  await P.click('#skMove'); await P.click('#skEdit'); await P.dispatchEvent('svg.sk-plan polygon[data-room="L"] >> nth=0', 'pointerdown'); await P.waitForTimeout(200);
  let r = await P.evaluate(() => claimById('c1').sketch.rooms[0]);
  const n0 = r.edit.poly.length;
  const xs = r.edit.poly.map(p => p[0]), maxX = Math.max(...xs);
  const tapCorner = async i => { await P.dispatchEvent(`circle[data-tag="corner-${i}"]`, 'pointerdown', { clientX: 0, clientY: 0 }); await P.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup'))); await P.waitForTimeout(200); };
  const idx = () => P.evaluate(mx => claimById('c1').sketch.rooms[0].edit.poly.findIndex(p => Math.abs(p[0] - mx) < 0.01), maxX);
  await tapCorner(await idx()); await tapCorner(await idx());
  r = await P.evaluate(() => claimById('c1').sketch.rooms[0]);
  const g = await P.evaluate(() => window.sketch.geom(claimById('c1').sketch.rooms[0]));
  check('tapping the two strip corners removes them (6 corners to 4)', n0 === 6 && r.edit.poly.length === 4, JSON.stringify([n0, r.edit.poly]));
  check('door kept on its wall', g.doors.length === 1 && Math.abs(g.doors[0].w - 0.9) < 0.01);
  console.log(`\n${ok} passed, ${bad} failed`, errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
