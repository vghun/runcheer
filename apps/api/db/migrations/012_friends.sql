-- Friends through a link (owner's decision 14/12/2026, replaces "follow one way, accept each request"):
-- a Runner sends their link; whoever opens it and taps "Kết bạn" becomes a friend at once, both ways.
-- A friendship is two ACCEPTED rows in `follows` (A->B and B->A), so every "may A see B" read stays the same.

-- When the code was issued: the link works for a limited time (proposed 7 days). Null = expired, a new one is made.
alter table profile_codes add column if not exists issued_at bigint;

-- Requests no longer exist.
delete from follows where status = 'PENDING';

-- Whoever was accepted as a follower becomes a friend both ways.
insert into follows (follower_id, followee_id, status, created_at, accepted_at)
select followee_id, follower_id, 'ACCEPTED', created_at, accepted_at from follows where status = 'ACCEPTED'
on conflict (follower_id, followee_id) do nothing;
