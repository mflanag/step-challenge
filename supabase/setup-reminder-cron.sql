-- Schedule hourly email reminders from Supabase (pg_cron + pg_net + Vault)
-- by triggering the GitHub Actions workflow via workflow_dispatch.
--
-- Prerequisites (one-time):
--   1. Create a fine-grained GitHub Personal Access Token scoped ONLY to the
--      step-challenge repository with permission: Actions = Read and write.
--   2. Store that token in Supabase Vault with name: github_reminders_token
--      (Supabase Dashboard > Integrations > Vault > New secret, OR run once:
--         select vault.create_secret('github_pat_...', 'github_reminders_token', 'GitHub PAT for send-reminders workflow_dispatch');
--      )
--   3. Paste and run this file in Supabase > SQL Editor. Safe to re-run.

create extension if not exists pg_cron;
create schema if not exists extensions;
create extension if not exists pg_net with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.trigger_send_reminders()
returns bigint
language plpgsql
security definer
set search_path = private, extensions, net, vault, pg_temp
as $$
declare
  gh_token text;
  req_id bigint;
begin
  select decrypted_secret
    into gh_token
    from vault.decrypted_secrets
   where name = 'github_reminders_token'
   limit 1;

  if gh_token is null or btrim(gh_token) = '' then
    raise exception 'Vault secret "github_reminders_token" not found. Add it in Supabase > Integrations > Vault.';
  end if;

  select net.http_post(
    url := 'https://api.github.com/repos/mflanag/step-challenge/actions/workflows/send-reminders.yml/dispatches',
    headers := jsonb_build_object(
      'Accept', 'application/vnd.github+json',
      'Authorization', 'Bearer ' || btrim(gh_token),
      'X-GitHub-Api-Version', '2022-11-28',
      'Content-Type', 'application/json',
      'User-Agent', 'step-challenge-supabase-cron'
    ),
    body := '{"ref":"main"}'::jsonb
  ) into req_id;

  return req_id;
end;
$$;

revoke all on function private.trigger_send_reminders() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'send-email-reminders') then
    perform cron.unschedule('send-email-reminders');
  end if;
end $$;

select cron.schedule(
  'send-email-reminders',
  '0 * * * *',
  $$select private.trigger_send_reminders();$$
);

-- Verification queries (run separately after setup):
--   -- 1. Trigger a test run right now:
--   select private.trigger_send_reminders();
--   -- 2. Wait a few seconds and check GitHub's HTTP status (204 = accepted):
--   select id, status_code, error_msg, content, created from net._http_response order by created desc limit 5;
--   -- 3. Inspect cron schedule and recent executions:
--   select jobid, jobname, schedule, active from cron.job where jobname = 'send-email-reminders';
--   select status, return_message, start_time, end_time from cron.job_run_details order by start_time desc limit 10;
