alter table private.social_oauth_states set schema public;
alter table private.social_connections set schema public;
revoke all on public.social_oauth_states from public, anon, authenticated;
revoke all on public.social_connections from public, anon, authenticated;
grant all on public.social_oauth_states to service_role;
grant all on public.social_connections to service_role;
comment on table public.social_connections is 'Per-user social profile connections. Access tokens are encrypted by the social-oauth Edge Function. Only service_role may access this table.';
comment on table public.social_oauth_states is 'Short-lived, single-use OAuth state records. Only service_role may access this table.';
