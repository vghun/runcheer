-- Coach notifications (owner request 15/12/2026): when a member sends a reply to a workout, the coach's phone
-- shows it. feedback_at is when the reply text last changed; the app asks for replies newer than what it saw.

alter table assignment_targets add column if not exists feedback_at bigint;
create index if not exists assignment_targets_feedback_at on assignment_targets(feedback_at) where feedback_at is not null;
