const ENV = require('./helpers/env');
const { chromium } = require('playwright'); const fs = require('fs');
const FILE = 'file://' + ENV.ROOT + '/adjuster-claim-tracker.html';
const tables = { claims: new Map(), tracker_settings: new Map(), snapshots: new Map() }; let tick = 0; let snapsOn = true;
const reorder = v => Array.isArray(v) ? v.map(reorder) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)).map(k => [k, reorder(v[k])])) : v;
const keyOf = (t, u, r) => t === 'claims' ? u + '|' + r.id : t === 'snapshots' ? u + '|' + r.day : u;
const stamp = () => new Date(Date.UTC(2026, 0, 1) + (++tick) * 1000).toISOString();
const pages = [];
const match = (r, f) => f.every(([op, c, v]) => op === 'gt' ? r[c] > v : op === 'lt' ? r[c] < v : op === 'eq' ? r[c] === v : op === 'in' ? v.includes(r[c]) : op === 'notnull' ? r[c] != null : true);
async function handle(q) {
  if (q.table === 'snapshots' && !snapsOn) return { error: { message: 'relation "public.snapshots" does not exist' } };
  const t = tables[q.table];
  if (q.op === 'upsert') {
    for (const row of q.rows) { const k = keyOf(q.table, q.user, row); t.set(k, reorder({ created_at: new Date().toISOString(), ...(t.get(k) || {}), ...JSON.parse(JSON.stringify(row)), user_id: q.user, server_at: stamp() })); }
    setTimeout(() => pages.forEach(p => p.evaluate(() => window.__channels.forEach(c => c.cbs.forEach(cb => cb({})))).catch(() => { })), 30);
    return { data: [] };
  }
  let rows = [...t.entries()].filter(([, r]) => r.user_id === q.user && match(r, q.f));
  if (q.op === 'delete') { rows.forEach(([k]) => t.delete(k)); return { data: [] }; }
  rows = rows.map(([, r]) => r);
  if (q.ord) rows.sort((a, b) => (a[q.ord[0]] < b[q.ord[0]] ? -1 : 1) * q.ord[1]);
  if (q.lim) rows = rows.slice(0, q.lim);
  return { data: JSON.parse(JSON.stringify(rows)) };
}
let ok = 0, bad = 0;
const check = (name, cond, extra = '') => { cond ? ok++ : bad++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  ' + extra)); };
(async () => {
  const b = await chromium.launch();
  const errors = [];
  async function device(name) {
    const ctx = await b.newContext();
    await ctx.route('**/supabase-js@*/**', r => r.fulfill({ body: fs.readFileSync(ENV.OUT + '/fake2.js'), contentType: 'text/javascript' }));
    await ctx.route(/unpkg\.com|arcgis|openstreetmap|google\.com/, r => r.abort());
    await ctx.exposeBinding('__db', (_, q) => handle(q));
    const p = await ctx.newPage(); p.ctx = ctx; p.answers = [];
    p.on('dialog', d => { p.lastDialog = d.message(); const a = p.answers.length ? p.answers.shift() : true; a ? d.accept() : d.dismiss(); });
    p.on('pageerror', e => errors.push(name + ': ' + e.message));
    await p.goto(FILE); pages.push(p); return p;
  }
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const signIn = async (p, email) => { await p.evaluate(e => { document.querySelector('#csEmail').value = e; document.querySelector('#csPass').value = 'secret1'; document.querySelector('#csIn').click(); }, email); await wait(900); };
  const claims = p => p.evaluate(() => state.claims.map(c => c.id).sort());
  const cl = (p, id) => p.evaluate(id => JSON.parse(JSON.stringify(claimById(id) || null)), id);

  // --- setup: device A with claims, adopted into account
  const A = await device('A');
  await A.evaluate(() => { state.claims.push(normalizeClaim({ id: 'c1', insured: 'Smith', phone: '1', address: 'X' }), normalizeClaim({ id: 'c2', insured: 'Lee' })); save(); });
  A.answers.push(true);  // "Add the 2 claims to account?"
  await signIn(A, 'me@x.com');
  check('first sign-in asks before adding device claims to account', /Add the 2 claims/.test(A.lastDialog || ''), A.lastDialog);
  console.log('A note:', await A.textContent('#csNote'), await A.evaluate(() => localStorage.getItem('adjusterClaimTracker.sync')));
  check('claims uploaded', tables.claims.size === 2);
  const B = await device('B');
  await signIn(B, 'me@x.com');
  check('device B gets claims', JSON.stringify(await claims(B)) === '["c1","c2"]');

  // --- Gap 4: both offline, edit different fields + both add contacts
  await A.ctx.setOffline(true); await B.ctx.setOffline(true);
  await A.evaluate(() => { const c = claimById('c1'); c.phone = '555-AAAA'; c.contacts.push({ id: 'ka', at: '2026-11-21T10:00:00Z', method: 'call', outcome: 'noanswer' }); c.progress.photos = '2026-11-21'; save(); });
  await B.evaluate(() => { const c = claimById('c1'); c.address = 'New Addr'; c.contacts.push({ id: 'kb', at: '2026-11-21T11:00:00Z', method: 'text', outcome: 'sent' }); c.progress.estimate = '2026-11-21'; save(); });
  await wait(1500);
  await A.ctx.setOffline(false); await wait(2000);
  await B.ctx.setOffline(false); await wait(3000);
  const a1 = await cl(A, 'c1'), b1 = await cl(B, 'c1'), cloud1 = tables.claims.get('u-me@x.com|c1').data;
  check('merge keeps A phone', a1.phone === '555-AAAA' && b1.phone === '555-AAAA' && cloud1.phone === '555-AAAA', JSON.stringify([a1.phone, b1.phone, cloud1.phone]));
  check('merge keeps B address', a1.address === 'New Addr' && b1.address === 'New Addr' && cloud1.address === 'New Addr', JSON.stringify([a1.address, b1.address]));
  check('merge keeps both contact-log entries', JSON.stringify(a1.contacts.map(x => x.id)) === '["ka","kb"]' && JSON.stringify(b1.contacts.map(x => x.id)) === '["ka","kb"]', JSON.stringify([a1.contacts, b1.contacts]));
  check('merge keeps both checklist steps', a1.progress.photos && a1.progress.estimate && b1.progress.photos && b1.progress.estimate, JSON.stringify([a1.progress, b1.progress]));
  // contact deleted on one device, untouched elsewhere -> stays deleted
  await A.ctx.setOffline(true); await B.ctx.setOffline(true);
  await A.evaluate(() => { const c = claimById('c1'); c.contacts = c.contacts.filter(x => x.id !== 'ka'); save(); });
  await B.evaluate(() => { claimById('c1').insured = 'Smith-Jones'; save(); });
  await A.ctx.setOffline(false); await wait(2000); await B.ctx.setOffline(false); await wait(3000);
  const a2 = await cl(A, 'c1'), b2 = await cl(B, 'c1');
  check('deleted log entry stays deleted after merge', JSON.stringify(a2.contacts.map(x => x.id)) === '["kb"]' && JSON.stringify(b2.contacts.map(x => x.id)) === '["kb"]', JSON.stringify([a2.contacts, b2.contacts]));
  check('rename from other device kept', a2.insured === 'Smith-Jones' && b2.insured === 'Smith-Jones');
  // same field on both: last to sync wins, and devices agree
  await A.ctx.setOffline(true); await B.ctx.setOffline(true);
  await A.evaluate(() => { claimById('c2').status = 'Contacted'; save(); });
  await B.evaluate(() => { claimById('c2').status = 'Scheduled'; save(); });
  await A.ctx.setOffline(false); await wait(2000); await B.ctx.setOffline(false); await wait(3000);
  check('same-field conflict: devices agree (last sync wins)', (await cl(A, 'c2')).status === 'Scheduled' && (await cl(B, 'c2')).status === 'Scheduled');

  // --- Gap 3: delete -> recently deleted -> restore; daily snapshot
  check('daily snapshot saved', [...tables.snapshots.values()].some(s => s.user_id === 'u-me@x.com' && s.data.claims.length === 2));
  await A.evaluate(() => { state.claims = state.claims.filter(c => c.id !== 'c2'); save(); });
  await wait(2500);
  check('delete reaches other device', JSON.stringify(await claims(B)) === '["c1"]');
  check('deleted claim keeps its data in cloud', tables.claims.get('u-me@x.com|c2').deleted && tables.claims.get('u-me@x.com|c2').data && tables.claims.get('u-me@x.com|c2').data.status === 'Scheduled');
  await B.evaluate(() => { showTab('settings'); document.querySelector('#csRecover').open = true; document.querySelector('#csDeleted').click(); }); await wait(500);
  const listTxt = await B.textContent('#csRecList');
  check('recently deleted lists the claim', /Lee/.test(listTxt), listTxt);
  await B.evaluate(() => document.querySelector('[data-restore="c2"]').click()); await wait(2500);
  check('restore brings it back on both devices', JSON.stringify(await claims(A)) === '["c1","c2"]' && JSON.stringify(await claims(B)) === '["c1","c2"]');
  // clear all, then restore from daily backup
  A.answers.push(true);
  await A.evaluate(() => { state.claims = []; state.lastPlan = null; save(); }); await wait(2500);
  check('clear all propagates', (await claims(B)).length === 0);
  await A.evaluate(() => { document.querySelector('#csRecover').open = true; document.querySelector('#csSnaps').click(); }); await wait(500);
  check('daily backups listed', /2 claims/.test(await A.textContent('#csRecList')), await A.textContent('#csRecList'));
  A.answers.push(true);
  await A.evaluate(() => document.querySelector('[data-snap]').click()); await wait(2500);
  check('snapshot restore brings claims back everywhere', JSON.stringify(await claims(A)) === '["c1","c2"]' && JSON.stringify(await claims(B)) === '["c1","c2"]', JSON.stringify([await claims(A), await claims(B)]));

  // --- Gap 1: account switching
  B.answers.push(true, false); // sign out? yes. remove claims? no (keep)
  await B.evaluate(() => document.querySelector('#csOutBtn').click()); await wait(1200);
  check('signed out, claims kept on device', (await claims(B)).length === 2);
  B.answers.push(false); // other-account warning -> cancel
  await signIn(B, 'other@x.com');
  check('other account: warns about another account\'s claims', /another account/.test(B.lastDialog || ''), B.lastDialog);
  check('cancel: not signed in, claims untouched', (await claims(B)).length === 2 && await B.evaluate(() => document.querySelector('#csInBox').style.display === 'none'));
  check('nothing leaked into other account', ![...tables.claims.values()].some(r => r.user_id === 'u-other@x.com'));
  B.answers.push(true); // accept: remove and load other account
  await signIn(B, 'other@x.com');
  check('accept: device cleared for other account', (await claims(B)).length === 0);
  check('still nothing leaked into other account', ![...tables.claims.values()].some(r => r.user_id === 'u-other@x.com'));
  check('first account untouched in cloud', [...tables.claims.values()].filter(r => r.user_id === 'u-me@x.com' && !r.deleted).length === 2);
  // sign out and wipe
  await B.evaluate(() => { state.claims.push(normalizeClaim({ id: 'o1', insured: 'Other' })); save(); }); await wait(2000);
  B.answers.push(true, true);
  await B.evaluate(() => document.querySelector('#csOutBtn').click()); await wait(1500);
  check('sign out + remove clears device', (await claims(B)).length === 0);
  check('...but the cloud keeps it', tables.claims.get('u-other@x.com|o1') && !tables.claims.get('u-other@x.com|o1').deleted);
  await signIn(B, 'me@x.com');
  check('signing back in after wipe: no prompt, claims load', JSON.stringify(await claims(B)) === '["c1","c2"]');

  // --- Gap 2: forgot password + recovery
  const C = await device('C');
  await C.evaluate(() => { showTab('settings'); document.querySelector('#csEmail').value = 'me@x.com'; document.querySelector('#csForgot').click(); }); await wait(300);
  check('forgot password sends reset email', (await C.evaluate(() => window.__reset && window.__reset.email)) === 'me@x.com');
  await signIn(C, 'me@x.com');
  await C.evaluate(() => window.__fireRecovery()); await wait(300);
  check('reset link opens new-password box', await C.evaluate(() => document.querySelector('#csPwBox').style.display !== 'none'));
  await C.evaluate(() => { document.querySelector('#csNewPass').value = 'newpass1'; document.querySelector('#csPwSave').click(); }); await wait(300);
  check('new password saved', (await C.evaluate(() => window.__newPass)) === 'newpass1');

  // --- backups table missing: sync still works
  snapsOn = false;
  const D = await device('D'); await signIn(D, 'me@x.com');
  check('without backups table, sync still works', JSON.stringify(await claims(D)) === '["c1","c2"]' && !(await D.textContent('#csNote')).includes('problem'), await D.textContent('#csNote'));
  console.log('note:', await D.textContent('#csNote'));
  console.log(`\n${ok} passed, ${bad} failed. Page errors:`, errors);
  await A.screenshot({ path: ENV.OUT + '/cloud-panel.png' });
  await b.close();
})();
