-- Calls the error-alert Edge Function for every new error report (instead of setting up a Database Webhook by hand).
-- Before running: deploy the error-alert function, and replace PUT-YOUR-ALERT-SECRET-HERE below with the exact
-- same word you saved as the ALERT_SECRET secret. Then SQL Editor > New query > paste > Run.

create extension if not exists pg_net;

create or replace function public.app_errors_alert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform net.http_post(
    url     := 'https://xvhhhhugwsoxytovhhbb.supabase.co/functions/v1/error-alert',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-alert-secret', 'PUT-YOUR-ALERT-SECRET-HERE'),
    body    := jsonb_build_object('type', 'INSERT', 'table', 'app_errors', 'record', to_jsonb(new))
  );
  return new;
end;
$$;

drop trigger if exists app_errors_alert on public.app_errors;
create trigger app_errors_alert
  after insert on public.app_errors
  for each row execute function public.app_errors_alert();

-- To test: insert a fake report, then check your email / GitHub issues in a minute:
--   insert into public.app_errors (kind, message, version, platform) values ('test', 'Test alert, please ignore', 0, 'SQL Editor');
-- To see what the function answered:
--   select status_code, content::text, created from net._http_response order by created desc limit 5;
