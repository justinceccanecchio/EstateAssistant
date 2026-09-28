-- EstateAssistant initial schema
-- All privileged access goes through the server with the service-role key.
-- RLS is enabled on every table with NO public policies, so the anon key
-- cannot read or write anything. When auth is added, add policies based on
-- workspace_members (sketched at the bottom of this file).

create extension if not exists "pgcrypto";

-- Workspaces -------------------------------------------------------------
create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Sales ------------------------------------------------------------------
create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  address text,
  city text,
  state text,
  zip text,
  start_date date,
  end_date date,
  notes text,
  status text not null default 'active' check (status in ('active','completed','archived')),
  is_demo boolean not null default false,
  next_item_number integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sales_workspace_idx on public.sales(workspace_id, updated_at desc);

-- Items (a sellable lot: one object or a group sold together) ------------
create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  item_number integer not null,
  client_request_id text,
  status text not null default 'draft'
    check (status in ('draft','analyzing','needs_review','ready','approved','error')),
  ai_status text not null default 'idle' check (ai_status in ('idle','queued','running','succeeded','failed')),
  ai_error text,
  current_analysis_run_id uuid,
  analysis_started_at timestamptz,
  ai_completed_at timestamptz,

  quick_label text,
  title text,
  category text,
  description text,
  brand text,
  model text,
  material text,
  dimensions text,
  condition text not null default 'unknown'
    check (condition in ('new','excellent','good','fair','poor','for_parts','unknown')),
  condition_notes text,
  functional_status text not null default 'unknown'
    check (functional_status in ('working','not_working','untested','unknown','not_applicable')),
  quantity integer not null default 1 check (quantity >= 1),
  is_group boolean not null default false,
  operator_notes text,
  ai_notes text,

  identification_evidence jsonb not null default '[]'::jsonb,
  visible_identifiers jsonb not null default '[]'::jsonb,
  missing_information jsonb not null default '[]'::jsonb,
  search_terms jsonb not null default '[]'::jsonb,
  field_basis jsonb not null default '{}'::jsonb,
  field_sources jsonb not null default '{}'::jsonb,
  specialist_review boolean not null default false,
  specialist_review_reason text,
  ai_draft jsonb,

  suggested_low numeric(12,2),
  suggested_high numeric(12,2),
  suggested_tag_price numeric(12,2),
  evidence_quality text check (evidence_quality in ('strong','moderate','weak','insufficient')),
  pricing_rationale text,
  pricing_warnings jsonb not null default '[]'::jsonb,
  latest_pricing_run_id uuid,

  approved_price numeric(12,2),
  approved_at timestamptz,
  ai_price_at_approval numeric(12,2),
  price_changed_by_operator boolean,
  edit_count integer not null default 0,

  primary_photo_id uuid,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (sale_id, item_number),
  unique (sale_id, client_request_id)
);
create index if not exists items_sale_idx on public.items(sale_id, item_number);
create index if not exists items_workspace_idx on public.items(workspace_id);

-- Photos -----------------------------------------------------------------
create table if not exists public.item_photos (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  storage_path text not null,
  thumb_path text,
  content_type text not null,
  width integer,
  height integer,
  size_bytes integer,
  position integer not null default 0,
  original_filename text,
  created_at timestamptz not null default now()
);
create index if not exists item_photos_item_idx on public.item_photos(item_id, position);

-- Comparables: asking vs sold is an explicit column, never inferred -------
create table if not exists public.comparables (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items(id) on delete cascade,
  source_name text not null,
  source_type text not null check (source_type in ('manual','ebay','web_search','demo_fixture')),
  retrieval_method text not null,
  title text not null,
  url text,
  image_url text,
  price_type text not null check (price_type in ('asking','sold','unknown')),
  price numeric(12,2),
  currency text not null default 'USD',
  shipping numeric(12,2),
  buyer_premium numeric(12,2),
  location text,
  sale_date date,
  condition text,
  notes text,
  verified boolean not null default false,
  match_score numeric(4,3),
  included boolean not null default true,
  external_id text,
  created_at timestamptz not null default now()
);
create index if not exists comparables_item_idx on public.comparables(item_id);

-- AI process records -----------------------------------------------------
create table if not exists public.ai_analysis_runs (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items(id) on delete cascade,
  operation text not null default 'item_analysis',
  provider text not null,
  model text not null,
  prompt_version text not null,
  status text not null check (status in ('running','succeeded','failed')),
  input_summary jsonb not null default '{}'::jsonb,
  output jsonb,
  error text,
  error_code text,
  latency_ms integer,
  input_tokens integer,
  output_tokens integer,
  estimated_cost_usd numeric(10,5),
  started_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists ai_analysis_runs_item_idx on public.ai_analysis_runs(item_id, started_at desc);

create table if not exists public.pricing_runs (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items(id) on delete cascade,
  provider text not null,
  model text,
  prompt_version text not null,
  status text not null check (status in ('succeeded','failed')),
  comparable_ids jsonb not null default '[]'::jsonb,
  output jsonb,
  error text,
  latency_ms integer,
  input_tokens integer,
  output_tokens integer,
  estimated_cost_usd numeric(10,5),
  created_at timestamptz not null default now()
);
create index if not exists pricing_runs_item_idx on public.pricing_runs(item_id, created_at desc);

-- History ----------------------------------------------------------------
create table if not exists public.item_revisions (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items(id) on delete cascade,
  field text not null,
  old_value jsonb,
  new_value jsonb,
  source text not null,
  created_at timestamptz not null default now()
);
create index if not exists item_revisions_item_idx on public.item_revisions(item_id, created_at desc);

create table if not exists public.activity_log (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  sale_id uuid references public.sales(id) on delete cascade,
  item_id uuid references public.items(id) on delete cascade,
  type text not null,
  message text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists activity_sale_idx on public.activity_log(sale_id, created_at desc);
create index if not exists activity_item_idx on public.activity_log(item_id, created_at desc);

create table if not exists public.exports (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  type text not null,
  item_count integer not null default 0,
  created_at timestamptz not null default now()
);

-- updated_at triggers ----------------------------------------------------
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists sales_touch on public.sales;
create trigger sales_touch before update on public.sales for each row execute function public.touch_updated_at();
drop trigger if exists items_touch on public.items;
create trigger items_touch before update on public.items for each row execute function public.touch_updated_at();

-- Atomic, idempotent item creation ---------------------------------------
-- Returns {"item": <row>, "created": bool}. A repeated client_request_id
-- returns the existing item instead of creating a duplicate.
create or replace function public.create_item(
  p_sale_id uuid,
  p_workspace_id uuid,
  p_client_request_id text,
  p_quick_label text default null,
  p_operator_notes text default null,
  p_quantity integer default 1,
  p_is_demo boolean default false
) returns jsonb language plpgsql as $$
declare
  v_existing public.items;
  v_number integer;
  v_item public.items;
begin
  if p_client_request_id is not null then
    select * into v_existing from public.items
      where sale_id = p_sale_id and client_request_id = p_client_request_id;
    if found then
      return jsonb_build_object('item', to_jsonb(v_existing), 'created', false);
    end if;
  end if;

  update public.sales set next_item_number = next_item_number + 1, updated_at = now()
    where id = p_sale_id and workspace_id = p_workspace_id
    returning next_item_number - 1 into v_number;
  if v_number is null then
    raise exception 'sale not found' using errcode = 'P0002';
  end if;

  insert into public.items (sale_id, workspace_id, item_number, client_request_id, quick_label,
                            operator_notes, quantity, is_group, is_demo)
  values (p_sale_id, p_workspace_id, v_number, p_client_request_id, p_quick_label,
          p_operator_notes, coalesce(p_quantity, 1), coalesce(p_quantity, 1) > 1, coalesce(p_is_demo, false))
  on conflict (sale_id, client_request_id) do nothing
  returning * into v_item;

  if v_item.id is null then
    select * into v_item from public.items where sale_id = p_sale_id and client_request_id = p_client_request_id;
    return jsonb_build_object('item', to_jsonb(v_item), 'created', false);
  end if;
  return jsonb_build_object('item', to_jsonb(v_item), 'created', true);
end $$;

-- Row level security: locked down until auth exists ---------------------
alter table public.workspaces enable row level security;
alter table public.sales enable row level security;
alter table public.items enable row level security;
alter table public.item_photos enable row level security;
alter table public.comparables enable row level security;
alter table public.ai_analysis_runs enable row level security;
alter table public.pricing_runs enable row level security;
alter table public.item_revisions enable row level security;
alter table public.activity_log enable row level security;
alter table public.exports enable row level security;

-- Private storage bucket for item photos (served through /api/photos).
insert into storage.buckets (id, name, public)
values ('item-photos', 'item-photos', false)
on conflict (id) do nothing;

-- Future auth (not active):
-- create table public.workspace_members (
--   workspace_id uuid references public.workspaces(id) on delete cascade,
--   user_id uuid references auth.users(id) on delete cascade,
--   role text not null default 'operator',
--   primary key (workspace_id, user_id)
-- );
-- create policy "members read sales" on public.sales for select
--   using (workspace_id in (select workspace_id from public.workspace_members where user_id = auth.uid()));
