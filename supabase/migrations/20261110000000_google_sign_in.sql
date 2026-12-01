-- "Continue with Google": linked sign-in identities, and the short-lived record
-- of a verified Google sign-in waiting for business setup or proof of an existing
-- account. Nothing existing changes. Safe to re-run.

create table if not exists public.external_identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  provider text not null check (provider in ('google')),
  -- The provider's stable subject identifier. Emails can change; this doesn't.
  subject text not null,
  email text not null,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  unique (provider, subject),
  unique (user_id, provider)
);

create table if not exists public.pending_identities (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  purpose text not null check (purpose in ('setup','link')),
  provider text not null check (provider in ('google')),
  subject text not null,
  email text not null,
  name text not null,
  next text not null,
  audience text not null check (audience in ('customer','admin')),
  link_user_id uuid references public.users(id) on delete cascade,
  proof_token_hash text,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists pending_identities_subject_idx on public.pending_identities (provider, subject);
create index if not exists pending_identities_expires_idx on public.pending_identities (expires_at);

-- Deny-all like every other table: only the server (service role) uses them.
alter table public.external_identities enable row level security;
alter table public.pending_identities enable row level security;

-- One account per Google identity, created all at once: the user, the identity
-- and (when p_company is given) a company with this user as owner. Repeat or
-- simultaneous calls return the existing account and never create a second company.
create or replace function public.create_google_account(p_subject text, p_email text, p_name text, p_company text, p_settings jsonb)
returns table (out_outcome text, out_user_id uuid, out_org_id uuid)
language plpgsql
as $$
declare
  v_user uuid;
  v_org uuid;
begin
  select i.user_id into v_user from public.external_identities i where i.provider = 'google' and i.subject = p_subject;
  if v_user is not null then
    return query select 'existing'::text, v_user, null::uuid;
    return;
  end if;
  if exists (select 1 from public.users u where u.email = p_email) then
    return query select 'email_taken'::text, null::uuid, null::uuid;
    return;
  end if;

  insert into public.users (email, name, password_hash, is_platform_admin, email_verified_at, last_login_at)
  values (p_email, p_name, null, false, null, null)
  returning id into v_user;
  if p_company is not null then
    insert into public.workspaces (name, plan, subscription_status, trial_ends_at, settings)
    values (p_company, 'trial', 'trialing', null, p_settings)
    returning id into v_org;
    insert into public.memberships (org_id, user_id, role) values (v_org, v_user, 'owner');
  end if;
  insert into public.external_identities (user_id, provider, subject, email) values (v_user, 'google', p_subject, p_email);
  return query select 'created'::text, v_user, v_org;
exception when unique_violation then
  -- Another request got there first; everything above was rolled back.
  select i.user_id into v_user from public.external_identities i where i.provider = 'google' and i.subject = p_subject;
  if v_user is not null then
    return query select 'existing'::text, v_user, null::uuid;
  else
    return query select 'email_taken'::text, null::uuid, null::uuid;
  end if;
end;
$$;

revoke execute on function public.create_google_account(text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.create_google_account(text, text, text, text, jsonb) to service_role;

-- Connect Google after someone proved both the Google account and the mailbox. If
-- the address was never confirmed, whoever set the password or holds a session may
-- not own it, so their access ends in the same transaction. All of it or none of it:
-- a refused link or a failure leaves the account exactly as it was.
create or replace function public.claim_account_with_google(p_user_id uuid, p_subject text, p_email text)
returns boolean
language plpgsql
as $$
declare
  v_unconfirmed boolean;
begin
  select u.email_verified_at is null into v_unconfirmed from public.users u where u.id = p_user_id for update;
  if not found then
    return false;
  end if;
  insert into public.external_identities (user_id, provider, subject, email) values (p_user_id, 'google', p_subject, p_email);
  if v_unconfirmed then
    delete from public.sessions where user_id = p_user_id;
    update public.login_tokens set used_at = now() where user_id = p_user_id and used_at is null;
    update public.users set password_hash = null, email_verified_at = now() where id = p_user_id;
  end if;
  return true;
exception when unique_violation then
  return false;
end;
$$;

revoke execute on function public.claim_account_with_google(uuid, text, text) from public, anon, authenticated;
grant execute on function public.claim_account_with_google(uuid, text, text) to service_role;
