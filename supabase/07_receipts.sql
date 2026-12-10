-- =====================================================================
-- Receipts and invoices: one place for every receipt and vendor invoice,
-- each tagged with its client (billable or an estimated job) or Field/Office
-- Supplies. Nothing here goes to QuickBooks: an admin keys it in and marks
-- it "Entered in QuickBooks", so it can't be entered twice.
--
-- HOW TO USE: In Supabase, open SQL Editor > New query, paste this whole
-- file, and click Run. Safe to run more than once.
-- =====================================================================

create table if not exists public.receipts (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references public.profiles(id),
  -- 'receipt' or 'bill' (a vendor invoice)
  kind            text not null default 'receipt' check (kind in ('receipt', 'bill')),
  vendor          text not null check (char_length(btrim(vendor)) between 1 and 120),
  -- Negative for a return or credit
  amount          numeric(10, 2) not null check (amount <> 0),
  purchase_date   date not null,
  due_date        date,
  -- 'card' (company card), 'personal' (paid personally, to reimburse), 'account' (vendor bill to pay)
  paid_with       text not null default 'card' check (paid_with in ('card', 'personal', 'account')),
  card_name       text,
  card_last4      text check (card_last4 is null or card_last4 ~ '^[0-9]{4}$'),
  -- Ticked when the person paid and should be paid back
  reimbursable    boolean not null default false,
  reimbursed_at   date,
  reimbursed_by   uuid references public.profiles(id),
  ref_number      text,
  -- 'billable' (goes on a client invoice), 'estimated' (fixed-price job), 'overhead' (Field/Office Supplies, no client)
  cost_type       text not null check (cost_type in ('billable', 'estimated', 'overhead')),
  client_id       bigint references public.clients(id),
  property        text,
  -- Reason for the purchase
  notes           text not null check (char_length(btrim(notes)) between 1 and 500),
  photo_path      text,
  photo_name      text,
  photo_type      text,
  -- Fingerprint of the original file, so the same photo sent twice is caught
  photo_hash      text,
  -- 'to_review', 'entered' (in QuickBooks), 'duplicate' (set aside, not entered)
  status          text not null default 'to_review' check (status in ('to_review', 'entered', 'duplicate')),
  qb_entered_at   date,
  qb_entered_by   uuid references public.profiles(id),
  billed_at       date,
  billed_by       uuid references public.profiles(id),
  duplicate_of    uuid references public.receipts(id) on delete set null,
  -- Other receipts an admin checked and said are NOT duplicates of this one
  cleared_matches uuid[] not null default '{}',
  admin_note      text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint receipts_client_needed check (cost_type = 'overhead' or client_id is not null)
);
create index if not exists receipts_date on public.receipts (purchase_date);
create index if not exists receipts_user on public.receipts (user_id, purchase_date);
create index if not exists receipts_status on public.receipts (status);
create index if not exists receipts_hash on public.receipts (photo_hash);

-- Every add, change and delete is kept (who, when, before and after)
create table if not exists public.receipt_history (
  id          bigint generated always as identity primary key,
  receipt_id  uuid not null,
  changed_by  uuid,
  changed_at  timestamptz not null default now(),
  action      text not null,
  old_data    jsonb,
  new_data    jsonb
);
create index if not exists receipt_history_receipt on public.receipt_history (receipt_id);

-- Who gets the emails, which emails, and the company cards people pick from
-- (set on Receipts > Settings)
create table if not exists public.receipt_settings (
  id           int primary key default 1 check (id = 1),
  notify_to    text[] not null default '{}',
  -- Morning summary of the day before's receipts
  digest_on    boolean not null default true,
  digest_last  date,
  -- An email for every receipt as it comes in
  notify_each  boolean not null default false,
  cards        jsonb not null default '[{"name": "Stephanie''s card", "last4": "1356"}, {"name": "Kasey''s card", "last4": ""}]',
  updated_at   timestamptz not null default now()
);
-- Starts with Krista's own sign-in email, if her account is an admin
insert into public.receipt_settings (id, notify_to)
select 1, coalesce((select array[email] from public.profiles where role = 'admin' and active and full_name ilike 'krista%' order by created_at limit 1), '{}')
on conflict (id) do nothing;

-- People who aren't admins can only send in receipts as themselves, can't
-- mark anything as entered or billed, and can't change a receipt once an
-- admin has dealt with it.
create or replace function public.guard_receipt() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not is_admin() then
      new.user_id := auth.uid();
      new.status := 'to_review';
      new.qb_entered_at := null; new.qb_entered_by := null;
      new.billed_at := null; new.billed_by := null;
      new.reimbursed_at := null; new.reimbursed_by := null;
      new.duplicate_of := null; new.cleared_matches := '{}'; new.admin_note := null;
    end if;
  else
    if not is_admin() then
      if old.status <> 'to_review' then
        raise exception 'Already entered in QuickBooks, contact an admin';
      end if;
      new.user_id := old.user_id; new.status := old.status;
      new.qb_entered_at := old.qb_entered_at; new.qb_entered_by := old.qb_entered_by;
      new.billed_at := old.billed_at; new.billed_by := old.billed_by;
      new.reimbursed_at := old.reimbursed_at; new.reimbursed_by := old.reimbursed_by;
      new.duplicate_of := old.duplicate_of; new.cleared_matches := old.cleared_matches; new.admin_note := old.admin_note;
    end if;
    new.updated_at := now();
  end if;
  if new.status = 'entered' and new.qb_entered_at is null then new.qb_entered_at := current_date; end if;
  if new.status = 'entered' and (tg_op = 'INSERT' or old.qb_entered_at is null) then new.qb_entered_by := auth.uid(); end if;
  if new.status <> 'entered' then new.qb_entered_at := null; new.qb_entered_by := null; end if;
  if new.billed_at is not null and (tg_op = 'INSERT' or old.billed_at is null) then new.billed_by := auth.uid(); end if;
  if new.billed_at is null then new.billed_by := null; end if;
  if new.reimbursed_at is not null and (tg_op = 'INSERT' or old.reimbursed_at is null) then new.reimbursed_by := auth.uid(); end if;
  if new.reimbursed_at is null then new.reimbursed_by := null; end if;
  if new.status <> 'duplicate' then new.duplicate_of := null; end if;
  return new;
end $$;

drop trigger if exists receipts_guard on public.receipts;
create trigger receipts_guard
  before insert or update on public.receipts
  for each row execute function public.guard_receipt();

create or replace function public.log_receipt() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into receipt_history (receipt_id, changed_by, action, old_data, new_data)
  values (
    coalesce(new.id, old.id), auth.uid(), lower(tg_op),
    case when tg_op = 'INSERT' then null else to_jsonb(old) end,
    case when tg_op = 'DELETE' then null else to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

drop trigger if exists receipts_log on public.receipts;
create trigger receipts_log
  after insert or update or delete on public.receipts
  for each row execute function public.log_receipt();

-- ---------------------------------------------------------------------
-- Security rules
-- ---------------------------------------------------------------------
alter table public.receipts enable row level security;
alter table public.receipt_history enable row level security;
alter table public.receipt_settings enable row level security;

drop policy if exists "receipts read" on public.receipts;
drop policy if exists "receipts add" on public.receipts;
drop policy if exists "receipts change" on public.receipts;
drop policy if exists "receipts delete" on public.receipts;
create policy "receipts read" on public.receipts for select
  using (is_admin() or (user_id = auth.uid() and is_active_user()));
create policy "receipts add" on public.receipts for insert
  with check (is_active_user() and (is_admin() or user_id = auth.uid()));
create policy "receipts change" on public.receipts for update
  using (is_admin() or (user_id = auth.uid() and status = 'to_review' and is_active_user()));
create policy "receipts delete" on public.receipts for delete
  using (is_admin() or (user_id = auth.uid() and status = 'to_review' and is_active_user()));

drop policy if exists "receipt history read" on public.receipt_history;
create policy "receipt history read" on public.receipt_history for select using (is_admin());

drop policy if exists "receipt settings read" on public.receipt_settings;
drop policy if exists "receipt settings change" on public.receipt_settings;
create policy "receipt settings read" on public.receipt_settings for select using (is_admin());
create policy "receipt settings change" on public.receipt_settings for update using (is_admin());

grant select, insert, update, delete on public.receipts to authenticated;
grant select on public.receipt_history to authenticated;
grant select, update on public.receipt_settings to authenticated;

-- ---------------------------------------------------------------------
-- Duplicate check when someone sends a receipt in. Everyone can ask
-- "has this already been sent in?", across everyone's receipts, but only
-- sees the few details needed to recognize it.
-- ---------------------------------------------------------------------
create or replace function public.receipt_candidates(
  p_amount numeric, p_date date, p_ref text, p_hash text, p_exclude uuid default null
) returns table (
  id uuid, vendor text, amount numeric, purchase_date date, ref_number text, photo_hash text,
  card_last4 text, status text, sent_by text, created_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select r.id, r.vendor, r.amount, r.purchase_date, r.ref_number, r.photo_hash, r.card_last4, r.status,
         coalesce(nullif(p.full_name, ''), p.email), r.created_at
  from receipts r left join profiles p on p.id = r.user_id
  where is_active_user()
    and (p_exclude is null or r.id <> p_exclude)
    and r.status <> 'duplicate'
    and (
      (p_hash is not null and p_hash <> '' and r.photo_hash = p_hash)
      or (p_ref is not null and btrim(p_ref) <> '' and lower(btrim(r.ref_number)) = lower(btrim(p_ref)))
      or (r.amount = p_amount and r.purchase_date between p_date - 7 and p_date + 7)
    )
  order by r.created_at desc
  limit 20;
$$;
grant execute on function public.receipt_candidates(numeric, date, text, text, uuid) to authenticated;

-- The company cards people pick from when they send a receipt in
create or replace function public.receipt_cards() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when is_active_user() then coalesce((select cards from receipt_settings where id = 1), '[]'::jsonb) else '[]'::jsonb end;
$$;
grant execute on function public.receipt_cards() to authenticated;

-- ---------------------------------------------------------------------
-- Receipt photos and PDFs: a private folder. People add files into their
-- own folder; they and admins can open them.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 15728640, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'])
on conflict (id) do nothing;

drop policy if exists "receipt files read" on storage.objects;
drop policy if exists "receipt files add" on storage.objects;
drop policy if exists "receipt files delete" on storage.objects;
create policy "receipt files read" on storage.objects for select
  using (bucket_id = 'receipts' and (is_admin() or (storage.foldername(name))[1] = auth.uid()::text));
create policy "receipt files add" on storage.objects for insert
  with check (bucket_id = 'receipts' and is_active_user() and (storage.foldername(name))[1] = auth.uid()::text);
create policy "receipt files delete" on storage.objects for delete
  using (bucket_id = 'receipts' and (is_admin() or (storage.foldername(name))[1] = auth.uid()::text));

-- ---------------------------------------------------------------------
-- Morning summary: every day at 7 AM Arizona time (14:00 UTC), ask the
-- receipt-digest Edge Function to email yesterday's receipts. The key
-- below must match the function's DIGEST_KEY secret (docs/SETUP.md).
-- Replace PASTE-THE-SAME-KEY-HERE before running this part.
-- ---------------------------------------------------------------------
-- create extension if not exists pg_cron;
-- create extension if not exists pg_net;
-- select vault.create_secret('PASTE-THE-SAME-KEY-HERE', 'receipt_digest_key');
-- select cron.schedule('receipt-digest', '0 14 * * *', $cron$
--   select net.http_post(
--     url := 'https://YOUR-PROJECT.supabase.co/functions/v1/receipt-digest',
--     headers := jsonb_build_object('Content-Type', 'application/json',
--       'x-digest-key', (select decrypted_secret from vault.decrypted_secrets where name = 'receipt_digest_key')),
--     body := '{}'::jsonb
--   );
-- $cron$);

-- Lets the receipt-digest function check the cron job's key against the
-- vault, so the key lives in one place. Only the server can call it.
create or replace function public.receipt_digest_key_ok(p_key text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'receipt_digest_key' and decrypted_secret = p_key);
$$;
revoke all on function public.receipt_digest_key_ok(text) from public, anon, authenticated;
grant execute on function public.receipt_digest_key_ok(text) to service_role;

-- The email functions read receipts, settings, clients and names with the
-- server key, which this project doesn't grant by default.
grant select on public.receipts, public.clients, public.profiles to service_role;
grant select, update on public.receipt_settings to service_role;
