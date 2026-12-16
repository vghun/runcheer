-- Free runs ("Chạy ngay", owner's decision 16/12/2026): no planned route; distance and path from the phone's GPS.
-- The path is kept once, as the position of each progress sample (only free runs fill lat/lon). Label GPS.

alter table run_sessions drop constraint if exists run_sessions_source_check;
alter table run_sessions add constraint run_sessions_source_check check (source in ('APP', 'FILE', 'GPS'));

alter table session_samples add column if not exists lat double precision;
alter table session_samples add column if not exists lon double precision;
