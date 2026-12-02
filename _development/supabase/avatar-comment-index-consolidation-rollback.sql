begin;
set local lock_timeout='3s';
create index "avatar_comments-owner-newest-idx" on public.avatar_comments using btree(owner_vatra_id,avatar_path,created_at desc,id desc);
commit;
