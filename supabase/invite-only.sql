-- Invite-only sign-ups. Run once in Supabase > SQL Editor (safe to re-run).
-- A new account is accepted only if its sign-up carries a valid challenge invite code,
-- or a founder code that you add below. This is enforced in the database, so it cannot
-- be bypassed by calling the API directly.

create table if not exists public.founder_codes (code text primary key);
alter table public.founder_codes enable row level security;   -- no policies: only you can read or write it

-- CHANGE THIS to a secret word only you know. You use it once to create the first account and challenge.
insert into public.founder_codes (code) values ('CHANGE-ME-SECRET') on conflict do nothing;

create or replace function public.enforce_invite() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_code text := upper(trim(coalesce(new.raw_user_meta_data->>'invite_code', '')));
begin
  if v_code = ''
     or not (exists (select 1 from public.challenges c where upper(c.code) = v_code)
          or exists (select 1 from public.founder_codes f where upper(f.code) = v_code)) then
    raise exception 'Invalid invite code';
  end if;
  return new;
end $$;

drop trigger if exists enforce_invite on auth.users;
create trigger enforce_invite before insert on auth.users
  for each row execute function public.enforce_invite();
