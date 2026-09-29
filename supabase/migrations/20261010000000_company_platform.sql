-- EstateAssistant for estate-sale companies: accounts, plans, estimates,
-- sale-day selling, leftovers, bulk import and a durable analysis queue.
--
-- Access model: the Next.js server authenticates users itself (session
-- cookies, see src/lib/auth) and talks to Postgres with the service-role key,
-- scoping every query to the signed-in user's company. RLS stays enabled
-- with NO policies on every table, so the anon/authenticated keys can read
-- or write nothing directly.

-- Companies ---------------------------------------------------------------
alter table public.workspaces
  add column if not exists plan text not null default 'trial' check (plan in ('trial','professional','business','enterprise')),
  add column if not exists subscription_status text not null default 'trialing'
    check (subscription_status in ('trialing','active','past_due','canceled','incomplete')),
  add column if not exists trial_ends_at timestamptz,
  add column if not exists current_period_start timestamptz,
  add column if not exists current_period_end timestamptz,
  add column if not exists stripe_customer_id text,
  add column if not exists stripe_subscription_id text,
  add column if not exists overage_allowed boolean not null default false,
  add column if not exists is_demo boolean not null default false,
  add column if not exists logo_path text;
create unique index if not exists workspaces_stripe_customer_idx on public.workspaces(stripe_customer_id) where stripe_customer_id is not null;

-- Sales ---------------------------------------------------------------------
alter table public.sales
  add column if not exists mode text not null default 'full' check (mode in ('full','walkthrough')),
  add column if not exists client_name text,
  add column if not exists commission_pct numeric(5,2) check (commission_pct is null or (commission_pct >= 0 and commission_pct <= 100)),
  add column if not exists fees jsonb not null default '[]'::jsonb,
  add column if not exists assumptions jsonb,
  add column if not exists analysis_paused boolean not null default false,
  add column if not exists room_assignments jsonb not null default '{}'::jsonb,
  add column if not exists report_settings jsonb;

-- Items ---------------------------------------------------------------------
alter table public.items
  add column if not exists represents_count integer not null default 1 check (represents_count >= 1),
  add column if not exists assigned_to uuid,
  add column if not exists sell_status text not null default 'available'
    check (sell_status in ('available','held','sold','partially_sold','bulk_lot','bought_out','donated','consigned')),
  add column if not exists quantity_sold integer not null default 0,
  add column if not exists hold jsonb,
  add column if not exists bulk_lot_id uuid,
  add column if not exists editing_by uuid,
  add column if not exists editing_at timestamptz;
create index if not exists items_sale_status_idx on public.items(sale_id, status);
create index if not exists items_sell_status_idx on public.items(sale_id, sell_status);

alter table public.comparables drop constraint if exists comparables_source_type_check;
alter table public.comparables add constraint comparables_source_type_check
  check (source_type in ('manual','ebay','web_search','demo_fixture','company_history'));

-- Accounts --------------------------------------------------------------------
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  name text not null,
  password_hash text,
  is_platform_admin boolean not null default false,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);

create table if not exists public.memberships (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  role text not null check (role in ('owner','admin','pricer','staff')),
  created_at timestamptz not null default now(),
  unique (org_id, user_id)
);

create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  user_id uuid not null references public.users(id) on delete cascade,
  org_id uuid not null references public.workspaces(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin','pricer','staff')),
  token_hash text not null unique,
  invited_by uuid references public.users(id) on delete set null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.login_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

-- Usage & queue -------------------------------------------------------------------
create table if not exists public.usage_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.workspaces(id) on delete cascade,
  kind text not null check (kind in ('item_analysis','pricing')),
  sale_id uuid,
  item_id uuid,
  billable boolean not null default false,
  input_tokens integer,
  output_tokens integer,
  cost_usd numeric(10,5),
  created_at timestamptz not null default now()
);
create index if not exists usage_org_time_idx on public.usage_events(org_id, created_at);

create table if not exists public.analysis_jobs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.workspaces(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  item_id uuid not null references public.items(id) on delete cascade,
  status text not null check (status in ('queued','running','succeeded','failed','canceled')),
  run_id uuid,
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  run_after timestamptz not null default now(),
  locked_until timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists analysis_jobs_runnable_idx on public.analysis_jobs(status, run_after);
create index if not exists analysis_jobs_sale_idx on public.analysis_jobs(sale_id, status);
-- At most one active job per item.
create unique index if not exists analysis_jobs_one_active_idx on public.analysis_jobs(item_id) where status in ('queued','running');

create or replace function public.claim_next_job(p_now timestamptz, p_lease_until timestamptz, p_limits jsonb, p_default_limit integer)
returns setof public.analysis_jobs language plpgsql as $$
declare
  j public.analysis_jobs;
  running integer;
begin
  for j in
    select aj.* from public.analysis_jobs aj
    join public.sales s on s.id = aj.sale_id
    where not s.analysis_paused
      and ((aj.status = 'queued' and aj.run_after <= p_now) or (aj.status = 'running' and aj.locked_until <= p_now))
    order by aj.created_at
    limit 50
    for update of aj skip locked
  loop
    select count(*) into running from public.analysis_jobs r
      where r.org_id = j.org_id and r.status = 'running' and r.locked_until > p_now;
    if running < coalesce((p_limits ->> j.org_id::text)::integer, p_default_limit) then
      update public.analysis_jobs
        set status = 'running', locked_until = p_lease_until, attempts = attempts + 1, updated_at = p_now
        where id = j.id
        returning * into j;
      return next j;
      return;
    end if;
  end loop;
end $$;

create or replace function public.reserve_item_numbers(p_sale_id uuid, p_workspace_id uuid, p_count integer)
returns integer language plpgsql as $$
declare v_start integer;
begin
  update public.sales set next_item_number = next_item_number + p_count, updated_at = now()
    where id = p_sale_id and workspace_id = p_workspace_id
    returning next_item_number - p_count into v_start;
  if v_start is null then raise exception 'sale not found' using errcode = 'P0002'; end if;
  return v_start;
end $$;

-- Sale-day selling & leftovers ----------------------------------------------------
create table if not exists public.item_sales (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.workspaces(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  item_id uuid not null references public.items(id) on delete cascade,
  quantity integer not null check (quantity >= 1),
  list_price numeric(12,2) not null,
  sold_price numeric(12,2) not null check (sold_price >= 0),
  discount_pct numeric(5,2) not null default 0,
  payment_method text not null check (payment_method in ('cash','card','other')),
  sale_day integer not null default 1,
  sold_by uuid references public.users(id) on delete set null,
  sold_at timestamptz not null default now(),
  voided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists item_sales_sale_idx on public.item_sales(sale_id);
create index if not exists item_sales_org_idx on public.item_sales(org_id, sold_at);

create table if not exists public.bulk_lots (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.workspaces(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  name text not null,
  item_ids jsonb not null default '[]'::jsonb,
  disposition text not null check (disposition in ('bulk_sale','buyout','donation','consignment')),
  buyer text,
  amount numeric(12,2),
  status text not null default 'open' check (status in ('open','closed')),
  notes text,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);

-- Bulk import staging & walkthrough ----------------------------------------------------
create table if not exists public.import_photos (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.workspaces(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  batch_id text not null,
  storage_path text not null,
  thumb_path text not null,
  width integer,
  height integer,
  taken_at timestamptz,
  client_modified_at timestamptz,
  original_filename text,
  client_upload_id text,
  sort_key double precision not null default 0,
  item_id uuid,
  created_at timestamptz not null default now(),
  unique (sale_id, client_upload_id)
);
create index if not exists import_photos_batch_idx on public.import_photos(sale_id, batch_id);

create table if not exists public.rough_entries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.workspaces(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  room text,
  category text,
  description text not null,
  count integer not null check (count >= 1),
  low_each numeric(12,2) not null,
  high_each numeric(12,2) not null,
  created_at timestamptz not null default now()
);

create table if not exists public.demo_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  company text not null,
  phone text,
  sales_per_year text,
  message text,
  created_at timestamptz not null default now()
);

alter table public.users enable row level security;
alter table public.memberships enable row level security;
alter table public.sessions enable row level security;
alter table public.invites enable row level security;
alter table public.login_tokens enable row level security;
alter table public.usage_events enable row level security;
alter table public.analysis_jobs enable row level security;
alter table public.item_sales enable row level security;
alter table public.bulk_lots enable row level security;
alter table public.import_photos enable row level security;
alter table public.rough_entries enable row level security;
alter table public.demo_requests enable row level security;
