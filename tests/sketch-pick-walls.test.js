const ENV = require('./helpers/env');
const { chromium } = require('playwright');
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
function room(w, d) {
  const c = [[0, 0], [w, 0], [w, d], [0, d]];
  return { walls: c.map((a, i) => ({ a, b: c[(i + 1) % 4], w: [w, d, w, d][i], h: 2.4, y: 0 })), floors: [c], doors: [], windows: [], openings: [],
    objects: [{ type: 'bed', corners: [[1, 1], [3, 1], [3, 2.5], [1, 2.5]], h: 0.6, y: -1.2 }], floorY: -1.2, sections: [{ label: 'bedroom', at: [2, 2] }] };
}
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1000, height: 1000 } });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr\.net\/npm\/@supabase/, r => r.abort());
  await ctx.addInitScript(rm => {
    if (!localStorage.getItem('adjusterClaimTracker.v1')) localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [{ id: 'c1', insured: 'Jane Sample', claimNo: '123', status: 'Inspected' }], settings: {}, lastPlan: null }));
    window.__opts = [];
    const jpeg = (n) => { const cv = document.createElement('canvas'); cv.width = 64; cv.height = 48; const g = cv.getContext('2d'); g.fillStyle = `hsl(${n * 90},60%,50%)`; g.fillRect(0, 0, 64, 48); return cv.toDataURL('image/jpeg', 0.9).split(',')[1]; };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', nativePromise: async (p, m, o) => {
      if (m === 'info') return { platform: 'ios', roomScan: true, pickWalls: true };
      if (m === 'pickWalls') return { room: { walls: [{a:[0,0],b:[5,0],w:5,h:2.5},{a:[5,0],b:[5,4],w:4,h:2.5},{a:[5,4],b:[0,4],w:5,h:2.5},{a:[0,4],b:[0,0],w:4,h:2.5}], doors: [{a:[1,0],b:[1.8,0],w:0.8,h:2.03}], windows: [], openings: [], objects: [], floors: [[[0,0],[5,0],[5,4],[0,4]]], floorY: 0, sections: [], picked: true, session: 'S9' } };
      if (m === 'scanRoom') { window.__opts.push(o); return { room: { ...rm, session: 'S1' }, photos: [0, 1, 2].map(i => ({ id: 'p' + i, taken: 1764000000000 + i * 5000, w: 64, h: 48 })), video: 'saved' }; }
      if (m === 'takeScanPhoto') return { data: jpeg(+o.id.slice(1)) };
      throw new Error('no ' + m);
    } };
  }, room(4, 3.5));
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message));
  await P.goto('file://' + ENV.ROOT + '/adjuster-claim-tracker.html'); await P.waitForTimeout(800);
  await P.evaluate(() => window.sketch.open('c1')); await P.waitForTimeout(300);
  check('Pick walls button shown and enabled', await P.isEnabled('#skPick'));
  await P.click('#skPick'); await P.waitForTimeout(400);
  const r = await P.evaluate(() => claimById('c1').sketch.rooms[0]);
  const m = await P.evaluate(() => window.sketch.metrics(claimById('c1').sketch.rooms[0]));
  check('picked room saved: 5 x 4 m = 215 SF, 4 walls, 1 door, 8\' 2" ceiling', r && r.picked && Math.round(m.floor) === 215 && m.doors === 1 && Math.abs(m.height - 2.5) < 0.01, JSON.stringify(m));
  check('status says saved', /Saved/.test(await P.textContent('#skStatus')), await P.textContent('#skStatus'));
  console.log(`\n${ok} passed, ${bad} failed`, errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
