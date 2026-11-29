const ENV = require('./helpers/env');
const { chromium } = require('playwright');
const S = ENV.OUT; let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
const FT = 0.3048;
function rect(id, name, session, x0, y0, w, d, doors = []) {
  const c = [[x0, y0], [x0 + w, y0], [x0 + w, y0 + d], [x0, y0 + d]];
  return { id, name, level: 'Main Level', session, scannedAt: '2026-11-29T10:0' + id.length + ':00Z', floorY: 0, floors: [c],
    walls: c.map((a, i) => ({ a, b: c[(i + 1) % 4], w: i % 2 ? d : w, h: 2.44 })), doors, windows: [], openings: [], objects: [] };
}
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1000, height: 1200 } });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr\.net\/npm\/@supabase/, r => r.abort());
  // living room 6 x 4 m; bedroom 4 x 4 m scanned separately and dropped a bit off to the right
  const A = rect('A', 'Living Room', 'S1', 0, 0, 6, 4, [{ a: [2, 4], b: [2.9, 4], w: 0.9, h: 2.03 }]);
  const B = rect('BB', 'Bedroom', 'S2', 0, 0, 4, 4);
  await ctx.addInitScript(([a, b]) => { if (!localStorage.getItem('adjusterClaimTracker.v1')) localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [{ id: 'c1', insured: 'Jane', status: 'Inspected', sketch: { rooms: [a, b] } }], settings: {}, lastPlan: null })); }, [A, B]);
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message)); P.on('dialog', d => d.accept());
  await P.goto('file://' + ENV.ROOT + '/adjuster-claim-tracker.html'); await P.waitForTimeout(800);
  await P.evaluate(() => window.sketch.open('c1')); await P.waitForTimeout(300);
  const L = () => P.evaluate(() => window.sketch.layout(claimById('c1').sketch.rooms).items.map(t => ({ id: t.r.id, box: t.box })));
  const toScreen = (x, y) => P.evaluate(([x, y]) => { const sv = document.querySelector('svg.sk-plan'), p = new DOMPoint(x, y).matrixTransform(sv.getScreenCTM()); return [p.x, p.y]; }, [x, y]);

  // ---- snapping: drag the bedroom so its top wall is 0.2 m below the living room's top wall and 0.25 m right of it
  await P.click('#skMove'); await P.waitForTimeout(100);
  let l = await L(); const a0 = l.find(x => x.id === 'A').box, b0 = l.find(x => x.id === 'BB').box;
  const from = await toScreen((b0.x0 + b0.x1) / 2, (b0.y0 + b0.y1) / 2);
  const target = [(a0.x1 + 0.25) + 2 - ((b0.x0 + b0.x1) / 2 - b0.x0) + ((b0.x0 + b0.x1) / 2 - b0.x0) - 2, 0];
  const to = await toScreen((b0.x0 + b0.x1) / 2 + (a0.x1 + 0.25 - b0.x0), (b0.y0 + b0.y1) / 2 + (a0.y0 + 0.2 - b0.y0));
  await P.mouse.move(...from); await P.mouse.down(); await P.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 4 }); await P.mouse.move(...to, { steps: 4 }); await P.mouse.up(); await P.waitForTimeout(200);
  l = await L(); const a1 = l.find(x => x.id === 'A').box, b1 = l.find(x => x.id === 'BB').box;
  check('moved room snaps: top walls in one straight line, side walls one wall apart (0.12 m)', Math.abs(b1.y0 - a1.y0) < 0.005 && Math.abs(b1.x0 - a1.x1 - 0.12) < 0.005, JSON.stringify([a1, b1]));
  await P.click('#skMove');

  // ---- zoom buttons
  const vb0 = await P.getAttribute('svg.sk-plan', 'viewBox');
  await P.click('[data-zoom="in"]'); await P.waitForTimeout(100);
  const vb1 = (await P.getAttribute('svg.sk-plan', 'viewBox')).split(' ').map(Number), vbb = vb0.split(' ').map(Number);
  check('＋ zooms in 1.5x', Math.abs(vbb[2] / vb1[2] - 1.5) < 0.01, JSON.stringify([vb0, vb1]));
  check('zoomed plan can be moved with a finger (touch-action none)', await P.evaluate(() => document.querySelector('svg.sk-plan').classList.contains('zoomed')));
  await P.click('[data-zoom="fit"]'); await P.waitForTimeout(100);
  check('Fit goes back to the whole plan', (await P.getAttribute('svg.sk-plan', 'viewBox')) === vb0);
  // ctrl + wheel
  const mid = await toScreen(3, 2); await P.mouse.move(...mid); await P.keyboard.down('Control'); await P.mouse.wheel(0, -100); await P.keyboard.up('Control'); await P.waitForTimeout(100);
  const vb2 = (await P.getAttribute('svg.sk-plan', 'viewBox')).split(' ').map(Number);
  check('Ctrl + scroll zooms in', vb2[2] < vbb[2] * 0.9, JSON.stringify(vb2));
  await P.click('[data-zoom="fit"]');

  // ---- edit the living room: select a wall
  await P.click('#skEdit'); await P.dispatchEvent('svg.sk-plan polygon[data-room="A"] >> nth=0', 'pointerdown'); await P.waitForTimeout(200);
  const g0 = await P.evaluate(() => window.sketch.metrics(claimById('c1').sketch.rooms.find(r => r.id === 'A')));
  // right wall: find the wall with the largest x
  const wi = await P.evaluate(() => { const g = window.sketch.geom(claimById('c1').sketch.rooms.find(r => r.id === 'A')); let best = 0; g.walls.forEach((w, i) => { if (w.a[0] + w.b[0] > g.walls[best].a[0] + g.walls[best].b[0]) best = i; }); return best; });
  await P.click(`line[data-room="A"][data-tag="wall-${wi}"]`, { force: true }); await P.waitForTimeout(150);
  check('tapping a wall opens the wall panel', await P.isVisible('[data-wf="len"]') && await P.isVisible('[data-wact="split"]'));
  await P.fill('[data-wf="move"]', `1'`); await P.press('[data-wf="move"]', 'Tab'); await P.waitForTimeout(150);
  const g1 = await P.evaluate(() => window.sketch.metrics(claimById('c1').sketch.rooms.find(r => r.id === 'A')));
  check('Move 1\' out: room gets 1 ft wider (floor + 4 m x 1 ft = +43 SF)', Math.abs((g1.floor - g0.floor) - 4 * FT * 10.7639) < 0.5, JSON.stringify([g0.floor, g1.floor]));
  // drag the blue dot back in by about 1 ft
  const dot = await P.$(`circle[data-tag="wmove-${wi}"]`), db = await dot.boundingBox();
  const px = await P.evaluate(() => { const sv = document.querySelector('svg.sk-plan'), m = sv.getScreenCTM(); return m.a; });
  await P.mouse.move(db.x + db.width / 2, db.y + db.height / 2); await P.mouse.down(); await P.mouse.move(db.x + db.width / 2 - FT * px, db.y + db.height / 2, { steps: 5 }); await P.mouse.up(); await P.waitForTimeout(200);
  const g2 = await P.evaluate(() => window.sketch.metrics(claimById('c1').sketch.rooms.find(r => r.id === 'A')));
  check('dragging the blue dot moves the wall back', Math.abs(g2.floor - g0.floor) < 1.5, JSON.stringify([g0.floor, g2.floor]));
  // missing wall
  await P.check('[data-wf="missing"]'); await P.waitForTimeout(150);
  const g3 = await P.evaluate(() => window.sketch.metrics(claimById('c1').sketch.rooms.find(r => r.id === 'A')));
  check('missing wall: wall SF drops by that wall (4 m x 8 ft = 105 SF) and perimeter by 13 LF', Math.abs((g2.walls - g3.walls) - 4 * 2.44 * 10.7639) < 1 && Math.abs((g2.perim - g3.perim) - 4 / FT) < 0.2, JSON.stringify([g2, g3]));
  await P.uncheck('[data-wf="missing"]'); await P.waitForTimeout(100);
  // split
  const n0 = await P.evaluate(() => claimById('c1').sketch.rooms.find(r => r.id === 'A').edit.poly.length);
  await P.click('[data-wact="split"]'); await P.waitForTimeout(150);
  const n1 = await P.evaluate(() => claimById('c1').sketch.rooms.find(r => r.id === 'A').edit.poly.length);
  const dcount = await P.evaluate(() => window.sketch.geom(claimById('c1').sketch.rooms.find(r => r.id === 'A')).doors.length);
  check('Split wall adds a corner; the door stays', n1 === n0 + 1 && dcount === 1, JSON.stringify([n0, n1, dcount]));
  // door panel
  await P.click('line[data-room="A"][data-tag="door-0"]', { force: true }); await P.waitForTimeout(150);
  check('tapping a door opens the door panel', await P.isVisible('[data-df="w"]') && await P.isVisible('[data-df="from"]'));
  await P.fill('[data-df="w"]', `3'`); await P.press('[data-df="w"]', 'Tab'); await P.waitForTimeout(100);
  await P.fill('[data-df="from"]', `2'`); await P.press('[data-df="from"]', 'Tab'); await P.waitForTimeout(100);
  const dr = await P.evaluate(() => { const r = claimById('c1').sketch.rooms.find(r => r.id === 'A'), g = window.sketch.geom(r), d = g.doors[0], w = g.walls[d.e]; return { w: d.w, from: Math.min(Math.hypot(d.a[0] - w.a[0], d.a[1] - w.a[1]), Math.hypot(d.b[0] - w.a[0], d.b[1] - w.a[1])) }; });
  check('door width 3\' and 2\' from the corner', Math.abs(dr.w - 3 * FT) < 0.001 && Math.abs(dr.from - 2 * FT) < 0.001, JSON.stringify(dr));
  await P.selectOption('[data-df="type"]', 'opening'); await P.waitForTimeout(150);
  const gt = await P.evaluate(() => { const g = window.sketch.geom(claimById('c1').sketch.rooms.find(r => r.id === 'A')); return [g.doors.length, g.openings.length]; });
  check('changing the type turns the door into an opening', gt[0] === 0 && gt[1] === 1, JSON.stringify(gt));
  await P.screenshot({ path: S + '/xact.png' });
  console.log(`\n${ok} passed, ${bad} failed`, errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
