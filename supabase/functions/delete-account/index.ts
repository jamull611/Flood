// "delete-account" Edge Function for the Adjuster Claim Tracker. Settings > Cloud sync > "Delete my account"
// calls it. It deletes the signed-in user's own account; every table (claims, settings, backups, reminders,
// errors, entitlements) is removed with it because they all cascade from auth.users. Apple and Google require
// apps that let people create accounts to offer this.
//
// Setup: Supabase > Edge Functions > Deploy a new function > Via Editor, name "delete-account", paste this file,
// Deploy. Leave "Verify JWT" OFF (like photo-labels): the function checks the sign-in itself.
import { createClient } from 'npm:@supabase/supabase-js@2.57.4';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Use POST' }, 405);
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!jwt) return reply({ error: 'Sign in first.' }, 401);
  const { data: who, error: whoErr } = await admin.auth.getUser(jwt);
  if (whoErr || !who?.user) return reply({ error: 'Sign in first.' }, 401);
  // Only ever the caller's own account: the id comes from their sign-in, never from the request body.
  const { error } = await admin.auth.admin.deleteUser(who.user.id);
  if (error) return reply({ error: error.message }, 500);
  return reply({ deleted: true });
});
