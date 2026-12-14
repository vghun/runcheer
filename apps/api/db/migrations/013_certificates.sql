-- Certificates (owner's decision 14/12/2026): a Runner issues a certificate for a personal record (PR), a race
-- or any finished run, shared by a link. Only "which run, which record" is stored: the public page reads the
-- stored run and works the figures out again (geo-core), so a certificate cannot carry made-up numbers.
-- Deleting the run (or the account) deletes its certificates.

create table certificates (
  id               uuid primary key,
  runner_id        uuid not null references accounts(id) on delete cascade,
  session_id       uuid not null references run_sessions(id) on delete cascade,
  kind             text not null check (kind in ('PR', 'RACE', 'RUN')),
  effort_key       text check (effort_key in ('1K', '5K', '10K', 'HALF', 'FULL', 'LONGEST')),
  with_signatures  boolean not null default true,
  route_from       integer,                       -- route points shown on the public page (both included), chosen
  route_to         integer,                       -- on the phone/web by geo-core: the part run less 300 m at each end
  token_hash       text not null unique,          -- sha256 of the link token; the token itself is never kept
  created_at       bigint not null,
  revoked_at       bigint,
  check ((kind = 'PR') = (effort_key is not null)),
  check ((route_from is null) = (route_to is null) and (route_from is null or (route_from >= 0 and route_to > route_from)))
);
create index certificates_runner on certificates(runner_id);
create index certificates_session on certificates(session_id);

alter table certificates enable row level security;
