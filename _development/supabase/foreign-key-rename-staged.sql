-- VATRA: reviewed foreign-key name normalization; no rows or keys are dropped.
-- Static client audit: https://github.com/MykolaKolisnyk/VATRA/actions/runs/46601068996
-- Apply only after verifying the deployed client revisions. Rollback file is separate.
set local lock_timeout='3s';
set local statement_timeout='45s';
do $migration$
declare r record; before_row jsonb; after_row jsonb; before_triggers jsonb; after_triggers jsonb; before_deps jsonb; after_deps jsonb; constraint_oid oid; table_oid oid; renamed int:=0;
begin
  if (select count(*) from pg_constraint k join pg_namespace n on n.oid=k.connamespace where k.contype='f' and (n.nspname in ('public','private','admin_private') or n.nspname like 'vatra\_%' escape '\')) <> 74 then
    raise exception 'Foreign-key inventory changed; re-audit required';
  end if;
  for r in select * from (values
    ('admin_private', 'account_restrictions', 'account_restrictions_vatra_id_fkey', 'account_restrictions-member-id-fkey'),
    ('admin_private', 'admin_staff', 'admin_staff_user_id_fkey', 'admin_staff-user-id-fkey'),
    ('public', 'accounts', 'accounts_user_id_fkey', 'accounts_user-id-fkey'),
    ('public', 'album_photo_likes', 'album_photo_likes_liker_id_fkey', 'album_photo-likes-liker-id-fkey'),
    ('public', 'album_photo_likes', 'album_photo_likes_photo_id_fkey', 'album_photo-likes-photo-id-fkey'),
    ('public', 'album_photos', 'album_photos_album_id_fkey', 'album_photos-album-id-fkey'),
    ('public', 'album_photos', 'album_photos_owner_vatra_id_fkey', 'album_photos-owner-member-id-fkey'),
    ('public', 'avatar_comment_likes', 'vatra_avatar_comment_likes_comment_id_fkey', 'avatar_comment-likes-comment-id-fkey'),
    ('public', 'avatar_comments', 'vatra_avatar_comments_author_id_fkey', 'avatar_comments-author-id-fkey'),
    ('public', 'avatar_comments', 'vatra_avatar_comments_author_vatra_id_fkey', 'avatar_comments-author-member-id-fkey'),
    ('public', 'avatar_comments', 'vatra_avatar_comments_owner_vatra_id_fkey', 'avatar_comments-owner-member-id-fkey'),
    ('public', 'avatar_likes', 'vatra_avatar_likes_liker_id_fkey', 'avatar_likes-liker-id-fkey'),
    ('public', 'avatar_likes', 'vatra_avatar_likes_owner_vatra_id_fkey', 'avatar_likes-owner-member-id-fkey'),
    ('public', 'avatar_photo_descriptions', 'avatar_photo_descriptions_owner_vatra_id_fkey', 'avatar_photo-descriptions-owner-member-id-fkey'),
    ('public', 'avatar_photo_tags', 'avatar_photo_tags_created_by_fkey', 'avatar_photo-tags-created-by-fkey'),
    ('public', 'avatar_photo_tags', 'avatar_photo_tags_owner_vatra_id_fkey', 'avatar_photo-tags-owner-member-id-fkey'),
    ('public', 'avatar_photo_tags', 'avatar_photo_tags_tagged_vatra_id_fkey', 'avatar_photo-tags-tagged-member-id-fkey'),
    ('public', 'communities', 'communities_owner_id_fkey', 'communities_owner-id-fkey'),
    ('public', 'community_follows', 'vatra_community_follows_club_id_fkey', 'community_follows-club-id-fkey'),
    ('public', 'community_follows', 'vatra_community_follows_member_vatra_id_fkey', 'community_follows-member-member-id-fkey'),
    ('public', 'community_posts', 'vatra_community_posts_author_vatra_id_fkey', 'community_posts-author-member-id-fkey'),
    ('public', 'community_posts', 'vatra_community_posts_club_id_fkey', 'community_posts-club-id-fkey'),
    ('public', 'feed_posts', 'feed_posts_author_id_fkey', 'feed_posts-author-id-fkey'),
    ('public', 'feed_posts', 'feed_posts_author_vatra_id_fkey', 'feed_posts-author-member-id-fkey'),
    ('public', 'friendships', 'vatra_friendships_recipient_id_fkey', 'friendships_recipient-id-fkey'),
    ('public', 'friendships', 'vatra_friendships_requester_id_fkey', 'friendships_requester-id-fkey'),
    ('public', 'marketplace_listings', 'vatra_marketplace_listings_seller_id_fkey', 'marketplace_listings-seller-id-fkey'),
    ('public', 'marketplace_listings', 'vatra_marketplace_listings_seller_vatra_id_fkey', 'marketplace_listings-seller-member-id-fkey'),
    ('public', 'marketplace_moderators', 'vatra_market_moderators_user_id_fkey', 'market_moderators-user-id-fkey'),
    ('public', 'marketplace_suspensions', 'vatra_market_suspensions_seller_vatra_id_fkey', 'market_suspensions-seller-member-id-fkey'),
    ('public', 'member_blocks', 'vatra_blocks_blocked_vatra_id_fkey', 'blocks_blocked-member-id-fkey'),
    ('public', 'member_blocks', 'vatra_blocks_blocker_vatra_id_fkey', 'blocks_blocker-member-id-fkey'),
    ('public', 'member_directory', 'vatra_directory_vatra_id_fkey', 'directory_member-id-fkey'),
    ('public', 'member_notifications', 'member_notifications_actor_vatra_id_fkey', 'member_notifications-actor-member-id-fkey'),
    ('public', 'member_notifications', 'member_notifications_recipient_vatra_id_fkey', 'member_notifications-recipient-member-id-fkey'),
    ('public', 'onboarding_done', 'vatra_onboarding_done_vatra_id_fkey', 'onboarding_done-member-id-fkey'),
    ('public', 'photo_album_comments', 'photo_album_comments_album_id_fkey', 'photo_album-comments-album-id-fkey'),
    ('public', 'photo_album_comments', 'photo_album_comments_author_id_fkey', 'photo_album-comments-author-id-fkey'),
    ('public', 'photo_album_comments', 'photo_album_comments_author_vatra_id_fkey', 'photo_album-comments-author-member-id-fkey'),
    ('public', 'photo_album_comments', 'photo_album_comments_photo_album_fkey', 'photo_album-comments-photo-album-fkey'),
    ('public', 'photo_albums', 'photo_albums_owner_vatra_id_fkey', 'photo_albums-owner-member-id-fkey'),
    ('public', 'post_comment_likes', 'vatra_post_comment_likes_comment_id_fkey', 'post_comment-likes-comment-id-fkey'),
    ('public', 'post_comments', 'post_comments_person_post_fk', 'post_comments-person-post-fk'),
    ('public', 'post_comments', 'vatra_post_comments_author_vatra_id_fkey', 'post_comments-author-member-id-fkey'),
    ('public', 'post_comments', 'vatra_post_comments_parent_comment_id_fkey', 'post_comments-parent-comment-id-fkey'),
    ('public', 'post_like_members', 'vatra_post_like_members_liker_vatra_id_fkey', 'post_like-members-liker-member-id-fkey'),
    ('public', 'post_likes', 'post_likes_person_post_fk', 'post_likes-person-post-fk'),
    ('public', 'post_poll_counts', 'post_poll_counts_post_id_fkey', 'post_poll-counts-post-id-fkey'),
    ('public', 'post_poll_visible_choices', 'post_poll_visible_choices_post_id_fkey', 'post_poll-visible-choices-post-id-fkey'),
    ('public', 'post_poll_visible_choices', 'post_poll_visible_choices_voter_vatra_id_fkey', 'post_poll-visible-choices-voter-member-id-fkey'),
    ('public', 'post_poll_votes', 'post_poll_votes_post_id_fkey', 'post_poll-votes-post-id-fkey'),
    ('public', 'post_poll_votes', 'post_poll_votes_voter_id_fkey', 'post_poll-votes-voter-id-fkey'),
    ('public', 'post_poll_votes', 'post_poll_votes_voter_vatra_id_fkey', 'post_poll-votes-voter-member-id-fkey'),
    ('public', 'post_saves', 'post_saves_owner_vatra_id_fkey', 'post_saves-owner-member-id-fkey'),
    ('public', 'post_saves', 'post_saves_person_post_fk', 'post_saves-person-post-fk'),
    ('public', 'profile_details', 'vatra_profile_details_vatra_id_fkey', 'profile_details-member-id-fkey'),
    ('public', 'profile_gifts', 'vatra_profile_gifts_recipient_vatra_id_fkey', 'profile_gifts-recipient-member-id-fkey'),
    ('public', 'profile_media', 'vatra_profile_media_vatra_id_fkey', 'profile_media-member-id-fkey'),
    ('public', 'profile_preferences', 'vatra_profile_preferences_vatra_id_fkey', 'profile_preferences-member-id-fkey'),
    ('public', 'profile_presence', 'profile_presence_vatra_id_fkey', 'profile_presence-member-id-fkey'),
    ('public', 'profile_reports', 'vatra_profile_reports_reporter_user_id_fkey', 'profile_reports-reporter-user-id-fkey'),
    ('public', 'profile_reports', 'vatra_profile_reports_target_vatra_id_fkey', 'profile_reports-target-member-id-fkey'),
    ('public', 'public_profiles', 'vatra_public_profiles_vatra_id_fkey', 'public_profiles-member-id-fkey'),
    ('public', 'scheduled_feed_posts', 'scheduled_feed_posts_author_id_fkey', 'scheduled_feed-posts-author-id-fkey'),
    ('public', 'scheduled_feed_posts', 'scheduled_feed_posts_author_vatra_id_fkey', 'scheduled_feed-posts-author-member-id-fkey'),
    ('public', 'scheduled_feed_posts', 'scheduled_feed_posts_published_post_id_fkey', 'scheduled_feed-posts-published-post-id-fkey'),
    ('public', 'stories', 'vatra_stories_author_vatra_id_fkey', 'stories_author-member-id-fkey'),
    ('public', 'story_reactions', 'story_reactions_reactor_vatra_id_fkey', 'story_reactions-reactor-member-id-fkey'),
    ('public', 'story_reactions', 'story_reactions_story_id_fkey', 'story_reactions-story-id-fkey'),
    ('public', 'story_views', 'story_views_story_id_fkey', 'story_views-story-id-fkey'),
    ('public', 'story_views', 'story_views_viewer_vatra_id_fkey', 'story_views-viewer-member-id-fkey'),
    ('public', 'verification_requests', 'verification_requests_vatra_id_fkey', 'verification_requests-member-id-fkey'),
    ('public', 'verified_accounts', 'verified_accounts_vatra_id_fkey', 'verified_accounts-member-id-fkey'),
    ('vatra_session_api', 'browser_sessions', 'browser_sessions_session_id_fkey', 'browser_sessions-session-id-fkey')
  ) as m(schema_name,table_name,old_name,new_name)
  loop
    table_oid:=to_regclass(format('%I.%I',r.schema_name,r.table_name));
    -- Lock before capturing metadata, rather than auditing against a changing catalog.
    execute format('lock table %I.%I in access exclusive mode',r.schema_name,r.table_name);
    select k.oid,to_jsonb(k)-'conname' into strict constraint_oid,before_row from pg_constraint k
      where k.conrelid=table_oid and k.conname=r.old_name and k.contype='f'
        and k.conparentid=0 and k.coninhcount=0 and k.conislocal;
    if r.old_name=r.new_name or octet_length(r.new_name)>63
       or strpos(r.new_name,'vatra_')>0
       or exists(select 1 from pg_constraint k where k.conrelid=table_oid and k.conname=r.new_name)
       or exists(select 1 from pg_depend d where d.classid='pg_constraint'::regclass and d.objid=constraint_oid and d.deptype='e')
       or exists(select 1 from pg_proc p where strpos(p.prosrc,r.old_name)>0)
       or exists(select 1 from cron.job j where strpos(j.command,r.old_name)>0)
    then raise exception 'Unsafe foreign-key rename: %',r.old_name; end if;
    select coalesce(jsonb_agg(to_jsonb(t) order by t.oid),'[]'::jsonb) into before_triggers from pg_trigger t where t.tgconstraint=constraint_oid;
    select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into before_deps from pg_depend d
      where (d.classid='pg_constraint'::regclass and d.objid=constraint_oid) or (d.refclassid='pg_constraint'::regclass and d.refobjid=constraint_oid);
    execute format('alter table %I.%I rename constraint %I to %I',r.schema_name,r.table_name,r.old_name,r.new_name);
    select to_jsonb(k)-'conname' into strict after_row from pg_constraint k where k.oid=constraint_oid and k.conname=r.new_name;
    select coalesce(jsonb_agg(to_jsonb(t) order by t.oid),'[]'::jsonb) into after_triggers from pg_trigger t where t.tgconstraint=constraint_oid;
    select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into after_deps from pg_depend d
      where (d.classid='pg_constraint'::regclass and d.objid=constraint_oid) or (d.refclassid='pg_constraint'::regclass and d.refobjid=constraint_oid);
    if before_row is distinct from after_row or before_triggers is distinct from after_triggers or before_deps is distinct from after_deps then
      raise exception 'Constraint metadata changed: %',r.old_name;
    end if;
    renamed:=renamed+1;
  end loop;
  if renamed<>74 then raise exception 'Expected 74 renames, got %',renamed; end if;
end
$migration$;
notify pgrst,'reload schema';
