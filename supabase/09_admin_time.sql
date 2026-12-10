-- =====================================================================
-- Admin time: every person gets an internal client "Admin - Their Name"
-- for admin work, and there are two Admin services:
--   Admin - Harmony  office and admin work for Harmony itself
--   Admin - Client   admin work for a client (calls, emails, scheduling)
-- Both services start as non-billable; change either one in
-- Lists > Service types if it should be billed.
--
-- HOW TO USE: In Supabase, open SQL Editor > New query, paste this whole
-- file, and click Run. Safe to run more than once.
-- =====================================================================

-- One "Admin - Name" client for everyone who has a name
insert into public.clients (name, properties)
select 'Admin - ' || btrim(full_name), '{}'
from public.profiles
where btrim(full_name) <> ''
on conflict (name) do nothing;

-- New people (and renamed people) get theirs automatically
create or replace function public.ensure_admin_client() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if btrim(coalesce(new.full_name, '')) <> '' then
    insert into clients (name, properties) values ('Admin - ' || btrim(new.full_name), '{}')
    on conflict (name) do nothing;
  end if;
  return new;
end $$;

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'profiles_admin_client') then
    create trigger profiles_admin_client
      after insert or update of full_name on public.profiles
      for each row execute function public.ensure_admin_client();
  end if;
end $$;

-- The two Admin services
insert into public.service_types (name, help_text, qb_item, billable, sort_order, active)
values
  ('Admin - Harmony', 'Office and admin work for Harmony itself', 'Admin', false, 900, true),
  ('Admin - Client', 'Admin work for a client: calls, emails, scheduling, paperwork', 'Admin', false, 901, true)
on conflict (name) do nothing;
