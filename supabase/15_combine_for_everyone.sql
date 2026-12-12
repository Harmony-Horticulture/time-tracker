-- =====================================================================
-- Combine same day for everyone: turns the switch on for every person,
-- and for anyone added later. An admin can still untick it under People.
--
-- HOW TO USE: run 14_combine_same_day.sql first. Then in Supabase, open
-- SQL Editor > New query, paste this whole file, and click Run. Safe to
-- run more than once.
-- =====================================================================

alter table public.profiles alter column combine_same_day set default true;
update public.profiles set combine_same_day = true where not combine_same_day;
