-- Training calendar: the Runner's own planned workouts (Easy, Tempo, Long Run, Interval).

create table training_workouts (
  id            uuid primary key,
  runner_id     uuid not null references accounts(id) on delete cascade,
  date          text not null check (date ~ '^\d{4}-\d{2}-\d{2}$'),   -- the Runner's calendar day
  type          text not null check (type in ('EASY', 'TEMPO', 'LONG', 'INTERVAL')),
  distance_m    integer,
  duration_s    integer,
  target_pace_s integer,                                               -- seconds per km
  notes         text,
  status        text not null default 'PLANNED' check (status in ('PLANNED', 'DONE', 'SKIPPED')),
  intervals     jsonb,                                                 -- {reps, repMeters, repPaceSecondsPerKm, restSeconds}
  created_at    bigint not null,
  updated_at    bigint not null
);
create index training_workouts_runner_date on training_workouts(runner_id, date);

alter table training_workouts enable row level security;
