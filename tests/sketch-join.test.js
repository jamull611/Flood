const ENV = require('./helpers/env');
const { chromium } = require('playwright');
const S = ENV.OUT; let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
// rectangle w x d at (ox, oz) turned by rot; doors given in local coords as [x0,y0,x1,y1]
function room(id, name, session, w, d, ox, oz, rot, doors) {
  const R = p => [+(ox + p[0] * Math.cos(rot) - p[1] * Math.sin(rot)).toFixed(4), +(oz + p[0] * Math.sin(rot) + p[1] * Math.cos(rot)).toFixed(4)];
  const c = [[0, 0], [w, 0], [w, d], [0, d]].map(R);
  return { id, name, level: 'Main Level', session, scannedAt: new Date().toISOString(), floorY: 0,
    walls: c.map((a, i) => ({ a, b: c[(i + 1) % 4], w: [w, d, w, d][i], h: 2.4 })), floors: [c],
    doors: doors.map(q => ({ a: R([q[0], q[1]]), b: R([q[2], q[3]]), w: Math.hypot(q[2] - q[0], q[3] - q[1]), h: 2 })), windows: [], openings: [], objects: [] };
}
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1000, height: 1000 } });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr\.net\/npm\/@supabase/, r => r.abort());
  const A = room('A', 'Kitchen', 'S1', 4, 3, 0, 0, 0, [[4, 1, 4, 1.9]]);           // door on the right wall
  const B = room('B', 'Hallway', 'S2', 1.2, 4, 10, 5, 1.0, [[0.2, 0, 1.1, 0], [1.2, 3, 1.2, 3.8]]); // door on its first wall, scanned separately at an angle
  await ctx.addInitScript(([a, b]) => { if (!localStorage.getItem('adjusterClaimTracker.v1')) localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [{ id: 'c1', insured: 'Jane Sample', status: 'Inspected', sketch: { rooms: [a, b] } }], settings: {}, lastPlan: null })); }, [A, B]);
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message));
  await P.goto('file://' + ENV.ROOT + '/adjuster-claim-tracker.html'); await P.waitForTimeout(800);
  await P.evaluate(() => window.sketch.open('c1')); await P.waitForTimeout(300);
  await P.click('#skMove'); await P.click('[data-join]'); await P.waitForTimeout(150);
  check('join mode: a round target on every door', (await P.$$('circle[data-tag^="door-"]')).length === 3);
  await P.dispatchEvent('circle[data-room="A"][data-tag="door-0"]', 'pointerdown'); await P.waitForTimeout(150);
  check('first door picked, asks for the matching door', /Step 2/.test(await P.textContent('#skBody')) && (await P.$$('line[data-room="B"][data-tag^="wall-"]')).length === 4);
  await P.dispatchEvent('circle[data-room="B"][data-tag="door-0"]', 'pointerdown'); await P.waitForTimeout(200);
  const lay = await P.evaluate(() => { const L = window.sketch.layout(claimById('c1').sketch.rooms); return L.items.map(t => ({ id: t.r.id, box: t.box, door: t.doors[0] })); });
  const a = lay.find(x => x.id === 'A'), bb = lay.find(x => x.id === 'B');
  const mid = d => [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2];
  const ma = mid(a.door), mb = mid(bb.door);
  check('door centers meet across a wall (0.12 m apart, straight across)', Math.abs(mb[0] - ma[0] - 0.12) < 0.005 && Math.abs(mb[1] - ma[1]) < 0.005, JSON.stringify([ma, mb]));
  check('hallway turned square and sits outside the kitchen', bb.box.x0 > a.box.x1 - 0.001 && Math.abs((bb.box.x1 - bb.box.x0) - 4) < 0.01 && Math.abs((bb.box.y1 - bb.box.y0) - 1.2) < 0.01, JSON.stringify([a.box, bb.box]));
  check('status says joined', /Joined/.test(await P.textContent('#skStatus')), await P.textContent('#skStatus'));
  // a room with no door found: join the kitchen's door to the den's wall
  await P.evaluate(() => { const c = claimById('c1'); const r = JSON.parse(JSON.stringify(c.sketch.rooms[1])); r.id = 'D'; r.name = 'Den'; r.session = 'S3'; r.doors = []; r.place = undefined; r.walls = r.walls.map(w => ({ ...w, a: [w.a[0] + 20, w.a[1]], b: [w.b[0] + 20, w.b[1]] })); r.floors = r.floors.map(f => f.map(p => [p[0] + 20, p[1]])); c.sketch.rooms[1].level = 'Upper Level'; c.sketch.rooms.push(r); save(); window.sketch.open('c1'); });
  await P.waitForTimeout(300);
  await P.click('[data-join]').catch(() => {}); await P.waitForTimeout(150);
  await P.dispatchEvent('circle[data-room="A"][data-tag="door-0"]', 'pointerdown'); await P.waitForTimeout(150);
  const pt = await P.evaluate(() => { const L = window.sketch.layout(claimById('c1').sketch.rooms.filter(r => r.level === 'Main Level')); const t = L.items.find(x => x.r.id === 'D'); const w = t.walls[1]; const m = [(w.a[0] * 0.3 + w.b[0] * 0.7), (w.a[1] * 0.3 + w.b[1] * 0.7)]; const sv = document.querySelector('svg.sk-plan[data-level="Main Level"]'); const p = new DOMPoint(m[0], m[1]).matrixTransform(sv.getScreenCTM()); return [p.x, p.y]; });
  await P.dispatchEvent('line[data-room="D"][data-tag="wall-1"]', 'pointerdown', { clientX: pt[0], clientY: pt[1] }); await P.waitForTimeout(200);
  const L2 = await P.evaluate(() => window.sketch.layout(claimById('c1').sketch.rooms.filter(r => r.level === 'Main Level')).items.map(t => ({ id: t.r.id, box: t.box, door: t.doors[0] })));
  const ka = L2.find(x => x.id === 'A'), kd = L2.find(x => x.id === 'D'), dm = [(ka.door.a[0] + ka.door.b[0]) / 2, (ka.door.a[1] + ka.door.b[1]) / 2];
  check('door joined to the den wall (no door there): den sits against the kitchen door', kd.box.x0 > ka.box.x1 - 0.01 && Math.abs(kd.box.x0 - dm[0] - 0.12) < 0.01 && kd.box.y0 < dm[1] && kd.box.y1 > dm[1], JSON.stringify([ka.box, kd.box, dm]));
  await P.screenshot({ path: S + '/join.png' });
  console.log(`\n${ok} passed, ${bad} failed`, errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
