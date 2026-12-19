-- OPTIONAL rollback of 20261220120000_gps7a_owner_self.sql and 20261221120000_gps7c_owner_live.sql. NOT applied. Run only with the owner's permission.
-- Order matters: self links are REVOKED first (never deleted), so after the flag column is gone no former self token can act
-- as a helper link. Shadow diagnostics rows of self events stay in worker_geo_events (nothing is deleted).
begin;
-- an owner shift still open is closed WITHOUT hours (afterwards nothing would mark it as the owner's)
update worker_shifts set end_at = now(), hours = null where end_at is null and token in (select token from worker_links where self);
update worker_links set revoked = true where self and not revoked;
drop trigger if exists worker_links_guard_self_delete on worker_links;
drop function if exists owner_self_link(uuid, text);
drop trigger if exists worker_links_guard_self on worker_links;
drop function if exists worker_links_guard_self();
drop index if exists worker_links_one_self;
alter table worker_links drop constraint if exists worker_links_gps_domain_check;
alter table worker_links drop column if exists gps_domain;
alter table worker_links drop column if exists self_live_since;
alter table worker_links drop column if exists self;
do $$ begin
  if exists (select 1 from information_schema.columns where table_name='worker_links' and column_name in ('self','gps_domain','self_live_since')) then
    raise exception 'rollback incomplete';
  end if;
  raise notice 'GPS-7a ROLLBACK VERIFIED';
end $$;
commit;
