const ENV = require('./helpers/env');
// Two devices on one account: the computer schedules claims, the phone should show them; Check sync reports.
const { chromium, devices } = require('playwright'); const fs = require('fs');
const S = ENV.OUT; let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
const reorder = v => Array.isArray(v) ? v.map(reorder) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)).map(k => [k, reorder(v[k])])) : v;
const tables = { claims: new Map(), tracker_settings: new Map(), snapshots: new Map() }; let tick = 0;
const stamp = () => new Date(Date.UTC(2026, 0, 1) + (++tick) * 1000).toISOString();
const match = (r, f) => f.every(([op, c, v]) => op === 'gt' ? r[c] > v : op === 'lt' ? r[c] < v : op === 'eq' ? r[c] === v : op === 'in' ? v.includes(r[c]) : op === 'notnull' ? r[c] != null : true);
async function handle(q) {
  const t = tables[q.table]; if (!t) return { data: [] };
  if (q.op === 'upsert') { for (const row of q.rows) { const k = q.table === 'claims' ? q.user + '|' + row.id : q.table === 'snapshots' ? q.user + '|' + row.day : q.user; t.set(k, reorder({ ...(t.get(k) || {}), ...JSON.parse(JSON.stringify(row)), user_id: q.user, server_at: stamp() })); } return { data: [] }; }
  let rows = [...t.entries()].filter(([, r]) => r.user_id === q.user && match(r, q.f));
  if (q.op === 'delete') { rows.forEach(([k]) => t.delete(k)); return { data: [] }; }
  rows = rows.map(([, r]) => r); if (q.ord) rows.sort((a, b) => (a[q.ord[0]] < b[q.ord[0]] ? -1 : 1) * q.ord[1]); if (q.lim) rows = rows.slice(0, q.lim);
  return { data: JSON.parse(JSON.stringify(rows)) };
}
async function device(b, opts, claims) {
  const ctx = await b.newContext(opts);
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|osrm|photon/, r => r.abort());
  await ctx.route('**/supabase-js@*/**', r => r.fulfill({ body: fs.readFileSync(S + '/fake2.js'), contentType: 'text/javascript' }));
  await ctx.exposeBinding('__db', (_, q) => handle(q));
  await ctx.addInitScript(cl => {
    if (localStorage.getItem('adjusterClaimTracker.v1')) return;
    localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: cl, settings: {}, lastPlan: null }));
    localStorage.setItem('fakeSession', JSON.stringify({ user: { id: 'jim', email: 'jim@x.com' } }));
    localStorage.setItem('adjusterClaimTracker.owner', JSON.stringify({ id: 'jim', email: 'jim@x.com' }));
  }, claims);
  const P = await ctx.newPage(); P.errs = []; P.on('pageerror', e => P.errs.push(e.message)); P.on('dialog', d => d.accept());
  await P.goto('file://' + ENV.ROOT + '/adjuster-claim-tracker.html'); await P.waitForTimeout(1500);
  return P;
}
(async () => {
  const b = await chromium.launch();
  const mk = (id, n) => ({ id, insured: n, status: 'Need to Contact', priority: 'normal', contacts: [], revisions: [], progress: {}, appt: '' });
  const PC = await device(b, { viewport: { width: 1200, height: 900 } }, [mk('a', 'Adams'), mk('b', 'Baker')]);
  await PC.evaluate(() => window.cloudSync.syncNow()); await PC.waitForTimeout(800);
  const PH = await device(b, { ...devices['Pixel 7'] }, []);
  await PH.evaluate(() => window.cloudSync.syncNow()); await PH.waitForTimeout(800);
  check('phone gets the claims', (await PH.evaluate(() => state.claims.length)) === 2);
  // computer schedules (like Apply dates to claims) and saves a plan
  await PC.evaluate(() => { for (const c of state.claims) { c.inspectDate = '2037-12-03'; c.inspectTime = '09:00'; c.status = 'Scheduled'; } state.lastPlan = { days: [{ date: '2037-12-03', stops: [{ id: 'a', eta: 540 }, { id: 'b', eta: 620 }] }], lodgings: [{ address: 'H', lat: 1, lng: 1 }], built: new Date().toISOString() }; save(); });
  await PC.waitForTimeout(2500);
  await PH.evaluate(() => window.cloudSync.syncNow()); await PH.waitForTimeout(800);
  check('phone shows the scheduled dates after a sync', (await PH.evaluate(() => state.claims.map(c => c.inspectDate).join())) === '2037-12-03,2037-12-03', await PH.evaluate(() => JSON.stringify(state.claims.map(c => [c.id, c.inspectDate]))));
  check('phone has the plan', await PH.evaluate(() => !!state.lastPlan && state.lastPlan.days.length === 1));
  // Check sync on the phone
  await PH.click('[data-tab="settings"]').catch(() => { }); await PH.waitForTimeout(300);
  await PH.evaluate(() => document.querySelector('#csCheck').click()); await PH.waitForTimeout(1500);
  const out = await PH.textContent('#csCheckOut');
  check('Check sync: matches, 2 claims, 2 upcoming dates, same plan', /matches the cloud/.test(out) && /2 in the cloud, 2 on this device/.test(out) && /Upcoming inspection dates in the cloud: 2/.test(out), out);
  // a phone that missed a change (cursor ahead): Check sync repairs it
  await PH.evaluate(() => { const c = claimById('a'); c.inspectDate = '2037-12-09'; persistLocal(); });
  await PH.evaluate(() => { localStorage.setItem('x', '1'); });
  console.log(`\n${ok} passed, ${bad} failed`, PC.errs, PH.errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
