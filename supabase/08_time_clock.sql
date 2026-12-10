-- =====================================================================
-- Clock in and out: a simple punch clock for people who want to see their
-- working time (turned on per person under People). Each row is one stretch
-- of work; clock_out is empty while the person is clocked in. Separate from
-- time entries: clocking out offers to fill in a time entry, nothing more.
--
-- HOW TO USE: In Supabase, open SQL Editor > New query, paste this whole
-- file, and click Run. Safe to run more than once.
-- =====================================================================

alter table public.profiles add column if not exists clock_on boolean not null default false;

create table if not exists public.time_clock (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references public.profiles(id),
  clock_in   timestamptz not null default now(),
  clock_out  timestamptz,
  note       text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint time_clock_order check (clock_out is null or clock_out > clock_in),
  constraint time_clock_length check (clock_out is null or clock_out - clock_in <= interval '24 hours')
);
create index if not exists time_clock_user on public.time_clock (user_id, clock_in);
-- Only one open punch per person
create unique index if not exists time_clock_one_open on public.time_clock (user_id) where clock_out is null;

create or replace function public.guard_time_clock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then new.user_id := auth.uid(); end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists time_clock_guard on public.time_clock;
create trigger time_clock_guard before insert or update on public.time_clock
  for each row execute function public.guard_time_clock();

alter table public.time_clock enable row level security;
drop policy if exists "clock read" on public.time_clock;
drop policy if exists "clock add" on public.time_clock;
drop policy if exists "clock change" on public.time_clock;
drop policy if exists "clock delete" on public.time_clock;
create policy "clock read" on public.time_clock for select
  using (is_admin() or (user_id = auth.uid() and is_active_user()));
create policy "clock add" on public.time_clock for insert
  with check (is_active_user() and (is_admin() or user_id = auth.uid()));
create policy "clock change" on public.time_clock for update
  using (is_admin() or (user_id = auth.uid() and is_active_user()));
create policy "clock delete" on public.time_clock for delete
  using (is_admin() or (user_id = auth.uid() and is_active_user()));
grant select, insert, update, delete on public.time_clock to authenticated;
