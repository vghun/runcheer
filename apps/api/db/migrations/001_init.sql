-- RunCheer: accounts, sign-in sessions, share links, run sessions.
-- Times are epoch milliseconds (bigint), as in the code. Ids are UUIDs made by the API.

create table accounts (
  id                  uuid primary key,
  email               text not null unique,           -- stored lower-case
  password_hash       text not null,                  -- scrypt, never the password
  display_name        text not null,
  avatar_content_type text,
  avatar_storage_key  text,                           -- key in the private Storage bucket
  avatar_updated_at   bigint,
  created_at          bigint not null
);

create table auth_sessions (                          -- Runner sign-in (24 h); only the token hash is stored
  token_hash text primary key,
  account_id uuid not null references accounts(id) on delete cascade,
  created_at bigint not null,
  expires_at bigint not null
);
create index auth_sessions_account on auth_sessions(account_id);
create index auth_sessions_expiry on auth_sessions(expires_at);

create table password_resets (
  token_hash text primary key,
  account_id uuid not null references accounts(id) on delete cascade,
  expires_at bigint not null
);
create index password_resets_account on password_resets(account_id);

create table run_sessions (                           -- a run (FR-051/052 "session")
  id                uuid primary key,
  runner_id         uuid not null references accounts(id) on delete cascade,
  race_name         text,
  route             jsonb not null,
  checkpoints       jsonb not null default '[]'::jsonb,
  started_at        bigint not null,
  ended_at          bigint,
  match             jsonb,
  last_fix          jsonb,
  gps_lost_since_ms bigint,
  last_update_at    bigint not null
);
create index run_sessions_runner on run_sessions(runner_id, started_at);

create table session_samples (                        -- matched progress over time (ESTIMATED)
  session_id      uuid not null references run_sessions(id) on delete cascade,
  time            bigint not null,
  progress_meters double precision not null,
  primary key (session_id, time)
);

create table share_links (                            -- FR-051; only the token hash is stored
  id                uuid primary key,
  runner_id         uuid not null references accounts(id) on delete cascade,
  scope_kind        text not null check (scope_kind in ('SESSION', 'ALL_SESSIONS')),
  scope_session_id  uuid,
  token_hash        text not null unique,
  created_at        bigint not null,
  revoked_at        bigint,
  check ((scope_kind = 'SESSION') = (scope_session_id is not null))
);
create index share_links_runner on share_links(runner_id, created_at);

-- Supabase exposes tables of the public schema through its Data API. Row level security with no policy
-- blocks every request made with the public (anon) key. Only the API, which connects directly with the
-- database password, can read or write these tables.
alter table accounts         enable row level security;
alter table auth_sessions    enable row level security;
alter table password_resets  enable row level security;
alter table run_sessions     enable row level security;
alter table session_samples  enable row level security;
alter table share_links      enable row level security;
