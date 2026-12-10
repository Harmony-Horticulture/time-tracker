-- =====================================================================
-- Clocked time that hasn't been logged yet. Each clock stretch keeps how
-- many of its hours have been saved as time entries (logged_hours), or is
-- marked skipped when the person says it wasn't work time to log. The app
-- reminds people about any stretch with hours still to log, and admins see
-- the list on Time reports.
--
-- HOW TO USE: In Supabase, open SQL Editor > New query, paste this whole
-- file, and click Run. Safe to run more than once.
-- =====================================================================

alter table public.time_clock add column if not exists logged_hours numeric(5,2) not null default 0;
alter table public.time_clock add column if not exists skipped boolean not null default false;

-- Stretches from before this change: count them as logged up to the hours
-- the person logged that day (Arizona time), so only real gaps show up.
do $$
begin
  if not exists (select 1 from public.time_clock where logged_hours > 0 or skipped) then
    -- the guard trigger would reset user_id outside a signed-in session
    alter table public.time_clock disable trigger time_clock_guard;
    update public.time_clock c
       set logged_hours = least(
             greatest(0.25, round(extract(epoch from (c.clock_out - c.clock_in)) / 900) / 4.0),
             coalesce((select sum(e.hours) from public.time_entries e
                        where e.user_id = c.user_id
                          and e.entry_date = (c.clock_in at time zone 'America/Phoenix')::date), 0))
     where c.clock_out is not null;
    alter table public.time_clock enable trigger time_clock_guard;
  end if;
end $$;
