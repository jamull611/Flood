const ENV = require('./helpers/env');
const { chromium } = require('playwright');
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
const box = (cx, cy, w, d, a) => [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([x, y]) => [cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)]);
const c = [[0, 0], [6, 0], [6, 5], [0, 5]], deg = Math.PI / 180;
const scan = { id: 'L', name: 'Living Room', level: 'Main Level', session: 'S1', scannedAt: '2026-11-29T10:00:00Z', floorY: 0, floors: [c],
  walls: c.map((a, i) => ({ a, b: c[(i + 1) % 4], w: i % 2 ? 5 : 6, h: 2.4 })), doors: [], windows: [], openings: [],
  objects: [{ type: 'sofa', corners: box(2, 1, 2, 0.9, 3 * deg), h: 0.8 }, { type: 'chair', corners: box(4, 3, 0.7, 0.7, 45 * deg), h: 0.9 }] };
(async () => {
  const b = await chromium.launch(); const P = await (await b.newContext()).newPage();
  await P.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr\.net\/npm\/@supabase/, r => r.abort());
  await P.addInitScript(r => localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [{ id: 'c1', insured: 'J', status: 'Inspected', sketch: { rooms: [r] } }], settings: {}, lastPlan: null })), scan);
  await P.goto('file://' + ENV.ROOT + '/adjuster-claim-tracker.html'); await P.waitForTimeout(800);
  const o = await P.evaluate(() => window.sketch.layout(claimById('c1').sketch.rooms).items[0].objects.map(o => { const [a, b] = o.corners; return Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI; }));
  check('sofa 3° off is drawn square', Math.abs(o[0]) < 0.01, o[0]);
  check('chair set at 45° keeps its angle', Math.abs(o[1] - 45) < 0.01, o[1]);
  console.log(`\n${ok} passed, ${bad} failed`); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
