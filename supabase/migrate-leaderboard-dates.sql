-- Update leaderboard() so entries outside the challenge's current start_date..end_date
-- (or partial weeks not fully contained by the challenge) do not contribute to totals.
-- Safe to re-run in Supabase > SQL Editor.

create or replace function public.leaderboard(p_challenge uuid)
returns table (user_id uuid, name text, daily_points int, step_points int, weeks_logged int, total int)
language sql security definer stable set search_path = public as $$
  select m.user_id, m.name,
         coalesce(d.pts, 0)::int, coalesce(w.pts, 0)::int, coalesce(w.n, 0)::int,
         (coalesce(d.pts, 0) + coalesce(w.pts, 0))::int
  from public.members m
  left join (
    select d.user_id, sum((d.workout::int * 10) + (d.reading::int * 5) + (d.water::int * 5) + (d.meditation::int * 5)) pts
    from public.daily_entries d
    join public.challenges c on c.id = d.challenge_id
    where d.challenge_id = p_challenge
      and d.day >= c.start_date
      and (c.end_date is null or d.day <= c.end_date)
    group by d.user_id) d on d.user_id = m.user_id
  left join (
    select w.user_id, count(*) n, sum(case when w.steps >= 70000 then 20 when w.steps >= 63000 then 18
                                           when w.steps >= 56000 then 16 when w.steps >= 49000 then 14 else -10 end) pts
    from public.weekly_steps w
    join public.challenges c on c.id = w.challenge_id
    where w.challenge_id = p_challenge
      and extract(isodow from w.week_start) = 1
      and w.week_start >= c.start_date
      and (c.end_date is null or (w.week_start + 6) <= c.end_date)
    group by w.user_id) w on w.user_id = m.user_id
  where m.challenge_id = p_challenge and public.is_member(p_challenge)
  order by 6 desc, m.name;
$$;
