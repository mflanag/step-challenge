-- Add per-member daily & weekly email reminder preferences.
-- Safe to re-run in Supabase > SQL Editor.

create table if not exists public.reminder_prefs (
  challenge_id uuid references public.challenges on delete cascade,
  user_id uuid references auth.users on delete cascade default auth.uid(),
  daily_enabled boolean not null default false,
  daily_time text not null default '20:30' check (daily_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  weekly_enabled boolean not null default false,
  weekly_day smallint not null default 0 check (weekly_day between 0 and 6), -- 0 = Sun .. 6 = Sat
  weekly_time text not null default '19:00' check (weekly_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  timezone text not null default 'America/Los_Angeles',
  last_daily_sent date,
  last_weekly_sent date,
  updated_at timestamptz not null default now(),
  primary key (challenge_id, user_id)
);

alter table public.reminder_prefs enable row level security;

drop policy if exists "read own reminders" on public.reminder_prefs;
create policy "read own reminders" on public.reminder_prefs
  for select using (user_id = auth.uid());

drop policy if exists "write own reminders" on public.reminder_prefs;
create policy "write own reminders" on public.reminder_prefs
  for all
  using (user_id = auth.uid() and public.is_member(challenge_id))
  with check (user_id = auth.uid() and public.is_member(challenge_id));

grant usage on schema public to service_role;
grant select, insert, update, delete on public.reminder_prefs to authenticated;
grant select on public.challenges, public.members, public.daily_entries, public.weekly_steps to service_role;
grant select, update on public.reminder_prefs to service_role;
