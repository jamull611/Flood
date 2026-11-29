const ENV = require('./helpers/env');
const { chromium } = require('playwright');
const S = ENV.OUT; let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
const claims = [
  { id: 'a', insured: 'Adams', address: '1 A St', lat: 35.60, lng: -82.50, status: 'Need to Contact' },
  { id: 'b', insured: 'Baker', address: '2 B St', lat: 35.62, lng: -82.52, status: 'Need to Contact' },
  { id: 'c', insured: 'Clark', address: '3 C St', lat: 35.64, lng: -82.54, status: 'Need to Contact' },
  { id: 'd', insured: 'Davis', address: '4 D St', lat: 35.70, lng: -82.60, status: 'Need to Contact' },
];
const plan = { days: [
  { date: '2026-12-01', s: 0, e: 0, stops: [{ id: 'a', eta: 540 }, { id: 'b', eta: 620 }, { id: 'c', eta: 700 }], driveMin: 60, miles: 30, leave: 510, end: 800 },
  { date: '2026-12-02', s: 0, e: 0, stops: [{ id: 'd', eta: 540 }], driveMin: 40, miles: 20, leave: 510, end: 700 } ],
  realRoads: true, lodging: { address: 'Hotel', lat: 35.58, lng: -82.48 }, lodgings: [{ address: 'Hotel', lat: 35.58, lng: -82.48 }], built: new Date().toISOString(), skipped: [], unfit: [], weekMax: 0 };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1100, height: 3000 } });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr\.net\/npm\/@supabase|project-osrm/, r => r.abort());
  await ctx.addInitScript(([cl, pl]) => { if (!localStorage.getItem('adjusterClaimTracker.v1')) localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: cl, settings: {}, lastPlan: pl })); }, [claims, plan]);
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message)); P.on('dialog', d => d.accept());
  await P.goto('file://' + ENV.ROOT + '/adjuster-claim-tracker.html'); await P.waitForTimeout(800);
  await P.click('[data-tab="plan"]'); await P.waitForTimeout(400);
  const ids = () => P.evaluate(() => state.lastPlan.days.map(d => d.date + ':' + d.stops.map(s => s.id).join('')).join(' | ') + ' hold:' + (state.lastPlan.hold || []).join(''));
  check('drag handles and Move menus shown', (await P.$$('.drag-h')).length === 4 && (await P.$$('select[data-mv]')).length === 4);
  const drag = async (fromId, toEl, before = true) => {
    const h = await P.$(`li.stop[data-id="${fromId}"] .drag-h`), hb = await h.boundingBox(), tb = await (await P.$(toEl)).boundingBox();
    await P.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await P.mouse.down();
    const ty = before ? tb.y + 4 : tb.y + tb.height - 4;
    await P.mouse.move(tb.x + tb.width / 2, (hb.y + ty) / 2, { steps: 5 }); await P.mouse.move(tb.x + tb.width / 2, ty, { steps: 5 }); await P.mouse.up(); await P.waitForTimeout(600);
  };
  // reorder: Clark before Adams
  await drag('c', 'li.stop[data-id="a"]', true);
  check('drag within a day reorders (Clark first)', (await ids()).startsWith('2026-12-01:cab'), await ids());
  const d1 = await P.evaluate(() => state.lastPlan.days[0]);
  check('times recalculated in the new order (increasing, not the old ones)', d1.stops[0].eta < d1.stops[1].eta && d1.stops[1].eta < d1.stops[2].eta && d1.stops[0].id === 'c' && d1.stops.map(s => s.eta).join() !== '540,620,700', JSON.stringify(d1.stops.map(s => [s.id, Math.round(s.eta)])));
  // drag Baker to day 2 after Davis
  await drag('b', 'li.stop[data-id="d"]', false);
  check('drag to another day moves it (Baker after Davis)', /2026-12-02:db/.test(await ids()), await ids());
  // move menu: Adams on hold
  await P.selectOption('li.stop[data-id="a"] select[data-mv]', 'hold'); await P.waitForTimeout(600);
  check('Move… → On hold takes Adams off the days', /hold:a$/.test(await ids()) && !/2026-12-01:[^|]*a/.test(await ids()), await ids());
  check('On hold box shown', /On hold/.test(await P.textContent('#planDays')));
  // drag Adams back onto day 1 (before Clark)
  await drag('a', 'li.stop[data-id="c"]', true);
  check('drag from On hold back onto a day', (await ids()).startsWith('2026-12-01:ac') && /hold:$/.test(await ids()), await ids());
  // move to a day by the menu
  await P.selectOption('li.stop[data-id="c"] select[data-mv]', '2026-12-02'); await P.waitForTimeout(600);
  check('Move… to Day 2 adds it at the end of that day', /2026-12-02:dbc/.test(await ids()), await ids());
  // best order on day 2
  await P.click('[data-best="2026-12-02"]'); await P.waitForTimeout(600);
  const d2 = await P.evaluate(() => state.lastPlan.days.find(d => d.date === '2026-12-02').stops.map(s => s.id).join(''));
  check('↻ Best order re-sorts day 2 for less driving (nearest first: Baker, Clark, Davis)', d2 === 'bcd', d2);
  check('edited note shown', /Edited by hand/.test(await P.textContent('#planStatus')));
  await P.screenshot({ path: S + '/plan.png', fullPage: true });
  // another date: window with a date box
  await P.selectOption('li.stop[data-id="d"] select[data-mv]', 'other'); await P.waitForTimeout(200);
  check('Another date… opens a window with a date box', await P.isVisible('#mvDateIn'));
  await P.fill('#mvDateIn', '2026-12-05'); await P.click('#mvDateOk'); await P.waitForTimeout(700);
  check('Move puts Davis on a new Dec 5 day', /2026-12-05:d/.test(await ids()), await ids());
  await P.selectOption('li.stop[data-id="d"] select[data-mv]', '2026-12-02'); await P.waitForTimeout(700);
  // apply: claims get the new dates; on-hold ones none
  await P.selectOption('li.stop[data-id="a"] select[data-mv]', 'hold'); await P.waitForTimeout(600);
  await P.click('#applyPlan'); await P.waitForTimeout(300);
  const cl = await P.evaluate(() => state.claims.map(c => c.id + ':' + (c.inspectDate || '-')).join(' '));
  check('Apply uses the edited plan; the on-hold claim stays unscheduled', cl === 'a:- b:2026-12-02 c:2026-12-02 d:2026-12-02', cl);
  console.log(`\n${ok} passed, ${bad} failed`, errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
