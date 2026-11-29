const ENV = require('./helpers/env');
const { chromium } = require('playwright');
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1100, height: 900 } });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr\.net\/npm\/@supabase/, r => r.abort());
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message)); P.on('dialog', d => { console.log('   asked: ' + d.message()); d.accept(); });
  await P.goto('file://' + ENV.ROOT + '/adjuster-claim-tracker.html'); await P.waitForTimeout(800);
  const L = [
    ['interior', 'Main Level', 'Bedroom 2', 'Showing damages to the bedroom. Showing damages to the floors and baseboards.'],
    ['interior', 'Main Level', 'Bedroom 2', 'Showing damages to the bedroom. Showing damages to the floors.'],
    ['interior', 'Main Level', 'Bedroom 2', 'Electrical outlet that was submerged in flood.'],
    ['interior', 'Main Level', 'Bedroom 2', 'Showing damages to the bedroom. Showing damages to the floors, baseboards, and HVAC registers.'],
    ['interior', 'Main Level', 'Kitchen', 'Showing damages to kitchen. Showing damages to the floors.'],
    ['interior', 'Main Level', 'Kitchen', 'Close up of plaster walls.'],
    ['mechanical', 'Main Level', 'Kitchen', 'Dishwasher Model: ABC S/N: 123'],
  ];
  await P.evaluate(async L => {
    state.claims.push(normalizeClaim({ id: 'c9', insured: 'Test', status: 'Inspected' })); const c = claimById('c9');
    const cv = document.createElement('canvas'); cv.width = 40; cv.height = 30; const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg'));
    const files = L.map((x, i) => new File([blob], `IMG_${i}.jpg`, { type: 'image/jpeg', lastModified: 1700000000000 + i * 60000 }));
    c.photoLabels = {}; files.forEach((f, i) => { const [section, level, room, caption] = L[i]; c.photoLabels[`${f.name}|${f.size}|${f.lastModified}`] = { section, level, room, overview: false, title: '', caption }; });
    await window.photos.open('c9');
    const dt = new DataTransfer(); files.forEach(f => dt.items.add(f)); const inp = document.querySelector('#phPick'); inp.files = dt.files; inp.dispatchEvent(new Event('change'));
    await new Promise(r => setTimeout(r, 1200));
  }, L);
  const first = (await P.$$('.ph-row [data-f="room"]'))[0];
  await first.fill('Front Bedroom'); await first.press('Tab'); await P.waitForTimeout(300);
  const rooms = await P.$$eval('.ph-row [data-f="room"]', r => r.map(x => x.value));
  const caps = await P.$$eval('.ph-row textarea', t => t.map(x => x.value));
  check('rename on one photo renames the whole room (4 photos), not the kitchen', rooms.filter(r => r === 'Front Bedroom').length === 4 && rooms.includes('Kitchen'), JSON.stringify(rooms));
  check('rename keeps each caption detail', caps.filter(c => c.startsWith('Showing damages to the front bedroom.')).length === 4 && caps.includes('Showing damages to the front bedroom. Electrical outlet that was submerged in flood.') && caps.includes('Showing damages to the front bedroom. Showing damages to the floors.'), JSON.stringify(caps));
  await P.click('#phTidy'); await P.waitForTimeout(300);
  const caps2 = await P.$$eval('.ph-row textarea', t => t.map(x => x.value));
  check('Tidy: detail not merged', caps2.includes('Showing damages to the front bedroom. Showing damages to the floors and baseboards.') && caps2.includes('Showing damages to the front bedroom. Showing damages to the floors.'), JSON.stringify(caps2));
  check('Tidy: kitchen header fixed, close-up gets header, data plate untouched', caps2.includes('Showing damages to the kitchen. Showing damages to the floors.') && caps2.includes('Showing damages to the kitchen. Close up of plaster walls.') && caps2.includes('Dishwasher Model: ABC S/N: 123'), JSON.stringify(caps2));
  await P.click('#phTidy'); await P.waitForTimeout(300);
  check('Tidy twice changes nothing', JSON.stringify(await P.$$eval('.ph-row textarea', t => t.map(x => x.value))) === JSON.stringify(caps2));
  console.log('   status: ' + await P.textContent('#phStatus'));
  console.log(`\n${ok} passed, ${bad} failed`, errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
