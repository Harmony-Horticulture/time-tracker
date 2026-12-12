-- =====================================================================
-- Forgotten clocks. If someone stays clocked in past the limit (12 hours
-- unless an admin changes it on Time reports), the clock stops by itself at
-- clock in + the limit and the stretch is flagged (auto_closed). The person
-- sees a box asking when they really stopped, and the reminder stays until
-- they fix the time and log the hours. Nothing is logged automatically.
--
-- The check runs every 15 minutes in the database (pg_cron), and also every
-- time someone opens the app, so it works even where pg_cron isn't on.
--
-- HOW TO USE: In Supabase, open SQL Editor > New query, paste this whole
-- file, and click Run. Safe to run more than once.
-- =====================================================================

alter table public.time_clock add column if not exists auto_closed boolean not null default false;

-- The limit, one row
create table if not exists public.clock_settings (
  id         int primary key default 1 check (id = 1),
  max_hours  numeric(4,2) not null default 12 check (max_hours >= 1 and max_hours <= 24),
  updated_at timestamptz not null default now()
);
insert into public.clock_settings (id, max_hours) values (1, 12) on conflict (id) do nothing;
alter table public.clock_settings enable row level security;
drop policy if exists "clock settings read" on public.clock_settings;
drop policy if exists "clock settings change" on public.clock_settings;
create policy "clock settings read" on public.clock_settings for select using (is_active_user());
create policy "clock settings change" on public.clock_settings for update using (is_admin());
grant select, update on public.clock_settings to authenticated;

-- The guard kept non-admins to their own rows by resetting user_id to the
-- signed-in person. On updates it now keeps the row's owner instead, so the
-- automatic stop (which runs with nobody signed in) doesn't lose the owner.
create or replace function public.guard_time_clock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then
    if tg_op = 'INSERT' then new.user_id := auth.uid();
    else new.user_id := old.user_id;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- Stop clocks that have run past the limit. Signed-in people only stop their
-- own (admins and the scheduled job stop everyone's). Returns how many.
create or replace function public.close_forgotten_clocks() returns integer
language plpgsql security definer set search_path = public as $$
declare
  lim interval := make_interval(secs => coalesce((select max_hours from clock_settings where id = 1), 12) * 3600);
  n integer;
begin
  update time_clock
     set clock_out = clock_in + lim,
         auto_closed = true
   where clock_out is null
     and clock_in <= now() - lim
     and (auth.uid() is null or is_admin() or user_id = auth.uid());
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.close_forgotten_clocks() from public, anon;
grant execute on function public.close_forgotten_clocks() to authenticated;

-- Every 15 minutes, if pg_cron can be turned on (it can on Supabase)
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('close-forgotten-clocks', '*/15 * * * *', 'select public.close_forgotten_clocks()');
exception when others then
  raise notice 'pg_cron is not available (%). Forgotten clocks will still stop when someone opens the app.', sqlerrm;
end $$;

-- Stop any clocks that are already past the limit
select public.close_forgotten_clocks();
