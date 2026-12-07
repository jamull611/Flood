// Label by tapping: free photo labels from rules (the photo labeling guide), no AI.
const ENV = require('./helpers/env');
const { chromium } = require('playwright');
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1100, height: 900 } });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr\.net\/npm\/@supabase/, r => r.abort());
  let aiCalls = 0; await ctx.route('**/functions/v1/photo-labels', r => { aiCalls++; r.abort(); });
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message)); P.on('dialog', d => d.accept());
  await P.goto(ENV.APP); await P.waitForTimeout(800);

  // ---- the wording rules on their own ----
  const W = await P.evaluate(() => {
    const B = window.photoRules.build, inn = { s: 'in', d: 7 };
    return {
      wide: B({ kind: 'room', level: 'Main Level', room: 'Rear Storage Room', view: 'overview', parts: ['drywall', 'baseboard'], cond: 'exposed' }, { zone: inn, showDepth: true }),
      tile: B({ kind: 'room', room: 'Loading Dock', parts: ['tile'], cond: 'exposed' }, { zone: inn, showDepth: false }),
      unknown: B({ kind: 'room', room: 'Office', view: 'overview', cond: 'exposed' }, { zone: null }),
      out: B({ kind: 'room', room: 'Sales Floor', view: 'overview', cond: 'none' }, { zone: { s: 'out' } }),
      elec: B({ kind: 'room', room: 'Mechanical Room', parts: ['hvac'], cond: 'exposed' }, { zone: inn, showDepth: false }),
      swollen: B({ kind: 'room', room: 'Hall', parts: ['baseboard'], cond: 'swollen', tape: 'scale' }, { zone: inn, showDepth: false }),
      kick: B({ kind: 'room', room: 'Break Room', parts: ['toekicks'], cond: 'none' }, { zone: inn, showDepth: false }),
      addrIns: B({ kind: 'address', how: 'insured' }),
      addrNum: B({ kind: 'address', number: '123' }),
      left: B({ kind: 'risk', side: 'Left', note: 'Left elevation showing three-car garage' }),
      gar: B({ kind: 'garage', side: 'Rear' }),
      noCont: B({ kind: 'contents', room: 'Den' }, { contents: 'none' }),
      cov: B({ kind: 'contents', room: 'Living Room', item: 'sofa' }, { contents: 'covered' }),
      plate: B({ kind: 'plate', room: 'Utility', equip: 'Water heater', model: 'XG40-T', serial: '0012 A-3' }),
      blur: B({ kind: 'blurry' }),
    };
  });
  check('wide view: water level, drywall replace, wood baseboard inspect', W.wide.title === 'Rear Storage Room - Wide Angle - Verified 7 in. Water Level - Drywall Flood Exposed - Replace - Baseboard Flood Exposed - Inspect and Replace as Supported' && W.wide.caption === 'Overview of the rear storage room. Verified 7 in. water level. Drywall flood exposed; replace. Baseboard flood exposed; inspect and replace as supported.' && W.wide.depthShown, JSON.stringify(W.wide));
  check('tile floor in a flooded room: cleaning, within the zone', W.tile.title === 'Loading Dock - Tile Floor - Within Verified Flood-Exposure Zone - Tile Floor Flood Exposed - Cleaning Needed', W.tile.title);
  check('room water level not set: water exposure not established (and a note)', W.unknown.title === 'Office - Wide Angle - Water Exposure Not Established' && /water level/.test(W.unknown.warn), JSON.stringify(W.unknown));
  check('room not flooded: outside the zone, damage not shown', W.out.title === 'Sales Floor - Wide Angle - Outside Verified Inundation Zone - Building Damage Not Shown', W.out.title);
  check('HVAC: inspect and test', /HVAC Equipment Flood Exposed - Inspect and Test$/.test(W.elec.title), W.elec.title);
  check('swollen baseboard with tape for scale', W.swollen.title === 'Hall - Baseboard - Swollen Baseboard Visible - Replace - Measuring Tape Shown for Scale', W.swollen.title);
  check('"no damage shown" in a flooded room with parts becomes flood exposed', /Cabinet Toe Kicks Flood Exposed - Inspect and Replace as Supported$/.test(W.kick.title), W.kick.title);
  check('address confirmed with insured: exact caption', W.addrIns.room === 'Front Risk' && W.addrIns.caption === 'Front Risk. Address confirmed with the insured.', JSON.stringify(W.addrIns));
  check('posted address number', W.addrNum.room === 'Address Verification' && W.addrNum.caption === 'Front Risk. 123', JSON.stringify(W.addrNum));
  check('side heading exact, detail in caption', W.left.room === 'Left Risk' && W.left.level === 'Exterior' && W.left.caption === 'Left elevation showing three-car garage.', JSON.stringify(W.left));
  check('detached garage heading', W.gar.room === 'Rear Detached Garage', W.gar.room);
  check('no contents coverage wording', W.noCont.caption === 'Contents are present; insured had no contents coverage.' && W.noCont.title === 'Den - Contents Visible - No Coverage', JSON.stringify(W.noCont));
  check('covered contents item', W.cov.title === 'Living Room - Sofa - Water Damage', W.cov.title);
  check('data plate: only the fields given, copied exactly', W.plate.caption === 'Water heater data plate. Model: XG40-T; Serial: 0012 A-3' && W.plate.grp === 'plate', W.plate.caption);
  check('blurry is left out', W.blur.skip === true, JSON.stringify(W.blur));

  // ---- tapping through a claim's photos ----
  await P.evaluate(async () => {
    state.claims.push(normalizeClaim({ id: 'c7', insured: 'Test', status: 'Inspected', sketchRooms: 'Main Level: Kitchen, Den' }));
    const cv = document.createElement('canvas'); cv.width = 40; cv.height = 30; const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg'));
    const files = [0, 1, 2, 3, 4, 5, 6, 7].map(i => new File([blob], `P_${i}.jpg`, { type: 'image/jpeg', lastModified: 1700000000000 + i * 60000 }));
    await window.photos.open('c7');
    const dt = new DataTransfer(); files.forEach(f => dt.items.add(f)); const inp = document.querySelector('#phPick'); inp.files = dt.files; inp.dispatchEvent(new Event('change'));
    await new Promise(r => setTimeout(r, 1200));
  });
  await P.click('#phTap'); await P.waitForTimeout(200);
  check('tapping opens on photo 1 with Claim setup open', await P.isVisible('#tapDlg') && /Photo 1 of 8/.test(await P.textContent('#tpForm')) && await P.$eval('#tpSetup', d => d.open));
  await P.selectOption('#tpSetupBody [data-pr="contents"]', 'none'); await P.waitForTimeout(100);
  const chip = async (set, v) => { await P.click(`#tpForm [data-set="${set}"][data-v="${v}"]`); };
  const next = async () => { await P.click('#tpNext'); await P.waitForTimeout(80); };
  // photos taken in a field order (rear first), the sheet should come out in the guide's order
  await chip('kind', 'risk:Rear'); await next();                                                     // P_0
  await chip('kind', 'address'); await P.fill('#tpForm [data-in="number"]', '123'); await next();     // P_1
  await chip('kind', 'risk:Front'); await next();                                                    // P_2
  await chip('kind', 'room'); await chip('room', 'Kitchen'); await chip('view', 'overview'); await chip('parts', 'drywall'); await chip('parts', 'baseboard'); await chip('cond', 'exposed');
  const prev = await P.textContent('#tpWarn');
  check('before the water line, kitchen flood exposure is not established yet', /water level/.test(prev), prev);
  await next();                                                                                       // P_3
  check('the next photo starts in the same room', await P.$eval('#tpForm [data-set="room"][data-v="Kitchen"]', e => e.classList.contains('on')));
  await chip('parts', 'tile'); await chip('cond', 'exposed'); await next();                           // P_4
  await chip('kind', 'int_wl'); await P.fill('#tpForm [data-in="depth"]', '7'); await next();        // P_5
  await chip('kind', 'contents'); await chip('room', 'Den'); await next();                            // P_6
  await chip('kind', 'blurry'); await next();                                                         // P_7 (last: finishes)
  check('finishing closes the tapping screen', !(await P.isVisible('#tapDlg')));
  const rows = await P.evaluate(() => { const c = claimById('c7'); return [...document.querySelectorAll('.ph-row')].map(r => { const l = c.photoLabels[r.dataset.k]; return { room: r.querySelector('[data-f="room"]').value, cap: r.querySelector('textarea').value, title: l.title, name: r.dataset.k.split('|')[0] }; }); });
  console.log('   ' + rows.map(r => `${r.name} ${r.room}: ${r.cap}`).join('\n   '));
  const order = rows.map(r => r.name).join(',');
  check('guide order: address, Front, Rear, inside water line, kitchen overview, close-up, den, blurry last', order === 'P_1.jpg,P_2.jpg,P_0.jpg,P_5.jpg,P_3.jpg,P_4.jpg,P_6.jpg,P_7.jpg', order);
  check('measured inside water line sets the kitchen\'s water level: overview states 7 in.', rows[4].cap === 'Overview of the kitchen. Verified 7 in. water level. Drywall flood exposed; replace. Baseboard flood exposed; inspect and replace as supported.', rows[4].cap);
  check('other kitchen photo: within the zone, not the number again', rows[5].cap === 'Within the verified flood-exposure zone. Tile floor flood exposed; cleaning needed.', rows[5].cap);
  check('water line photo', rows[3].room === 'Kitchen' && rows[3].cap === 'Interior water line measured at 7 in.', JSON.stringify(rows[3]));
  check('no contents coverage on the den photo', rows[6].cap === 'Contents are present; insured had no contents coverage.', rows[6].cap);
  check('no "Showing damages" header unless asked', !rows.some(r => /Showing damages/.test(r.cap)));
  check('file names have no trailing number', rows.every(r => !/\s\d+$/.test(r.title)), rows.map(r => r.title).join(' | '));
  const found = await P.evaluate(() => window.photos.check());
  check('guide check: Left and Right Risk missing, nothing else', found.length === 1 && /Missing house sides: Left, Right Risk/.test(found[0]), JSON.stringify(found));
  // changing a hand caption keeps it; turning the header on adds it to tapped room photos
  await P.click('#phCheck'); check('check shows in the status', /Left, Right Risk/.test(await P.textContent('#phStatus')));
  await P.evaluate(() => window.photos.tap()); await P.waitForTimeout(100);
  await P.evaluate(() => { document.querySelector('#tpSetup').open = true; }); await P.check('#tpSetupBody [data-pr="header"]'); await P.waitForTimeout(100); await P.click('#tpClose'); await P.waitForTimeout(100);
  const caps = await P.$$eval('.ph-row textarea', t => t.map(x => x.value));
  check('header on: tapped kitchen photos start with it, the water line photo doesn\'t', caps[4].startsWith('Showing damages to the kitchen. Overview of the kitchen.') && caps[3] === 'Interior water line measured at 7 in.', JSON.stringify(caps));
  check('no AI calls were made', aiCalls === 0, aiCalls);
  console.log(`\n${ok} passed, ${bad} failed`, errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
