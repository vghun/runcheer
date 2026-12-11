-- FR-063: races planned ahead (name, scheduled start, route), started by hand or on their own from GPS.

create table races (
  id                 uuid primary key,
  runner_id          uuid not null references accounts(id) on delete cascade,
  name               text not null,
  scheduled_start_at bigint not null,                   -- epoch ms the Runner set
  route              jsonb not null,
  checkpoints        jsonb not null default '[]'::jsonb,
  created_at         bigint not null,
  updated_at         bigint not null
);
create index races_runner on races(runner_id, scheduled_start_at);

-- The run a race became. A race is deleted on its own (FR-067); its run stays, unlinked.
alter table run_sessions
  add column race_id    uuid references races(id) on delete set null,
  add column started_by text check (started_by in ('AUTO_GPS', 'MANUAL'));
create unique index run_sessions_race on run_sessions(race_id) where race_id is not null;

-- Share links can open a race (before, during and after its run).
alter table share_links drop constraint if exists share_links_scope_kind_check;
alter table share_links drop constraint if exists share_links_check;
alter table share_links add column scope_race_id uuid;
alter table share_links add constraint share_links_scope_kind_check check (scope_kind in ('SESSION', 'ALL_SESSIONS', 'RACE'));
alter table share_links add constraint share_links_scope_target_check check (
  (scope_kind = 'SESSION') = (scope_session_id is not null) and (scope_kind = 'RACE') = (scope_race_id is not null)
);

alter table races enable row level security;
