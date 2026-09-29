-- Platform-admin access, admin audit log and verified emails.
-- Access = a non-revoked grant for the email AND users.email_verified_at set
-- (proved by a link that was actually emailed). Checked on every request, so
-- revoking takes effect for existing sessions. RLS stays deny-all: only the
-- server (service role) reads these tables.

alter table public.users add column if not exists email_verified_at timestamptz;

alter table public.login_tokens add column if not exists purpose text not null default 'login'
  check (purpose in ('login','verify_email'));
alter table public.login_tokens add column if not exists email_delivered boolean not null default false;

create table if not exists public.platform_admins (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  user_id uuid references public.users(id) on delete set null,
  status text not null default 'pending' check (status in ('pending','active','revoked')),
  granted_by text,
  granted_at timestamptz not null default now(),
  activated_at timestamptz,
  revoked_at timestamptz,
  revoked_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.admin_audit (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid,
  admin_email text not null,
  action text not null,
  target_type text not null,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists admin_audit_time_idx on public.admin_audit(created_at desc);

-- Development/test email transport only (EMAIL_TRANSPORT=outbox is refused when Supabase is configured).
create table if not exists public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  "to" text not null,
  subject text not null,
  link text not null,
  created_at timestamptz not null default now()
);

alter table public.platform_admins enable row level security;
alter table public.admin_audit enable row level security;
alter table public.email_outbox enable row level security;
