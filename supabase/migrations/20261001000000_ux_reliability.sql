-- UX & reliability pass: room/location, draft prices, analysis photo
-- selection, pricing freshness, approval records, stable comparable refs,
-- idempotent photo uploads and run evidence snapshots.

alter table public.items
  add column if not exists ai_stage text check (ai_stage in ('queued','reading_photos','finding_comparables','pricing')),
  add column if not exists analysis_photo_ids jsonb,
  add column if not exists analyzed_photo_ids jsonb not null default '[]'::jsonb,
  add column if not exists location text,
  add column if not exists pricing_fingerprint text,
  add column if not exists pricing_inputs jsonb,
  add column if not exists draft_price numeric(12,2),
  add column if not exists approval_record jsonb;

create index if not exists items_location_idx on public.items(sale_id, location);

-- Photos: client-supplied order hints can exceed int range (timestamp based).
alter table public.item_photos alter column position type bigint;
alter table public.item_photos add column if not exists client_upload_id text;
create unique index if not exists item_photos_upload_idx on public.item_photos(item_id, client_upload_id) where client_upload_id is not null;

-- Enforce the per-item photo limit even under concurrent uploads.
create or replace function public.enforce_photo_limit() returns trigger language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtext(new.item_id::text));
  if (select count(*) from public.item_photos where item_id = new.item_id) >= 24 then
    raise exception 'photo limit reached' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists item_photos_limit on public.item_photos;
create trigger item_photos_limit before insert on public.item_photos for each row execute function public.enforce_photo_limit();

-- Comparables: stable per-item reference numbers (C1, C2, …).
alter table public.comparables add column if not exists ref_number integer;
with numbered as (
  select id, row_number() over (partition by item_id order by created_at) as n from public.comparables
)
update public.comparables c set ref_number = numbered.n from numbered where c.id = numbered.id and c.ref_number is null;
alter table public.comparables alter column ref_number set not null;

-- Pricing runs keep a copy of the evidence they were based on.
alter table public.pricing_runs
  add column if not exists input_fingerprint text,
  add column if not exists evidence jsonb not null default '[]'::jsonb;
