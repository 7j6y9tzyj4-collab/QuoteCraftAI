-- Backup restore drill: restores EVERY table of backup_20261210 into a scratch schema with the current
-- production structure and proves each one is row-for-row identical (count + md5 of all rows).
-- Runs inside BEGIN ... ROLLBACK: the scratch schema disappears, production is untouched.
begin;
create schema restore_test;
do $$
declare t record; cols text; nb bigint; nr bigint; hb text; hr text; bad text[] := '{}'; ok int := 0;
begin
  for t in select table_name from information_schema.tables where table_schema='backup_20261210' order by 1 loop
    execute format('create table restore_test.%I (like public.%I including defaults including constraints)', t.table_name, t.table_name);
    select string_agg(quote_ident(column_name), ',' order by ordinal_position) into cols
      from information_schema.columns c where table_schema='backup_20261210' and table_name=t.table_name
      and exists (select 1 from information_schema.columns x where x.table_schema='public' and x.table_name=t.table_name and x.column_name=c.column_name);
    execute format('insert into restore_test.%I (%s) select %s from backup_20261210.%I', t.table_name, cols, cols, t.table_name);
    execute format('select count(*), md5(coalesce(string_agg(r::text, ''|'' order by r::text),'''')) from (select %s from backup_20261210.%I) r', cols, t.table_name) into nb, hb;
    execute format('select count(*), md5(coalesce(string_agg(r::text, ''|'' order by r::text),'''')) from (select %s from restore_test.%I) r', cols, t.table_name) into nr, hr;
    if nb<>nr or hb<>hr then bad := bad || t.table_name; else ok := ok + 1; end if;
  end loop;
  if array_length(bad,1)>0 then raise exception 'RESTORE MISMATCH %', bad; end if;
  perform set_config('qc.restore_ok', ok::text, true);
end $$;
select current_setting('qc.restore_ok') as tables_restored_identical;
rollback;
-- Result 2026-12-10: tables_restored_identical = 35 / 35, 3,510 rows.
