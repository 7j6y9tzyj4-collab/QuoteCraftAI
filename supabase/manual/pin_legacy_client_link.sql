-- Manual, owner-confirmed pinning of an OLD client-portal link (created before clientId existed) to ONE client.
-- The app never does this automatically (no matching by name). Use it when a client says their old link stopped working.
-- Run as one transaction; it changes exactly one row or nothing. Nothing is deleted.
--   :token     — the link token from the URL /q/<token>
--   :client_id — the id of the client (user_clients.id) the owner confirms this link belongs to
select set_config('qm.client_id', :'client_id', false), set_config('qm.token', :'token', false);  -- psql variables are not substituted inside DO $$ … $$
begin;
do $$
declare t uuid := current_setting('qm.token')::uuid; c uuid := current_setting('qm.client_id')::uuid; q shared_quotes; cl user_clients; n int;
begin
  select * into q from shared_quotes where token = t for update;
  if not found then raise exception 'link not found'; end if;
  if coalesce(q.data->>'kind','') <> 'client' then raise exception 'not a client-portal link'; end if;
  if q.data ? 'clientId' then raise exception 'link is already pinned to %', q.data->>'clientId'; end if;
  select * into cl from user_clients where id = c;
  if not found then raise exception 'client not found'; end if;
  if cl.user_id <> q.user_id then raise exception 'client belongs to another account'; end if;
  update shared_quotes set data = data || jsonb_build_object('clientId', c::text), updated_at = now() where token = t and not (data ? 'clientId');
  get diagnostics n = row_count;
  raise notice 'pinned % link(s): % → client % (%)', n, t, c, cl.data->>'name';
end $$;
commit;
-- Current state (2026-12-10): all 3 existing client-portal links were pinned by migration 20261210180000 → nothing to do.
