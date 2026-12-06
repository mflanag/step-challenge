-- Security & validation hardening for existing Supabase projects.
-- Safe to re-run in Supabase > SQL Editor.

-- 1. Require authentication in create_challenge and join_challenge and revoke anon/public RPC access.
create or replace function public.join_challenge(p_code text, p_display_name text) returns public.challenges
language plpgsql security definer set search_path = public as $$
declare c public.challenges;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  select * into c from public.challenges where code = upper(p_code);
  if not found then raise exception 'No challenge with that code'; end if;
  insert into public.members (challenge_id, user_id, name) values (c.id, auth.uid(), p_display_name)
  on conflict (challenge_id, user_id) do update set name = excluded.name;
  return c;
end $$;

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

-- 2. Cap weekly_steps at 200,000 in Postgres to match client validation.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'weekly_steps_max_cap' and conrelid = 'public.weekly_steps'::regclass
  ) then
    alter table public.weekly_steps
      add constraint weekly_steps_max_cap check (steps >= 0 and steps <= 200000);
  end if;
end $$;

-- 3. Cap challenge duration to 2 years (731 days) in create_challenge and update_challenge_dates.
create or replace function public.create_challenge(
  p_name text,
  p_display_name text,
  p_start_date date default current_date,
  p_end_date date default (current_date + 27)
) returns public.challenges
language plpgsql security definer set search_path = public as $$
declare c public.challenges;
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
  if (p_end_date - p_start_date) > 731 then
    raise exception 'Challenge duration cannot exceed 2 years';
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

revoke execute on function public.create_challenge(text, text, date, date) from public, anon;
revoke execute on function public.update_challenge_dates(uuid, date, date) from public, anon;
grant execute on function public.create_challenge(text, text, date, date) to authenticated;
grant execute on function public.update_challenge_dates(uuid, date, date) to authenticated;
