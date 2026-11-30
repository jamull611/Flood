// "error-alert" Edge Function: runs for every new error report (a new row in app_errors).
//  - Emails you (at most one email every 15 minutes).
//  - Opens a GitHub issue labeled app-error on jamull611/Flood (or adds a comment to the open issue for the same
//    error), so the "Flood bug watch" Claude routine can look into it. The repository is public, so the issue only
//    carries technical details: no email addresses, phone numbers or claim data.
//
// Setup (once):
//   1. resend.com: make a free account with the email address you want alerts at, then API Keys > Create API key.
//   2. Supabase > Edge Functions > Secrets, add:
//        RESEND_API_KEY = the key from Resend
//        ALERT_EMAIL    = the address you signed up to Resend with
//        ALERT_SECRET   = any long random word you make up (it stops anyone else from triggering this)
//   3. Edge Functions > Deploy a new function > Via Editor, name "error-alert", paste this file, turn
//      "Verify JWT" OFF, Deploy.
//   3b. For the GitHub issues: github.com/settings/personal-access-tokens > Generate new token (fine-grained),
//       repository access: only jamull611/Flood, permissions: Issues = Read and write. Add it as the secret
//       GITHUB_TOKEN. (Without it, only the email is sent.)
//   4. Run supabase/5-error-alert-hook.sql (with your ALERT_SECRET word in it), or by hand: Integrations > Database
//      Webhooks > Create a new hook: name "error-alert", table app_errors, event Insert,
//      type "Supabase Edge Functions", function error-alert, and add an HTTP header
//      x-alert-secret = the same word as ALERT_SECRET. Create.
import { createClient } from 'npm:@supabase/supabase-js@2.57.4';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

const REPO = 'jamull611/Flood';
// Public repository: strip anything personal from what goes into an issue.
const scrub = (t: unknown) => String(t ?? '')
  .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>')
  .replace(/(\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]\d{4}\b/g, '<phone>')
  .replace(/"(insured|address|phone|name|notes|caption|claimNo)":\s*"[^"]*"/gi, '"$1":"<removed>"');
async function gh(path: string, init: RequestInit = {}) {
  const r = await fetch(`https://api.github.com/repos/${REPO}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${Deno.env.get('GITHUB_TOKEN')}`, Accept: 'application/vnd.github+json', 'User-Agent': 'claim-tracker-error-alert', ...(init.headers || {}) },
  });
  if (!r.ok) throw new Error(`GitHub ${r.status}: ${await r.text()}`);
  return r.status === 204 ? null : r.json();
}
// One open issue per distinct error (same kind and message); repeats become comments on it.
async function fileIssue(e: Record<string, unknown>, app: string) {
  const title = scrub(`App error (${e.kind}): ${String(e.message).slice(0, 100)}`);
  const body = [
    `**What failed:** ${scrub(e.kind)}`,
    `**Message:** ${scrub(e.message)}`,
    `**Tracker version:** ${e.version ?? 'unknown'}`,
    `**Where:** ${scrub(app)}`,
    `**Device:** ${scrub(e.platform)}`,
    `**When:** ${e.happened || e.at}`,
    `**Report id:** ${e.id} (full details in Supabase: \`select * from app_errors where id = ${e.id};\`)`,
    e.detail ? '\n**Details:**\n```\n' + scrub(JSON.stringify(e.detail, null, 2)).slice(0, 4000) + '\n```' : '',
  ].join('\n');
  const open = await gh(`/issues?state=open&labels=app-error&per_page=100`) as { number: number; title: string }[];
  const same = open.find((i) => i.title === title);
  if (same) { await gh(`/issues/${same.number}/comments`, { method: 'POST', body: JSON.stringify({ body: 'Happened again.\n\n' + body }) }); return same.number; }
  const made = await gh('/issues', { method: 'POST', body: JSON.stringify({ title, body, labels: ['app-error'] }) }) as { number: number };
  return made.number;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Use POST', { status: 405 });
  if (!Deno.env.get('ALERT_SECRET') || req.headers.get('x-alert-secret') !== Deno.env.get('ALERT_SECRET')) return new Response('Not allowed', { status: 401 });
  let body: { type?: string; record?: Record<string, unknown> };
  try { body = await req.json(); } catch { return new Response('Bad request', { status: 400 }); }
  const e = body.record; if (!e) return new Response('No record', { status: 400 });

  const app0 = String(e.platform || '').split(' · ')[0] || 'unknown device';
  let issueNote = '';
  if (Deno.env.get('GITHUB_TOKEN')) {
    try { const n = await fileIssue(e, app0); issueNote = `GitHub issue #${n}`; } catch (err) { console.error('GitHub issue', err); issueNote = `GitHub issue failed: ${String((err as Error).message || err).slice(0, 300)}`; }
  } else issueNote = 'No GitHub issue (GITHUB_TOKEN secret not set).';

  if (!Deno.env.get('RESEND_API_KEY') || !Deno.env.get('ALERT_EMAIL')) return new Response('No email set up. ' + issueNote, { status: 200 });

  // One email per 15 minutes: skip if an alert email actually went out in the last 15 minutes.
  const since = new Date(Date.parse(String(e.at)) - 15 * 60000).toISOString();
  const { count: before } = await admin.from('app_errors').select('id', { count: 'exact', head: true }).gte('emailed_at', since);
  if ((before ?? 0) > 0) return new Response('Already emailed in the last 15 minutes. ' + issueNote, { status: 200 });

  let who = 'a device that isn\'t signed in';
  if (e.user_id) { const { data } = await admin.auth.admin.getUserById(String(e.user_id)); if (data?.user?.email) who = data.user.email; }
  const app = String(e.platform || '').split(' · ')[0] || 'unknown device';
  const subject = `Claim Tracker error (${e.kind}): ${String(e.message).slice(0, 80)}`;
  const html = `<p><b>${esc(e.kind)}</b> on ${esc(who)}'s ${esc(app)}, tracker version ${esc(e.version)}</p>
    <p style="font-size:16px">${esc(e.message)}</p>
    <p style="color:#666">When: ${esc(e.happened || e.at)}<br>Device: ${esc(e.platform)}</p>
    ${e.detail ? `<pre style="background:#f5f5f5;padding:8px;white-space:pre-wrap">${esc(JSON.stringify(e.detail, null, 2)).slice(0, 4000)}</pre>` : ''}
    ${issueNote ? `<p><a href="https://github.com/${REPO}/issues">${esc(issueNote)}</a>: the bug-watch routine will look into it.</p>` : ''}
    <p style="color:#666">More errors in the next 15 minutes won't be emailed separately. To see them all, run the
    "Error reports" query from the README in the Supabase SQL Editor.</p>`;

  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'Claim Tracker <onboarding@resend.dev>', to: [String(Deno.env.get('ALERT_EMAIL')).trim().toLowerCase()], subject, html }),
  });
  if (!r.ok) { const why = await r.text(); console.error('Resend', r.status, why); return new Response(`Email failed (Resend ${r.status}: ${why.slice(0, 300)}). ${issueNote}`, { status: 502 }); }
  await admin.from('app_errors').update({ emailed_at: new Date().toISOString() }).eq('id', e.id as number);
  return new Response('Emailed. ' + issueNote, { status: 200 });
});
