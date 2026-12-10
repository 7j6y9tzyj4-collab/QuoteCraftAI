-- Audit item 6: link projects and saved estimates to the immutable client id (keeps the name; only adds clientId)
with u as (
  select user_id, lower(regexp_replace(trim(data->>'name'),'\s+',' ','g')) n, min(id::text) id, count(*) c
  from user_clients group by 1,2)
update user_statements s set statements = (
  select jsonb_agg(case when e ? 'clientId' then e
    else coalesce((select e || jsonb_build_object('clientId', u.id) from u where u.user_id=s.user_id and u.c=1
                   and u.n=lower(regexp_replace(trim(e->>'client'),'\s+',' ','g'))), e) end order by o)
  from jsonb_array_elements(s.statements) with ordinality t(e,o)), updated_at = now()
where exists (select 1 from jsonb_array_elements(s.statements) e where not e ? 'clientId');

with u as (
  select user_id, lower(regexp_replace(trim(data->>'name'),'\s+',' ','g')) n, min(id::text) id, count(*) c
  from user_clients group by 1,2)
update user_calc_estimates x set data = x.data || jsonb_build_object('clientId', u.id)
from u where u.user_id=x.user_id and u.c=1 and u.n=lower(regexp_replace(trim(x.data->>'client'),'\s+',' ','g'))
  and not x.data ? 'clientId';
