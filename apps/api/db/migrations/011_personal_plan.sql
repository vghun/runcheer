-- Personal plan (owner request 14/12/2026): the Runner pastes a plan for themself, written like a coach's
-- (free name, free description, km as written). Only the Runner sees and changes it.

create table personal_plan_days (
  id          uuid primary key,
  runner_id   uuid not null references accounts(id) on delete cascade,
  date        text not null check (date ~ '^\d{4}-\d{2}-\d{2}$'),   -- the Runner's calendar day
  title       text not null,
  detail      text not null default '',
  planned_km  numeric(6, 2),
  status      text not null default 'PLANNED' check (status in ('PLANNED', 'DONE', 'SKIPPED')),
  created_at  bigint not null,
  updated_at  bigint not null
);
create index personal_plan_days_runner_date on personal_plan_days(runner_id, date);

alter table personal_plan_days enable row level security;
