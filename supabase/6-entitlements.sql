-- Paid features: who may use "Label with AI" (it bills the owner's Anthropic account).
-- Run once: SQL Editor > New query > paste > Run. Then give yourself access (put the email you sign in to the
-- tracker with):
--
--   insert into public.entitlements (user_id, ai_labels, note)
--   select id, true, 'owner' from auth.users where email = 'you@example.com'
--   on conflict (user_id) do update set ai_labels = true;
--
-- Give a paying user access (optionally until a date), or take it away:
--
--   insert into public.entitlements (user_id, ai_labels, paid_until, note)
--   select id, true, '2027-12-31', 'paid yearly' from auth.users where email = 'them@example.com'
--   on conflict (user_id) do update set ai_labels = true, paid_until = excluded.paid_until, note = excluded.note;
--
--   update public.entitlements set ai_labels = false
--   where user_id = (select id from auth.users where email = 'them@example.com');
--
-- See who has it:
--   select u.email, e.ai_labels, e.paid_until, e.note from public.entitlements e join auth.users u on u.id = e.user_id;

create table if not exists public.entitlements (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  ai_labels  boolean not null default false,
  paid_until date,                                -- empty = no end date
  note       text,
  updated_at timestamptz not null default now()
);

alter table public.entitlements enable row level security;
-- Each user can see their own row (so the app knows whether to show Label with AI); only you change rows,
-- from the SQL Editor or the dashboard.
drop policy if exists "read own entitlements" on public.entitlements;
create policy "read own entitlements" on public.entitlements
  for select to authenticated using (user_id = auth.uid());
