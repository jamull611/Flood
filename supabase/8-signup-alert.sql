-- Emails you when someone creates a Claim Tracker account (calls the signup-alert Edge Function).
-- Before running: deploy the signup-alert function, and replace PUT-YOUR-ALERT-SECRET-HERE below with the exact
-- same word you saved as the ALERT_SECRET secret (the one 5-error-alert-hook.sql uses). Then SQL Editor > New query >
-- paste > Run. Only the new user's email and sign-up time are sent to the function.

create extension if not exists pg_net;

create or replace function public.signup_alert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform net.http_post(
    url     := 'https://xvhhhhugwsoxytovhhbb.supabase.co/functions/v1/signup-alert',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-alert-secret', 'PUT-YOUR-ALERT-SECRET-HERE'),
    body    := jsonb_build_object('record', jsonb_build_object('email', new.email, 'created_at', new.created_at))
  );
  return new;
exception when others then
  return new;   -- never block a sign-up because the alert couldn't be sent
end;
$$;

drop trigger if exists signup_alert on auth.users;
create trigger signup_alert
  after insert on auth.users
  for each row execute function public.signup_alert();

-- To test: Authentication > Users > Add user (any test address), then check your email in a minute.
-- To see what the function answered:
--   select status_code, content::text, created from net._http_response order by created desc limit 5;
-- To turn it off:
--   drop trigger if exists signup_alert on auth.users;
