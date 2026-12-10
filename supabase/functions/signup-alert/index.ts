// "signup-alert" Edge Function: emails you when someone creates a Claim Tracker account, with their email and a
// ready-to-paste line for giving them AdStrat. Runs from the database hook in supabase/8-signup-alert.sql.
//
// Setup (once). It uses the same secrets as error-alert (RESEND_API_KEY, ALERT_EMAIL, ALERT_SECRET), so if error
// alerts already email you there is nothing new to add:
//   1. Edge Functions > Deploy a new function > Via Editor, name "signup-alert", paste this file, turn
//      "Verify JWT" OFF, Deploy.
//   2. Run supabase/8-signup-alert.sql (with your ALERT_SECRET word in it).
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Use POST', { status: 405 });
  if (!Deno.env.get('ALERT_SECRET') || req.headers.get('x-alert-secret') !== Deno.env.get('ALERT_SECRET')) return new Response('Not allowed', { status: 401 });
  let body: { record?: { email?: string; created_at?: string } };
  try { body = await req.json(); } catch { return new Response('Bad request', { status: 400 }); }
  const u = body.record; if (!u || !u.email) return new Response('No new user', { status: 400 });
  if (!Deno.env.get('RESEND_API_KEY') || !Deno.env.get('ALERT_EMAIL')) return new Response('No email set up', { status: 200 });

  const email = String(u.email).toLowerCase();
  const when = new Date(u.created_at || Date.now()).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' });
  const grant = `insert into public.entitlements (user_id, adstrat, note)\nselect id, true, 'adstrat' from auth.users where email = '${email.replace(/'/g, "''")}'\non conflict (user_id) do update set adstrat = true;`;
  const html = `<p style="font-size:16px"><b>${esc(email)}</b> created a Claim Tracker account.</p>
    <p style="color:#666">When: ${esc(when)} (Eastern)</p>
    <p>To give them AdStrat: Supabase &gt; SQL Editor &gt; New query, paste this, Run:</p>
    <pre style="background:#f5f5f5;padding:8px;white-space:pre-wrap">${esc(grant)}</pre>
    <p style="color:#666">They see AdStrat the next time they open the tracker. Nothing to do if you don't want them to have it.</p>`;

  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'Claim Tracker <onboarding@resend.dev>', to: [String(Deno.env.get('ALERT_EMAIL')).trim().toLowerCase()], subject: `New Claim Tracker sign-up: ${email}`, html }),
  });
  if (!r.ok) { const why = await r.text(); console.error('Resend', r.status, why); return new Response(`Email failed (Resend ${r.status}: ${why.slice(0, 300)})`, { status: 502 }); }
  return new Response('Emailed', { status: 200 });
});
