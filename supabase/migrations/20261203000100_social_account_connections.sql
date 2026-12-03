-- Per-user social OAuth connections. OAuth tokens are encrypted in the Edge Function before storage.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create table if not exists private.social_oauth_states (
  state_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('facebook','tiktok','youtube')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
alter table private.social_oauth_states enable row level security;
revoke all on private.social_oauth_states from public, anon, authenticated;
grant all on private.social_oauth_states to service_role;

create table if not exists private.social_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('facebook','instagram','tiktok','youtube')),
  provider_account_id text not null,
  account_name text not null,
  account_type text not null default 'profile',
  parent_account_id text,
  access_token_ciphertext text not null,
  refresh_token_ciphertext text,
  token_expires_at timestamptz,
  scopes text[] not null default '{}',
  metadata jsonb not null default '{}'::jsonb,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider, provider_account_id)
);
create index if not exists social_connections_user_provider_idx on private.social_connections(user_id, provider);
alter table private.social_connections enable row level security;
revoke all on private.social_connections from public, anon, authenticated;
grant all on private.social_connections to service_role;

alter table private.social_oauth_states set schema public;
alter table private.social_connections set schema public;
revoke all on public.social_oauth_states from public, anon, authenticated;
revoke all on public.social_connections from public, anon, authenticated;
grant all on public.social_oauth_states to service_role;
grant all on public.social_connections to service_role;
comment on table public.social_connections is 'Per-user social profile connections. Access tokens are encrypted by the social-oauth Edge Function. Only service_role may access this table.';
comment on table public.social_oauth_states is 'Short-lived, single-use OAuth state records. Only service_role may access this table.';
