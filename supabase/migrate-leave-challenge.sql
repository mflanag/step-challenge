-- Allow members to leave a challenge (removes membership and reminder_prefs,
-- while preserving daily_entries and weekly_steps in case they rejoin later).
-- Safe to re-run in Supabase > SQL Editor.

create or replace function public.leave_challenge(p_challenge uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(p_challenge) then
    raise exception 'You are not a member of this challenge';
  end if;
  delete from public.reminder_prefs where challenge_id = p_challenge and user_id = auth.uid();
  delete from public.members where challenge_id = p_challenge and user_id = auth.uid();
end $$;
