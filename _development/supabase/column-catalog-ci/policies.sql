create policy "account_states-visible" on "public"."account_states" as PERMISSIVE for SELECT to "authenticated" using (true);
create policy "Read own VATRA ID" on "public"."accounts" as PERMISSIVE for SELECT to "authenticated" using ((( SELECT auth.uid() AS uid) = user_id));
create policy "active_account" on "public"."accounts" as RESTRICTIVE for INSERT to "authenticated" with check (( SELECT security_private.allowed() AS allowed));
create policy "active_account-delete" on "public"."accounts" as RESTRICTIVE for DELETE to "authenticated" using (( SELECT security_private.allowed() AS allowed));
create policy "active_account-update" on "public"."accounts" as RESTRICTIVE for UPDATE to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "album_photo-likes-active" on "public"."album_photo-likes" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "album_photo-likes-insert" on "public"."album_photo-likes" as PERMISSIVE for INSERT to "authenticated" with check (((liker_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM album_photos p
  WHERE (p.id = "album_photo-likes".photo_id)))));
create policy "album_photo-likes-read" on "public"."album_photo-likes" as PERMISSIVE for SELECT to "authenticated" using ((EXISTS ( SELECT 1
   FROM album_photos p
  WHERE (p.id = "album_photo-likes".photo_id))));
create policy "album_photo-likes-remove" on "public"."album_photo-likes" as PERMISSIVE for DELETE to "authenticated" using ((liker_id = ( SELECT auth.uid() AS uid)));
create policy "album_photos-active-only" on "public"."album_photos" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "album_photos-archive-visibility" on "public"."album_photos" as RESTRICTIVE for SELECT to "authenticated" using (((archived_at IS NULL) OR (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = album_photos.owner_vatra_id))))));
create policy "album_photos-owner-delete" on "public"."album_photos" as PERMISSIVE for DELETE to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts me
  WHERE ((me.user_id = ( SELECT auth.uid() AS uid)) AND (me.vatra_id = album_photos.owner_vatra_id)))));
create policy "album_photos-owner-insert" on "public"."album_photos" as PERMISSIVE for INSERT to "authenticated" with check ((EXISTS ( SELECT 1
   FROM (photo_albums a
     JOIN accounts me ON ((me.vatra_id = a.owner_vatra_id)))
  WHERE ((a.id = album_photos.album_id) AND (a.owner_vatra_id = album_photos.owner_vatra_id) AND (me.user_id = ( SELECT auth.uid() AS uid))))));
create policy "album_photos-owner-update" on "public"."album_photos" as PERMISSIVE for UPDATE to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts me
  WHERE ((me.user_id = ( SELECT auth.uid() AS uid)) AND (me.vatra_id = album_photos.owner_vatra_id))))) with check ((EXISTS ( SELECT 1
   FROM (accounts me
     JOIN photo_albums album ON ((album.owner_vatra_id = me.vatra_id)))
  WHERE ((me.user_id = ( SELECT auth.uid() AS uid)) AND (album.id = album_photos.album_id) AND (me.vatra_id = album_photos.owner_vatra_id)))));
create policy "album_photos-reader" on "public"."album_photos" as PERMISSIVE for SELECT to "authenticated" using ((EXISTS ( SELECT 1
   FROM photo_albums a
  WHERE ((a.id = album_photos.album_id) AND (a.owner_vatra_id = album_photos.owner_vatra_id)))));
create policy "active_account" on "public"."avatar_comment-likes" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "avatar_comment-likes-delete-own" on "public"."avatar_comment-likes" as PERMISSIVE for DELETE to "authenticated" using ((liker_id = ( SELECT auth.uid() AS uid)));
create policy "avatar_comment-likes-insert-own" on "public"."avatar_comment-likes" as PERMISSIVE for INSERT to "authenticated" with check (((liker_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM avatar_comments c
  WHERE (c.id = "avatar_comment-likes".comment_id)))));
create policy "avatar_comment-likes-read" on "public"."avatar_comment-likes" as PERMISSIVE for SELECT to "authenticated" using ((EXISTS ( SELECT 1
   FROM avatar_comments c
  WHERE (c.id = "avatar_comment-likes".comment_id))));
create policy "active_account" on "public"."avatar_comments" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "avatar comments visible to signed-in members" on "public"."avatar_comments" as PERMISSIVE for SELECT to "authenticated" using ((moderation_status <> 'hidden'::text));
create policy "avatar_comment-author-edit-body" on "public"."avatar_comments" as PERMISSIVE for UPDATE to "authenticated" using (((author_id = ( SELECT auth.uid() AS uid)) AND (moderation_status = 'visible'::text))) with check (((author_id = ( SELECT auth.uid() AS uid)) AND (moderation_status = 'visible'::text)));
create policy "block_hide-avatar-comments" on "public"."avatar_comments" as RESTRICTIVE for SELECT to "authenticated" using (((NOT "has_block-between"(owner_vatra_id)) AND (NOT "has_block-between"(author_vatra_id))));
create policy "block_prevent-avatar-comments" on "public"."avatar_comments" as RESTRICTIVE for INSERT to "authenticated" with check ((NOT "has_block-between"(owner_vatra_id)));
create policy "members can comment on gallery avatars as themselves" on "public"."avatar_comments" as PERMISSIVE for INSERT to "authenticated" with check (((author_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = avatar_comments.author_vatra_id)))) AND (avatar_path ~ (('^'::text || (owner_vatra_id)::text) || '/avatar/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$'::text)) AND (EXISTS ( SELECT 1
   FROM storage.objects o
  WHERE ((o.bucket_id = 'avatars'::text) AND (o.name = avatar_comments.avatar_path)))) AND ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = avatar_comments.owner_vatra_id)))) OR (COALESCE(( SELECT p.profile_visibility
   FROM profile_preferences p
  WHERE (p.vatra_id = avatar_comments.owner_vatra_id)), 'public'::text) = 'public'::text) OR (EXISTS ( SELECT 1
   FROM (friendships f
     JOIN accounts a ON ((a.user_id = ( SELECT auth.uid() AS uid))))
  WHERE ((f.status = 'accepted'::text) AND (((f.requester_id = a.vatra_id) AND (f.recipient_id = avatar_comments.owner_vatra_id)) OR ((f.recipient_id = a.vatra_id) AND (f.requester_id = avatar_comments.owner_vatra_id)))))))));
create policy "members can remove own avatar comments" on "public"."avatar_comments" as PERMISSIVE for DELETE to "authenticated" using ((author_id = ( SELECT auth.uid() AS uid)));
create policy "active_account" on "public"."avatar_likes" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "avatar likes visible to signed-in members" on "public"."avatar_likes" as PERMISSIVE for SELECT to "authenticated" using (true);
create policy "block_hide-avatar-likes" on "public"."avatar_likes" as RESTRICTIVE for SELECT to "authenticated" using ((NOT "has_block-between"(owner_vatra_id)));
create policy "block_prevent-avatar-likes" on "public"."avatar_likes" as RESTRICTIVE for INSERT to "authenticated" with check ((NOT "has_block-between"(owner_vatra_id)));
create policy "members can like gallery avatars as themselves" on "public"."avatar_likes" as PERMISSIVE for INSERT to "authenticated" with check (((liker_id = ( SELECT auth.uid() AS uid)) AND (avatar_path ~ (('^'::text || (owner_vatra_id)::text) || '/avatar/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$'::text)) AND (EXISTS ( SELECT 1
   FROM storage.objects o
  WHERE ((o.bucket_id = 'avatars'::text) AND (o.name = avatar_likes.avatar_path)))) AND ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = avatar_likes.owner_vatra_id)))) OR (COALESCE(( SELECT p.profile_visibility
   FROM profile_preferences p
  WHERE (p.vatra_id = avatar_likes.owner_vatra_id)), 'public'::text) = 'public'::text) OR (EXISTS ( SELECT 1
   FROM (friendships f
     JOIN accounts a ON ((a.user_id = ( SELECT auth.uid() AS uid))))
  WHERE ((f.status = 'accepted'::text) AND (((f.requester_id = a.vatra_id) AND (f.recipient_id = avatar_likes.owner_vatra_id)) OR ((f.recipient_id = a.vatra_id) AND (f.requester_id = avatar_likes.owner_vatra_id)))))))));
create policy "members can remove only own avatar likes" on "public"."avatar_likes" as PERMISSIVE for DELETE to "authenticated" using ((liker_id = ( SELECT auth.uid() AS uid)));
create policy "avatar_description-active" on "public"."avatar_photo-descriptions" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "avatar_description-owner-delete" on "public"."avatar_photo-descriptions" as PERMISSIVE for DELETE to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = "avatar_photo-descriptions".owner_vatra_id)))));
create policy "avatar_description-owner-insert" on "public"."avatar_photo-descriptions" as PERMISSIVE for INSERT to "authenticated" with check (((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = "avatar_photo-descriptions".owner_vatra_id)))) AND (EXISTS ( SELECT 1
   FROM storage.objects o
  WHERE ((o.bucket_id = 'avatars'::text) AND (o.name = "avatar_photo-descriptions".avatar_path))))));
create policy "avatar_description-owner-update" on "public"."avatar_photo-descriptions" as PERMISSIVE for UPDATE to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = "avatar_photo-descriptions".owner_vatra_id))))) with check (((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = "avatar_photo-descriptions".owner_vatra_id)))) AND (EXISTS ( SELECT 1
   FROM storage.objects o
  WHERE ((o.bucket_id = 'avatars'::text) AND (o.name = "avatar_photo-descriptions".avatar_path))))));
create policy "avatar_description-read" on "public"."avatar_photo-descriptions" as PERMISSIVE for SELECT to "authenticated" using (((EXISTS ( SELECT 1
   FROM storage.objects o
  WHERE ((o.bucket_id = 'avatars'::text) AND (o.name = "avatar_photo-descriptions".avatar_path)))) AND ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = "avatar_photo-descriptions".owner_vatra_id)))) OR ((NOT "has_block-between"(owner_vatra_id)) AND ((COALESCE(( SELECT p.profile_visibility
   FROM profile_preferences p
  WHERE (p.vatra_id = "avatar_photo-descriptions".owner_vatra_id)), 'public'::text) = 'public'::text) OR (EXISTS ( SELECT 1
   FROM (accounts a
     JOIN friendships f ON ((((f.requester_id = a.vatra_id) AND (f.recipient_id = "avatar_photo-descriptions".owner_vatra_id)) OR ((f.recipient_id = a.vatra_id) AND (f.requester_id = "avatar_photo-descriptions".owner_vatra_id)))))
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (f.status = 'accepted'::text)))))))));
create policy "avatar tags visible only to photo viewers or tagged members" on "public"."avatar_photo-tags" as PERMISSIVE for SELECT to "authenticated" using (((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = ANY (ARRAY["avatar_photo-tags".owner_vatra_id, "avatar_photo-tags".tagged_vatra_id]))))) OR ((NOT "has_block-between"(owner_vatra_id)) AND (NOT "has_block-between"(tagged_vatra_id)) AND ((COALESCE(( SELECT p.profile_visibility
   FROM profile_preferences p
  WHERE (p.vatra_id = "avatar_photo-tags".owner_vatra_id)), 'public'::text) = 'public'::text) OR (EXISTS ( SELECT 1
   FROM (accounts a
     JOIN friendships f ON ((((f.requester_id = a.vatra_id) AND (f.recipient_id = "avatar_photo-tags".owner_vatra_id)) OR ((f.recipient_id = a.vatra_id) AND (f.requester_id = "avatar_photo-tags".owner_vatra_id)))))
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (f.status = 'accepted'::text))))))));
create policy "only photo owner can tag existing avatar" on "public"."avatar_photo-tags" as PERMISSIVE for INSERT to "authenticated" with check (((created_by = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = "avatar_photo-tags".owner_vatra_id)))) AND (NOT "has_block-between"(tagged_vatra_id)) AND (EXISTS ( SELECT 1
   FROM storage.objects o
  WHERE ((o.bucket_id = 'avatars'::text) AND (o.name = "avatar_photo-tags".avatar_path))))));
create policy "photo owner or tagged member can remove tag" on "public"."avatar_photo-tags" as PERMISSIVE for DELETE to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = ANY (ARRAY["avatar_photo-tags".owner_vatra_id, "avatar_photo-tags".tagged_vatra_id]))))));
create policy "Anyone can read public community information" on "public"."communities" as PERMISSIVE for SELECT to "anon","authenticated" using (true);
create policy "Signed-in users can create only their own communities" on "public"."communities" as PERMISSIVE for INSERT to "authenticated" with check ((owner_id = ( SELECT auth.uid() AS uid)));
create policy "active_account" on "public"."communities" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "active_account" on "public"."community_follows" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "community_follow-delete-self" on "public"."community_follows" as PERMISSIVE for DELETE to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = community_follows.member_vatra_id)))));
create policy "community_follow-insert-self" on "public"."community_follows" as PERMISSIVE for INSERT to "authenticated" with check ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = community_follows.member_vatra_id)))));
create policy "community_follow-public-read" on "public"."community_follows" as PERMISSIVE for SELECT to "authenticated" using (((NOT (EXISTS ( SELECT 1
   FROM profile_preferences p
  WHERE ((p.vatra_id = community_follows.member_vatra_id) AND (p.profile_visibility = 'friends'::text))))) OR (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = community_follows.member_vatra_id))))));
create policy "active_account" on "public"."community_posts" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "block_hide-community-posts" on "public"."community_posts" as RESTRICTIVE for SELECT to "authenticated" using ((NOT "has_block-between"(author_vatra_id)));
create policy "community_posts-create-member" on "public"."community_posts" as PERMISSIVE for INSERT to "authenticated" with check (((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = community_posts.author_vatra_id)))) AND ((EXISTS ( SELECT 1
   FROM community_follows f
  WHERE ((f.club_id = community_posts.club_id) AND (f.member_vatra_id = community_posts.author_vatra_id)))) OR (EXISTS ( SELECT 1
   FROM communities c
  WHERE ((c.club_id = community_posts.club_id) AND (c.owner_id = ( SELECT auth.uid() AS uid))))))));
create policy "community_posts-read-followed" on "public"."community_posts" as PERMISSIVE for SELECT to "authenticated" using (((EXISTS ( SELECT 1
   FROM (community_follows f
     JOIN accounts a ON ((a.vatra_id = f.member_vatra_id)))
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (f.club_id = community_posts.club_id)))) OR (EXISTS ( SELECT 1
   FROM communities c
  WHERE ((c.club_id = community_posts.club_id) AND (c.owner_id = ( SELECT auth.uid() AS uid)))))));
create policy "community_posts-remove-own" on "public"."community_posts" as PERMISSIVE for DELETE to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = community_posts.author_vatra_id)))));
create policy "guest_read-explicit-public-text" on "public"."community_posts" as PERMISSIVE for SELECT to "anon" using ((guest_visible AND guest_private.active_member(author_vatra_id)));
create policy "hide_restricted-author" on "public"."community_posts" as RESTRICTIVE for SELECT to "authenticated" using ((NOT (EXISTS ( SELECT 1
   FROM account_states s
  WHERE ((s.vatra_id = community_posts.author_vatra_id) AND ((s.state = 'deleted'::text) OR ((s.state = 'blocked'::text) AND ((s.blocked_until IS NULL) OR (s.blocked_until > now())))))))));
create policy "Archive own feed posts" on "public"."feed_posts" as PERMISSIVE for UPDATE to "authenticated" using ((author_id = ( SELECT auth.uid() AS uid))) with check ((author_id = ( SELECT auth.uid() AS uid)));
create policy "Delete own feed posts" on "public"."feed_posts" as PERMISSIVE for DELETE to "authenticated" using ((author_id = ( SELECT auth.uid() AS uid)));
create policy "Read own and audience feed posts" on "public"."feed_posts" as PERMISSIVE for SELECT to "authenticated" using (((author_id = ( SELECT auth.uid() AS uid)) OR ((archived_at IS NULL) AND ((visibility = 'public'::text) OR ((visibility = 'friends'::text) AND (EXISTS ( SELECT 1
   FROM (friendships f
     JOIN accounts viewer ON (((viewer.vatra_id = f.requester_id) OR (viewer.vatra_id = f.recipient_id))))
  WHERE ((viewer.user_id = ( SELECT auth.uid() AS uid)) AND (f.status = 'accepted'::text) AND (((f.requester_id = feed_posts.author_vatra_id) AND (f.recipient_id = viewer.vatra_id)) OR ((f.recipient_id = feed_posts.author_vatra_id) AND (f.requester_id = viewer.vatra_id)))))))))));
create policy "Write posts as matching VATRA account" on "public"."feed_posts" as PERMISSIVE for INSERT to "authenticated" with check (((author_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = feed_posts.author_vatra_id))))));
create policy "active_account" on "public"."feed_posts" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "block_hide-member-posts" on "public"."feed_posts" as RESTRICTIVE for SELECT to "authenticated" using ((NOT "has_block-between"(author_vatra_id)));
create policy "closed_profile-posts-gate" on "public"."feed_posts" as RESTRICTIVE for SELECT to "authenticated" using (((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = feed_posts.author_vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))) OR (COALESCE(( SELECT pref.profile_visibility
   FROM profile_preferences pref
  WHERE (pref.vatra_id = feed_posts.author_vatra_id)), 'public'::text) = 'public'::text) OR (EXISTS ( SELECT 1
   FROM (friendships f
     JOIN accounts viewer ON (((viewer.vatra_id = f.requester_id) OR (viewer.vatra_id = f.recipient_id))))
  WHERE ((viewer.user_id = ( SELECT auth.uid() AS uid)) AND (f.status = 'accepted'::text) AND (((f.requester_id = feed_posts.author_vatra_id) AND (f.recipient_id = viewer.vatra_id)) OR ((f.recipient_id = feed_posts.author_vatra_id) AND (f.requester_id = viewer.vatra_id))))))));
create policy "hide_restricted-author" on "public"."feed_posts" as RESTRICTIVE for SELECT to "authenticated" using ((NOT (EXISTS ( SELECT 1
   FROM account_states s
  WHERE ((s.vatra_id = feed_posts.author_vatra_id) AND ((s.state = 'deleted'::text) OR ((s.state = 'blocked'::text) AND ((s.blocked_until IS NULL) OR (s.blocked_until > now())))))))));
create policy "active_account" on "public"."friendships" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "block_hide-friendships" on "public"."friendships" as RESTRICTIVE for SELECT to "authenticated" using (((NOT "has_block-between"(requester_id)) AND (NOT "has_block-between"(recipient_id))));
create policy "block_prevent-friend-accept" on "public"."friendships" as RESTRICTIVE for UPDATE to "authenticated" using (((NOT "has_block-between"(requester_id)) AND (NOT "has_block-between"(recipient_id)))) with check (((NOT "has_block-between"(requester_id)) AND (NOT "has_block-between"(recipient_id))));
create policy "block_prevent-friend-requests" on "public"."friendships" as RESTRICTIVE for INSERT to "authenticated" with check (((NOT "has_block-between"(requester_id)) AND (NOT "has_block-between"(recipient_id))));
create policy "friends_accept-recipient" on "public"."friendships" as PERMISSIVE for UPDATE to "authenticated" using (((status = 'pending'::text) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = friendships.recipient_id)))))) with check (((status = 'accepted'::text) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = friendships.recipient_id))))));
create policy "friends_read-accepted-or-own" on "public"."friendships" as PERMISSIVE for SELECT to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = ANY (ARRAY[friendships.requester_id, friendships.recipient_id]))))));
create policy "friends_read-public-accepted" on "public"."friendships" as PERMISSIVE for SELECT to "authenticated" using (((status = 'accepted'::text) AND (NOT (EXISTS ( SELECT 1
   FROM profile_preferences p
  WHERE ((p.vatra_id = ANY (ARRAY[friendships.requester_id, friendships.recipient_id])) AND (p.profile_visibility <> 'public'::text)))))));
create policy "friends_remove-own" on "public"."friendships" as PERMISSIVE for DELETE to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = ANY (ARRAY[friendships.requester_id, friendships.recipient_id]))))));
create policy "friends_request-own" on "public"."friendships" as PERMISSIVE for INSERT to "authenticated" with check (((status = 'pending'::text) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = friendships.requester_id))))));
create policy "active_account" on "public"."marketplace_cases" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "market_case-create" on "public"."marketplace_cases" as PERMISSIVE for INSERT to "authenticated" with check (((submitter = ( SELECT auth.uid() AS uid)) AND (state = 'open'::text) AND (EXISTS ( SELECT 1
   FROM marketplace_listings l
  WHERE ((l.id = marketplace_cases.listing_id) AND (((marketplace_cases.kind = 'report'::text) AND (NOT (EXISTS ( SELECT 1
           FROM accounts a
          WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = l.seller_vatra_id))))) AND (l.status = 'active'::text) AND (l.moderation_status = 'approved'::text)) OR ((marketplace_cases.kind = 'appeal'::text) AND (EXISTS ( SELECT 1
           FROM accounts a
          WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = l.seller_vatra_id)))) AND (l.moderation_status = 'rejected'::text))))))));
create policy "market_case-read" on "public"."marketplace_cases" as PERMISSIVE for SELECT to "authenticated" using (((submitter = ( SELECT auth.uid() AS uid)) OR ( SELECT market_private.is_moderator() AS is_moderator)));
create policy "market_case-resolve" on "public"."marketplace_cases" as PERMISSIVE for UPDATE to "authenticated" using (( SELECT market_private.is_moderator() AS is_moderator)) with check ((( SELECT market_private.is_moderator() AS is_moderator) AND ((state = 'open'::text) OR (char_length(btrim(resolution)) >= 3))));
create policy "active_account" on "public"."marketplace_listings" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "market_create" on "public"."marketplace_listings" as PERMISSIVE for INSERT to "authenticated" with check (((seller_id = ( SELECT auth.uid() AS uid)) AND rules_accepted AND (moderation_status = 'pending'::text) AND (NOT market_private.is_suspended(seller_vatra_id)) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = marketplace_listings.seller_vatra_id))))));
create policy "market_delete" on "public"."marketplace_listings" as PERMISSIVE for DELETE to "authenticated" using ((seller_id = ( SELECT auth.uid() AS uid)));
create policy "market_moderator-update" on "public"."marketplace_listings" as PERMISSIVE for UPDATE to "authenticated" using (( SELECT market_private.is_moderator() AS is_moderator)) with check (( SELECT market_private.is_moderator() AS is_moderator));
create policy "market_read" on "public"."marketplace_listings" as PERMISSIVE for SELECT to "authenticated" using (((seller_id = ( SELECT auth.uid() AS uid)) OR ( SELECT market_private.is_moderator() AS is_moderator) OR ((status = 'active'::text) AND (moderation_status = 'approved'::text) AND (NOT market_private.is_suspended(seller_vatra_id)) AND (NOT "has_block-between"(seller_vatra_id)))));
create policy "market_update" on "public"."marketplace_listings" as PERMISSIVE for UPDATE to "authenticated" using ((seller_id = ( SELECT auth.uid() AS uid))) with check ((seller_id = ( SELECT auth.uid() AS uid)));
create policy "active_account" on "public"."marketplace_moderation-history" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "market_history-read" on "public"."marketplace_moderation-history" as PERMISSIVE for SELECT to "authenticated" using ((( SELECT market_private.is_moderator() AS is_moderator) OR ((event = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'suspended'::text, 'unsuspended'::text])) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = "marketplace_moderation-history".seller_vatra_id)))))));
create policy "active_account" on "public"."marketplace_moderators" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "market_moderator-self" on "public"."marketplace_moderators" as PERMISSIVE for SELECT to "authenticated" using ((user_id = ( SELECT auth.uid() AS uid)));
create policy "active_account" on "public"."marketplace_suspensions" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "market_suspension-delete" on "public"."marketplace_suspensions" as PERMISSIVE for DELETE to "authenticated" using (( SELECT market_private.is_moderator() AS is_moderator));
create policy "market_suspension-insert" on "public"."marketplace_suspensions" as PERMISSIVE for INSERT to "authenticated" with check ((( SELECT market_private.is_moderator() AS is_moderator) AND (NOT (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = marketplace_suspensions.seller_vatra_id)))))));
create policy "market_suspension-read" on "public"."marketplace_suspensions" as PERMISSIVE for SELECT to "authenticated" using ((( SELECT market_private.is_moderator() AS is_moderator) OR (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = marketplace_suspensions.seller_vatra_id))))));
create policy "active_account" on "public"."member_blocks" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "block_owner-delete" on "public"."member_blocks" as PERMISSIVE for DELETE to "authenticated" using ((blocker_vatra_id = ( SELECT a.vatra_id
   FROM accounts a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))));
create policy "block_owner-insert" on "public"."member_blocks" as PERMISSIVE for INSERT to "authenticated" with check (((blocker_vatra_id = ( SELECT a.vatra_id
   FROM accounts a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))) AND (blocked_vatra_id <> blocker_vatra_id)));
create policy "block_participants-read" on "public"."member_blocks" as PERMISSIVE for SELECT to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = ANY (ARRAY[member_blocks.blocker_vatra_id, member_blocks.blocked_vatra_id]))))));
create policy "Public VATRA ID lookup" on "public"."member_directory" as PERMISSIVE for SELECT to "anon","authenticated" using (true);
create policy "active_account" on "public"."member_directory" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "active_account" on "public"."member_notifications" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "block_hide-member-notifications" on "public"."member_notifications" as RESTRICTIVE for SELECT to "authenticated" using ((NOT "has_block-between"(actor_vatra_id)));
create policy "member_notifications-delete-self" on "public"."member_notifications" as PERMISSIVE for DELETE to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = member_notifications.recipient_vatra_id)))));
create policy "member_notifications-read-self" on "public"."member_notifications" as PERMISSIVE for SELECT to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = member_notifications.recipient_vatra_id)))));
create policy "member_notifications-update-self" on "public"."member_notifications" as PERMISSIVE for UPDATE to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = member_notifications.recipient_vatra_id))))) with check ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = member_notifications.recipient_vatra_id)))));
create policy "active_account" on "public"."onboarding_done" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "onboarding_own-insert" on "public"."onboarding_done" as PERMISSIVE for INSERT to "authenticated" with check ((( SELECT security_private.allowed() AS allowed) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = onboarding_done.vatra_id))))));
create policy "onboarding_own-read" on "public"."onboarding_done" as PERMISSIVE for SELECT to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = onboarding_done.vatra_id)))));
create policy "album_comment-photo-matches-album" on "public"."photo_album-comments" as RESTRICTIVE for ALL to "authenticated" using (((photo_id IS NULL) OR (EXISTS ( SELECT 1
   FROM album_photos p
  WHERE ((p.id = "photo_album-comments".photo_id) AND (p.album_id = "photo_album-comments".album_id)))))) with check (((photo_id IS NULL) OR (EXISTS ( SELECT 1
   FROM album_photos p
  WHERE ((p.id = "photo_album-comments".photo_id) AND (p.album_id = "photo_album-comments".album_id))))));
create policy "album_comments-active-only" on "public"."photo_album-comments" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "album_comments-delete" on "public"."photo_album-comments" as PERMISSIVE for DELETE to "authenticated" using (((author_id = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM (photo_albums a
     JOIN accounts me ON ((me.vatra_id = a.owner_vatra_id)))
  WHERE ((a.id = "photo_album-comments".album_id) AND (me.user_id = ( SELECT auth.uid() AS uid)))))));
create policy "album_comments-reader" on "public"."photo_album-comments" as PERMISSIVE for SELECT to "authenticated" using ((EXISTS ( SELECT 1
   FROM photo_albums a
  WHERE (a.id = "photo_album-comments".album_id))));
create policy "album_comments-write" on "public"."photo_album-comments" as PERMISSIVE for INSERT to "authenticated" with check (((author_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM accounts me
  WHERE ((me.user_id = ( SELECT auth.uid() AS uid)) AND (me.vatra_id = "photo_album-comments".author_vatra_id)))) AND (EXISTS ( SELECT 1
   FROM photo_albums a
  WHERE ((a.id = "photo_album-comments".album_id) AND (a.comments_mode <> 'off'::text) AND ((a.comments_mode = 'everyone'::text) OR (a.owner_vatra_id = "photo_album-comments".author_vatra_id) OR (EXISTS ( SELECT 1
           FROM friendships f
          WHERE ((f.status = 'accepted'::text) AND (((f.requester_id = a.owner_vatra_id) AND (f.recipient_id = "photo_album-comments".author_vatra_id)) OR ((f.recipient_id = a.owner_vatra_id) AND (f.requester_id = "photo_album-comments".author_vatra_id))))))))))));
create policy "albums_active-only" on "public"."photo_albums" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "albums_owner-delete" on "public"."photo_albums" as PERMISSIVE for DELETE to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts me
  WHERE ((me.user_id = ( SELECT auth.uid() AS uid)) AND (me.vatra_id = photo_albums.owner_vatra_id)))));
create policy "albums_owner-insert" on "public"."photo_albums" as PERMISSIVE for INSERT to "authenticated" with check ((EXISTS ( SELECT 1
   FROM accounts me
  WHERE ((me.user_id = ( SELECT auth.uid() AS uid)) AND (me.vatra_id = photo_albums.owner_vatra_id)))));
create policy "albums_owner-update" on "public"."photo_albums" as PERMISSIVE for UPDATE to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts me
  WHERE ((me.user_id = ( SELECT auth.uid() AS uid)) AND (me.vatra_id = photo_albums.owner_vatra_id))))) with check ((EXISTS ( SELECT 1
   FROM accounts me
  WHERE ((me.user_id = ( SELECT auth.uid() AS uid)) AND (me.vatra_id = photo_albums.owner_vatra_id)))));
create policy "albums_reader" on "public"."photo_albums" as PERMISSIVE for SELECT to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts me
  WHERE ((me.user_id = ( SELECT auth.uid() AS uid)) AND ((me.vatra_id = photo_albums.owner_vatra_id) OR ((NOT (EXISTS ( SELECT 1
           FROM member_blocks b
          WHERE (((b.blocker_vatra_id = photo_albums.owner_vatra_id) AND (b.blocked_vatra_id = me.vatra_id)) OR ((b.blocked_vatra_id = photo_albums.owner_vatra_id) AND (b.blocker_vatra_id = me.vatra_id)))))) AND ((COALESCE(( SELECT pref.profile_visibility
           FROM profile_preferences pref
          WHERE (pref.vatra_id = photo_albums.owner_vatra_id)), 'public'::text) = 'public'::text) OR (EXISTS ( SELECT 1
           FROM friendships f
          WHERE ((f.status = 'accepted'::text) AND (((f.requester_id = photo_albums.owner_vatra_id) AND (f.recipient_id = me.vatra_id)) OR ((f.recipient_id = photo_albums.owner_vatra_id) AND (f.requester_id = me.vatra_id))))))) AND ((photo_albums.visibility = 'public'::text) OR ((photo_albums.visibility = 'friends'::text) AND (EXISTS ( SELECT 1
           FROM friendships f
          WHERE ((f.status = 'accepted'::text) AND (((f.requester_id = photo_albums.owner_vatra_id) AND (f.recipient_id = me.vatra_id)) OR ((f.recipient_id = photo_albums.owner_vatra_id) AND (f.requester_id = me.vatra_id))))))))))))));
create policy "active_account" on "public"."post_comment-likes" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "post_comment-likes-add-self" on "public"."post_comment-likes" as PERMISSIVE for INSERT to "authenticated" with check (((liker_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM post_comments c
  WHERE (c.id = "post_comment-likes".comment_id)))));
create policy "post_comment-likes-read" on "public"."post_comment-likes" as PERMISSIVE for SELECT to "authenticated" using ((EXISTS ( SELECT 1
   FROM post_comments c
  WHERE (c.id = "post_comment-likes".comment_id))));
create policy "post_comment-likes-remove-self" on "public"."post_comment-likes" as PERMISSIVE for DELETE to "authenticated" using ((liker_id = ( SELECT auth.uid() AS uid)));
create policy "active_account" on "public"."post_comments" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "comment_author-edit-body" on "public"."post_comments" as PERMISSIVE for UPDATE to "authenticated" using (((author_id = ( SELECT auth.uid() AS uid)) AND (moderation_status = 'visible'::text))) with check (((author_id = ( SELECT auth.uid() AS uid)) AND (moderation_status = 'visible'::text)));
create policy "post_comments-delete-self" on "public"."post_comments" as PERMISSIVE for DELETE to "authenticated" using ((author_id = ( SELECT auth.uid() AS uid)));
create policy "post_comments-enabled-gate" on "public"."post_comments" as RESTRICTIVE for INSERT to "authenticated" with check (((post_kind <> 'person'::text) OR (EXISTS ( SELECT 1
   FROM feed_posts p
  WHERE ((p.id = post_comments.post_id) AND p.comments_enabled AND (p.archived_at IS NULL))))));
create policy "post_comments-read-accessible" on "public"."post_comments" as PERMISSIVE for SELECT to "authenticated" using (((moderation_status <> 'hidden'::text) AND (((post_kind = 'person'::text) AND (EXISTS ( SELECT 1
   FROM feed_posts p
  WHERE (p.id = post_comments.post_id)))) OR ((post_kind = 'group'::text) AND (EXISTS ( SELECT 1
   FROM community_posts p
  WHERE (p.id = post_comments.post_id)))))));
create policy "post_comments-write-self" on "public"."post_comments" as PERMISSIVE for INSERT to "authenticated" with check (((author_id = ( SELECT auth.uid() AS uid)) AND (moderation_status = 'visible'::text) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = post_comments.author_vatra_id)))) AND (((post_kind = 'person'::text) AND (EXISTS ( SELECT 1
   FROM feed_posts p
  WHERE (p.id = post_comments.post_id)))) OR ((post_kind = 'group'::text) AND (EXISTS ( SELECT 1
   FROM community_posts p
  WHERE (p.id = post_comments.post_id)))))));
create policy "active_account" on "public"."post_like-members" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "post_liker-member-read-accessible" on "public"."post_like-members" as PERMISSIVE for SELECT to "authenticated" using ((((post_kind = 'person'::text) AND (EXISTS ( SELECT 1
   FROM feed_posts p
  WHERE (p.id = "post_like-members".post_id)))) OR ((post_kind = 'group'::text) AND (EXISTS ( SELECT 1
   FROM community_posts p
  WHERE (p.id = "post_like-members".post_id))))));
create policy "active_account" on "public"."post_likes" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "post_likes-delete-self" on "public"."post_likes" as PERMISSIVE for DELETE to "authenticated" using ((liker_id = ( SELECT auth.uid() AS uid)));
create policy "post_likes-read-accessible" on "public"."post_likes" as PERMISSIVE for SELECT to "authenticated" using ((((post_kind = 'person'::text) AND (EXISTS ( SELECT 1
   FROM feed_posts p
  WHERE (p.id = post_likes.post_id)))) OR ((post_kind = 'group'::text) AND (EXISTS ( SELECT 1
   FROM community_posts p
  WHERE (p.id = post_likes.post_id))))));
create policy "post_likes-write-self" on "public"."post_likes" as PERMISSIVE for INSERT to "authenticated" with check (((liker_id = ( SELECT auth.uid() AS uid)) AND (((post_kind = 'person'::text) AND (EXISTS ( SELECT 1
   FROM feed_posts p
  WHERE (p.id = post_likes.post_id)))) OR ((post_kind = 'group'::text) AND (EXISTS ( SELECT 1
   FROM community_posts p
  WHERE (p.id = post_likes.post_id)))))));
create policy "Read counts for visible polls" on "public"."post_poll-counts" as PERMISSIVE for SELECT to "authenticated" using ((EXISTS ( SELECT 1
   FROM feed_posts p
  WHERE ((p.id = "post_poll-counts".post_id) AND (p.poll IS NOT NULL)))));
create policy "active_account" on "public"."post_poll-counts" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "Read nonanonymous choices on visible posts" on "public"."post_poll-visible-choices" as PERMISSIVE for SELECT to "authenticated" using ((EXISTS ( SELECT 1
   FROM feed_posts p
  WHERE ((p.id = "post_poll-visible-choices".post_id) AND (p.archived_at IS NULL) AND (p.poll IS NOT NULL) AND ((p.poll ->> 'anonymous'::text) = 'false'::text)))));
create policy "active_account" on "public"."post_poll-visible-choices" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "Insert own poll vote" on "public"."post_poll-votes" as PERMISSIVE for INSERT to "authenticated" with check (((voter_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM feed_posts p
  WHERE (p.id = "post_poll-votes".post_id)))));
create policy "Read only own poll votes" on "public"."post_poll-votes" as PERMISSIVE for SELECT to "authenticated" using (((voter_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM feed_posts p
  WHERE (p.id = "post_poll-votes".post_id)))));
create policy "Remove own poll vote" on "public"."post_poll-votes" as PERMISSIVE for DELETE to "authenticated" using (((voter_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM feed_posts p
  WHERE ((p.id = "post_poll-votes".post_id) AND (p.archived_at IS NULL) AND (p.poll IS NOT NULL) AND ((p.poll ->> 'allow_revote'::text) = 'true'::text) AND ((NULLIF((p.poll ->> 'closes_at'::text), ''::text) IS NULL) OR (((p.poll ->> 'closes_at'::text))::timestamp with time zone > now())))))));
create policy "Update own poll vote" on "public"."post_poll-votes" as PERMISSIVE for UPDATE to "authenticated" using (((voter_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM feed_posts p
  WHERE ((p.id = "post_poll-votes".post_id) AND (p.archived_at IS NULL) AND (p.poll IS NOT NULL) AND ((p.poll ->> 'allow_revote'::text) = 'true'::text) AND ((NULLIF((p.poll ->> 'closes_at'::text), ''::text) IS NULL) OR (((p.poll ->> 'closes_at'::text))::timestamp with time zone > now()))))))) with check ((voter_id = ( SELECT auth.uid() AS uid)));
create policy "active_account" on "public"."post_poll-votes" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "Read own saved posts" on "public"."post_saves" as PERMISSIVE for SELECT to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = post_saves.owner_vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))));
create policy "Save own posts" on "public"."post_saves" as PERMISSIVE for INSERT to "authenticated" with check ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = post_saves.owner_vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))));
create policy "Unsave own posts" on "public"."post_saves" as PERMISSIVE for DELETE to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = post_saves.owner_vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))));
create policy "active_account" on "public"."post_saves" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "active_account" on "public"."profile_details" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "block_hide-profile-details" on "public"."profile_details" as RESTRICTIVE for SELECT to "authenticated" using ((NOT "has_block-between"(vatra_id)));
create policy "profile_details-audience-read" on "public"."profile_details" as PERMISSIVE for SELECT to "authenticated" using (((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_details.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))) OR (((visibility = 'public'::text) OR ((visibility = 'friends'::text) AND (EXISTS ( SELECT 1
   FROM (friendships f
     JOIN accounts viewer ON (((viewer.vatra_id = f.requester_id) OR (viewer.vatra_id = f.recipient_id))))
  WHERE ((viewer.user_id = ( SELECT auth.uid() AS uid)) AND (f.status = 'accepted'::text) AND (((f.requester_id = profile_details.vatra_id) AND (f.recipient_id = viewer.vatra_id)) OR ((f.recipient_id = profile_details.vatra_id) AND (f.requester_id = viewer.vatra_id)))))))) AND ((COALESCE(( SELECT pref.profile_visibility
   FROM profile_preferences pref
  WHERE (pref.vatra_id = profile_details.vatra_id)), 'public'::text) = 'public'::text) OR (EXISTS ( SELECT 1
   FROM (friendships f
     JOIN accounts viewer ON (((viewer.vatra_id = f.requester_id) OR (viewer.vatra_id = f.recipient_id))))
  WHERE ((viewer.user_id = ( SELECT auth.uid() AS uid)) AND (f.status = 'accepted'::text) AND (((f.requester_id = profile_details.vatra_id) AND (f.recipient_id = viewer.vatra_id)) OR ((f.recipient_id = profile_details.vatra_id) AND (f.requester_id = viewer.vatra_id))))))))));
create policy "profile_details-delete-owner" on "public"."profile_details" as PERMISSIVE for DELETE to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_details.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))));
create policy "profile_details-insert-owner" on "public"."profile_details" as PERMISSIVE for INSERT to "authenticated" with check ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_details.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))));
create policy "profile_details-update-owner" on "public"."profile_details" as PERMISSIVE for UPDATE to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_details.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid)))))) with check ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_details.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))));
create policy "active_account" on "public"."profile_gifts" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "block_hide-profile-gifts" on "public"."profile_gifts" as RESTRICTIVE for SELECT to "authenticated" using ((NOT "has_block-between"(recipient_vatra_id)));
create policy "gift_profiles-read" on "public"."profile_gifts" as PERMISSIVE for SELECT to "authenticated" using (true);
create policy "active_account" on "public"."profile_media" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "closed_profile-media-gate" on "public"."profile_media" as RESTRICTIVE for SELECT to "authenticated" using (((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_media.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))) OR (COALESCE(( SELECT pref.profile_visibility
   FROM profile_preferences pref
  WHERE (pref.vatra_id = profile_media.vatra_id)), 'public'::text) = 'public'::text) OR (EXISTS ( SELECT 1
   FROM (friendships f
     JOIN accounts viewer ON (((viewer.vatra_id = f.requester_id) OR (viewer.vatra_id = f.recipient_id))))
  WHERE ((viewer.user_id = ( SELECT auth.uid() AS uid)) AND (f.status = 'accepted'::text) AND (((f.requester_id = profile_media.vatra_id) AND (f.recipient_id = viewer.vatra_id)) OR ((f.recipient_id = profile_media.vatra_id) AND (f.requester_id = viewer.vatra_id))))))));
create policy "hide_restricted-identity" on "public"."profile_media" as RESTRICTIVE for SELECT to "authenticated" using ((NOT (EXISTS ( SELECT 1
   FROM account_states s
  WHERE ((s.vatra_id = profile_media.vatra_id) AND ((s.state = 'deleted'::text) OR ((s.state = 'blocked'::text) AND ((s.blocked_until IS NULL) OR (s.blocked_until > now())))))))));
create policy "media_insert" on "public"."profile_media" as PERMISSIVE for INSERT to "authenticated" with check ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_media.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))));
create policy "media_read" on "public"."profile_media" as PERMISSIVE for SELECT to "authenticated" using (true);
create policy "media_update" on "public"."profile_media" as PERMISSIVE for UPDATE to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_media.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid)))))) with check ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_media.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))));
create policy "active_account" on "public"."profile_preferences" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "profile_preferences-insert-owner" on "public"."profile_preferences" as PERMISSIVE for INSERT to "authenticated" with check ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_preferences.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))));
create policy "profile_preferences-read" on "public"."profile_preferences" as PERMISSIVE for SELECT to "authenticated" using (true);
create policy "profile_preferences-update-owner" on "public"."profile_preferences" as PERMISSIVE for UPDATE to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_preferences.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid)))))) with check ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_preferences.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))));
create policy "active_account" on "public"."profile_presence" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "block_hide-member-presence" on "public"."profile_presence" as RESTRICTIVE for SELECT to "authenticated" using ((NOT "has_block-between"(vatra_id)));
create policy "closed_profile-presence-gate" on "public"."profile_presence" as RESTRICTIVE for SELECT to "authenticated" using (((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_presence.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))) OR (COALESCE(( SELECT pref.profile_visibility
   FROM profile_preferences pref
  WHERE (pref.vatra_id = profile_presence.vatra_id)), 'public'::text) = 'public'::text) OR (EXISTS ( SELECT 1
   FROM (friendships f
     JOIN accounts viewer ON (((viewer.vatra_id = f.requester_id) OR (viewer.vatra_id = f.recipient_id))))
  WHERE ((viewer.user_id = ( SELECT auth.uid() AS uid)) AND (f.status = 'accepted'::text) AND (((f.requester_id = profile_presence.vatra_id) AND (f.recipient_id = viewer.vatra_id)) OR ((f.recipient_id = profile_presence.vatra_id) AND (f.requester_id = viewer.vatra_id))))))));
create policy "member_presence-insert-self" on "public"."profile_presence" as PERMISSIVE for INSERT to "authenticated" with check ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_presence.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))));
create policy "member_presence-read" on "public"."profile_presence" as PERMISSIVE for SELECT to "authenticated" using (true);
create policy "member_presence-update-self" on "public"."profile_presence" as PERMISSIVE for UPDATE to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_presence.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid)))))) with check ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_presence.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))));
create policy "profile_presence-visibility-gate" on "public"."profile_presence" as RESTRICTIVE for SELECT to "authenticated" using (((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = profile_presence.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))) OR (COALESCE(( SELECT p.presence_visibility
   FROM profile_preferences p
  WHERE (p.vatra_id = profile_presence.vatra_id)), 'public'::text) = 'public'::text) OR ((( SELECT p.presence_visibility
   FROM profile_preferences p
  WHERE (p.vatra_id = profile_presence.vatra_id)) = 'friends'::text) AND (EXISTS ( SELECT 1
   FROM (friendships f
     JOIN accounts viewer ON (((viewer.vatra_id = f.requester_id) OR (viewer.vatra_id = f.recipient_id))))
  WHERE ((viewer.user_id = ( SELECT auth.uid() AS uid)) AND (f.status = 'accepted'::text) AND (((f.requester_id = profile_presence.vatra_id) AND (f.recipient_id = viewer.vatra_id)) OR ((f.recipient_id = profile_presence.vatra_id) AND (f.requester_id = viewer.vatra_id)))))))));
create policy "active_account" on "public"."profile_reports" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "profile_reports-submit-own" on "public"."profile_reports" as PERMISSIVE for INSERT to "authenticated" with check ((("reporter_user-id" = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id <> profile_reports.target_vatra_id))))));
create policy "report_pending-insert" on "public"."profile_reports" as RESTRICTIVE for INSERT to "authenticated" with check (((resolution = ''::text) AND (resolved_at IS NULL)));
create policy "report_visible-album-target" on "public"."profile_reports" as RESTRICTIVE for INSERT to "authenticated" with check (((album_id IS NULL) OR ((resolution = ''::text) AND (resolved_at IS NULL) AND (EXISTS ( SELECT 1
   FROM photo_albums a
  WHERE ((a.id = profile_reports.album_id) AND (a.owner_vatra_id = profile_reports.target_vatra_id) AND (((profile_reports.category = 'specific_album'::text) AND (NOT a.is_personal)) OR ((profile_reports.category = 'specific_photo'::text) AND (EXISTS ( SELECT 1
           FROM album_photos p
          WHERE ((p.id = profile_reports.album_photo_id) AND (p.album_id = a.id) AND (p.owner_vatra_id = a.owner_vatra_id) AND (p.media_path = profile_reports.photo_path) AND (p.archived_at IS NULL))))))))))));
create policy "report_visible-post-photo" on "public"."profile_reports" as RESTRICTIVE for INSERT to "authenticated" with check (((post_id IS NULL) OR ((category = 'specific_photo'::text) AND (resolution = ''::text) AND (resolved_at IS NULL) AND (EXISTS ( SELECT 1
   FROM feed_posts p
  WHERE ((p.id = profile_reports.post_id) AND (p.author_vatra_id = profile_reports.target_vatra_id) AND (p.author_id <> ( SELECT auth.uid() AS uid)) AND (p.archived_at IS NULL) AND (((p.media_kind = 'image'::text) AND (p.media_path = profile_reports.photo_path)) OR (p.media_items @> jsonb_build_array(jsonb_build_object('media_kind', 'image', 'media_path', profile_reports.photo_path))))))))));
create policy "active_account" on "public"."public_profiles" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "guest_public-profile-name" on "public"."public_profiles" as PERMISSIVE for SELECT to "anon" using (guest_private.public_name(vatra_id));
create policy "hide_restricted-identity" on "public"."public_profiles" as RESTRICTIVE for SELECT to "authenticated" using ((NOT (EXISTS ( SELECT 1
   FROM account_states s
  WHERE ((s.vatra_id = public_profiles.vatra_id) AND ((s.state = 'deleted'::text) OR ((s.state = 'blocked'::text) AND ((s.blocked_until IS NULL) OR (s.blocked_until > now())))))))));
create policy "public_profile-read" on "public"."public_profiles" as PERMISSIVE for SELECT to "authenticated" using (true);
create policy "public_profile-update-own-status" on "public"."public_profiles" as PERMISSIVE for UPDATE to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = public_profiles.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid)))))) with check ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = public_profiles.vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))));
create policy "Change own pending schedules" on "public"."scheduled_feed-posts" as PERMISSIVE for UPDATE to "authenticated" using (((author_id = ( SELECT auth.uid() AS uid)) AND (status = 'queued'::text))) with check (((author_id = ( SELECT auth.uid() AS uid)) AND (status = ANY (ARRAY['queued'::text, 'cancelled'::text]))));
create policy "Delete own inactive schedules" on "public"."scheduled_feed-posts" as PERMISSIVE for DELETE to "authenticated" using (((author_id = ( SELECT auth.uid() AS uid)) AND (status = ANY (ARRAY['cancelled'::text, 'failed'::text]))));
create policy "Queue only own scheduled posts" on "public"."scheduled_feed-posts" as PERMISSIVE for INSERT to "authenticated" with check (((status = 'queued'::text) AND (attempts = 0) AND ("published_post-id" IS NULL) AND (author_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = "scheduled_feed-posts".author_id) AND (a.vatra_id = "scheduled_feed-posts".author_vatra_id))))));
create policy "Read own scheduled posts" on "public"."scheduled_feed-posts" as PERMISSIVE for SELECT to "authenticated" using ((author_id = ( SELECT auth.uid() AS uid)));
create policy "active_account" on "public"."scheduled_feed-posts" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "site_maintenance-owner-update" on "public"."site_maintenance" as PERMISSIVE for UPDATE to "authenticated" using (((id = 1) AND ( SELECT security_private.is_owner() AS is_owner) AND ( SELECT security_private.allowed() AS allowed))) with check (((id = 1) AND ( SELECT security_private.is_owner() AS is_owner) AND ( SELECT security_private.allowed() AS allowed)));
create policy "site_maintenance-read" on "public"."site_maintenance" as PERMISSIVE for SELECT to "anon","authenticated" using ((id = 1));
create policy "active_account" on "public"."stories" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "block_hide-member-stories" on "public"."stories" as RESTRICTIVE for SELECT to "authenticated" using ((NOT "has_block-between"(author_vatra_id)));
create policy "story_create-self" on "public"."stories" as PERMISSIVE for INSERT to "authenticated" with check (((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = stories.author_vatra_id)))) AND (expires_at > now()) AND (expires_at <= (now() + '25:00:00'::interval))));
create policy "story_delete-self" on "public"."stories" as PERMISSIVE for DELETE to "authenticated" using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = stories.author_vatra_id)))));
create policy "story_read-access" on "public"."stories" as PERMISSIVE for SELECT to "authenticated" using (((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.vatra_id = stories.author_vatra_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))) OR ((expires_at > now()) AND ((visibility = 'public'::text) OR (EXISTS ( SELECT 1
   FROM (friendships f
     JOIN accounts me ON ((me.vatra_id = f.recipient_id)))
  WHERE ((me.user_id = ( SELECT auth.uid() AS uid)) AND (f.status = 'accepted'::text) AND (f.requester_id = stories.author_vatra_id)))) OR (EXISTS ( SELECT 1
   FROM (friendships f
     JOIN accounts me ON ((me.vatra_id = f.requester_id)))
  WHERE ((me.user_id = ( SELECT auth.uid() AS uid)) AND (f.status = 'accepted'::text) AND (f.recipient_id = stories.author_vatra_id))))))));
create policy "active_account" on "public"."story_reactions" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "story_reactions-delete-self" on "public"."story_reactions" as PERMISSIVE for DELETE to "authenticated" using (((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = story_reactions.reactor_vatra_id)))) AND (EXISTS ( SELECT 1
   FROM stories s
  WHERE ((s.id = story_reactions.story_id) AND (s.author_vatra_id <> story_reactions.reactor_vatra_id) AND (s.expires_at > now()))))));
create policy "story_reactions-insert-self" on "public"."story_reactions" as PERMISSIVE for INSERT to "authenticated" with check (((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = story_reactions.reactor_vatra_id)))) AND (EXISTS ( SELECT 1
   FROM stories s
  WHERE ((s.id = story_reactions.story_id) AND (s.author_vatra_id <> story_reactions.reactor_vatra_id) AND (s.expires_at > now()))))));
create policy "story_reactions-read-participant" on "public"."story_reactions" as PERMISSIVE for SELECT to "authenticated" using ((((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = story_reactions.reactor_vatra_id)))) AND (EXISTS ( SELECT 1
   FROM stories s
  WHERE ((s.id = story_reactions.story_id) AND (s.author_vatra_id <> story_reactions.reactor_vatra_id) AND (s.expires_at > now()))))) OR ((EXISTS ( SELECT 1
   FROM (stories s
     JOIN accounts a ON ((a.vatra_id = s.author_vatra_id)))
  WHERE ((s.id = story_reactions.story_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))) AND (NOT "has_block-between"(reactor_vatra_id)))));
create policy "story_reactions-update-self" on "public"."story_reactions" as PERMISSIVE for UPDATE to "authenticated" using (((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = story_reactions.reactor_vatra_id)))) AND (EXISTS ( SELECT 1
   FROM stories s
  WHERE ((s.id = story_reactions.story_id) AND (s.author_vatra_id <> story_reactions.reactor_vatra_id) AND (s.expires_at > now())))))) with check (((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = story_reactions.reactor_vatra_id)))) AND (EXISTS ( SELECT 1
   FROM stories s
  WHERE ((s.id = story_reactions.story_id) AND (s.author_vatra_id <> story_reactions.reactor_vatra_id) AND (s.expires_at > now()))))));
create policy "active_account" on "public"."story_views" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "story_views-insert-self" on "public"."story_views" as PERMISSIVE for INSERT to "authenticated" with check (((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = story_views.viewer_vatra_id)))) AND (EXISTS ( SELECT 1
   FROM stories s
  WHERE ((s.id = story_views.story_id) AND (s.author_vatra_id <> story_views.viewer_vatra_id) AND (s.expires_at > now()))))));
create policy "story_views-read-owner" on "public"."story_views" as PERMISSIVE for SELECT to "authenticated" using (((EXISTS ( SELECT 1
   FROM (stories s
     JOIN accounts a ON ((a.vatra_id = s.author_vatra_id)))
  WHERE ((s.id = story_views.story_id) AND (a.user_id = ( SELECT auth.uid() AS uid))))) AND (NOT "has_block-between"(viewer_vatra_id))));
create policy "active_account" on "public"."verified_accounts" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "verified_accounts-read" on "public"."verified_accounts" as PERMISSIVE for SELECT to "authenticated" using (true);
create policy "attachment_upload_owner" on "storage"."objects" as PERMISSIVE for INSERT to "authenticated" with check (((bucket_id = ANY (ARRAY['vatra-post-images'::text, 'vatra-videos'::text])) AND ((storage.foldername(name))[2] = ANY (ARRAY['posts'::text, 'stories'::text, 'comments'::text])) AND (array_length(storage.foldername(name), 1) = 2) AND ((storage.foldername(name))[1] IN ( SELECT (a.vatra_id)::text AS vatra_id
   FROM accounts a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid))))));
create policy "attachment_upload_owner_clean_buckets" on "storage"."objects" as PERMISSIVE for INSERT to "authenticated" with check (((bucket_id = ANY (ARRAY['post-images'::text, 'videos'::text])) AND ((storage.foldername(name))[2] = ANY (ARRAY['posts'::text, 'stories'::text, 'comments'::text])) AND (array_length(storage.foldername(name), 1) = 2) AND ((storage.foldername(name))[1] IN ( SELECT (a.vatra_id)::text AS vatra_id
   FROM accounts a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid))))));
create policy "clips_delete_owner" on "storage"."objects" as PERMISSIVE for DELETE to "authenticated" using (((bucket_id = 'clips'::text) AND (name ~ '^[1-9][0-9]*/clips/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](mp4|webm)$'::text) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND ((a.vatra_id)::text = split_part(objects.name, '/'::text, 1)))))));
create policy "clips_read_allowed" on "storage"."objects" as PERMISSIVE for SELECT to "authenticated" using (((bucket_id = 'clips'::text) AND (name ~ '^[1-9][0-9]*/clips/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](mp4|webm)$'::text) AND ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND ((a.vatra_id)::text = split_part(objects.name, '/'::text, 1))))) OR (EXISTS ( SELECT 1
   FROM feed_posts p
  WHERE (p.is_clip AND (p.archived_at IS NULL) AND ((p.author_vatra_id)::text = split_part(objects.name, '/'::text, 1)) AND (((p.media_items -> 0) ->> 'media_path'::text) = objects.name)))))));
create policy "clips_upload_owner" on "storage"."objects" as PERMISSIVE for INSERT to "authenticated" with check (((bucket_id = 'clips'::text) AND (name ~ '^[1-9][0-9]*/clips/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](mp4|webm)$'::text) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND ((a.vatra_id)::text = split_part(objects.name, '/'::text, 1)))))));
create policy "comments_media_read_allowed_clean_buckets" on "storage"."objects" as PERMISSIVE for SELECT to "authenticated" using (((bucket_id = ANY (ARRAY['post-images'::text, 'videos'::text])) AND ((storage.foldername(name))[2] = 'comments'::text) AND (EXISTS ( SELECT 1
   FROM post_comments c
  WHERE ((c.media_path = objects.name) AND (((c.media_kind = 'image'::text) AND (objects.bucket_id = 'post-images'::text)) OR ((c.media_kind = 'video'::text) AND (objects.bucket_id = 'videos'::text))))))));
create policy "gallery_media_read_allowed_clean_buckets" on "storage"."objects" as PERMISSIVE for SELECT to "authenticated" using (((bucket_id = ANY (ARRAY['post-images'::text, 'videos'::text])) AND ((EXISTS ( SELECT 1
   FROM feed_posts p
  WHERE ((split_part(objects.name, '/'::text, 1) = (p.author_vatra_id)::text) AND (EXISTS ( SELECT 1
           FROM jsonb_array_elements(p.media_items) item(value)
          WHERE (((item.value ->> 'media_path'::text) = objects.name) AND ((((item.value ->> 'media_kind'::text) = 'image'::text) AND (objects.bucket_id = 'post-images'::text)) OR (((item.value ->> 'media_kind'::text) = 'video'::text) AND (objects.bucket_id = 'videos'::text))))))))) OR (EXISTS ( SELECT 1
   FROM community_posts p
  WHERE ((split_part(objects.name, '/'::text, 1) = (p.author_vatra_id)::text) AND (EXISTS ( SELECT 1
           FROM jsonb_array_elements(p.media_items) item(value)
          WHERE (((item.value ->> 'media_path'::text) = objects.name) AND ((((item.value ->> 'media_kind'::text) = 'image'::text) AND (objects.bucket_id = 'post-images'::text)) OR (((item.value ->> 'media_kind'::text) = 'video'::text) AND (objects.bucket_id = 'videos'::text))))))))))));
create policy "gallery_private_webp_previews_read" on "storage"."objects" as PERMISSIVE for SELECT to "authenticated" using (((bucket_id = 'post-images'::text) AND (storage.extension(name) = 'webp'::text) AND ((storage.foldername(name))[2] = 'posts'::text) AND (array_length(storage.foldername(name), 1) = 2) AND ((EXISTS ( SELECT 1
   FROM feed_posts p
  WHERE ((split_part(objects.name, '/'::text, 1) = (p.author_vatra_id)::text) AND (EXISTS ( SELECT 1
           FROM jsonb_array_elements(p.media_items) item(value)
          WHERE (((item.value ->> 'media_kind'::text) = 'image'::text) AND ((item.value ->> 'preview_path'::text) = objects.name) AND (split_part((item.value ->> 'media_path'::text), '/'::text, 1) = (p.author_vatra_id)::text) AND (split_part((item.value ->> 'media_path'::text), '/'::text, 2) = 'posts'::text))))))) OR (EXISTS ( SELECT 1
   FROM community_posts p
  WHERE ((split_part(objects.name, '/'::text, 1) = (p.author_vatra_id)::text) AND (EXISTS ( SELECT 1
           FROM jsonb_array_elements(p.media_items) item(value)
          WHERE (((item.value ->> 'media_kind'::text) = 'image'::text) AND ((item.value ->> 'preview_path'::text) = objects.name) AND (split_part((item.value ->> 'media_path'::text), '/'::text, 1) = (p.author_vatra_id)::text) AND (split_part((item.value ->> 'media_path'::text), '/'::text, 2) = 'posts'::text))))))))));
create policy "posts_media_delete_owner_clean_buckets" on "storage"."objects" as PERMISSIVE for DELETE to "authenticated" using (((bucket_id = ANY (ARRAY['post-images'::text, 'videos'::text])) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND ((a.vatra_id)::text = (storage.foldername(objects.name))[1]))))));
create policy "posts_media_read_authenticated_clean_buckets" on "storage"."objects" as PERMISSIVE for SELECT to "authenticated" using (((bucket_id = ANY (ARRAY['post-images'::text, 'videos'::text])) AND ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND ((a.vatra_id)::text = (storage.foldername(objects.name))[1])))) OR (EXISTS ( SELECT 1
   FROM feed_posts p
  WHERE ((p.media_path = objects.name) AND (((p.media_kind = 'image'::text) AND (objects.bucket_id = 'post-images'::text)) OR ((p.media_kind = 'video'::text) AND (objects.bucket_id = 'videos'::text)))))) OR (EXISTS ( SELECT 1
   FROM community_posts p
  WHERE ((p.media_path = objects.name) AND (((p.media_kind = 'image'::text) AND (objects.bucket_id = 'post-images'::text)) OR ((p.media_kind = 'video'::text) AND (objects.bucket_id = 'videos'::text)))))))));
create policy "profile_image_delete_owner" on "storage"."objects" as PERMISSIVE for DELETE to "authenticated" using (((bucket_id = ANY (ARRAY['vatra-avatars'::text, 'vatra-covers'::text])) AND ((storage.foldername(name))[1] IN ( SELECT (a.vatra_id)::text AS vatra_id
   FROM accounts a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid))))));
create policy "profile_image_delete_owner_clean_buckets" on "storage"."objects" as PERMISSIVE for DELETE to "authenticated" using (((bucket_id = ANY (ARRAY['avatars'::text, 'covers'::text])) AND ((storage.foldername(name))[1] IN ( SELECT (a.vatra_id)::text AS vatra_id
   FROM accounts a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid))))));
create policy "profile_image_read_public" on "storage"."objects" as PERMISSIVE for SELECT to "anon","authenticated" using ((bucket_id = ANY (ARRAY['vatra-avatars'::text, 'vatra-covers'::text])));
create policy "profile_image_read_public_clean_buckets" on "storage"."objects" as PERMISSIVE for SELECT to "anon","authenticated" using ((bucket_id = ANY (ARRAY['avatars'::text, 'covers'::text])));
create policy "profile_image_upload_owner" on "storage"."objects" as PERMISSIVE for INSERT to "authenticated" with check (((((bucket_id = 'vatra-avatars'::text) AND ((storage.foldername(name))[2] = 'avatar'::text)) OR ((bucket_id = 'vatra-covers'::text) AND ((storage.foldername(name))[2] = 'cover'::text))) AND ((storage.foldername(name))[1] IN ( SELECT (a.vatra_id)::text AS vatra_id
   FROM accounts a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))) AND (array_length(storage.foldername(name), 1) = 2)));
create policy "profile_image_upload_owner_clean_buckets" on "storage"."objects" as PERMISSIVE for INSERT to "authenticated" with check (((((bucket_id = 'avatars'::text) AND ((storage.foldername(name))[2] = 'avatar'::text)) OR ((bucket_id = 'covers'::text) AND ((storage.foldername(name))[2] = 'cover'::text))) AND ((storage.foldername(name))[1] IN ( SELECT (a.vatra_id)::text AS vatra_id
   FROM accounts a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))) AND (array_length(storage.foldername(name), 1) = 2)));
create policy "stories_bucket_delete_owner" on "storage"."objects" as PERMISSIVE for DELETE to "authenticated" using (((bucket_id = 'stories'::text) AND (name ~ '^[1-9][0-9]{0,18}/story-media/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|png|webp|mp4|webm)$'::text) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND ((a.vatra_id)::text = split_part(objects.name, '/'::text, 1)))))));
create policy "stories_bucket_read_allowed" on "storage"."objects" as PERMISSIVE for SELECT to "authenticated" using (((bucket_id = 'stories'::text) AND (name ~ '^[1-9][0-9]{0,18}/story-media/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|png|webp|mp4|webm)$'::text) AND ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND ((a.vatra_id)::text = split_part(objects.name, '/'::text, 1))))) OR (EXISTS ( SELECT 1
   FROM stories s
  WHERE ((s.media_path = objects.name) AND ((s.author_vatra_id)::text = split_part(objects.name, '/'::text, 1)) AND (((s.media_kind = 'image'::text) AND (storage.extension(objects.name) = ANY (ARRAY['jpg'::text, 'png'::text, 'webp'::text]))) OR ((s.media_kind = 'video'::text) AND (storage.extension(objects.name) = ANY (ARRAY['mp4'::text, 'webm'::text]))))))))));
create policy "stories_bucket_upload_owner" on "storage"."objects" as PERMISSIVE for INSERT to "authenticated" with check (((bucket_id = 'stories'::text) AND (name ~ '^[1-9][0-9]{0,18}/story-media/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|png|webp|mp4|webm)$'::text) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND ((a.vatra_id)::text = split_part(objects.name, '/'::text, 1)))))));
create policy "stories_media_delete_owner_clean_buckets" on "storage"."objects" as PERMISSIVE for DELETE to "authenticated" using (((bucket_id = ANY (ARRAY['post-images'::text, 'videos'::text])) AND ((storage.foldername(name))[2] = 'stories'::text) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND ((a.vatra_id)::text = (storage.foldername(objects.name))[1]))))));
create policy "stories_media_read_allowed_clean_buckets" on "storage"."objects" as PERMISSIVE for SELECT to "authenticated" using (((bucket_id = ANY (ARRAY['post-images'::text, 'videos'::text])) AND ((storage.foldername(name))[2] = 'stories'::text) AND (EXISTS ( SELECT 1
   FROM stories s
  WHERE ((s.media_path = objects.name) AND (((s.media_kind = 'image'::text) AND (objects.bucket_id = 'post-images'::text)) OR ((s.media_kind = 'video'::text) AND (objects.bucket_id = 'videos'::text))))))));
create policy "vatra_admin_active_account" on "storage"."objects" as RESTRICTIVE for ALL to "authenticated" using (( SELECT security_private.allowed() AS allowed)) with check (( SELECT security_private.allowed() AS allowed));
create policy "vatra_admin_exact_report_photo" on "storage"."objects" as PERMISSIVE for SELECT to "authenticated" using (((bucket_id = ANY (ARRAY['post-images'::text, 'album-photos'::text])) AND admin_private."can_read-report-photo"(bucket_id, name)));
create policy "vatra_album_storage_owner_delete" on "storage"."objects" as PERMISSIVE for DELETE to "authenticated" using (((bucket_id = 'album-photos'::text) AND (EXISTS ( SELECT 1
   FROM accounts me
  WHERE ((me.user_id = ( SELECT auth.uid() AS uid)) AND (objects.name ~~ ((me.vatra_id)::text || '/albums/%'::text)))))));
create policy "vatra_album_storage_owner_upload" on "storage"."objects" as PERMISSIVE for INSERT to "authenticated" with check (((bucket_id = 'album-photos'::text) AND (EXISTS ( SELECT 1
   FROM (photo_albums a
     JOIN accounts me ON ((me.vatra_id = a.owner_vatra_id)))
  WHERE ((me.user_id = ( SELECT auth.uid() AS uid)) AND (objects.name ~ (((('^'::text || (a.owner_vatra_id)::text) || '/albums/'::text) || (a.id)::text) || '/[0-9a-f-]{36}[.](jpg|jpeg|png|webp)$'::text)))))));
create policy "vatra_album_storage_read" on "storage"."objects" as PERMISSIVE for SELECT to "authenticated" using (((bucket_id = 'album-photos'::text) AND ((EXISTS ( SELECT 1
   FROM accounts me
  WHERE ((me.user_id = ( SELECT auth.uid() AS uid)) AND (objects.name ~~ ((me.vatra_id)::text || '/albums/%'::text))))) OR (EXISTS ( SELECT 1
   FROM album_photos ap
  WHERE (ap.media_path = objects.name))))));
create policy "vatra_comments_media_read_allowed" on "storage"."objects" as PERMISSIVE for SELECT to "authenticated" using (((bucket_id = ANY (ARRAY['vatra-post-images'::text, 'vatra-videos'::text])) AND ((storage.foldername(name))[2] = 'comments'::text) AND (EXISTS ( SELECT 1
   FROM post_comments c
  WHERE ((c.media_path = objects.name) AND (((c.media_kind = 'image'::text) AND (objects.bucket_id = 'vatra-post-images'::text)) OR ((c.media_kind = 'video'::text) AND (objects.bucket_id = 'vatra-videos'::text))))))));
create policy "vatra_gallery_media_read_allowed" on "storage"."objects" as PERMISSIVE for SELECT to "authenticated" using (((bucket_id = ANY (ARRAY['vatra-post-images'::text, 'vatra-videos'::text])) AND ((EXISTS ( SELECT 1
   FROM feed_posts p
  WHERE ((split_part(objects.name, '/'::text, 1) = (p.author_vatra_id)::text) AND (EXISTS ( SELECT 1
           FROM jsonb_array_elements(p.media_items) item(value)
          WHERE (((item.value ->> 'media_path'::text) = objects.name) AND ((((item.value ->> 'media_kind'::text) = 'image'::text) AND (objects.bucket_id = 'vatra-post-images'::text)) OR (((item.value ->> 'media_kind'::text) = 'video'::text) AND (objects.bucket_id = 'vatra-videos'::text))))))))) OR (EXISTS ( SELECT 1
   FROM community_posts p
  WHERE ((split_part(objects.name, '/'::text, 1) = (p.author_vatra_id)::text) AND (EXISTS ( SELECT 1
           FROM jsonb_array_elements(p.media_items) item(value)
          WHERE (((item.value ->> 'media_path'::text) = objects.name) AND ((((item.value ->> 'media_kind'::text) = 'image'::text) AND (objects.bucket_id = 'vatra-post-images'::text)) OR (((item.value ->> 'media_kind'::text) = 'video'::text) AND (objects.bucket_id = 'vatra-videos'::text))))))))))));
create policy "vatra_market_image_delete" on "storage"."objects" as PERMISSIVE for DELETE to "authenticated" using (((bucket_id = 'marketplace-images'::text) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND ((a.vatra_id)::text = split_part(objects.name, '/'::text, 1))))) AND (NOT (EXISTS ( SELECT 1
   FROM marketplace_listings l
  WHERE ((l.image_path = objects.name) OR (objects.name = ANY (l.image_paths))))))));
create policy "vatra_market_image_insert" on "storage"."objects" as PERMISSIVE for INSERT to "authenticated" with check (((bucket_id = 'marketplace-images'::text) AND (name ~ '^[1-9][0-9]*/[a-f0-9-]{36}[.](jpg|png|webp)$'::text) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND ((a.vatra_id)::text = split_part(objects.name, '/'::text, 1)) AND (NOT market_private.is_suspended(a.vatra_id))))) AND (NOT (EXISTS ( SELECT 1
   FROM marketplace_listings l
  WHERE ((l.image_path = objects.name) OR (objects.name = ANY (l.image_paths))))))));
create policy "vatra_market_image_read" on "storage"."objects" as PERMISSIVE for SELECT to "authenticated" using (((bucket_id = 'marketplace-images'::text) AND ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND ((a.vatra_id)::text = split_part(objects.name, '/'::text, 1))))) OR (EXISTS ( SELECT 1
   FROM marketplace_listings l
  WHERE (((l.image_path = objects.name) OR (objects.name = ANY (l.image_paths))) AND (( SELECT market_private.is_moderator() AS is_moderator) OR ((l.status = 'active'::text) AND (l.moderation_status = 'approved'::text) AND (NOT market_private.is_suspended(l.seller_vatra_id))))))))));
create policy "vatra_posts_media_delete_owner" on "storage"."objects" as PERMISSIVE for DELETE to "authenticated" using (((bucket_id = ANY (ARRAY['vatra-post-images'::text, 'vatra-videos'::text])) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND ((a.vatra_id)::text = (storage.foldername(objects.name))[1]))))));
create policy "vatra_posts_media_read_authenticated" on "storage"."objects" as PERMISSIVE for SELECT to "authenticated" using (((bucket_id = ANY (ARRAY['vatra-post-images'::text, 'vatra-videos'::text])) AND ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND ((a.vatra_id)::text = (storage.foldername(objects.name))[1])))) OR (EXISTS ( SELECT 1
   FROM feed_posts p
  WHERE ((p.media_path = objects.name) AND (((p.media_kind = 'image'::text) AND (objects.bucket_id = 'vatra-post-images'::text)) OR ((p.media_kind = 'video'::text) AND (objects.bucket_id = 'vatra-videos'::text)))))) OR (EXISTS ( SELECT 1
   FROM community_posts p
  WHERE ((p.media_path = objects.name) AND (((p.media_kind = 'image'::text) AND (objects.bucket_id = 'vatra-post-images'::text)) OR ((p.media_kind = 'video'::text) AND (objects.bucket_id = 'vatra-videos'::text)))))))));
create policy "vatra_stories_media_delete_owner" on "storage"."objects" as PERMISSIVE for DELETE to "authenticated" using (((bucket_id = ANY (ARRAY['vatra-post-images'::text, 'vatra-videos'::text])) AND ((storage.foldername(name))[2] = 'stories'::text) AND (EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND ((a.vatra_id)::text = (storage.foldername(objects.name))[1]))))));
create policy "vatra_stories_media_read_allowed" on "storage"."objects" as PERMISSIVE for SELECT to "authenticated" using (((bucket_id = ANY (ARRAY['vatra-post-images'::text, 'vatra-videos'::text])) AND ((storage.foldername(name))[2] = 'stories'::text) AND (EXISTS ( SELECT 1
   FROM stories s
  WHERE ((s.media_path = objects.name) AND (((s.media_kind = 'image'::text) AND (objects.bucket_id = 'vatra-post-images'::text)) OR ((s.media_kind = 'video'::text) AND (objects.bucket_id = 'vatra-videos'::text))))))));
create publication "supabase_realtime" for table "public"."member_notifications";
