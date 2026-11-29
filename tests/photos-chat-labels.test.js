const ENV = require('./helpers/env');
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const S = ENV.OUT; let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1100, height: 900 }, acceptDownloads: true });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|jsdelivr\.net\/npm\/@supabase/, r => r.abort());
  await ctx.addInitScript(() => { if (!localStorage.getItem('adjusterClaimTracker.v1')) localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [{ id: 'c1', insured: 'Jane Sample', claimNo: '123', status: 'Inspected', sketchRooms: 'Main Level: Kitchen, Living Room' }], settings: { photoStyle: 'Write like me.' }, lastPlan: null })); });
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message));
  await P.goto('file://' + ENV.ROOT + '/adjuster-claim-tracker.html'); await P.waitForTimeout(800);
  await P.evaluate(() => window.photos.open('c1')); await P.waitForTimeout(400);
  const files = fs.readdirSync(S + '/realimg').sort().map(f => path.join(S, 'realimg', f));
  await P.setInputFiles('#phPick', files); await P.waitForFunction(n => document.querySelectorAll('.ph-row').length === n, files.length, { timeout: 60000 });
  // export
  const [dl] = await Promise.all([P.waitForEvent('download', { timeout: 60000 }), P.click('#phExportChat')]);
  const zp = S + '/chat-export.zip'; await dl.saveAs(zp);
  const list = execFileSync('unzip', ['-l', zp]).toString();
  const jpgs = list.split('\n').filter(l => /REAL_\d+\.jpg$/.test(l)).map(l => parseInt(l.trim().split(/\s+/)[0], 10));
  check('export: 12 small copies with original names + photos.csv, rooms.txt, style.txt', jpgs.length === 12 && /photos\.csv/.test(list) && /rooms\.txt/.test(list) && /style\.txt/.test(list), list);
  check('export: copies are small (under 150 KB each)', jpgs.every(z => z < 150000), jpgs.join(','));
  const rooms = execFileSync('unzip', ['-p', zp, 'rooms.txt']).toString(), csv = execFileSync('unzip', ['-p', zp, 'photos.csv']).toString();
  check('export: room list and photo list included', /Kitchen, Living Room/.test(rooms) && /REAL_00\.jpg/.test(csv), rooms + ' | ' + csv.slice(0, 80));
  console.log('   ' + dl.suggestedFilename());
  // import captions written in chat (display section names, a name that doesn't match)
  const lines = ['File,Section,Level,Room,Caption',
    'REAL_00.jpg,Address,Exterior,,Address verification.',
    'REAL_01.jpg,Front / risk,Exterior,Front Elevation,Front overview of risk.',
    'REAL_02.jpg,interior,Main Level,Kitchen,"Showing damages to the kitchen. Showing damages to the floors and cabinets."',
    'REAL_03.jpg,interior,Main Level,Kitchen,"Showing damages to the kitchen. Showing damages to the baseboards, plaster walls, and HVAC registers."',
    'REAL_04.jpg,Mechanical,Main Level,Kitchen,"Dishwasher Model: ABC S/N: 123"',
    'NOT_A_PHOTO.jpg,interior,Main Level,Kitchen,Nothing.'];
  fs.writeFileSync(S + '/chat-captions.csv', '﻿' + lines.join('\r\n'));
  await P.setInputFiles('#phImport', S + '/chat-captions.csv'); await P.waitForTimeout(600);
  const st = await P.textContent('#phStatus');
  check('import: 5 matched, 1 reported as not matching', /Imported captions for 5 photos/.test(st) && /1 file name didn't match/.test(st), st);
  const caps = await P.$$eval('.ph-row textarea', t => t.map(x => x.value));
  check('import: address first, then front, then kitchen', caps[0] === 'Address verification.' && caps[1] === 'Front overview of risk.' && /^Showing damages to the kitchen/.test(caps[2]), JSON.stringify(caps.slice(0, 5)));
  const k = caps.filter(c => /^Showing damages to the kitchen/.test(c));
  check('import: kitchen captions keep their own detail', k.length === 2 && new Set(k).size === 2, JSON.stringify(k));
  const lab = await P.evaluate(() => Object.values(claimById('c1').photoLabels).find(l => /Front overview/.test(l.caption)));
  check('import: "Front / risk" read back as the risk section, level and room kept', lab.section === 'risk' && lab.level === 'Exterior' && lab.room === 'Front Elevation', JSON.stringify(lab));
  // round trip: the tracker's own captions.csv imports back
  const [dz] = await Promise.all([P.waitForEvent('download'), P.click('#phZip')]); await dz.saveAs(S + '/rt.zip');
  fs.writeFileSync(S + '/rt-captions.csv', execFileSync('unzip', ['-p', S + '/rt.zip', 'captions.csv']));
  const rt = fs.readFileSync(S + '/rt-captions.csv', 'utf8').replace('"Address verification."', '"Address verification, edited in Excel."');
  fs.writeFileSync(S + '/rt-captions.csv', rt);
  await P.setInputFiles('#phImport', S + '/rt-captions.csv'); await P.waitForTimeout(600);
  check('round trip: captions.csv from the zip, edited, imports back', (await P.$$eval('.ph-row textarea', t => t.map(x => x.value))).includes('Address verification, edited in Excel.'), await P.textContent('#phStatus'));
  console.log(`\n${ok} passed, ${bad} failed`, errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
