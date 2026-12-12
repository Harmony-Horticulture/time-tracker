-- =====================================================================
-- Combine same-day entries, turned on per person under People. When it's
-- on, a new time entry for the same day, client, property and service as
-- one of the person's entries not yet in a QuickBooks file is added to
-- that entry (hours added up, descriptions joined, materials added)
-- instead of saved as a separate entry. The app does the combining; this
-- column just remembers who wants it. Krista's is turned on.
--
-- HOW TO USE: In Supabase, open SQL Editor > New query, paste this whole
-- file, and click Run. Safe to run more than once.
-- =====================================================================

alter table public.profiles add column if not exists combine_same_day boolean not null default false;

update public.profiles set combine_same_day = true
 where full_name ilike 'krista%' and role = 'admin';
