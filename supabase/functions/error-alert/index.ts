// "error-alert" Edge Function: emails you when the tracker reports an error (a new row in app_errors).
// To keep your inbox quiet it sends at most one email every 15 minutes; that email says how many more came in.
//
// Setup (once):
//   1. resend.com: make a free account with the email address you want alerts at, then API Keys > Create API key.
//   2. Supabase > Edge Functions > Secrets, add:
//        RESEND_API_KEY = the key from Resend
//        ALERT_EMAIL    = the address you signed up to Resend with
//        ALERT_SECRET   = any long random word you make up (it stops anyone else from triggering this)
//   3. Edge Functions > Deploy a new function > Via Editor, name "error-alert", paste this file, turn
//      "Verify JWT" OFF, Deploy.
//   4. Database > Webhooks > Create a new hook: name "error-alert", table app_errors, event Insert,
//      type "Supabase Edge Functions", function error-alert, and add an HTTP header
//      x-alert-secret = the same word as ALERT_SECRET. Create.
import { createClient } from 'npm:@supabase/supabase-js@2.57.4';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Use POST', { status: 405 });
  if (!Deno.env.get('ALERT_SECRET') || req.headers.get('x-alert-secret') !== Deno.env.get('ALERT_SECRET')) return new Response('Not allowed', { status: 401 });
  let body: { type?: string; record?: Record<string, unknown> };
  try { body = await req.json(); } catch { return new Response('Bad request', { status: 400 }); }
  const e = body.record; if (!e) return new Response('No record', { status: 400 });

  // One email per 15 minutes: skip if another report came in during the 15 minutes before this one.
  const since = new Date(Date.parse(String(e.at)) - 15 * 60000).toISOString();
  const { count: before } = await admin.from('app_errors').select('id', { count: 'exact', head: true }).gte('at', since).lt('id', e.id as number);
  if ((before ?? 0) > 0) return new Response('Already emailed recently', { status: 200 });

  let who = 'a device that isn\'t signed in';
  if (e.user_id) { const { data } = await admin.auth.admin.getUserById(String(e.user_id)); if (data?.user?.email) who = data.user.email; }
  const app = String(e.platform || '').split(' · ')[0] || 'unknown device';
  const subject = `Claim Tracker error (${e.kind}): ${String(e.message).slice(0, 80)}`;
  const html = `<p><b>${esc(e.kind)}</b> on ${esc(who)}'s ${esc(app)}, tracker version ${esc(e.version)}</p>
    <p style="font-size:16px">${esc(e.message)}</p>
    <p style="color:#666">When: ${esc(e.happened || e.at)}<br>Device: ${esc(e.platform)}</p>
    ${e.detail ? `<pre style="background:#f5f5f5;padding:8px;white-space:pre-wrap">${esc(JSON.stringify(e.detail, null, 2)).slice(0, 4000)}</pre>` : ''}
    <p style="color:#666">More errors in the next 15 minutes won't be emailed separately. To see them all, run the
    "Error reports" query from the README in the Supabase SQL Editor.</p>`;

  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'Claim Tracker <onboarding@resend.dev>', to: [Deno.env.get('ALERT_EMAIL')], subject, html }),
  });
  if (!r.ok) { console.error('Resend', r.status, await r.text()); return new Response('Email failed', { status: 502 }); }
  return new Response('Emailed', { status: 200 });
});
