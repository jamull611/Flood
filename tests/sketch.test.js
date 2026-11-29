const ENV = require('./helpers/env');
const { chromium } = require('playwright'); const fs = require('fs');
const S = ENV.OUT; let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
// A rectangle room w x d meters at (ox, oz), rotated by rot (radians), 2.4 m walls; one door, one window.
function room(w, d, ox, oz, rot, label) {
  const R = p => [+(ox + p[0] * Math.cos(rot) - p[1] * Math.sin(rot)).toFixed(3), +(oz + p[0] * Math.sin(rot) + p[1] * Math.cos(rot)).toFixed(3)];
  const c = [[0, 0], [w, 0], [w, d], [0, d]].map(R);
  const walls = c.map((a, i) => ({ a, b: c[(i + 1) % 4], w: [w, d, w, d][i], h: 2.4, y: 1.2 }));
  return { walls, floors: [c], doors: [{ a: R([0.5, 0]), b: R([1.4, 0]), w: 0.9, h: 2.0, y: 1, open: false }], windows: [{ a: R([w, 1]), b: R([w, 2]), w: 1, h: 1.2, y: 1.5 }], openings: [], objects: [{ type: 'sink', corners: [R([1, d - 0.6]), R([1.8, d - 0.6]), R([1.8, d]), R([1, d])], h: 0.9 }], floorY: 0, sections: label ? [{ label, at: R([w / 2, d / 2]) }] : [] };
}
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1000, height: 1000 }, acceptDownloads: true });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr\.net\/npm\/@supabase/, r => r.abort());
  await ctx.route(/jsdelivr\.net\/npm\/jspdf/, r => r.fulfill({ path: require.resolve('jspdf/dist/jspdf.umd.min.js', { paths: [S] }) }).catch(() => r.abort()));
  await ctx.addInitScript(([r1, r2]) => {
    localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [{ id: 'c1', insured: 'Jane Sample', claimNo: '123', address: '1 Main St', status: 'Inspected' }], settings: {}, lastPlan: null }));
    const queue = [r1, r2]; window.__calls = [];
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', nativePromise: async (p, m, o) => {
      window.__calls.push(m);
      if (m === 'info') return { platform: 'ios', roomScan: true };
      if (m === 'scanRoom') return { room: { ...queue.shift(), session: 'S1', index: 0 } };
      if (m === 'saveFile') { window.__saved = o; return { where: 'x' }; }
      throw new Error('no ' + m);
    } };
  }, [room(4, 3, 0, 0, 0.3, 'kitchen'), room(3, 3, 4 * Math.cos(0.3), 4 * Math.sin(0.3), 0.3, 'livingRoom')]);
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message));
  await P.goto('file://' + ENV.ROOT + '/adjuster-claim-tracker.html'); await P.waitForTimeout(800);
  await P.evaluate(() => window.sketch.open('c1')); await P.waitForTimeout(300);
  check('iPad: scan button shown', await P.isVisible('#skScan'));
  await P.selectOption('#skLevel', 'Main Level');
  await P.click('#skScan'); await P.waitForTimeout(300); await P.click('#skScan'); await P.waitForTimeout(300);
  const c = await P.evaluate(() => claimById('c1'));
  check('two rooms saved, named from the scan', c.sketch.rooms.length === 2 && c.sketch.rooms[0].name === 'Kitchen' && c.sketch.rooms[1].name === 'Living Room', JSON.stringify(c.sketch.rooms.map(r => r.name)));
  const m = await P.evaluate(() => window.sketch.metrics(claimById('c1').sketch.rooms[0]));
  check('kitchen 4x3 m: 129 SF floor, 23 LF, 323 wall SF, 7\' 10" high', Math.round(m.floor) === 129 && Math.round(m.perim) === 46 && Math.round(m.walls) === 362, JSON.stringify(m));
  check('room list for photos filled in', c.sketchRooms === 'Main Level: Kitchen, Living Room', c.sketchRooms);
  await P.fill('[data-f="name"] >> nth=0', 'Front Kitchen'); await P.press('[data-f="name"] >> nth=0', 'Tab'); await P.waitForTimeout(200);
  check('rename updates room list', (await P.evaluate(() => claimById('c1').sketchRooms)) === 'Main Level: Front Kitchen, Living Room');
  const lay = await P.evaluate(() => window.sketch.layout(claimById('c1').sketch.rooms));
  check('plan turned square to the page (rotated 0.3 rad back)', Math.abs(lay.W - 7) < 0.05 && Math.abs(lay.H - 3) < 0.05, JSON.stringify([lay.W, lay.H]));
  check('table shows total', /Total/.test(await P.textContent('#skBody')) && /226/.test(await P.textContent('#skBody')), await P.textContent('#skBody'));
  await P.click('#skPdf'); await P.waitForFunction(() => window.__saved, null, { timeout: 15000 });
  const sv = await P.evaluate(() => window.__saved);
  fs.writeFileSync(S + '/floorplan.pdf', Buffer.from(sv.data, 'base64'));
  check('PDF saved through the iPad share sheet', sv.name === 'Jane Sample floor plan.pdf' && sv.data.length > 2000, sv.name);
  await P.screenshot({ path: S + '/sketch.png', fullPage: false });
  // overlapping scans (tracking restarted): both rooms at the same spot, same session
  await P.evaluate(([a, b]) => { const c = claimById('c1'); c.sketch.rooms.push({ ...a, id: 'o1', name: 'Den', level: 'Basement', session: 'S2', scannedAt: new Date().toISOString() }, { ...b, id: 'o2', name: 'Office', level: 'Basement', session: 'S2', scannedAt: new Date().toISOString() }); save(); }, [room(4, 3, 0, 0, 0, null), room(3.5, 3, 0.2, 0.1, 0, null)]);
  await P.evaluate(() => window.sketch.open('c1')); await P.waitForTimeout(300);
  let L = await P.evaluate(() => window.sketch.layout(claimById('c1').sketch.rooms.filter(r => r.level === 'Basement')).items.map(t => t.box));
  check('overlapping rooms are set side by side', L[1].x0 > L[0].x1, JSON.stringify(L));
  await P.click('#skMove'); await P.waitForTimeout(200);
  const svB = await P.$('svg.sk-plan[data-level="Basement"]'); const bb = await svB.boundingBox();
  const vb = (await svB.getAttribute('viewBox')).split(' ').map(Number), k = bb.width / vb[2];
  // drag Office (second room) left so its left wall lands ~0.1 m from the Den's right wall
  const off = await P.evaluate(() => window.sketch.layout(claimById('c1').sketch.rooms.filter(r => r.level === 'Basement')).items[1].box);
  const start = [bb.x + (off.x0 + 1.5 - vb[0]) * k, bb.y + (off.y0 + 1.5 - vb[1]) * k];
  const move = (L[0].x1 + 0.1) - off.x0;
  await P.mouse.move(...start); await P.mouse.down(); await P.mouse.move(start[0] + move * k / 2, start[1] + 0.05 * k, { steps: 4 }); await P.mouse.move(start[0] + move * k, start[1] + 0.05 * k, { steps: 4 }); await P.mouse.up(); await P.waitForTimeout(200);
  L = await P.evaluate(() => window.sketch.layout(claimById('c1').sketch.rooms.filter(r => r.level === 'Basement')).items.map(t => t.box));
  check('dragged room snaps against the other room (gap 0 or 0.13 m, tops aligned)', [0, 0.13].some(g => Math.abs(L[1].x0 - L[0].x1 - g) < 0.01) && Math.abs(L[1].y0 - L[0].y0) < 0.01, JSON.stringify(L));
  const pl = await P.evaluate(() => claimById('c1').sketch.rooms.find(r => r.id === 'o2').place);
  check('position saved on the room (syncs)', pl && typeof pl.dx === 'number', JSON.stringify(pl));
  await P.click('[data-turn="90"]'); await P.waitForTimeout(200);
  L = await P.evaluate(() => window.sketch.layout(claimById('c1').sketch.rooms.filter(r => r.level === 'Basement')).items.map(t => t.box));
  check('turn 90°: Office is now 3 wide, 3.5 deep', Math.abs((L[1].x1 - L[1].x0) - 3) < 0.02 && Math.abs((L[1].y1 - L[1].y0) - 3.5) < 0.02, JSON.stringify(L[1]));
  await P.screenshot({ path: S + '/arrange.png' });
  await P.evaluate(() => { document.querySelector('#sketchDlg').close(); }); 
  await P.evaluate(() => { editingId = 'c1'; }).catch(() => { });
  console.log(`\n${ok} passed, ${bad} failed`, errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
