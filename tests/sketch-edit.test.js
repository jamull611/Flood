const ENV = require('./helpers/env');
const { chromium } = require('playwright'); const fs = require('fs');
const S = ENV.OUT; let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
function room(w, d, rot) {
  const R = p => [+(p[0] * Math.cos(rot) - p[1] * Math.sin(rot)).toFixed(3), +(p[0] * Math.sin(rot) + p[1] * Math.cos(rot)).toFixed(3)];
  const c = [[0, 0], [w, 0], [w, d], [0, d]].map(R);
  const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(R);
  return { id: 'k1', name: 'Living Room', level: 'Main Level', session: 'S1', scannedAt: new Date().toISOString(), floorY: -1.2,
    walls: c.map((a, i) => ({ a, b: c[(i + 1) % 4], w: [w, d, w, d][i], h: 2.4, y: 0 })), floors: [c],
    doors: [{ a: R([0.5, 0]), b: R([1.4, 0]), w: 0.9, h: 2 }], windows: [{ a: R([w, 1]), b: R([w, 2]), w: 1, h: 1.2 }], openings: [],
    objects: [
      { type: 'sofa', corners: box(0.5, d - 1, 2.5, d), h: 0.8, y: -1.2 },
      { type: 'chair', corners: box(3, 1, 3.6, 1.6), h: 0.9, y: -1.19 },
      { type: 'chair', corners: box(3, 2, 3.6, 2.6), h: 0.9, y: -1.19 },
      { type: 'television', corners: box(1, 0.05, 2.2, 0.15), h: 0.7, y: -0.1 },
      { type: 'fireplace', corners: box(0, 1, 0.4, 2), h: 1, y: -1.2 } ] };
}
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1000, height: 1100 }, acceptDownloads: true });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr\.net\/npm\/@supabase/, r => r.abort());
  await ctx.addInitScript(r => { if (!localStorage.getItem('adjusterClaimTracker.v1')) localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [{ id: 'c1', insured: 'Jane Sample', claimNo: '123', status: 'Inspected', sketch: { rooms: [r] } }], settings: {}, lastPlan: null })); }, room(4.5, 3.6, 0.25));
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message));
  const answers = []; P.on('dialog', d => { const a = answers.shift(); a === false ? d.dismiss() : d.accept(a === true || a === undefined ? undefined : a); });
  await P.goto('file://' + ENV.ROOT + '/adjuster-claim-tracker.html'); await P.waitForTimeout(800);
  const R = () => P.evaluate(() => claimById('c1').sketch.rooms[0]);
  const M = () => P.evaluate(() => window.sketch.metrics(claimById('c1').sketch.rooms[0]));
  const square = poly => poly.every((p, i, A) => { const q = A[(i + 1) % A.length]; return Math.abs(p[0] - q[0]) < 0.01 || Math.abs(p[1] - q[1]) < 0.01; });
  await P.evaluate(() => window.sketch.open('c1')); await P.waitForTimeout(300);
  const labels = await P.$$eval('svg.sk-plan text', t => t.map(x => x.textContent));
  check('scanned items labeled on the plan', labels.includes('Sofa') && labels.includes('TV') && labels.filter(x => x === 'Chair').length === 2, JSON.stringify(labels));
  await P.click('#skEdit'); await P.waitForTimeout(100);
  await P.dispatchEvent('svg.sk-plan polygon[data-room="k1"] >> nth=0', 'pointerdown', { clientX: 0, clientY: 0 });
  await P.waitForTimeout(200);
  let r = await R();
  check('tap room: editable, 4 square corners, door/window kept on walls', r.edit && r.edit.poly.length === 4 && square(r.edit.poly) && r.edit.doors.length === 1 && r.edit.windows.length === 1, JSON.stringify(r.edit && r.edit.poly));
  check('corner handles shown', (await P.$$('circle[data-tag^="corner-"]')).length === 4);
  const before = await M();
  await P.click('text[data-tag="len-0"]'); await P.waitForTimeout(200); await P.fill('[data-wf="len"]', `16' 0"`); await P.press('[data-wf="len"]', 'Tab'); await P.waitForTimeout(200); await P.click('[data-wact="close"]'); await P.waitForTimeout(100);
  r = await R(); const e0 = Math.hypot(r.edit.poly[1][0] - r.edit.poly[0][0], r.edit.poly[1][1] - r.edit.poly[0][1]);
  check('typed 16\' 0": wall is 16 ft and the room stays square', Math.abs(e0 * 3.28084 - 16) < 0.01 && square(r.edit.poly), e0 * 3.28084);
  await P.fill('#skHeight', `9'`); await P.press('#skHeight', 'Tab'); await P.waitForTimeout(200);
  const m2 = await M();
  check('ceiling height 9\': wall SF uses it', Math.abs(m2.height * 3.28084 - 9) < 0.01 && m2.walls > before.walls, JSON.stringify(m2));
  await P.click('[data-add="door"]'); await P.waitForTimeout(100);
  await P.click('line[data-tag="wall-2"]', { force: true }); await P.waitForTimeout(200);
  check('＋ Door then tap a wall: door added', (await R()).edit.doors.length === 2);
  await P.click('line[data-tag="window-0"]', { force: true }); await P.waitForTimeout(200); await P.click('[data-dact="del"]'); await P.waitForTimeout(200);
  check('tap window: removed', (await R()).edit.windows.length === 0);
  const c2 = await P.$('circle[data-tag="corner-2"]'), bb = await c2.boundingBox();
  const p0 = (await R()).edit.poly[2];
  await P.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await P.mouse.down(); await P.mouse.move(bb.x + 40, bb.y + 25, { steps: 5 }); await P.mouse.up(); await P.waitForTimeout(200);
  const p1 = (await R()).edit.poly[2];
  check('drag a corner moves it', Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 0.1, JSON.stringify([p0, p1]));
  answers.length = 0;
  await P.click('[data-undo]'); await P.waitForTimeout(200);
  const p2 = (await R()).edit.poly[2];
  check('↶ Undo puts the corner back', Math.hypot(p2[0] - p0[0], p2[1] - p0[1]) < 0.001, JSON.stringify([p0, p2]));
  await P.screenshot({ path: S + '/edit.png' });
  let c = await P.evaluate(() => claimById('c1').contents);
  check('contents: sofa, chair x2, TV (no fireplace)', c.length === 3 && c.find(x => /Chair/.test(x.item)).qty === 2 && !c.some(x => /fire/i.test(x.item)), JSON.stringify(c && c.map(x => x.item + ' ' + x.qty)));
  await P.fill('[data-water="Main Level"]', '14'); await P.press('[data-water="Main Level"]', 'Tab'); await P.waitForTimeout(200);
  c = await P.evaluate(() => claimById('c1').contents);
  check('water line 14": sofa and chairs below, wall TV not', c.find(x => x.item === 'Sofa').below && c.find(x => x.item === 'Chair').below && !c.find(x => x.item === 'Television').below, JSON.stringify(c));
  const idx = (await R()).edit.objects.findIndex(o => o.type === 'chair');
  answers.push(true); await P.click(`polygon[data-tag="obj-${idx}"]`, { force: true }); await P.waitForTimeout(200);
  c = await P.evaluate(() => claimById('c1').contents);
  check('removing a chair on the sketch: list says 1 chair', c.find(x => x.item === 'Chair').qty === 1, JSON.stringify(c.map(x => x.item + ' ' + x.qty)));
  await P.evaluate(() => { document.querySelector('#sketchDlg').close(); window.contents.open('c1'); }); await P.waitForTimeout(200);
  check('contents screen: 3 lines, 2 damaged', /3 lines, 2 marked damaged/.test(await P.textContent('#ctNote')), await P.textContent('#ctNote'));
  await P.click('#ctAdd'); await P.waitForTimeout(100);
  await P.fill('#ctBody tr:last-child [data-cf="item"]', 'Area rug'); await P.press('#ctBody tr:last-child [data-cf="item"]', 'Tab'); await P.waitForTimeout(100);
  await P.fill('#ctBody tr:has([value="Sofa"]) [data-cf="notes"]', 'Ashley, 3 yrs'); await P.press('#ctBody tr:has([value="Sofa"]) [data-cf="notes"]', 'Tab'); await P.waitForTimeout(100);
  await P.screenshot({ path: S + '/contents.png' });
  const [dl] = await Promise.all([P.waitForEvent('download'), P.click('#ctCsv')]); await dl.saveAs(S + '/contents.csv');
  const csv = fs.readFileSync(S + '/contents.csv', 'utf8');
  check('CSV has the rug, the sofa note and damaged flags', /Area rug/.test(csv) && /Ashley, 3 yrs/.test(csv) && /"Sofa","1","Contents","Yes","Yes"/.test(csv), csv);
  await P.evaluate(() => { window.sketch.syncContents(claimById('c1')); });
  c = await P.evaluate(() => claimById('c1').contents);
  check('updating from the scan keeps your notes and added items', c.find(x => x.item === 'Sofa').notes === 'Ashley, 3 yrs' && c.some(x => x.item === 'Area rug'));
  console.log(`\n${ok} passed, ${bad} failed`, errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
