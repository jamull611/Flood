const ENV = require('./helpers/env');
// Drawing a room wall by wall (like Xactimate's sketch): typed lengths with arrows, and taps on the grid.
const { chromium, devices } = require('playwright');
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['Pixel 7'] });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr\.net\/npm\/@supabase/, r => r.abort());
  await ctx.addInitScript(() => { if (!localStorage.getItem('adjusterClaimTracker.v1')) localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [{ id: 'c1', insured: 'Jane Sample', status: 'Inspected' }], settings: {}, lastPlan: null })); });
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message)); P.on('dialog', d => d.accept());
  await P.goto(ENV.APP); await P.waitForTimeout(800);
  await P.evaluate(() => window.sketch.open('c1')); await P.waitForTimeout(300);
  check('Add a room offers drawing wall by wall', await P.isVisible('#arDraw'));
  await P.fill('#arName', 'Living'); await P.fill('#arH', `9'`); await P.click('#arDraw'); await P.waitForTimeout(200);
  check('drawing shows a grid to draw on and the wall tools', await P.isVisible('svg.sk-draw') && await P.isVisible('#dwLen') && (await P.$$('[data-dwdir]')).length === 8);
  const wall = async (len, dir) => { await P.fill('#dwLen', len); await P.click(`[data-dwdir="${dir}"]`); await P.waitForTimeout(80); };
  // an L-shaped room: 20' right, 10' down, 8' left, 6' down, 12' left, then 16' up back to the start closes it
  await wall('20', 'r'); await wall(`10' 0"`, 'd'); await wall('8', 'l');
  check('lengths show on the walls as they are drawn', /20' 0"/.test(await P.textContent('svg.sk-draw')) && /8' 0"/.test(await P.textContent('svg.sk-draw')));
  await wall('5', 'd'); await P.click('[data-dwundo]'); await P.waitForTimeout(80);
  check('Undo corner takes back the last wall', (await P.evaluate(() => document.querySelectorAll('svg.sk-draw circle').length)) === 4);
  await wall('6', 'd'); await wall('12', 'l'); await wall('16', 'u'); await P.waitForTimeout(200);
  let rs = await P.evaluate(() => claimById('c1').sketch.rooms);
  let m = rs.length ? await P.evaluate(() => window.sketch.metrics(claimById('c1').sketch.rooms[0])) : {};
  check('coming back to the first corner closes the room: 6 walls, 272 SF, 72 LF, 9\' ceiling', rs.length === 1 && rs[0].name === 'Living' && rs[0].edit.poly.length === 6 && Math.round(m.floor) === 272 && Math.round(m.perim) === 72 && Math.abs(m.height * 3.28084 - 9) < 0.01, JSON.stringify([rs[0] && rs[0].edit, m]));
  check('the new room opens in Edit rooms, ready for doors and windows', await P.evaluate(() => document.querySelector('#sketchDlg').classList.contains('editing')) && /Drew Living/.test(await P.textContent('#skStatus')) && (await P.$$('[data-add="door"]')).length === 1);
  check('room list for photo labeling includes it', (await P.evaluate(() => claimById('c1').sketchRooms)) === 'Main Level: Living');
  await P.click('#skEdit'); await P.waitForTimeout(100);

  // a second room by tapping corners (a little off, as a finger would be): walls come out straight, lengths in 3" steps
  await P.fill('#arName', 'Bedroom'); await P.click('#arDraw'); await P.waitForTimeout(200);
  const home = await P.evaluate(() => { const c = [...document.querySelectorAll('svg.sk-draw circle')].pop(); return [+c.getAttribute('cx'), +c.getAttribute('cy')]; });
  // a finger tap at a spot on the plan (in meters): press, then lift
  const tap = (x, y) => P.evaluate(([x, y]) => {
    const sv = document.querySelector('svg.sk-draw'), p = new DOMPoint(x, y).matrixTransform(sv.getScreenCTM()), o = { bubbles: true, clientX: p.x, clientY: p.y, pointerId: 7, pointerType: 'touch' };
    sv.querySelector('line').dispatchEvent(new PointerEvent('pointerdown', o)); window.dispatchEvent(new PointerEvent('pointerup', o));
  }, [x, y]);
  const ft = 0.3048, [hx, hy] = [home[0] + 1, home[1] + 1];
  await tap(hx, hy); await tap(hx + 12.1 * ft, hy + 0.15 * ft); await tap(hx + 12.0 * ft, hy + 11.1 * ft); await tap(hx + 0.1 * ft, hy + 10.9 * ft);
  check('Finish is ready once there are 3 corners', !(await P.isDisabled('[data-dwdone]')));
  await P.click('[data-dwdone]'); await P.waitForTimeout(200);
  rs = await P.evaluate(() => claimById('c1').sketch.rooms);
  const bed = rs.find(r => r.name === 'Bedroom'), ws = bed ? await P.evaluate(id => window.sketch.geom(claimById('c1').sketch.rooms.find(r => r.id === id)).walls.map(w => [w.w * 39.3701, w.a, w.b]), bed.id) : [];
  const straight = ws.every(([, a, c]) => Math.abs(a[0] - c[0]) < 1e-6 || Math.abs(a[1] - c[1]) < 1e-6), steps = ws.every(([L]) => Math.abs(L / 3 - Math.round(L / 3)) < 0.01);
  check('tapped room is square: 4 straight walls in 3" steps, about 12\' x 11\'', bed && ws.length === 4 && straight && steps && ws.every(([L], i) => Math.abs(L - (i % 2 ? 132 : 144)) <= 4.5), JSON.stringify(ws));
  const lay = await P.evaluate(() => window.sketch.layout(claimById('c1').sketch.rooms).items.map(t => t.box));
  check('drawn rooms sit beside each other, not on top', lay.length === 2 && lay[1].x0 > lay[0].x1, JSON.stringify(lay));
  await P.click('#skEdit'); await P.waitForTimeout(100);

  // crossing walls are refused; Cancel throws the drawing away
  await P.click('#arDraw'); await P.waitForTimeout(150);
  await wall('10', 'r'); await wall(`14' 1.7"`, 'dl'); await wall('10', 'r');
  await P.click('[data-dwdone]'); await P.waitForTimeout(150);
  check('walls that cross are refused with a note', /cross/.test(await P.textContent('#skStatus')) && await P.isVisible('svg.sk-draw'));
  await P.click('[data-dwcancel]'); await P.waitForTimeout(150);
  check('Cancel leaves the plan as it was', (await P.evaluate(() => claimById('c1').sketch.rooms.length)) === 2 && !(await P.isVisible('svg.sk-draw')) && (await P.$$('svg.sk-plan')).length === 1);
  console.log(`\n${ok} passed, ${bad} failed`, errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
