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
      if (m === 'info') return { platform: 'ios', roomScan: true };
      if (m === 'scanRoom') { window.__opts.push(o); return { room: { ...rm, session: 'S1' }, photos: [0, 1, 2].map(i => ({ id: 'p' + i, taken: 1764000000000 + i * 5000, w: 64, h: 48 })), video: 'saved' }; }
      if (m === 'takeScanPhoto') return { data: jpeg(+o.id.slice(1)) };
      throw new Error('no ' + m);
    } };
  }, room(4, 3.5));
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message));
  await P.goto('file://' + ENV.ROOT + '/adjuster-claim-tracker.html'); await P.waitForTimeout(800);
  await P.evaluate(() => window.sketch.open('c1')); await P.waitForTimeout(300);
  await P.check('#skAutoPh'); await P.check('#skRec');
  await P.click('#skScan'); await P.waitForTimeout(1500);
  const o = await P.evaluate(() => window.__opts[0]);
  check('switches passed to the scanner', o.autoPhotos === true && o.record === true, JSON.stringify(o));
  const st = await P.textContent('#skStatus');
  check('status: room saved, 3 photos added, video saved', /Saved Bedroom/.test(st) && /3 photos added to Photos/.test(st) && /Video saved/.test(st), st);
  const L = await P.evaluate(() => Object.values(claimById('c1').photoLabels));
  check('3 photos labeled interior / Main Level / Bedroom with the room header', L.length === 3 && L.every(l => l.section === 'interior' && l.level === 'Main Level' && l.room === 'Bedroom' && l.caption === 'Showing damages to the bedroom.'), JSON.stringify(L));
  // rename the room: photos follow
  await P.fill('[data-f="name"]', 'Front Bedroom'); await P.press('[data-f="name"]', 'Tab'); await P.waitForTimeout(200);
  const L2 = await P.evaluate(() => Object.values(claimById('c1').photoLabels));
  check('renaming the room renames its scan photos and caption header', L2.every(l => l.room === 'Front Bedroom' && l.caption === 'Showing damages to the front bedroom.'), JSON.stringify(L2));
  // photos page shows them
  await P.evaluate(() => { document.querySelector('#sketchDlg').close(); window.photos.open('c1'); }); await P.waitForTimeout(600);
  const rows = await P.$$eval('.ph-row', r => r.map(x => x.querySelector('[data-f="room"]').value + ' | ' + x.querySelector('textarea').value));
  check('Photos page lists the 3 scan photos, kept on the device', rows.length === 3 && rows.every(r => /^Front Bedroom \| Showing damages to the front bedroom\.$/.test(r)), JSON.stringify(rows));
  console.log(`\n${ok} passed, ${bad} failed`, errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
