-- =====================================================================
-- 11. Split a receipt between clients, and a note for invoicing
-- A split receipt is saved as one row per client. The rows share the
-- photo, a split_group id and the receipt's full total (split_total).
-- Marking one part complete in QuickBooks (or setting it aside as a
-- duplicate) does the same to the other parts. Billing stays per client.
-- Safe to run more than once.
-- =====================================================================

alter table public.receipts add column if not exists split_group uuid;
alter table public.receipts add column if not exists split_total numeric(10,2);
alter table public.receipts add column if not exists invoice_note text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'receipts_invoice_note_len') then
    alter table public.receipts add constraint receipts_invoice_note_len check (invoice_note is null or char_length(invoice_note) <= 500);
  end if;
end $$;
create index if not exists receipts_split_group on public.receipts (split_group) where split_group is not null;

-- Keeps the parts of a split receipt in step for QuickBooks status
create or replace function public.sync_receipt_split() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if pg_trigger_depth() > 1 or new.split_group is null then return null; end if;
  if new.status is distinct from old.status then
    update receipts set status = new.status,
      qb_entered_at = case when new.status = 'entered' then coalesce(qb_entered_at, new.qb_entered_at) else null end,
      duplicate_of = case when new.status = 'duplicate' then new.duplicate_of else null end
    where split_group = new.split_group and id <> new.id and status is distinct from new.status;
  end if;
  return null;
end $$;

do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'receipts_split_sync') then
    create trigger receipts_split_sync after update of status on public.receipts
      for each row execute function public.sync_receipt_split();
  end if;
end $$;
