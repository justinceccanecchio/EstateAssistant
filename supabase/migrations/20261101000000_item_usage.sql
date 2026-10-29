-- Per-item pricing foundation.
-- Every real business gets its first 100 successfully analyzed items free,
-- once; afterwards it chooses pay-per-item or unlimited. One row per item
-- that has used (or reserved) allowance. Safe to re-run.

-- New plan choices; earlier plan ids stay valid for existing records.
alter table public.workspaces drop constraint if exists workspaces_plan_check;
alter table public.workspaces add constraint workspaces_plan_check
  check (plan in ('trial','per_item','unlimited','professional','business','enterprise'));

create table if not exists public.item_usage (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.workspaces(id) on delete cascade,
  -- No foreign key: deleting an item keeps its row, so the allowance isn't given back.
  item_id uuid not null,
  sale_id uuid,
  status text not null check (status in ('reserved','counted')),
  charge text not null check (charge in ('free','per_item','unlimited','legacy')),
  reserved_at timestamptz not null default now(),
  counted_at timestamptz,
  -- Pay-per-item usage sent to Stripe's meter (null until reported; retried until it is).
  stripe_reported_at timestamptz,
  created_at timestamptz not null default now(),
  constraint item_usage_org_item_key unique (org_id, item_id)
);
create index if not exists item_usage_org_charge_idx on public.item_usage(org_id, charge);
create index if not exists item_usage_reserved_idx on public.item_usage(org_id, reserved_at) where status = 'reserved';
create index if not exists item_usage_unreported_idx on public.item_usage(counted_at) where charge = 'per_item' and status = 'counted' and stripe_reported_at is null;

-- Deny-all like every other table: only the server (service role) reads or writes.
alter table public.item_usage enable row level security;

-- Reserve allowance for items about to be analyzed. Locks the company row,
-- so simultaneous requests (any server) reserve one at a time and can never
-- exceed the free items or count an item twice. Outcome per item, in order:
-- 'existing' (already reserved or counted), 'free', 'paid', or 'blocked'.
create or replace function public.reserve_item_usage(
  p_org uuid,
  p_items jsonb,
  p_free_limit integer,
  p_paid_charge text,
  p_stale_before timestamptz
) returns table (out_item_id uuid, out_outcome text)
language plpgsql
as $$
declare
  v_free_used integer;
  v_entry record;
  v_charge text;
begin
  perform 1 from public.workspaces where id = p_org for update;
  if not found then
    raise exception 'company % not found', p_org;
  end if;

  -- Release reservations left behind by work that ended without finishing.
  delete from public.item_usage u
  where u.org_id = p_org
    and u.status = 'reserved'
    and u.reserved_at < p_stale_before
    and not exists (
      select 1 from public.analysis_jobs j
      where j.item_id = u.item_id and j.status in ('queued', 'running')
    );

  select count(*) into v_free_used from public.item_usage u where u.org_id = p_org and u.charge = 'free';

  for v_entry in
    select (e->>'item_id')::uuid as iid, nullif(e->>'sale_id', '')::uuid as sid
    from jsonb_array_elements(p_items) with ordinality as x(e, n)
    order by n
  loop
    out_item_id := v_entry.iid;
    if exists (select 1 from public.item_usage u where u.org_id = p_org and u.item_id = v_entry.iid) then
      out_outcome := 'existing';
    else
      v_charge := case when v_free_used < p_free_limit then 'free' else p_paid_charge end;
      if v_charge is null then
        out_outcome := 'blocked';
      else
        insert into public.item_usage (org_id, item_id, sale_id, status, charge)
        values (p_org, v_entry.iid, v_entry.sid, 'reserved', v_charge);
        if v_charge = 'free' then
          v_free_used := v_free_used + 1;
          out_outcome := 'free';
        else
          out_outcome := 'paid';
        end if;
      end if;
    end if;
    return next;
  end loop;
end;
$$;

-- Only the server calls this.
revoke execute on function public.reserve_item_usage(uuid, jsonb, integer, text, timestamptz) from public, anon, authenticated;
grant execute on function public.reserve_item_usage(uuid, jsonb, integer, text, timestamptz) to service_role;

-- Carry existing usage over (never reset, never charged). Each item a real
-- business already had successfully analyzed by real AI counts once, in the
-- order first analyzed: the first 100 as free items, any beyond as 'legacy'.
-- Demo companies and test-analyzer runs are excluded. Deleted items still
-- count through their usage records. Mirrors src/lib/db/item-usage-backfill.ts.
with real_success as (
  select r.item_id, i.workspace_id as org_id, i.sale_id, min(coalesce(r.completed_at, r.started_at)) as at
  from public.ai_analysis_runs r
  join public.items i on i.id = r.item_id
  join public.workspaces w on w.id = i.workspace_id and not w.is_demo
  where r.operation = 'item_analysis' and r.status = 'succeeded'
    and r.provider not in ('mock', 'demo_fixture', 'rules', 'ai_estimate')
  group by r.item_id, i.workspace_id, i.sale_id
),
from_events as (
  select e.item_id, e.org_id, (array_agg(e.sale_id order by e.created_at))[1] as sale_id, min(e.created_at) as at
  from public.usage_events e
  join public.workspaces w on w.id = e.org_id and not w.is_demo
  where e.kind = 'item_analysis' and e.billable and e.item_id is not null
    -- An item that still exists counts only with a real successful analysis.
    and (not exists (select 1 from public.items i where i.id = e.item_id)
         or exists (select 1 from real_success s where s.item_id = e.item_id))
  group by e.item_id, e.org_id
),
candidates as (
  select org_id, item_id, (array_agg(sale_id order by at))[1] as sale_id, min(at) as at
  from (select org_id, item_id, sale_id, at from real_success union all select org_id, item_id, sale_id, at from from_events) c
  group by org_id, item_id
),
ranked as (
  select c.*,
    row_number() over (partition by c.org_id order by c.at, c.item_id)
      + coalesce((select count(*) from public.item_usage u where u.org_id = c.org_id and u.charge = 'free'), 0) as n
  from candidates c
  where not exists (select 1 from public.item_usage u where u.org_id = c.org_id and u.item_id = c.item_id)
)
insert into public.item_usage (org_id, item_id, sale_id, status, charge, reserved_at, counted_at)
select org_id, item_id, sale_id, 'counted', case when n <= 100 then 'free' else 'legacy' end, at, at
from ranked
on conflict (org_id, item_id) do nothing;
