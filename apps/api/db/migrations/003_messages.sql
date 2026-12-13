-- FR-064 / FR-066: spectators' messages (text). SCHEDULED: for a race, due at a km, a checkpoint or a running time.
-- INSTANT: sent to a live run. Deleting the race, the run or the account deletes them (FR-067, rule 8).

create table messages (
  id              uuid primary key,
  runner_id       uuid not null references accounts(id) on delete cascade,
  kind            text not null check (kind in ('SCHEDULED', 'INSTANT')),
  race_id         uuid references races(id) on delete cascade,
  session_id      uuid references run_sessions(id) on delete cascade,
  body            text not null,
  author_name     text,
  trigger         jsonb,
  author_key_hash text not null,                         -- sha256 of a random key kept in the spectator's browser
  hidden          boolean not null default false,        -- hidden by the Runner: never shown
  created_at      bigint not null,
  updated_at      bigint not null,
  constraint messages_kind_target check (
    (kind = 'SCHEDULED' and race_id is not null and trigger is not null and session_id is null)
    or (kind = 'INSTANT' and session_id is not null and trigger is null)
  )
);
create index messages_race on messages(race_id, created_at) where race_id is not null;
create index messages_session on messages(session_id, created_at) where session_id is not null;

alter table messages enable row level security;
