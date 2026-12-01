-- STAGED ONLY. Execute as the legitimate storage.objects owner in one transaction.
-- Restore 35 original policy names.
-- Do not change table ownership, grants or RLS to run this migration.
set local lock_timeout='3s';
set local statement_timeout='30s';
set local search_path=pg_catalog;
do $storage_names$
declare r record; t oid:=to_regclass('storage.objects'); p oid; before_all jsonb; after_all jsonb; changed int:=0;
begin
 if t is null or not exists(select 1 from pg_class where oid=t and relowner=current_user::regrole and relrowsecurity) then
  raise exception 'Storage owner required; no changes permitted';
 end if;
 lock table storage.objects in access exclusive mode;
 if (select count(*) from pg_policy where polrelid=t)<>35 then raise exception 'Storage policy inventory drift'; end if;
 select jsonb_agg(to_jsonb(x)-'polname' order by x.oid) into before_all from pg_policy x where x.polrelid=t;
 for r in select * from (values
 ('attachment_upload-owner','attachment_upload_owner','PERMISSIVE','INSERT','{authenticated}'),
 ('attachment_upload-owner-clean-buckets','attachment_upload_owner_clean_buckets','PERMISSIVE','INSERT','{authenticated}'),
 ('clips_delete-owner','clips_delete_owner','PERMISSIVE','DELETE','{authenticated}'),
 ('clips_read-allowed','clips_read_allowed','PERMISSIVE','SELECT','{authenticated}'),
 ('clips_upload-owner','clips_upload_owner','PERMISSIVE','INSERT','{authenticated}'),
 ('comments_media-read-allowed-clean-buckets','comments_media_read_allowed_clean_buckets','PERMISSIVE','SELECT','{authenticated}'),
 ('gallery_media-read-allowed-clean-buckets','gallery_media_read_allowed_clean_buckets','PERMISSIVE','SELECT','{authenticated}'),
 ('gallery_private-webp-previews-read','gallery_private_webp_previews_read','PERMISSIVE','SELECT','{authenticated}'),
 ('posts_media-delete-owner-clean-buckets','posts_media_delete_owner_clean_buckets','PERMISSIVE','DELETE','{authenticated}'),
 ('posts_media-read-authenticated-clean-buckets','posts_media_read_authenticated_clean_buckets','PERMISSIVE','SELECT','{authenticated}'),
 ('profile_image-delete-owner','profile_image_delete_owner','PERMISSIVE','DELETE','{authenticated}'),
 ('profile_image-delete-owner-clean-buckets','profile_image_delete_owner_clean_buckets','PERMISSIVE','DELETE','{authenticated}'),
 ('profile_image-read-public','profile_image_read_public','PERMISSIVE','SELECT','{anon,authenticated}'),
 ('profile_image-read-public-clean-buckets','profile_image_read_public_clean_buckets','PERMISSIVE','SELECT','{anon,authenticated}'),
 ('profile_image-upload-owner','profile_image_upload_owner','PERMISSIVE','INSERT','{authenticated}'),
 ('profile_image-upload-owner-clean-buckets','profile_image_upload_owner_clean_buckets','PERMISSIVE','INSERT','{authenticated}'),
 ('stories_bucket-delete-owner','stories_bucket_delete_owner','PERMISSIVE','DELETE','{authenticated}'),
 ('stories_bucket-read-allowed','stories_bucket_read_allowed','PERMISSIVE','SELECT','{authenticated}'),
 ('stories_bucket-upload-owner','stories_bucket_upload_owner','PERMISSIVE','INSERT','{authenticated}'),
 ('stories_media-delete-owner-clean-buckets','stories_media_delete_owner_clean_buckets','PERMISSIVE','DELETE','{authenticated}'),
 ('stories_media-read-allowed-clean-buckets','stories_media_read_allowed_clean_buckets','PERMISSIVE','SELECT','{authenticated}'),
 ('admin_active-account','vatra_admin_active_account','RESTRICTIVE','ALL','{authenticated}'),
 ('admin_exact-report-photo','vatra_admin_exact_report_photo','PERMISSIVE','SELECT','{authenticated}'),
 ('album_storage-owner-delete','vatra_album_storage_owner_delete','PERMISSIVE','DELETE','{authenticated}'),
 ('album_storage-owner-upload','vatra_album_storage_owner_upload','PERMISSIVE','INSERT','{authenticated}'),
 ('album_storage-read','vatra_album_storage_read','PERMISSIVE','SELECT','{authenticated}'),
 ('comments_media-read-allowed','vatra_comments_media_read_allowed','PERMISSIVE','SELECT','{authenticated}'),
 ('gallery_media-read-allowed','vatra_gallery_media_read_allowed','PERMISSIVE','SELECT','{authenticated}'),
 ('market_image-delete','vatra_market_image_delete','PERMISSIVE','DELETE','{authenticated}'),
 ('market_image-insert','vatra_market_image_insert','PERMISSIVE','INSERT','{authenticated}'),
 ('market_image-read','vatra_market_image_read','PERMISSIVE','SELECT','{authenticated}'),
 ('posts_media-delete-owner','vatra_posts_media_delete_owner','PERMISSIVE','DELETE','{authenticated}'),
 ('posts_media-read-authenticated','vatra_posts_media_read_authenticated','PERMISSIVE','SELECT','{authenticated}'),
 ('stories_media-delete-owner','vatra_stories_media_delete_owner','PERMISSIVE','DELETE','{authenticated}'),
 ('stories_media-read-allowed','vatra_stories_media_read_allowed','PERMISSIVE','SELECT','{authenticated}')
 ) v(old_name,new_name,permissive,command,roles)
 loop
  select x.oid into strict p from pg_policy x join pg_policies y on y.schemaname='storage' and y.tablename='objects' and y.policyname=x.polname where x.polrelid=t and x.polname=r.old_name and y.permissive=r.permissive and y.cmd=r.command and y.roles::text=r.roles;
  if exists(select 1 from pg_policy where polrelid=t and polname=r.new_name) then raise exception 'Storage policy name collision: %',r.new_name; end if;
  execute format('alter policy %I on storage.objects rename to %I',r.old_name,r.new_name);
  if not exists(select 1 from pg_policy where oid=p and polrelid=t and polname=r.new_name) then raise exception 'Storage policy identity changed'; end if;
  changed:=changed+1;
 end loop;
 select jsonb_agg(to_jsonb(x)-'polname' order by x.oid) into after_all from pg_policy x where x.polrelid=t;
 if changed<>35 or before_all is distinct from after_all then raise exception 'Storage policy semantics changed'; end if;
end
$storage_names$;
