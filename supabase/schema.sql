-- Step challenge schema. Paste into Supabase > SQL Editor > Run.
-- Auth: Authentication > Providers > Email enabled. For simplest setup, turn off "Confirm email".

create table challenges (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text unique not null,
  start_date date not null default current_date,
  created_by uuid references auth.users default auth.uid(),
  created_at timestamptz not null default now()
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
  steps integer not null check (steps >= 0),
  primary key (challenge_id, user_id, week_start)
);

create function is_member(cid uuid) returns boolean
language sql security definer stable set search_path = public as
$$ select exists (select 1 from members where challenge_id = cid and user_id = auth.uid()) $$;

alter table challenges    enable row level security;
alter table members       enable row level security;
alter table daily_entries enable row level security;
alter table weekly_steps  enable row level security;

create policy "members read challenge" on challenges for select using (is_member(id));
create policy "members read members"   on members    for select using (is_member(challenge_id));
create policy "read daily"  on daily_entries for select using (is_member(challenge_id));
create policy "write own daily"  on daily_entries for all
  using (user_id = auth.uid()) with check (user_id = auth.uid() and is_member(challenge_id));
create policy "read weekly" on weekly_steps for select using (is_member(challenge_id));
create policy "write own weekly" on weekly_steps for all
  using (user_id = auth.uid()) with check (user_id = auth.uid() and is_member(challenge_id));

create function create_challenge(p_name text, p_display_name text) returns challenges
language plpgsql security definer set search_path = public as $$
declare c challenges;
begin
  insert into challenges (name, code)
  values (p_name, upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6)))
  returning * into c;
  insert into members (challenge_id, user_id, name) values (c.id, auth.uid(), p_display_name);
  return c;
end $$;

create function join_challenge(p_code text, p_display_name text) returns challenges
language plpgsql security definer set search_path = public as $$
declare c challenges;
begin
  select * into c from challenges where code = upper(p_code);
  if not found then raise exception 'No challenge with that code'; end if;
  insert into members (challenge_id, user_id, name) values (c.id, auth.uid(), p_display_name)
  on conflict (challenge_id, user_id) do update set name = excluded.name;
  return c;
end $$;

-- Points live here so every phone sees identical totals.
-- Weeks with no steps entered yet score nothing (the -10 applies once a low total is entered).
create function leaderboard(p_challenge uuid)
returns table (user_id uuid, name text, daily_points int, step_points int, weeks_logged int, total int)
language sql security definer stable set search_path = public as $$
  select m.user_id, m.name,
         coalesce(d.pts, 0)::int, coalesce(w.pts, 0)::int, coalesce(w.n, 0)::int,
         (coalesce(d.pts, 0) + coalesce(w.pts, 0))::int
  from members m
  left join (
    select user_id, sum((workout::int * 10) + (reading::int * 5) + (water::int * 5) + (meditation::int * 5)) pts
    from daily_entries where challenge_id = p_challenge group by user_id) d on d.user_id = m.user_id
  left join (
    select user_id, count(*) n, sum(case when steps >= 70000 then 20 when steps >= 63000 then 18
                                         when steps >= 56000 then 16 when steps >= 49000 then 14 else -10 end) pts
    from weekly_steps where challenge_id = p_challenge group by user_id) w on w.user_id = m.user_id
  where m.challenge_id = p_challenge and is_member(p_challenge)
  order by 6 desc, m.name;
$$;

grant usage on schema public to anon, authenticated;

grant select on public.challenges, public.members to authenticated;
grant select, insert, update, delete on public.daily_entries, public.weekly_steps to authenticated;Friends Step
