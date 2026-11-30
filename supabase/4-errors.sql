-- Error reports from the Adjuster Claim Tracker (crashes, sync failures, scan and labeling failures).
-- Run once in Supabase: SQL Editor > New query > paste > Run.
-- The app can only ADD reports; nobody can read them through the app. You read them here in the SQL Editor:
--
--   select at, version, kind, message, platform, (select email from auth.users u where u.id = e.user_id) as who, detail
--   from app_errors e order by at desc limit 100;

create table if not exists public.app_errors (
  id        bigserial primary key,
  user_id   uuid default auth.uid() references auth.users (id) on delete cascade,
  at        timestamptz not null default now(),
  happened  timestamptz,                                   -- when it happened on the device (it may upload later)
  version   int,                                           -- tracker version (Settings > About)
  platform  text check (char_length(platform) <= 200),     -- browser / Android app / iPad app, and the device
  kind      text check (char_length(kind) <= 40),          -- error, promise, sync, scan, pick-walls, labels
  message   text check (char_length(message) <= 1000),
  detail    jsonb check (pg_column_size(detail) < 8000),
  emailed_at timestamptz                                   -- set by the error-alert function when it emails you
);
alter table public.app_errors add column if not exists emailed_at timestamptz;
create index if not exists app_errors_at on public.app_errors (at desc);

alter table public.app_errors enable row level security;
drop policy if exists "app can add error reports" on public.app_errors;
-- Signed-in users report as themselves; a device that isn't signed in reports without a user.
create policy "app can add error reports" on public.app_errors
  for insert to anon, authenticated
  with check (user_id is null or user_id = auth.uid());
-- No select/update/delete policies: reports can't be read or changed from the app.
