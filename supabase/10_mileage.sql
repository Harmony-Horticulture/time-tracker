-- =====================================================================
-- 10. Mileage log
-- Everyone logs the trips they drive for work. Harmony pays mileage
-- instead of fuel. Admins set the rate per mile, see everyone's trips,
-- download them and mark them paid.
-- Safe to run more than once.
-- =====================================================================

create table if not exists public.mileage_settings (
  id          int primary key default 1 check (id = 1),
  rate        numeric(6,3),              -- dollars per mile (IRS business rate; 0.725 for 2026)
  updated_at  timestamptz not null default now()
);
insert into public.mileage_settings (id, rate) values (1, 0.725) on conflict (id) do nothing;  -- 2026 IRS business rate

create table if not exists public.mileage (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) default auth.uid(),
  trip_date   date not null default current_date,
  client_id   bigint references public.clients(id),
  place       text,                      -- where they went, when it isn't a client
  miles       numeric(7,1) not null check (miles > 0 and miles <= 1000),
  round_trip  boolean not null default false,
  note        text check (char_length(note) <= 300),
  rate        numeric(6,3),              -- rate per mile when the trip was saved
  paid_at     timestamptz,
  paid_by     uuid references public.profiles(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists mileage_user_date on public.mileage (user_id, trip_date);

-- Fills in the rate, keeps people to their own trips, and locks a trip once it's paid
create or replace function public.guard_mileage() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.rate is null then new.rate := (select rate from mileage_settings where id = 1); end if;
    if not is_admin() then
      new.user_id := auth.uid();
      new.paid_at := null; new.paid_by := null;
    end if;
  else
    new.updated_at := now();
    if not is_admin() then
      if old.paid_at is not null then raise exception 'mileage_paid'; end if;
      new.user_id := old.user_id; new.paid_at := old.paid_at; new.paid_by := old.paid_by; new.rate := old.rate;
    end if;
    if new.rate is null then new.rate := (select rate from mileage_settings where id = 1); end if;
  end if;
  return new;
end $$;

do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'mileage_guard') then
    create trigger mileage_guard before insert or update on public.mileage
      for each row execute function public.guard_mileage();
  end if;
end $$;

alter table public.mileage enable row level security;
alter table public.mileage_settings enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'mileage' and policyname = 'mileage read') then
    create policy "mileage read" on public.mileage for select
      using (is_admin() or (user_id = auth.uid() and is_active_user()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'mileage' and policyname = 'mileage add') then
    create policy "mileage add" on public.mileage for insert
      with check (is_active_user() and (is_admin() or user_id = auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'mileage' and policyname = 'mileage change') then
    create policy "mileage change" on public.mileage for update
      using (is_admin() or (user_id = auth.uid() and paid_at is null and is_active_user()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'mileage' and policyname = 'mileage delete') then
    create policy "mileage delete" on public.mileage for delete
      using (is_admin() or (user_id = auth.uid() and paid_at is null and is_active_user()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'mileage_settings' and policyname = 'mileage settings read') then
    create policy "mileage settings read" on public.mileage_settings for select using (is_active_user());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'mileage_settings' and policyname = 'mileage settings change') then
    create policy "mileage settings change" on public.mileage_settings for update using (is_admin());
  end if;
end $$;

grant select, insert, update, delete on public.mileage to authenticated;
grant select, update on public.mileage_settings to authenticated;
