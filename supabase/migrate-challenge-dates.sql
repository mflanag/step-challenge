-- Migration for existing Supabase projects: add end_date to challenges and enforce
-- challenge date/week bounds on daily_entries and weekly_steps.
-- Safe to re-run in Supabase > SQL Editor.

alter table public.challenges
  add column if not exists end_date date;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'challenges_date_range' and conrelid = 'public.challenges'::regclass
  ) then
    alter table public.challenges
      add constraint challenges_date_range check (end_date is null or end_date >= start_date);
  end if;
end $$;

-- Optional: set an end_date on any existing challenge that doesn't have one yet:
-- update public.challenges set end_date = start_date + 27 where end_date is null;

create or replace function public.in_challenge_day(cid uuid, d date) returns boolean
language sql security definer stable set search_path = public as
$$ select exists (
  select 1 from public.challenges c
  where c.id = cid
    and d >= c.start_date
    and (c.end_date is null or d <= c.end_date)
    and d <= (current_date + 1)
) $$;

create or replace function public.in_challenge_week(cid uuid, ws date) returns boolean
language sql security definer stable set search_path = public as
$$ select exists (
  select 1 from public.challenges c
  where c.id = cid
    and extract(isodow from ws) = 1
    and ws >= c.start_date
    and (c.end_date is null or (ws + 6) <= c.end_date)
    and ws <= (current_date + 1)
) $$;

drop policy if exists "write own daily" on public.daily_entries;
create policy "write own daily" on public.daily_entries for all
  using (user_id = auth.uid() and is_member(challenge_id))
  with check (user_id = auth.uid() and is_member(challenge_id) and in_challenge_day(challenge_id, day));

drop policy if exists "write own weekly" on public.weekly_steps;
create policy "write own weekly" on public.weekly_steps for all
  using (user_id = auth.uid() and is_member(challenge_id))
  with check (user_id = auth.uid() and is_member(challenge_id) and in_challenge_week(challenge_id, week_start));

drop function if exists public.create_challenge(text, text);
create or replace function public.create_challenge(
  p_name text,
  p_display_name text,
  p_start_date date default current_date,
  p_end_date date default (current_date + 27)
) returns public.challenges
language plpgsql security definer set search_path = public as $$
declare c public.challenges;
begin
  if p_start_date is null or p_end_date is null then
    raise exception 'Start date and end date are required';
  end if;
  if p_end_date < p_start_date then
    raise exception 'End date must be on or after start date';
  end if;
  insert into public.challenges (name, code, start_date, end_date)
  values (p_name, upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6)), p_start_date, p_end_date)
  returning * into c;
  insert into public.members (challenge_id, user_id, name) values (c.id, auth.uid(), p_display_name);
  return c;
end $$;

create or replace function public.update_challenge_dates(
  p_challenge uuid,
  p_start_date date,
  p_end_date date
) returns public.challenges
language plpgsql security definer set search_path = public as $$
declare c public.challenges;
begin
  if not public.is_member(p_challenge) then
    raise exception 'Only challenge members can update challenge dates';
  end if;
  if p_start_date is null or p_end_date is null then
    raise exception 'Start date and end date are required';
  end if;
  if p_end_date < p_start_date then
    raise exception 'End date must be on or after start date';
  end if;
  update public.challenges
  set start_date = p_start_date, end_date = p_end_date
  where id = p_challenge
  returning * into c;
  if not found then
    raise exception 'Challenge not found';
  end if;
  return c;
end $$;
