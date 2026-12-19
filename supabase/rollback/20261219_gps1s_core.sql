-- Rollback of 20261219120000_gps1s_core.sql (only if the owner asks). Removes the GPS 2.0 test-mode columns and settings.
-- GPS-0 columns and all shift / hours data stay as they are.
drop trigger if exists geo_settings_log on geo_settings;
drop function if exists geo_settings_log();
drop table if exists geo_mode_log;
drop table if exists geo_settings;
alter table worker_geo_events drop constraint if exists worker_geo_events_domain_chk;
alter table worker_geo_events
  drop column if exists phone_fired_at, drop column if exists fix_at, drop column if exists attempts, drop column if exists app_version,
  drop column if exists domain, drop column if exists assignment_ref, drop column if exists zone,
  drop column if exists decision_v2, drop column if exists reason_v2, drop column if exists confirm_v2, drop column if exists confirm_reason_v2;
alter table worker_shifts drop column if exists domain;
