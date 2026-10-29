-- Short leases that coordinate billing changes (plan switches, checkout) across
-- server instances: only one holder per key at a time; an expired lease (a
-- crashed server) can be taken over. Safe to re-run.

create table if not exists public.billing_locks (
  key text primary key,
  holder text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- Deny-all like every other table: only the server (service role) uses it.
alter table public.billing_locks enable row level security;

-- Take the lease if it's free or expired; true if this holder now has it.
create or replace function public.acquire_billing_lock(p_key text, p_holder text, p_ttl_seconds integer)
returns boolean
language plpgsql
as $$
declare
  v_holder text;
begin
  insert into public.billing_locks as l (key, holder, expires_at)
  values (p_key, p_holder, now() + make_interval(secs => p_ttl_seconds))
  on conflict (key) do update
    set holder = excluded.holder, expires_at = excluded.expires_at, created_at = now()
    where l.expires_at < now() or l.holder = excluded.holder
  returning holder into v_holder;
  return coalesce(v_holder = p_holder, false);
end;
$$;

-- Release only a lease this holder still has.
create or replace function public.release_billing_lock(p_key text, p_holder text)
returns void
language sql
as $$
  delete from public.billing_locks where key = p_key and holder = p_holder;
$$;

revoke execute on function public.acquire_billing_lock(text, text, integer) from public, anon, authenticated;
revoke execute on function public.release_billing_lock(text, text) from public, anon, authenticated;
grant execute on function public.acquire_billing_lock(text, text, integer) to service_role;
grant execute on function public.release_billing_lock(text, text) to service_role;
