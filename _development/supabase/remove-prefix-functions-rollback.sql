-- Emergency rollback: reverse only these names and reviewed references, in one transaction.
begin;
set local lock_timeout='3s';
set local statement_timeout='45s';
alter function "private"."sync_account-state"() rename to "vatra_sync_account_state";
alter function "private"."queue_post-media"(bigint,text,text,text) rename to "vatra_queue_post_media";
alter function "public"."validate_vote"() rename to "vatra_validate_vote";
alter function "public"."scheduled_post-guard"() rename to "vatra_scheduled_post_guard";
alter function "public"."feed_poll-guard"() rename to "vatra_feed_poll_guard";
alter function "public"."avatar_description-preserve-source"() rename to "vatra_avatar_description_preserve_source";
alter function "public"."album_photo-preserve-source"() rename to "vatra_album_photo_preserve_source";
do $rollback$
declare r record; f oid; src text;
begin
 for r in select * from (values
    ('private."on_person-post-delete"()','85d4d92c2601df8696757953217858d2','private.vatra_queue_post_media','private."queue_post-media"',3),
    ('private."on_post-comment-delete"()','a3cc207a99841560db3d461935ce1263','private.vatra_queue_post_media','private."queue_post-media"',1),
    ('admin_private.mutate(text,text,text,text)','2dc832f03bffc98ed0a2e251b62ba4b5','private.vatra_sync_account_state','private."sync_account-state"',1)
 ) as m(signature,body_hash,old_reference,new_reference,expected_hits)
 loop
  f:=to_regprocedure(r.signature);
  select p.prosrc into strict src from pg_proc p where p.oid=f;
  if md5(replace(src,r.new_reference,r.old_reference))<>r.body_hash then raise exception 'Dependent function has changed: %',r.signature; end if;
  execute replace(pg_get_functiondef(f),r.new_reference,r.old_reference);
 end loop;
end
$rollback$;
notify pgrst,'reload schema';
commit;
