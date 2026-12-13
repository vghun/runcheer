-- Accounts open to every Gmail address (owner decision 13/12/2026): activation and password reset by an
-- emailed 6-digit code. Codes are stored as an HMAC, never in clear. Failed sign-ins are counted here, not in
-- memory, because the API runs as short-lived serverless instances.

alter table accounts add column verified_at bigint;
alter table accounts add column role text not null default 'RUNNER';
-- Accounts made before this change were created by invitation: they are active.
update accounts set verified_at = created_at;

-- Password reset links are replaced by codes.
drop table password_resets;

create table email_otps (
  id          uuid primary key,
  seq         bigserial,                               -- tie-break for codes sent in the same millisecond
  email       text not null,
  purpose     text not null check (purpose in ('REGISTER', 'RESET')),
  code_hash   text not null,
  created_at  bigint not null,
  expires_at  bigint not null,
  attempts    integer not null default 0,
  used_at     bigint,
  ip_hash     text
);
create index email_otps_email on email_otps(email, purpose, created_at desc);
create index email_otps_ip on email_otps(ip_hash, created_at);

create table auth_attempts (
  key  text not null,                                  -- 'email:<address>' or 'ip:<hmac>'
  at   bigint not null
);
create index auth_attempts_key on auth_attempts(key, at);

alter table email_otps    enable row level security;
alter table auth_attempts enable row level security;
