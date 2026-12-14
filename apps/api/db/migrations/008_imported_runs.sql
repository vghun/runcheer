-- Runs added afterwards from a watch file (Garmin / Strava: TCX, FIT, GPX). Label FILE.
-- Their heart rate and cadence are health data: kept apart, only ever returned to the run's owner.

alter table run_sessions add column if not exists source text not null default 'APP';
alter table run_sessions drop constraint if exists run_sessions_source_check;
alter table run_sessions add constraint run_sessions_source_check check (source in ('APP', 'FILE'));
alter table run_sessions add column if not exists import jsonb;                  -- device, watch distance and timer

alter table run_sessions drop constraint if exists run_sessions_started_by_check;
alter table run_sessions add constraint run_sessions_started_by_check check (started_by in ('AUTO_GPS', 'MANUAL', 'IMPORT'));

create table if not exists session_metrics (
  session_id uuid not null references run_sessions(id) on delete cascade,
  time       bigint not null,
  heart_rate smallint,
  cadence    smallint,                                                     -- steps per minute
  primary key (session_id, time)
);

alter table session_metrics enable row level security;
