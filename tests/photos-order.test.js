const ENV = require('./helpers/env');
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext();
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr\.net\/npm\/@supabase/, r => r.abort());
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message));
  await P.goto('file://' + ENV.ROOT + '/adjuster-claim-tracker.html'); await P.waitForTimeout(800);
  // 14 photos in the order taken, labeled the way the AI might
  const L = [
    ['address', 'Exterior', '', 'Address verification.'],
    ['risk', 'Exterior', 'Front Elevation', 'Front overview of risk.'],
    ['risk', 'Exterior', 'Right Elevation', 'Right overview of risk.'],
    ['interior', 'Basement', 'Basement', 'Showing damages to the basement. Showing damages to the floors and walls.'],
    ['mechanical', 'Basement', 'Basement', 'Indoor air handler. Model and S/N not present on the unit at the time of inspection.'],
    ['interior', 'Basement', 'Basement', 'Showing damages to the basement. Showing damages to the door, windows, and insulation in the floor above.'],
    ['documents', 'Basement', 'Basement', 'Hot water heater Model: X S/N: Y'],
    ['interior', 'Basement', 'Basement', 'Showing damages to the basement. Showing damages to the walls and electrical.'],
    ['water_line', 'Exterior', 'Rear Elevation', 'Exterior water line at 48".'],
    ['interior', 'Main Level', 'Living Room', 'Showing damages to the living room. Showing damages to the floors and baseboards.'],
    ['interior', 'Main Level', 'Kitchen', 'Showing damages to the kitchen. Showing damages to the floors.'],
    ['interior', 'Main Level', 'Living Room', 'Showing damages to the living room. Showing damages to the plaster walls and HVAC registers.'],
    ['mechanical', 'Exterior', 'Right Elevation', 'HVAC unit 1 Model: A S/N: B'],
    ['contents', 'Main Level', 'Living Room', 'Samsung TV.'],
  ];
  const out = await P.evaluate(async L => {
    const c = claimById(state.claims[0] ? state.claims[0].id : 'x') || (state.claims.push(normalizeClaim({ id: 'c9', insured: 'Test', status: 'Inspected' })), claimById('c9'));
    const cv = document.createElement('canvas'); cv.width = 40; cv.height = 30; const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg'));
    const files = L.map((x, i) => new File([blob], `IMG_${String(i).padStart(2, '0')}.jpg`, { type: 'image/jpeg', lastModified: 1700000000000 + i * 60000 }));
    c.photoLabels = {}; files.forEach((f, i) => { const [section, level, room, caption] = L[i]; c.photoLabels[`${f.name}|${f.size}|${f.lastModified}`] = { section, level, room, overview: false, title: '', caption }; });
    await window.photos.open(c.id);
    const dt = new DataTransfer(); files.forEach(f => dt.items.add(f)); const inp = document.querySelector('#phPick'); inp.files = dt.files; inp.dispatchEvent(new Event('change'));
    await new Promise(r => setTimeout(r, 1500));
    return { before: [...document.querySelectorAll('.ph-row textarea')].map(t => t.value) };
  }, L);
  // run the unifier + report order, as after labeling
  const after = await P.evaluate(() => { document.querySelector('#phSort').click(); return [...document.querySelectorAll('.ph-row textarea')].map(t => t.value); });
  console.log('order without unify:\n  ' + after.map((c, i) => `${i + 1}. ${c.slice(0, 70)}`).join('\n  '));
  const want = ['Address verification.', 'Front overview', 'Right overview', 'Exterior water line', 'HVAC unit 1', 'Showing damages to the basement', 'Indoor air handler', 'Showing damages to the basement', 'Hot water heater', 'Showing damages to the basement', 'Showing damages to the living room', 'Showing damages to the living room', 'Samsung', 'Showing damages to the kitchen'];
  check('order: address, exterior (overviews, outdoor equipment, water line), basement (photographed first) with its equipment, then main level room by room', want.every((w, i) => after[i] && after[i].startsWith(w)), JSON.stringify(after));
  const n = await P.evaluate(() => window.photos.unify());
  const caps = await P.$$eval('.ph-row textarea', t => t.map(x => x.value));
  const base = caps.filter(c => /^Showing damages to the basement/.test(c)), living = caps.filter(c => /^Showing damages to the living room/.test(c));
  console.log('  basement now: ' + base[0] + '\n  living room now: ' + living[0]);
  check('unify: every basement photo starts with the basement header, each keeps its own detail', base.length === 3 && base.every(c => c.startsWith('Showing damages to the basement. ')), JSON.stringify(base));
  check('unify: living room photos start with the living room header', living.length === 2 && living.every(c => c.startsWith('Showing damages to the living room. ')), JSON.stringify(living));
  check('unify: equipment, contents, single-photo rooms untouched', caps.includes('Indoor air handler. Model and S/N not present on the unit at the time of inspection.') && caps.includes('Samsung TV.') && caps.includes('Showing damages to the kitchen. Showing damages to the floors.'));
  console.log('errors:', errs); console.log(`\n${ok} passed, ${bad} failed`); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
