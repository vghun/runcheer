-- Coach groups (owner decision 13/12/2026): anyone starts a group and coaches it; Runners join with an invite
-- code; the coach pastes a plan (date, free title, free text, km as written). A member changes only the
-- status and feedback of their own copy. Rights come from the group, not from accounts.role.

create table coach_groups (
  id          uuid primary key,
  coach_id    uuid not null references accounts(id) on delete cascade,
  name        text not null,
  invite_code text not null unique,                     -- 8 characters, upper case, renewable
  created_at  bigint not null,
  updated_at  bigint not null
);
create index coach_groups_coach on coach_groups(coach_id);

create table coach_members (
  group_id  uuid not null references coach_groups(id) on delete cascade,
  runner_id uuid not null references accounts(id) on delete cascade,
  joined_at bigint not null,
  primary key (group_id, runner_id)
);
create index coach_members_runner on coach_members(runner_id);

create table coach_assignments (
  id          uuid primary key,
  group_id    uuid not null references coach_groups(id) on delete cascade,
  date        text not null check (date ~ '^\d{4}-\d{2}-\d{2}$'),
  title       text not null,
  detail      text not null default '',
  planned_km  numeric,                                  -- what the coach wrote, never computed
  audience    text not null check (audience in ('GROUP', 'SELECTED')),
  created_at  bigint not null,
  updated_at  bigint not null
);
create index coach_assignments_group_date on coach_assignments(group_id, date);

create table assignment_targets (
  assignment_id uuid not null references coach_assignments(id) on delete cascade,
  runner_id     uuid not null references accounts(id) on delete cascade,
  status        text not null default 'PLANNED' check (status in ('PLANNED', 'DONE', 'SKIPPED')),
  feedback      text,
  status_at     bigint,
  primary key (assignment_id, runner_id)
);
create index assignment_targets_runner on assignment_targets(runner_id);

alter table coach_groups       enable row level security;
alter table coach_members      enable row level security;
alter table coach_assignments  enable row level security;
alter table assignment_targets enable row level security;
