-- Cover photo of the Runner's home screen (web /runs, app home). The file is in the private "avatars" bucket
-- under covers/<account>/<token>; only the owner reads it through GET /me/cover.

alter table accounts add column if not exists cover_content_type text;
alter table accounts add column if not exists cover_storage_key  text;
alter table accounts add column if not exists cover_updated_at   bigint;
