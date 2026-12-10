// The signup-alert Edge Function: checks the secret, and emails the new account's address with a ready-to-paste
// AdStrat grant. Runs the function file in Node with stand-ins for Deno and the email service (Resend).
const path = require('path');
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
(async () => {
  let handler = null; const env = { ALERT_SECRET: 's3cret', RESEND_API_KEY: 'k', ALERT_EMAIL: ' Me@Example.com ' };
  globalThis.Deno = { serve: h => { handler = h; }, env: { get: k => env[k] } };
  const sent = []; globalThis.fetch = async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return new Response('{}', { status: 200 }); };
  await import(path.join(__dirname, '..', 'supabase', 'functions', 'signup-alert', 'index.ts'));
  check('function starts', typeof handler === 'function');
  const call = (secret, record) => handler(new Request('https://x/functions/v1/signup-alert', { method: 'POST', headers: { 'x-alert-secret': secret }, body: JSON.stringify({ record }) }));
  let r = await call('wrong', { email: 'new@x.com' });
  check('wrong secret: refused, nothing sent', r.status === 401 && sent.length === 0);
  r = await call('s3cret', { email: "New.O'Brien@X.com", created_at: '2026-12-10T19:00:00Z' });
  const m = sent[0] || { body: {} };
  check('emails you', r.status === 200 && sent.length === 1 && m.url === 'https://api.resend.com/emails' && m.body.to[0] === 'me@example.com', JSON.stringify(m.body.to));
  check('subject names the new account', /New Claim Tracker sign-up: new\.o'brien@x\.com/.test(m.body.subject), m.body.subject);
  check('grant line is ready to paste (quote escaped)', /where email = 'new\.o''brien@x\.com'/.test(m.body.html.replace(/&#39;/g, "'")), m.body.html);
  check('shows the time in Eastern', /Dec 10, 2026.*2:00\s?PM/.test(m.body.html), m.body.html);
  r = await call('s3cret', {});
  check('no email in the record: refused', r.status === 400 && sent.length === 1);
  console.log(`\n${ok} passed, ${bad} failed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
