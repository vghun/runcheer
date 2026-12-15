-- Race kinds, the award and handwritten signatures (owner's decisions 14–15/12/2026).
--
-- A race is either a real race ("Giải chạy", EVENT) or a watched training run (TRAINING). Races made before this
-- have no kind (null): the Runner is asked once. Only an EVENT created at least 24 h before the run, run in full,
-- gets the award ("bằng khen"), which the app issues on its own and draws on the phone: nothing about it is stored.
--
-- The certificates of 13–14/12/2026 (any run, a button, a public link) are dropped with their data.
--
-- Supporters sign the award by hand in the cheer link: pen strokes, no name, one per browser per race. The Runner
-- hides and orders them. Deleting the race (or the account) deletes them.

alter table races
  add column kind            text check (kind in ('EVENT', 'TRAINING')),
  add column event_distance  text check (event_distance in ('5K', '10K', 'HALF', 'FULL', 'OTHER')),
  add column event_meters    double precision check (event_meters > 0),
  add column bib             text check (char_length(bib) between 1 and 20),
  -- A race has a registered distance; a training run has none of these.
  add check ((kind = 'EVENT' and event_distance is not null) or (kind is distinct from 'EVENT' and event_distance is null and event_meters is null and bib is null)),
  -- "Khác" comes with its own distance, the standard ones without.
  add check ((event_distance = 'OTHER' and event_meters is not null) or (event_distance is distinct from 'OTHER' and event_meters is null));

drop table if exists certificates;

create table signatures (
  id               uuid primary key,
  race_id          uuid not null references races(id) on delete cascade,
  runner_id        uuid not null references accounts(id) on delete cascade,
  author_key_hash  text not null,                -- sha256 of the browser's random key; the key itself is never kept
  strokes          jsonb not null,               -- [[[x, y], ...], ...], 0..1 inside the signing box
  hidden           boolean not null default false,
  position         integer not null,             -- order on the award, set by the Runner
  created_at       bigint not null,
  updated_at       bigint not null,
  unique (race_id, author_key_hash)
);
create index signatures_race on signatures(race_id);
create index signatures_runner on signatures(runner_id);

alter table signatures enable row level security;
