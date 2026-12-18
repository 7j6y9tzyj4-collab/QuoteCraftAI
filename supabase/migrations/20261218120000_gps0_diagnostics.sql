-- GPS-0: diagnostics for worker GPS events (no raw coordinates — distance and accuracy only).
alter table worker_geo_events add column if not exists decision text;
alter table worker_geo_events add column if not exists reason text;
alter table worker_geo_events add column if not exists dist_m integer;
alter table worker_geo_events add column if not exists acc_m integer;
alter table worker_geo_events add column if not exists fix_age_s integer;
alter table worker_geo_events add column if not exists late_min integer;
alter table worker_geo_events add column if not exists live boolean;
