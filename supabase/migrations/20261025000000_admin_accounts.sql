-- Platform-admin accounts without a customer company, and password reset links.
alter table public.sessions alter column org_id drop not null;

alter table public.login_tokens drop constraint if exists login_tokens_purpose_check;
alter table public.login_tokens add constraint login_tokens_purpose_check
  check (purpose in ('login','verify_email','reset_password'));
