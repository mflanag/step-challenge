-- Step challenge schema. Paste into Supabase > SQL Editor > Run.
-- Auth: Authentication > Providers > Email enabled. For simplest setup, turn off "Confirm email".

create table challenges (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text unique not null,
  start_date date not null default current_date,
  end_date date not null default (current_date + 27),
  created_by uuid references auth.users default auth.uid(),
  created_at timestamptz not null default now(),
  check (end_date >= start_date and (end_date - start_date) <= 731)
);
create table members (
  challenge_id uuid references challenges on delete cascade,
  user_id uuid references auth.users on delete cascade default auth.uid(),
  name text not null,
  joined_at timestamptz not null default now(),
  primary key (challenge_id, user_id)
);
create table daily_entries (
  challenge_id uuid references challenges on delete cascade,
  user_id uuid references auth.users on delete cascade default auth.uid(),
  day date not null,
  workout boolean not null default false,
  reading boolean not null default false,
  water boolean not null default false,
  meditation boolean not null default false,
  primary key (challenge_id, user_id, day)
);
create table weekly_steps (
  challenge_id uuid references challenges on delete cascade,
  user_id uuid references auth.users on delete cascade default auth.uid(),
  week_start date not null,            -- Monday of the week
  steps integer not null check (steps >= 0 and steps <= 200000),
  primary key (challenge_id, user_id, week_start)
);
create table reminder_prefs (
  challenge_id uuid references challenges on delete cascade,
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

create function is_member(cid uuid) returns boolean
language sql security definer stable set search_path = public as
$$ select exists (select 1 from members where challenge_id = cid and user_id = auth.uid()) $$;

-- Allow +1 day over UTC current_date so positive-offset timezones are never blocked on their local "today";
-- the client strictly enforces local today().
create function in_challenge_day(cid uuid, d date) returns boolean
language sql security definer stable set search_path = public as
$$ select exists (
  select 1 from challenges c
  where c.id = cid
    and d >= c.start_date
    and (c.end_date is null or d <= c.end_date)
    and d <= (current_date + 1)
) $$;

create function in_challenge_week(cid uuid, ws date) returns boolean
language sql security definer stable set search_path = public as
$$ select exists (
  select 1 from challenges c
  where c.id = cid
    and extract(isodow from ws) = 1
    and ws >= c.start_date
    and (c.end_date is null or (ws + 6) <= c.end_date)
    and ws <= (current_date + 1)
) $$;

alter table challenges     enable row level security;
alter table members        enable row level security;
alter table daily_entries  enable row level security;
alter table weekly_steps   enable row level security;
alter table reminder_prefs enable row level security;

create policy "members read challenge" on challenges for select using (is_member(id));
create policy "members read members"   on members    for select using (is_member(challenge_id));
create policy "read daily"  on daily_entries for select using (is_member(challenge_id));
create policy "write own daily"  on daily_entries for all
  using (user_id = auth.uid() and is_member(challenge_id))
  with check (user_id = auth.uid() and is_member(challenge_id) and in_challenge_day(challenge_id, day));
create policy "read weekly" on weekly_steps for select using (is_member(challenge_id));
create policy "write own weekly" on weekly_steps for all
  using (user_id = auth.uid() and is_member(challenge_id))
  with check (user_id = auth.uid() and is_member(challenge_id) and in_challenge_week(challenge_id, week_start));
create policy "read own reminders" on reminder_prefs for select using (user_id = auth.uid());
create policy "write own reminders" on reminder_prefs for all
  using (user_id = auth.uid() and is_member(challenge_id))
  with check (user_id = auth.uid() and is_member(challenge_id));

create function create_challenge(
  p_name text,
  p_display_name text,
  p_start_date date default current_date,
  p_end_date date default (current_date + 27)
) returns challenges
language plpgsql security definer set search_path = public as $$
declare c challenges;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if p_start_date is null or p_end_date is null then
    raise exception 'Start date and end date are required';
  end if;
  if p_end_date < p_start_date then
    raise exception 'End date must be on or after start date';
  end if;
  if (p_end_date - p_start_date) > 731 then
    raise exception 'Challenge duration cannot exceed 2 years';
  end if;
  insert into challenges (name, code, start_date, end_date)
  values (p_name, upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6)), p_start_date, p_end_date)
  returning * into c;
  insert into members (challenge_id, user_id, name) values (c.id, auth.uid(), p_display_name);
  return c;
end $$;

create function join_challenge(p_code text, p_display_name text) returns challenges
language plpgsql security definer set search_path = public as $$
declare c challenges;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  select * into c from challenges where code = upper(p_code);
  if not found then raise exception 'No challenge with that code'; end if;
  insert into members (challenge_id, user_id, name) values (c.id, auth.uid(), p_display_name)
  on conflict (challenge_id, user_id) do update set name = excluded.name;
  return c;
end $$;

create function leave_challenge(p_challenge uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member(p_challenge) then
    raise exception 'You are not a member of this challenge';
  end if;
  delete from reminder_prefs where challenge_id = p_challenge and user_id = auth.uid();
  delete from members where challenge_id = p_challenge and user_id = auth.uid();
end $$;

create function update_challenge_dates(
  p_challenge uuid,
  p_start_date date,
  p_end_date date
) returns challenges
language plpgsql security definer set search_path = public as $$
declare c challenges;
begin
  if not is_member(p_challenge) then
    raise exception 'Only challenge members can update challenge dates';
  end if;
  if p_start_date is null or p_end_date is null then
    raise exception 'Start date and end date are required';
  end if;
  if p_end_date < p_start_date then
    raise exception 'End date must be on or after start date';
  end if;
  if (p_end_date - p_start_date) > 731 then
    raise exception 'Challenge duration cannot exceed 2 years';
  end if;
  update challenges
  set start_date = p_start_date, end_date = p_end_date
  where id = p_challenge
  returning * into c;
  if not found then
    raise exception 'Challenge not found';
  end if;
  return c;
end $$;

-- Points live here so every phone sees identical totals.
-- Only entries within the challenge's current start_date..end_date (and full Mon-Sun weeks inside it) count.
-- Weeks with no steps entered yet score nothing (the -10 applies once a low total is entered).
create function leaderboard(p_challenge uuid)
returns table (user_id uuid, name text, daily_points int, step_points int, weeks_logged int, total int)
language sql security definer stable set search_path = public as $$
  select m.user_id, m.name,
         coalesce(d.pts, 0)::int, coalesce(w.pts, 0)::int, coalesce(w.n, 0)::int,
         (coalesce(d.pts, 0) + coalesce(w.pts, 0))::int
  from members m
  left join (
    select d.user_id, sum((d.workout::int * 10) + (d.reading::int * 5) + (d.water::int * 5) + (d.meditation::int * 5)) pts
    from daily_entries d
    join challenges c on c.id = d.challenge_id
    where d.challenge_id = p_challenge
      and d.day >= c.start_date
      and (c.end_date is null or d.day <= c.end_date)
    group by d.user_id) d on d.user_id = m.user_id
  left join (
    select w.user_id, count(*) n, sum(case when w.steps >= 70000 then 20 when w.steps >= 63000 then 18
                                           when w.steps >= 56000 then 16 when w.steps >= 49000 then 14 else -10 end) pts
    from weekly_steps w
    join challenges c on c.id = w.challenge_id
    where w.challenge_id = p_challenge
      and extract(isodow from w.week_start) = 1
      and w.week_start >= c.start_date
      and (c.end_date is null or (w.week_start + 6) <= c.end_date)
    group by w.user_id) w on w.user_id = m.user_id
  where m.challenge_id = p_challenge and is_member(p_challenge)
  order by 6 desc, m.name;
$$;

grant usage on schema public to anon, authenticated, service_role;

grant select on public.challenges, public.members to authenticated;
grant select, insert, update, delete on public.daily_entries, public.weekly_steps, public.reminder_prefs to authenticated;
grant select on public.challenges, public.members, public.daily_entries, public.weekly_steps to service_role;
grant select, update on public.reminder_prefs to service_role;

revoke execute on function public.is_member(uuid) from public, anon;
revoke execute on function public.in_challenge_day(uuid, date) from public, anon;
revoke execute on function public.in_challenge_week(uuid, date) from public, anon;
revoke execute on function public.create_challenge(text, text, date, date) from public, anon;
revoke execute on function public.join_challenge(text, text) from public, anon;
revoke execute on function public.leave_challenge(uuid) from public, anon;
revoke execute on function public.update_challenge_dates(uuid, date, date) from public, anon;
revoke execute on function public.leaderboard(uuid) from public, anon;

grant execute on function public.is_member(uuid) to authenticated;
grant execute on function public.in_challenge_day(uuid, date) to authenticated;
grant execute on function public.in_challenge_week(uuid, date) to authenticated;
grant execute on function public.create_challenge(text, text, date, date) to authenticated;
grant execute on function public.join_challenge(text, text) to authenticated;
grant execute on function public.leave_challenge(uuid) to authenticated;
grant execute on function public.update_challenge_dates(uuid, date, date) to authenticated;
grant execute on function public.leaderboard(uuid) to authenticated;
