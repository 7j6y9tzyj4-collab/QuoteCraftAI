-- Read-only. Lists financial records with no clientId (or a clientId that no longer exists) for MANUAL review.
-- Nothing is pinned automatically. "candidates" only shows clients whose name matches — the owner decides.
-- psql -v owner=<uuid> -f supabase/manual/list_legacy_records_without_client_id.sql
select set_config('qm.owner', :'owner', false);
with st as (select e from user_statements, jsonb_array_elements(statements) e where user_id = current_setting('qm.owner')::uuid),
cl as (select id::text id, data->>'name' name from user_clients where user_id = current_setting('qm.owner')::uuid)
select 'statement' kind, e->>'id' rid, e->>'client' client, e->>'project' project, coalesce((e->>'own')::bool,false) own_expenses,
       (select string_agg(cl.name||' ['||cl.id||']','; ') from cl where lower(trim(cl.name))=lower(trim(e->>'client'))) candidates,
       coalesce(e->>'clientId','')<>'' dangling_id
  from st where coalesce(e->>'clientId','')='' or not exists(select 1 from cl where cl.id=e->>'clientId')
union all
select 'estimate', id::text, data->>'client', data->>'project', false,
       (select string_agg(cl.name||' ['||cl.id||']','; ') from cl where lower(trim(cl.name))=lower(trim(x.data->>'client'))),
       coalesce(data->>'clientId','')<>''
  from user_calc_estimates x where user_id = current_setting('qm.owner')::uuid
   and (coalesce(data->>'clientId','')='' or not exists(select 1 from cl where cl.id=x.data->>'clientId'))
union all
select 'client_link', token::text, data->>'client', coalesce(data->>'project',data->>'kind'), false,
       (select string_agg(cl.name||' ['||cl.id||']','; ') from cl where lower(trim(cl.name))=lower(trim(q.data->>'client'))),
       coalesce(data->>'clientId','')<>''
  from shared_quotes q where user_id = current_setting('qm.owner')::uuid and revoked_at is null
   and (coalesce(data->>'clientId','')='' or not exists(select 1 from cl where cl.id=q.data->>'clientId'))
order by 1,3;
