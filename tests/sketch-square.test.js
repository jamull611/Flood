const ENV = require('./helpers/env');
const { chromium } = require('playwright');
const S = ENV.OUT; let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
const deg = Math.PI / 180;
// Hallway 8 m long whose far end drifted: the long wall runs 4° off, a closet wall 9° off, and one real 45° corner.
const fl = [[0, 0], [8, 8 * Math.tan(4 * deg)], [8, 1.5], [3, 1.5], [2.5, 2.0], [0.13, 2.0], [0, 2.0 - 0.13 / Math.tan(9 * deg)]];
const W = (a, b) => ({ a, b, w: Math.hypot(b[0] - a[0], b[1] - a[1]), h: 2.4 });
const walls = fl.map((a, i) => W(a, fl[(i + 1) % fl.length]));
walls.push(W([5, 0.4], [5.12, 1.5]));   // a crooked inside wall (about 6° off)
const scan = { id: 'h1', name: 'Hallway', level: 'Main Level', session: 'S1', scannedAt: new Date().toISOString(), floorY: 0, floors: [fl], walls,
  doors: [{ a: [2, 0.14], b: [2.8, 0.2], w: 0.8, h: 2 }], windows: [], openings: [], objects: [] };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1000, height: 1000 } });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr\.net\/npm\/@supabase/, r => r.abort());
  await ctx.addInitScript(r => { if (!localStorage.getItem('adjusterClaimTracker.v1')) localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [{ id: 'c1', insured: 'Jane Sample', status: 'Inspected', sketch: { rooms: [r] } }], settings: {}, lastPlan: null })); }, scan);
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message));
  await P.goto('file://' + ENV.ROOT + '/adjuster-claim-tracker.html'); await P.waitForTimeout(800);
  await P.evaluate(() => window.sketch.open('c1')); await P.waitForTimeout(300);
  await P.screenshot({ path: S + '/square-before.png' });
  await P.click('#skEdit'); await P.dispatchEvent('svg.sk-plan polygon[data-room="h1"] >> nth=0', 'pointerdown'); await P.waitForTimeout(200);
  const g = await P.evaluate(() => window.sketch.geom(claimById('c1').sketch.rooms[0]));
  const angles = g.walls.map(w => { let a = Math.abs(Math.atan2(w.b[1] - w.a[1], w.b[0] - w.a[0]) * 180 / Math.PI) % 90; return Math.min(a, 90 - a); });
  check('every nearly-straight wall is now exactly straight; the 45° wall is kept', angles.filter(a => a < 0.01).length === angles.length - 1 && angles.some(a => a > 30), JSON.stringify(angles.map(a => a.toFixed(2))));
  const inner = g.walls[g.walls.length - 1];
  const sd = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)); return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]); };
  const outer = g.walls.slice(0, g.walls.length - 1), touches = p => outer.some(w => sd(p, w.a, w.b) < 0.005);
  check('crooked inside wall straightened and still meets both walls', Math.abs(inner.a[0] - inner.b[0]) < 0.001 && touches(inner.a) && touches(inner.b), JSON.stringify(inner));
  check('door still on the long wall', g.doors.length === 1 && Math.abs(g.doors[0].a[1] - g.doors[0].b[1]) < 0.001);
  await P.screenshot({ path: S + '/square-after.png' });
  console.log(`\n${ok} passed, ${bad} failed`, errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
