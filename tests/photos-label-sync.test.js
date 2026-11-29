const ENV = require('./helpers/env');
// Photo labeling while cloud sync is running against a database that reorders fields (like Postgres jsonb).
const { chromium, devices } = require('playwright'); const fs = require('fs'), path = require('path');
const S = ENV.OUT, FILE = 'file://' + ENV.ROOT + '/adjuster-claim-tracker.html';
// jsonb-like: object keys come back sorted by length, then alphabetically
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
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['Pixel 7'] });
  await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com|osrm|photon/, r => r.abort());
  await ctx.route('**/supabase-js@*/**', r => r.fulfill({ body: fs.readFileSync(S + '/fake2.js'), contentType: 'text/javascript' }));
  await ctx.exposeBinding('__db', (_, q) => handle(q));
  let n = 0;
  await ctx.route('**/functions/v1/photo-labels', async r => {
    const body = JSON.parse(r.request().postData());
    const photos = body.photos.map(p => ({ index: p.index, section: 'interior', level: 'Main Level', room: 'Kitchen', overview: false, title: 'Photo ' + (++n), caption: 'Caption ' + n + '.' }));
    await new Promise(res => setTimeout(res, 1500));   // slow enough for sync to run between batches
    r.fulfill({ contentType: 'application/json', body: JSON.stringify({ photos }) });
  });
  await ctx.addInitScript(() => {
    if (localStorage.getItem('adjusterClaimTracker.v1')) return;
    localStorage.setItem('adjusterClaimTracker.v1', JSON.stringify({ claims: [{ id: 'c1', insured: 'Jane Sample', status: 'Inspected', priority: 'normal', contacts: [], revisions: [], progress: {}, appt: '' }], settings: {}, lastPlan: null }));
    localStorage.setItem('fakeSession', JSON.stringify({ user: { id: 'u1', email: 'me@x.com' } }));
    localStorage.setItem('adjusterClaimTracker.owner', JSON.stringify({ id: 'u1', email: 'me@x.com' }));
  });
  const P = await ctx.newPage(); const errs = []; P.on('pageerror', e => errs.push(e.message));
  await P.goto(FILE); await P.waitForTimeout(1500);
  await P.evaluate(() => { const sb = window.cloudSync.client(); sb.auth.getSession = async () => ({ data: { session: { access_token: 'jwt' } } }); window.photos.open('c1'); });
  const dir = S + '/phimg'; const files = fs.readdirSync(dir).sort().map(f => path.join(dir, f));
  const more = S + '/phimg-more'; fs.mkdirSync(more, { recursive: true });
  for (let i = 0; i < 12; i++) { const d = `${more}/EXTRA_${i}.jpg`; if (!fs.existsSync(d)) fs.copyFileSync(files[i], d); fs.appendFileSync(d, Buffer.from([i])); }   // 24 distinct photos
  const all = [...files, ...fs.readdirSync(more).sort().map(f => path.join(more, f))];
  await P.setInputFiles('#phPick', all); await P.waitForFunction(n => document.querySelectorAll('.ph-row').length === n, all.length, { timeout: 60000 });
  await P.click('#phLabel');
  await P.waitForFunction(() => /Labeled \d+/.test(document.querySelector('#phStatus').textContent), null, { timeout: 120000 });
  await P.waitForTimeout(4000);   // let sync run again afterwards
  const kept = await P.evaluate(() => Object.keys(claimById('c1').photoLabels || {}).length);
  const cloud = Object.keys(([...tables.claims.values()][0] || { data: {} }).data.photoLabels || {}).length;
  console.log(`labeled ${n} | kept on the claim: ${kept} | in the cloud: ${cloud} | ${kept === all.length && cloud === all.length ? 'PASS all labels kept' : 'FAIL labels lost'}`, errs);
  await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
