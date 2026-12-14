-- Following each other (owner's decision 14/12/2026): ask with a personal profile code, the other accepts.
-- Only an accepted follower sees the other's name, photos and finished runs (never the email or heart rate).

create table if not exists profile_codes (
  account_id uuid primary key references accounts(id) on delete cascade,
  code       text not null unique
);

create table if not exists follows (
  follower_id uuid not null references accounts(id) on delete cascade,
  followee_id uuid not null references accounts(id) on delete cascade,
  status      text not null check (status in ('PENDING', 'ACCEPTED')),
  created_at  bigint not null,
  accepted_at bigint,
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);

create index if not exists follows_followee_idx on follows (followee_id);

alter table profile_codes enable row level security;
alter table follows enable row level security;
