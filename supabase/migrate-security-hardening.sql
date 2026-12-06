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
