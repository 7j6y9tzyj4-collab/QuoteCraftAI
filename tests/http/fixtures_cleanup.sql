delete from worker_geo_events where token='a0d17e57-0000-4000-8000-00000000a001';
delete from worker_shifts     where token='a0d17e57-0000-4000-8000-00000000a001';
delete from worker_inbox      where token='a0d17e57-0000-4000-8000-00000000a001';
delete from worker_links      where token='a0d17e57-0000-4000-8000-00000000a001';
delete from shared_quotes     where token in ('a0d17e57-0000-4000-8000-00000000b001','a0d17e57-0000-4000-8000-00000000b002');
delete from rate_hits         where key like '%a0d17e57-0000-4000-8000-00000000a001%';
