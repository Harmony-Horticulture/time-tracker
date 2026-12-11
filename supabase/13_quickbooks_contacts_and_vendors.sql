-- =====================================================================
-- December 11, 2026 update: client contact details and vendors from
-- QuickBooks.
--
-- Adds:
--  - bill and ship addresses on clients (email, phone and contact name
--    columns already exist from the Report Builder)
--  - import_clients now also takes email, phone, contact name and
--    addresses from the QuickBooks Customer Contact List. It fills in what
--    the app is missing and, only when asked, replaces what's there.
--  - a vendors list (Lists > Vendors), filled from the QuickBooks Vendor
--    Contact List with import_vendors. Everyone signed in can read it,
--    admins change it. Tax IDs are not stored.
--
-- HOW TO USE: In Supabase, open SQL Editor > New query, paste this whole
-- file, and click Run. Safe to run more than once.
-- =====================================================================

alter table public.clients add column if not exists contact_name  text;
alter table public.clients add column if not exists contact_email text;
alter table public.clients add column if not exists phone         text;
alter table public.clients add column if not exists bill_address  text;
alter table public.clients add column if not exists ship_address  text;

-- ---------- vendors ----------
create table if not exists public.vendors (
  id            bigint generated always as identity primary key,
  -- Vendor display name exactly as in QuickBooks; the unique key
  name          text not null unique check (char_length(btrim(name)) between 1 and 200),
  company       text,
  contact_name  text,
  email         text,
  phone         text,
  address       text,
  account_no    text,
  track_1099    boolean not null default false,
  notes         text,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index if not exists vendors_name_lower on public.vendors (lower(name));

alter table public.vendors enable row level security;
drop policy if exists "vendors read"  on public.vendors;
drop policy if exists "vendors admin" on public.vendors;
create policy "vendors read"  on public.vendors for select using (is_active_user());
create policy "vendors admin" on public.vendors for all using (is_admin()) with check (is_admin());
grant select, insert, update, delete on public.vendors to authenticated;

-- ---------- clients from the Customer Contact List ----------
-- Matched on QuickBooks full name (then on the app's name). Blank cells in
-- the file never erase anything. With p_replace_contacts, QuickBooks's
-- email, phone and contact name replace the app's; otherwise they only fill
-- in blanks. Addresses always follow QuickBooks.
drop function if exists public.import_clients(jsonb, boolean);
create or replace function public.import_clients(p_rows jsonb, p_turn_off_missing boolean default false,
                                                 p_replace_contacts boolean default false)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  r jsonb; v_name text; v_id bigint; ids bigint[] := '{}';
  added int := 0; updated int := 0; off int := 0; filled int := 0; v_n int;
  v_email text; v_phone text; v_contact text; v_bill text; v_ship text;
begin
  for r in select * from jsonb_array_elements(p_rows) loop
    v_name := btrim(r ->> 'full_name');
    continue when coalesce(v_name, '') = '';
    v_email   := nullif(btrim(r ->> 'email'), '');
    v_phone   := nullif(btrim(r ->> 'phone'), '');
    v_contact := nullif(btrim(r ->> 'contact'), '');
    v_bill    := nullif(btrim(r ->> 'bill_address'), '');
    v_ship    := nullif(btrim(r ->> 'ship_address'), '');
    select id into v_id from clients
      where lower(coalesce(qb_name, '')) = lower(v_name) or lower(name) = lower(v_name)
      order by (lower(coalesce(qb_name, '')) = lower(v_name)) desc limit 1;
    if found then
      update clients set
        qb_name       = v_name,
        active        = true,
        contact_email = case when p_replace_contacts then coalesce(v_email, contact_email)
                             else coalesce(nullif(btrim(contact_email), ''), v_email) end,
        phone         = case when p_replace_contacts then coalesce(v_phone, phone)
                             else coalesce(nullif(btrim(phone), ''), v_phone) end,
        contact_name  = case when p_replace_contacts then coalesce(v_contact, contact_name)
                             else coalesce(nullif(btrim(contact_name), ''), v_contact) end,
        bill_address  = coalesce(v_bill, bill_address),
        ship_address  = coalesce(v_ship, ship_address)
      where id = v_id
        and (qb_name is distinct from v_name or not active
          or contact_email is distinct from (case when p_replace_contacts then coalesce(v_email, contact_email) else coalesce(nullif(btrim(contact_email), ''), v_email) end)
          or phone is distinct from (case when p_replace_contacts then coalesce(v_phone, phone) else coalesce(nullif(btrim(phone), ''), v_phone) end)
          or contact_name is distinct from (case when p_replace_contacts then coalesce(v_contact, contact_name) else coalesce(nullif(btrim(contact_name), ''), v_contact) end)
          or bill_address is distinct from coalesce(v_bill, bill_address)
          or ship_address is distinct from coalesce(v_ship, ship_address));
      get diagnostics v_n = row_count;
      filled := filled + v_n;
      updated := updated + 1;
    else
      insert into clients (name, qb_name, properties, contact_email, phone, contact_name, bill_address, ship_address)
      values (v_name, v_name, '{}', v_email, v_phone, v_contact, v_bill, v_ship) returning id into v_id;
      added := added + 1;
    end if;
    ids := ids || v_id;
  end loop;
  if p_turn_off_missing then
    -- the internal "Admin - Name" clients aren't in QuickBooks; they stay on
    update clients set active = false where active and not (id = any (ids)) and name not ilike 'Admin - %';
    get diagnostics off = row_count;
  end if;
  return jsonb_build_object('added', added, 'updated', updated, 'changed', filled, 'turned_off', off);
end $$;

-- ---------- vendors from the Vendor Contact List ----------
-- Matched on vendor name (not case sensitive). Blank cells never erase
-- anything; notes and the on/off setting stay as an admin set them, except
-- that a vendor in the file is turned back on.
create or replace function public.import_vendors(p_rows jsonb, p_turn_off_missing boolean default false)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  r jsonb; v_name text; v_id bigint; ids bigint[] := '{}'; added int := 0; updated int := 0; off int := 0;
begin
  for r in select * from jsonb_array_elements(p_rows) loop
    v_name := btrim(r ->> 'name');
    continue when coalesce(v_name, '') = '';
    select id into v_id from vendors where lower(name) = lower(v_name) limit 1;
    if found then
      update vendors set
        name         = v_name,
        company      = coalesce(nullif(btrim(r ->> 'company'), ''), company),
        contact_name = coalesce(nullif(btrim(r ->> 'contact_name'), ''), contact_name),
        email        = coalesce(nullif(btrim(r ->> 'email'), ''), email),
        phone        = coalesce(nullif(btrim(r ->> 'phone'), ''), phone),
        address      = coalesce(nullif(btrim(r ->> 'address'), ''), address),
        account_no   = coalesce(nullif(btrim(r ->> 'account_no'), ''), account_no),
        track_1099   = coalesce((r ->> 'track_1099')::boolean, track_1099),
        active       = true,
        updated_at   = now()
      where id = v_id;
      updated := updated + 1;
    else
      insert into vendors (name, company, contact_name, email, phone, address, account_no, track_1099)
      values (v_name, nullif(btrim(r ->> 'company'), ''), nullif(btrim(r ->> 'contact_name'), ''),
              nullif(btrim(r ->> 'email'), ''), nullif(btrim(r ->> 'phone'), ''), nullif(btrim(r ->> 'address'), ''),
              nullif(btrim(r ->> 'account_no'), ''), coalesce((r ->> 'track_1099')::boolean, false))
      returning id into v_id;
      added := added + 1;
    end if;
    ids := ids || v_id;
  end loop;
  if p_turn_off_missing then
    update vendors set active = false, updated_at = now() where active and not (id = any (ids));
    get diagnostics off = row_count;
  end if;
  return jsonb_build_object('added', added, 'updated', updated, 'turned_off', off);
end $$;

grant execute on function public.import_clients(jsonb, boolean, boolean) to authenticated;
grant execute on function public.import_vendors(jsonb, boolean) to authenticated;

select 'Client contact details and vendors are set up' as result;
