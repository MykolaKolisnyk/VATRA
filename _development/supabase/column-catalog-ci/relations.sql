alter table "admin_private"."account_restrictions" add constraint "account_restrictions-description-check" CHECK (((char_length(description) >= 3) AND (char_length(description) <= 800)));
alter table "admin_private"."account_restrictions" add constraint "account_restrictions-notice-attempts-check" CHECK (((notice_attempts >= 0) AND (notice_attempts <= 5)));
alter table "admin_private"."account_restrictions" add constraint "account_restrictions-pkey" PRIMARY KEY (vatra_id);
alter table "admin_private"."account_restrictions" add constraint "account_restrictions-reason-check" CHECK (((char_length(reason) >= 3) AND (char_length(reason) <= 150)));
alter table "admin_private"."admin_audit" add constraint "admin_audit-pkey" PRIMARY KEY (id);
alter table "admin_private"."admin_staff" add constraint "admin_staff-check" CHECK ((("unlocked_session-id" IS NULL) = (unlocked_until IS NULL)));
alter table "admin_private"."admin_staff" add constraint "admin_staff-failures-check" CHECK (((failures >= 0) AND (failures <= 5)));
alter table "admin_private"."admin_staff" add constraint "admin_staff-pkey" PRIMARY KEY (user_id);
alter table "admin_private"."admin_staff" add constraint "admin_staff-role-check" CHECK ((role = ANY (ARRAY['owner'::text, 'moderator'::text, 'analyst'::text])));
alter table "private"."id_counter" add constraint "id_counter-last-assigned-check" CHECK ((last_assigned >= 0));
alter table "private"."id_counter" add constraint "id_counter-pkey" PRIMARY KEY (singleton);
alter table "private"."id_counter" add constraint "id_counter-singleton-check" CHECK (singleton);
alter table "private"."post_media-cleanup-queue" add constraint "post_media-cleanup-queue-bucket-check" CHECK ((bucket = ANY (ARRAY['post-images'::text, 'videos'::text])));
alter table "private"."post_media-cleanup-queue" add constraint "post_media-cleanup-queue-pkey" PRIMARY KEY (bucket, object_path);
alter table "public"."account_states" add constraint "account_states-check" CHECK (((state <> 'deleted'::text) OR (blocked_until IS NULL)));
alter table "public"."account_states" add constraint "account_states-member-id-check" CHECK ((vatra_id > 0));
alter table "public"."account_states" add constraint "account_states-pkey" PRIMARY KEY (vatra_id);
alter table "public"."account_states" add constraint "account_states-state-check" CHECK ((state = ANY (ARRAY['blocked'::text, 'deleted'::text])));
alter table "public"."accounts" add constraint "accounts_member-id-key" UNIQUE (vatra_id);
alter table "public"."accounts" add constraint "accounts_pkey" PRIMARY KEY (user_id);
alter table "public"."album_photo-likes" add constraint "album_photo-likes-pkey" PRIMARY KEY (photo_id, liker_id);
alter table "public"."album_photos" add constraint "album_photo-path-check" CHECK ((media_path ~ (('^'::text || (owner_vatra_id)::text) || '/albums/[0-9a-f-]{36}/[0-9a-f-]{36}[.](jpg|jpeg|png|webp)$'::text)));
alter table "public"."album_photos" add constraint "album_photos-caption-check" CHECK ((char_length(caption) <= 300));
alter table "public"."album_photos" add constraint "album_photos-id-album-unique" UNIQUE (id, album_id);
alter table "public"."album_photos" add constraint "album_photos-media-path-key" UNIQUE (media_path);
alter table "public"."album_photos" add constraint "album_photos-pkey" PRIMARY KEY (id);
alter table "public"."avatar_comment-likes" add constraint "avatar_comment-likes-pkey" PRIMARY KEY (comment_id, liker_id);
alter table "public"."avatar_comments" add constraint "avatar_comments-avatar-path-check" CHECK ((char_length(avatar_path) <= 400));
alter table "public"."avatar_comments" add constraint "avatar_comments-body-check" CHECK (((char_length(btrim(body)) >= 1) AND (char_length(btrim(body)) <= 2000)));
alter table "public"."avatar_comments" add constraint "avatar_comments-moderation-status-check" CHECK ((moderation_status = ANY (ARRAY['visible'::text, 'possible_spam'::text, 'hidden'::text])));
alter table "public"."avatar_comments" add constraint "avatar_comments-owner-path" CHECK ((avatar_path ~~ ((owner_vatra_id)::text || '/avatar/%'::text)));
alter table "public"."avatar_comments" add constraint "avatar_comments-pkey" PRIMARY KEY (id);
alter table "public"."avatar_likes" add constraint "avatar_likes-avatar-path-check" CHECK ((char_length(avatar_path) <= 400));
alter table "public"."avatar_likes" add constraint "avatar_likes-owner-path" CHECK ((avatar_path ~~ ((owner_vatra_id)::text || '/avatar/%'::text)));
alter table "public"."avatar_likes" add constraint "avatar_likes-pkey" PRIMARY KEY (avatar_path, liker_id);
alter table "public"."avatar_photo-descriptions" add constraint "avatar_photo-descriptions-caption-check" CHECK ((char_length(caption) <= 2000));
alter table "public"."avatar_photo-descriptions" add constraint "avatar_photo-descriptions-check" CHECK ((avatar_path ~ (('^'::text || (owner_vatra_id)::text) || '/avatar/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$'::text)));
alter table "public"."avatar_photo-descriptions" add constraint "avatar_photo-descriptions-pkey" PRIMARY KEY (owner_vatra_id, avatar_path);
alter table "public"."avatar_photo-tags" add constraint "avatar_photo-tags-image-check" CHECK ((avatar_path ~ (('^'::text || (owner_vatra_id)::text) || '/avatar/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$'::text)));
alter table "public"."avatar_photo-tags" add constraint "avatar_photo-tags-pkey" PRIMARY KEY (id);
alter table "public"."avatar_photo-tags" add constraint "avatar_photo-tags-unique-target" UNIQUE (owner_vatra_id, avatar_path, tagged_vatra_id);
alter table "public"."avatar_photo-tags" add constraint "avatar_photo-tags-x-pct-check" CHECK (((x_pct >= (0)::numeric) AND (x_pct <= (100)::numeric)));
alter table "public"."avatar_photo-tags" add constraint "avatar_photo-tags-y-pct-check" CHECK (((y_pct >= (0)::numeric) AND (y_pct <= (100)::numeric)));
alter table "public"."communities" add constraint "communities_category-check" CHECK ((category = ANY (ARRAY['music'::text, 'sport'::text, 'travel'::text, 'technology'::text, 'education'::text, 'art'::text, 'gaming'::text, 'business'::text, 'news'::text, 'cooking'::text, 'transport'::text, 'cinema'::text, 'animals'::text, 'photography'::text, 'regions'::text, 'fashion'::text, 'charity'::text, 'science'::text, 'nature'::text, 'books'::text, 'health'::text, 'fitness'::text, 'family'::text, 'home'::text, 'culture'::text, 'history'::text, 'humor'::text, 'shopping'::text, 'finance'::text, 'crafts'::text, 'beauty'::text, 'career'::text, 'events'::text, 'psychology'::text, 'politics'::text, 'military'::text, 'spirituality'::text, 'ai'::text, 'social'::text, 'other'::text])));
alter table "public"."communities" add constraint "communities_description-check" CHECK ((char_length(description) <= 1200));
alter table "public"."communities" add constraint "communities_name-check" CHECK (((char_length(btrim(name)) >= 3) AND (char_length(btrim(name)) <= 80)));
alter table "public"."communities" add constraint "communities_pkey" PRIMARY KEY (club_id);
alter table "public"."community_follows" add constraint "community_follows-pkey" PRIMARY KEY (club_id, member_vatra_id);
alter table "public"."community_posts" add constraint "community_no-clip-path" CHECK ((NOT jsonb_path_exists(media_items, '$[*]?(@."media_path" like_regex "^[1-9][0-9]*/clips/")'::jsonpath)));
alter table "public"."community_posts" add constraint "community_post-media-shape" CHECK ((((media_kind IS NULL) AND (media_path IS NULL)) OR ((media_kind = 'image'::text) AND (split_part(media_path, '/'::text, 1) = (author_vatra_id)::text) AND (split_part(media_path, '/'::text, 2) = 'posts'::text) AND (media_path ~ '^[1-9][0-9]*/posts/[a-f0-9-]{36}\.(jpg|png|webp)$'::text)) OR ((media_kind = 'video'::text) AND (split_part(media_path, '/'::text, 1) = (author_vatra_id)::text) AND (split_part(media_path, '/'::text, 2) = 'posts'::text) AND (media_path ~ '^[1-9][0-9]*/posts/[a-f0-9-]{36}\.(mp4|webm)$'::text))));
alter table "public"."community_posts" add constraint "community_posts-body-check" CHECK (((char_length(btrim(body)) <= 20000) AND ((char_length(btrim(body)) >= 1) OR (media_path IS NOT NULL) OR ((jsonb_typeof(media_items) = 'array'::text) AND (jsonb_array_length(media_items) > 0)))));
alter table "public"."community_posts" add constraint "community_posts-gallery-limits" CHECK (((jsonb_typeof(media_items) = 'array'::text) AND (jsonb_array_length(media_items) <= 12) AND (jsonb_array_length(jsonb_path_query_array(media_items, '$[*]?(@."media_kind" == "video")'::jsonpath)) <= 4)));
alter table "public"."community_posts" add constraint "community_posts-guest-text-only" CHECK (((NOT guest_visible) OR ((length(btrim(COALESCE(body, ''::text))) > 0) AND (media_kind IS NULL) AND (media_path IS NULL) AND (COALESCE(media_items, '[]'::jsonb) = '[]'::jsonb))));
alter table "public"."community_posts" add constraint "community_posts-pkey" PRIMARY KEY (id);
alter table "public"."feed_posts" add constraint "clip_single-video" CHECK (((NOT is_clip) OR COALESCE(((media_kind IS NULL) AND (media_path IS NULL) AND (shared_post_id IS NULL) AND (jsonb_array_length(media_items) = 1) AND (((media_items -> 0) ->> 'media_kind'::text) = 'video'::text) AND (split_part(((media_items -> 0) ->> 'media_path'::text), '/'::text, 1) = (author_vatra_id)::text) AND (((media_items -> 0) ->> 'media_path'::text) ~ '^[1-9][0-9]*/clips/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](mp4|webm)$'::text)), false)));
alter table "public"."feed_posts" add constraint "feed_post-media-shape" CHECK ((((media_kind IS NULL) AND (media_path IS NULL)) OR ((media_kind = 'image'::text) AND (split_part(media_path, '/'::text, 1) = (author_vatra_id)::text) AND (split_part(media_path, '/'::text, 2) = 'posts'::text) AND (media_path ~ '^[1-9][0-9]*/posts/[a-f0-9-]{36}\.(jpg|png|webp)$'::text)) OR ((media_kind = 'video'::text) AND (split_part(media_path, '/'::text, 1) = (author_vatra_id)::text) AND (split_part(media_path, '/'::text, 2) = 'posts'::text) AND (media_path ~ '^[1-9][0-9]*/posts/[a-f0-9-]{36}\.(mp4|webm)$'::text))));
alter table "public"."feed_posts" add constraint "feed_post-poll-shape" CHECK (poll_valid(poll));
alter table "public"."feed_posts" add constraint "feed_post-share-pair-check" CHECK ((((shared_post_kind IS NULL) AND (shared_post_id IS NULL)) OR ((shared_post_kind = ANY (ARRAY['person'::text, 'group'::text])) AND (shared_post_id IS NOT NULL))));
alter table "public"."feed_posts" add constraint "feed_posts-body-length" CHECK (((char_length(btrim(body)) <=
CASE
    WHEN is_clip THEN 2000
    WHEN (shared_post_id IS NOT NULL) THEN 5000
    ELSE 20000
END) AND ((char_length(btrim(body)) >= 1) OR (media_path IS NOT NULL) OR ((jsonb_typeof(media_items) = 'array'::text) AND (jsonb_array_length(media_items) > 0)) OR (poll IS NOT NULL))));
alter table "public"."feed_posts" add constraint "feed_posts-gallery-limits" CHECK (((jsonb_typeof(media_items) = 'array'::text) AND (jsonb_array_length(media_items) <= 12) AND (jsonb_array_length(jsonb_path_query_array(media_items, '$[*]?(@."media_kind" == "video")'::jsonpath)) <= 4)));
alter table "public"."feed_posts" add constraint "feed_posts-pkey" PRIMARY KEY (id);
alter table "public"."feed_posts" add constraint "feed_posts-visibility-check" CHECK ((visibility = ANY (ARRAY['public'::text, 'friends'::text, 'only_me'::text])));
alter table "public"."feed_posts" add constraint "regular_feed-no-clip-path" CHECK ((is_clip OR (NOT jsonb_path_exists(media_items, '$[*]?(@."media_path" like_regex "^[1-9][0-9]*/clips/")'::jsonpath))));
alter table "public"."friendships" add constraint "friendships_distinct" CHECK ((requester_id <> recipient_id));
alter table "public"."friendships" add constraint "friendships_pkey" PRIMARY KEY (id);
alter table "public"."friendships" add constraint "friendships_status-check" CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text])));
alter table "public"."marketplace_cases" add constraint "market_cases-kind-check" CHECK ((kind = ANY (ARRAY['report'::text, 'appeal'::text])));
alter table "public"."marketplace_cases" add constraint "market_cases-listing-id-submitter-kind-key" UNIQUE (listing_id, submitter, kind);
alter table "public"."marketplace_cases" add constraint "market_cases-pkey" PRIMARY KEY (id);
alter table "public"."marketplace_cases" add constraint "market_cases-reason-check" CHECK (((char_length(btrim(reason)) >= 10) AND (char_length(btrim(reason)) <= 1000)));
alter table "public"."marketplace_cases" add constraint "market_cases-resolution-check" CHECK ((char_length(resolution) <= 1000));
alter table "public"."marketplace_cases" add constraint "market_cases-state-check" CHECK ((state = ANY (ARRAY['open'::text, 'resolved'::text, 'dismissed'::text])));
alter table "public"."marketplace_listings" add constraint "market_gallery-check" CHECK (((cardinality(image_paths) = 0) OR ((array_ndims(image_paths) = 1) AND (array_lower(image_paths, 1) = 1) AND ((cardinality(image_paths) >= 1) AND (cardinality(image_paths) <= 10)) AND (array_position(image_paths, NULL::text) IS NULL) AND (image_path IS NOT NULL) AND (image_paths[1] = image_path) AND (array_to_string(image_paths, ','::text) ~ (((('^'::text || (seller_vatra_id)::text) || '/[a-f0-9-]{36}[.](jpg|png|webp)(,'::text) || (seller_vatra_id)::text) || '/[a-f0-9-]{36}[.](jpg|png|webp))*$'::text)))));
alter table "public"."marketplace_listings" add constraint "marketplace_currency-check" CHECK ((currency = ANY (ARRAY['UAH'::text, 'USD'::text, 'EUR'::text])));
alter table "public"."marketplace_listings" add constraint "marketplace_details-check" CHECK (((jsonb_typeof(details) = 'object'::text) AND (octet_length((details)::text) <= 2000) AND ((details - ARRAY['brand'::text, 'model'::text, 'year'::text, 'mileage'::text, 'fuel'::text, 'transmission'::text, 'area'::text, 'rooms'::text, 'floor'::text, 'size'::text]) = '{}'::jsonb) AND ((NOT (details ? 'brand'::text)) OR ((jsonb_typeof((details -> 'brand'::text)) = 'string'::text) AND ((char_length((details ->> 'brand'::text)) >= 1) AND (char_length((details ->> 'brand'::text)) <= 70)))) AND ((NOT (details ? 'model'::text)) OR ((jsonb_typeof((details -> 'model'::text)) = 'string'::text) AND ((char_length((details ->> 'model'::text)) >= 1) AND (char_length((details ->> 'model'::text)) <= 70)))) AND ((NOT (details ? 'year'::text)) OR ((jsonb_typeof((details -> 'year'::text)) = 'string'::text) AND ((char_length((details ->> 'year'::text)) >= 1) AND (char_length((details ->> 'year'::text)) <= 70)))) AND ((NOT (details ? 'mileage'::text)) OR ((jsonb_typeof((details -> 'mileage'::text)) = 'string'::text) AND ((char_length((details ->> 'mileage'::text)) >= 1) AND (char_length((details ->> 'mileage'::text)) <= 70)))) AND ((NOT (details ? 'fuel'::text)) OR ((jsonb_typeof((details -> 'fuel'::text)) = 'string'::text) AND ((char_length((details ->> 'fuel'::text)) >= 1) AND (char_length((details ->> 'fuel'::text)) <= 70)))) AND ((NOT (details ? 'transmission'::text)) OR ((jsonb_typeof((details -> 'transmission'::text)) = 'string'::text) AND ((char_length((details ->> 'transmission'::text)) >= 1) AND (char_length((details ->> 'transmission'::text)) <= 70)))) AND ((NOT (details ? 'area'::text)) OR ((jsonb_typeof((details -> 'area'::text)) = 'string'::text) AND ((char_length((details ->> 'area'::text)) >= 1) AND (char_length((details ->> 'area'::text)) <= 70)))) AND ((NOT (details ? 'rooms'::text)) OR ((jsonb_typeof((details -> 'rooms'::text)) = 'string'::text) AND ((char_length((details ->> 'rooms'::text)) >= 1) AND (char_length((details ->> 'rooms'::text)) <= 70)))) AND ((NOT (details ? 'floor'::text)) OR ((jsonb_typeof((details -> 'floor'::text)) = 'string'::text) AND ((char_length((details ->> 'floor'::text)) >= 1) AND (char_length((details ->> 'floor'::text)) <= 70)))) AND ((NOT (details ? 'size'::text)) OR ((jsonb_typeof((details -> 'size'::text)) = 'string'::text) AND ((char_length((details ->> 'size'::text)) >= 1) AND (char_length((details ->> 'size'::text)) <= 70))))));
alter table "public"."marketplace_listings" add constraint "marketplace_free-price-check" CHECK (((listing_type <> 'free'::text) OR ((category = 'free'::text) AND (price = (0)::numeric))));
alter table "public"."marketplace_listings" add constraint "marketplace_listings-category-check" CHECK ((category = ANY (ARRAY['transport'::text, 'property'::text, 'rentals'::text, 'free'::text, 'electronics'::text, 'clothes'::text, 'accessories'::text, 'furniture'::text, 'home'::text, 'garden'::text, 'tools'::text, 'sport'::text, 'toys'::text, 'family'::text, 'music'::text, 'books'::text, 'pets'::text, 'jewelry'::text, 'beauty'::text, 'art'::text, 'collectibles'::text, 'business'::text, 'office'::text, 'auto_parts'::text, 'travel'::text, 'agriculture'::text, 'hobbies'::text, 'entertainment'::text, 'other'::text])));
alter table "public"."marketplace_listings" add constraint "marketplace_listings-check" CHECK (((image_path IS NULL) OR ((split_part(image_path, '/'::text, 1) = (seller_vatra_id)::text) AND (image_path ~ '^[1-9][0-9]*/[a-f0-9-]{36}[.](jpg|png|webp)$'::text))));
alter table "public"."marketplace_listings" add constraint "marketplace_listings-city-check" CHECK ((char_length(city) <= 100));
alter table "public"."marketplace_listings" add constraint "marketplace_listings-description-check" CHECK (((char_length(btrim(description)) >= 1) AND (char_length(btrim(description)) <= 2000)));
alter table "public"."marketplace_listings" add constraint "marketplace_listings-image-path-key" UNIQUE (image_path);
alter table "public"."marketplace_listings" add constraint "marketplace_listings-item-condition-check" CHECK ((item_condition = ANY (ARRAY['new'::text, 'like_new'::text, 'good'::text, 'fair'::text])));
alter table "public"."marketplace_listings" add constraint "marketplace_listings-listing-type-check" CHECK ((listing_type = ANY (ARRAY['item'::text, 'vehicle'::text, 'property'::text, 'rent'::text, 'free'::text])));
alter table "public"."marketplace_listings" add constraint "marketplace_listings-moderation-reason-check" CHECK ((char_length(moderation_reason) <= 1000));
alter table "public"."marketplace_listings" add constraint "marketplace_listings-moderation-status-check" CHECK ((moderation_status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])));
alter table "public"."marketplace_listings" add constraint "marketplace_listings-pkey" PRIMARY KEY (id);
alter table "public"."marketplace_listings" add constraint "marketplace_listings-price-check" CHECK (((price >= (0)::numeric) AND (price <= (999999999)::numeric)));
alter table "public"."marketplace_listings" add constraint "marketplace_listings-status-check" CHECK ((status = ANY (ARRAY['active'::text, 'sold'::text])));
alter table "public"."marketplace_listings" add constraint "marketplace_listings-title-check" CHECK (((char_length(btrim(title)) >= 3) AND (char_length(btrim(title)) <= 100)));
alter table "public"."marketplace_listings" add constraint "marketplace_new-type-category-check" CHECK (((subcategory IS NULL) OR
CASE listing_type
    WHEN 'vehicle'::text THEN (category = 'transport'::text)
    WHEN 'property'::text THEN (category = 'property'::text)
    WHEN 'rent'::text THEN (category = 'rentals'::text)
    WHEN 'free'::text THEN (category = 'free'::text)
    ELSE (category <> ALL (ARRAY['transport'::text, 'rentals'::text, 'property'::text, 'free'::text]))
END));
alter table "public"."marketplace_listings" add constraint "marketplace_subcategory-check" CHECK (((subcategory IS NULL) OR (((category = 'transport'::text) AND (subcategory = ANY (ARRAY['cars'::text, 'motorcycles'::text, 'commercial'::text, 'trailers'::text, 'other'::text]))) OR ((category = 'property'::text) AND (subcategory = ANY (ARRAY['apartments'::text, 'houses'::text, 'land'::text, 'commercial'::text, 'other'::text]))) OR ((category = 'rentals'::text) AND (subcategory = ANY (ARRAY['apartments'::text, 'houses'::text, 'rooms'::text, 'commercial'::text, 'other'::text]))) OR ((category = 'free'::text) AND (subcategory = ANY (ARRAY['home'::text, 'clothes'::text, 'electronics'::text, 'family'::text, 'other'::text]))) OR ((category = 'electronics'::text) AND (subcategory = ANY (ARRAY['phones'::text, 'computers'::text, 'tablets'::text, 'tv'::text, 'components'::text, 'cameras'::text, 'other'::text]))) OR ((category = 'clothes'::text) AND (subcategory = ANY (ARRAY['women'::text, 'men'::text, 'children'::text, 'shoes'::text, 'other'::text]))) OR ((category = 'accessories'::text) AND (subcategory = ANY (ARRAY['bags'::text, 'watches'::text, 'belts'::text, 'other'::text]))) OR ((category = 'furniture'::text) AND (subcategory = ANY (ARRAY['sofas'::text, 'beds'::text, 'tables'::text, 'storage'::text, 'other'::text]))) OR ((category = 'home'::text) AND (subcategory = ANY (ARRAY['appliances'::text, 'kitchen'::text, 'textiles'::text, 'decor'::text, 'other'::text]))) OR ((category = 'garden'::text) AND (subcategory = ANY (ARRAY['equipment'::text, 'tools'::text, 'outdoor'::text, 'other'::text]))) OR ((category = 'tools'::text) AND (subcategory = ANY (ARRAY['power'::text, 'hand'::text, 'materials'::text, 'plumbing'::text, 'other'::text]))) OR ((category = 'sport'::text) AND (subcategory = ANY (ARRAY['fitness'::text, 'bicycles'::text, 'team'::text, 'winter'::text, 'other'::text]))) OR ((category = 'toys'::text) AND (subcategory = ANY (ARRAY['toys'::text, 'board'::text, 'constructors'::text, 'other'::text]))) OR ((category = 'family'::text) AND (subcategory = ANY (ARRAY['strollers'::text, 'furniture'::text, 'school'::text, 'other'::text]))) OR ((category = 'music'::text) AND (subcategory = ANY (ARRAY['strings'::text, 'keys'::text, 'drums'::text, 'audio'::text, 'other'::text]))) OR ((category = 'books'::text) AND (subcategory = ANY (ARRAY['fiction'::text, 'education'::text, 'magazines'::text, 'other'::text]))) OR ((category = 'pets'::text) AND (subcategory = ANY (ARRAY['accessories'::text, 'beds'::text, 'toys'::text, 'other'::text]))) OR ((category = 'jewelry'::text) AND (subcategory = ANY (ARRAY['rings'::text, 'necklaces'::text, 'bracelets'::text, 'earrings'::text, 'other'::text]))) OR ((category = 'beauty'::text) AND (subcategory = ANY (ARRAY['cosmetics'::text, 'hair'::text, 'tools'::text, 'other'::text]))) OR ((category = 'art'::text) AND (subcategory = ANY (ARRAY['paintings'::text, 'sculptures'::text, 'supplies'::text, 'other'::text]))) OR ((category = 'collectibles'::text) AND (subcategory = ANY (ARRAY['figures'::text, 'postcards'::text, 'memorabilia'::text, 'other'::text]))) OR ((category = 'business'::text) AND (subcategory = ANY (ARRAY['retail'::text, 'industrial'::text, 'packaging'::text, 'other'::text]))) OR ((category = 'office'::text) AND (subcategory = ANY (ARRAY['stationery'::text, 'printers'::text, 'furniture'::text, 'other'::text]))) OR ((category = 'auto_parts'::text) AND (subcategory = ANY (ARRAY['wheels'::text, 'parts'::text, 'accessories'::text, 'other'::text]))) OR ((category = 'travel'::text) AND (subcategory = ANY (ARRAY['tents'::text, 'backpacks'::text, 'camping'::text, 'other'::text]))) OR ((category = 'agriculture'::text) AND (subcategory = ANY (ARRAY['machinery'::text, 'tools'::text, 'parts'::text, 'other'::text]))) OR ((category = 'hobbies'::text) AND (subcategory = ANY (ARRAY['sewing'::text, 'models'::text, 'materials'::text, 'other'::text]))) OR ((category = 'entertainment'::text) AND (subcategory = ANY (ARRAY['discs'::text, 'consoles'::text, 'equipment'::text, 'other'::text]))) OR ((category = 'other'::text) AND (subcategory = 'other'::text)))));
alter table "public"."marketplace_moderation-history" add constraint "market_moderation-history-pkey" PRIMARY KEY (id);
alter table "public"."marketplace_moderators" add constraint "market_moderators-pkey" PRIMARY KEY (user_id);
alter table "public"."marketplace_suspensions" add constraint "market_suspensions-pkey" PRIMARY KEY (seller_vatra_id);
alter table "public"."marketplace_suspensions" add constraint "market_suspensions-reason-check" CHECK (((char_length(btrim(reason)) >= 3) AND (char_length(btrim(reason)) <= 500)));
alter table "public"."member_blocks" add constraint "blocks_no-self" CHECK ((blocker_vatra_id <> blocked_vatra_id));
alter table "public"."member_blocks" add constraint "blocks_pkey" PRIMARY KEY (blocker_vatra_id, blocked_vatra_id);
alter table "public"."member_directory" add constraint "directory_pkey" PRIMARY KEY (vatra_id);
alter table "public"."member_notifications" add constraint "member_notifications-kind-check" CHECK ((kind = ANY (ARRAY['friend_request'::text, 'friend_accepted'::text, 'friend_declined'::text, 'post_like'::text, 'comment_like'::text, 'avatar_like'::text, 'avatar_comment_like'::text])));
alter table "public"."member_notifications" add constraint "member_notifications-pkey" PRIMARY KEY (id);
alter table "public"."member_notifications" add constraint "member_notifications-recipient-member-id-event-key-key" UNIQUE (recipient_vatra_id, event_key);
alter table "public"."member_notifications" add constraint "member_notifications-target-kind-check" CHECK ((target_kind = ANY (ARRAY['friend'::text, 'person'::text, 'group'::text, 'post_comment'::text, 'avatar'::text, 'avatar_comment'::text])));
alter table "public"."onboarding_done" add constraint "onboarding_done-pkey" PRIMARY KEY (vatra_id);
alter table "public"."photo_album-comments" add constraint "photo_album-comments-body-check" CHECK (((char_length(btrim(body)) >= 1) AND (char_length(btrim(body)) <= 2000)));
alter table "public"."photo_album-comments" add constraint "photo_album-comments-pkey" PRIMARY KEY (id);
alter table "public"."photo_albums" add constraint "photo_albums-comments-mode-check" CHECK ((comments_mode = ANY (ARRAY['everyone'::text, 'friends'::text, 'off'::text])));
alter table "public"."photo_albums" add constraint "photo_albums-description-check" CHECK ((char_length(description) <= 512));
alter table "public"."photo_albums" add constraint "photo_albums-pkey" PRIMARY KEY (id);
alter table "public"."photo_albums" add constraint "photo_albums-title-check" CHECK (((length(btrim(title)) >= 1) AND (length(btrim(title)) <= 128)));
alter table "public"."photo_albums" add constraint "photo_albums-visibility-check" CHECK ((visibility = ANY (ARRAY['public'::text, 'friends'::text, 'private'::text])));
alter table "public"."post_comment-likes" add constraint "post_comment-likes-pkey" PRIMARY KEY (comment_id, liker_id);
alter table "public"."post_comments" add constraint "post_comments-body-check" CHECK ((((char_length(btrim(body)) >= 1) AND (char_length(btrim(body)) <= 2000)) OR ((char_length(btrim(body)) = 0) AND (media_kind = ANY (ARRAY['image'::text, 'video'::text])))));
alter table "public"."post_comments" add constraint "post_comments-media-check" CHECK ((((media_kind IS NULL) AND (media_path IS NULL)) OR ((media_kind = ANY (ARRAY['image'::text, 'video'::text])) AND (media_path IS NOT NULL) AND (split_part(media_path, '/'::text, 1) = (author_vatra_id)::text) AND (split_part(media_path, '/'::text, 2) = 'comments'::text) AND (((media_kind = 'image'::text) AND (media_path ~ '^[1-9][0-9]{0,18}/comments/[a-f0-9-]{36}[.](jpg|png|webp)$'::text)) OR ((media_kind = 'video'::text) AND (media_path ~ '^[1-9][0-9]{0,18}/comments/[a-f0-9-]{36}[.](mp4|webm)$'::text))))));
alter table "public"."post_comments" add constraint "post_comments-moderation-status-check" CHECK ((moderation_status = ANY (ARRAY['visible'::text, 'possible_spam'::text, 'hidden'::text])));
alter table "public"."post_comments" add constraint "post_comments-pkey" PRIMARY KEY (id);
alter table "public"."post_comments" add constraint "post_comments-post-kind-check" CHECK ((post_kind = ANY (ARRAY['person'::text, 'group'::text])));
alter table "public"."post_like-members" add constraint "post_like-members-pkey" PRIMARY KEY (post_kind, post_id, "liker_member-id");
alter table "public"."post_like-members" add constraint "post_like-members-post-kind-check" CHECK ((post_kind = ANY (ARRAY['person'::text, 'group'::text])));
alter table "public"."post_likes" add constraint "post_likes-pkey" PRIMARY KEY (post_kind, post_id, liker_id);
alter table "public"."post_likes" add constraint "post_likes-post-kind-check" CHECK ((post_kind = ANY (ARRAY['person'::text, 'group'::text])));
alter table "public"."post_poll-counts" add constraint "post_poll-counts-pkey" PRIMARY KEY (post_id);
alter table "public"."post_poll-counts" add constraint "post_poll-counts-shape" CHECK ((jsonb_typeof(counts) = 'array'::text));
alter table "public"."post_poll-counts" add constraint "post_poll-counts-total-voters-check" CHECK ((total_voters >= 0));
alter table "public"."post_poll-visible-choices" add constraint "post_poll-visible-choices-pkey" PRIMARY KEY (post_id, "voter_member-id");
alter table "public"."post_poll-votes" add constraint "post_poll-votes-pkey" PRIMARY KEY (post_id, voter_id);
alter table "public"."post_saves" add constraint "post_saves-pkey" PRIMARY KEY (owner_vatra_id, post_kind, post_id);
alter table "public"."post_saves" add constraint "post_saves-post-kind-check" CHECK ((post_kind = ANY (ARRAY['person'::text, 'group'::text])));
alter table "public"."profile_details" add constraint "profile_detail-visibility-check" CHECK ((visibility = ANY (ARRAY['public'::text, 'friends'::text, 'only_me'::text])));
alter table "public"."profile_details" add constraint "profile_details-country-check" CHECK (((field_key <> 'country'::text) OR (field_value = ANY (ARRAY['UA'::text, 'GB'::text, 'PL'::text, 'DE'::text, 'FR'::text, 'IT'::text, 'BG'::text, 'GE'::text]))));
alter table "public"."profile_details" add constraint "profile_details-field-key-check" CHECK ((field_key = ANY (ARRAY['short_bio'::text, 'relationship'::text, 'hometown'::text, 'languages'::text, 'family'::text, 'city'::text, 'address'::text, 'mobile_phone'::text, 'additional_phone'::text, 'website'::text, 'activities'::text, 'hobbies'::text, 'favorite_music'::text, 'favorite_movies'::text, 'favorite_tv'::text, 'favorite_books'::text, 'favorite_games'::text, 'favorite_quotes'::text, 'about_me'::text, 'school'::text, 'university'::text, 'education_extra'::text, 'workplace'::text, 'job_title'::text, 'career_extra'::text, 'military_service'::text, 'political_views'::text, 'worldview'::text, 'life_priorities'::text, 'important_in_people'::text, 'attitude_to_smoking'::text, 'attitude_to_alcohol'::text, 'inspiration'::text, 'country'::text])));
alter table "public"."profile_details" add constraint "profile_details-field-value-check" CHECK (((char_length(field_value) >= 1) AND (char_length(field_value) <= 1000)));
alter table "public"."profile_details" add constraint "profile_details-pkey" PRIMARY KEY (vatra_id, field_key);
alter table "public"."profile_details" add constraint "profile_short-bio-length" CHECK (((field_key <> 'short_bio'::text) OR (char_length(field_value) <= 101)));
alter table "public"."profile_gifts" add constraint "profile_gifts-gift-code-check" CHECK ((gift_code = ANY (ARRAY['first_flame'::text, 'beta_member'::text])));
alter table "public"."profile_gifts" add constraint "profile_gifts-pkey" PRIMARY KEY (id);
alter table "public"."profile_gifts" add constraint "profile_gifts-recipient-member-id-gift-code-key" UNIQUE (recipient_vatra_id, gift_code);
alter table "public"."profile_media" add constraint "profile_avatar-path" CHECK (((avatar_path IS NULL) OR (avatar_path ~~ ((vatra_id)::text || '/avatar/%'::text))));
alter table "public"."profile_media" add constraint "profile_cover-path" CHECK (((cover_path IS NULL) OR (cover_path ~~ ((vatra_id)::text || '/cover/%'::text))));
alter table "public"."profile_media" add constraint "profile_media-pkey" PRIMARY KEY (vatra_id);
alter table "public"."profile_preferences" add constraint "profile_preferences-pkey" PRIMARY KEY (vatra_id);
alter table "public"."profile_preferences" add constraint "profile_preferences-presence-visibility-check" CHECK ((presence_visibility = ANY (ARRAY['public'::text, 'friends'::text, 'private'::text])));
alter table "public"."profile_preferences" add constraint "profile_visibility-check" CHECK ((profile_visibility = ANY (ARRAY['public'::text, 'friends'::text])));
alter table "public"."profile_presence" add constraint "profile_presence-device-type-check" CHECK ((device_type = ANY (ARRAY['desktop'::text, 'mobile'::text, 'tablet'::text])));
alter table "public"."profile_presence" add constraint "profile_presence-form-check" CHECK ((form = ANY (ARRAY['masculine'::text, 'feminine'::text, 'neutral'::text])));
alter table "public"."profile_presence" add constraint "profile_presence-pkey" PRIMARY KEY (vatra_id);
alter table "public"."profile_reports" add constraint "profile_reports-category-check" CHECK ((category = ANY (ARRAY['underage'::text, 'harassment'::text, 'self_harm'::text, 'hateful'::text, 'regulated'::text, 'adult'::text, 'fraud'::text, 'fake'::text, 'intellectual_property'::text, 'other'::text, 'specific_post'::text, 'specific_photo'::text, 'specific_album'::text])));
alter table "public"."profile_reports" add constraint "profile_reports-details-check" CHECK ((char_length(details) <= 1500));
alter table "public"."profile_reports" add constraint "profile_reports-photo-reference-check" CHECK ((((category = 'specific_photo'::text) AND (photo_path IS NOT NULL) AND (((post_id IS NULL) AND (album_id IS NULL) AND (album_photo_id IS NULL) AND (photo_path ~* (('^'::text || (target_vatra_id)::text) || '/avatar/[a-z0-9_-]+[.](jpg|jpeg|png|webp)$'::text))) OR ((post_id IS NOT NULL) AND (album_id IS NULL) AND (album_photo_id IS NULL) AND (photo_path ~ (('^'::text || (target_vatra_id)::text) || '/posts/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|png|webp)$'::text))) OR ((post_id IS NULL) AND (album_id IS NOT NULL) AND (album_photo_id IS NOT NULL) AND (photo_path ~ (((('^'::text || (target_vatra_id)::text) || '/albums/'::text) || (album_id)::text) || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp)$'::text))))) OR ((category = 'specific_album'::text) AND (album_id IS NOT NULL) AND (album_photo_id IS NULL) AND (post_id IS NULL) AND (photo_path IS NULL)) OR ((category <> ALL (ARRAY['specific_photo'::text, 'specific_album'::text])) AND (photo_path IS NULL) AND (post_id IS NULL) AND (album_id IS NULL) AND (album_photo_id IS NULL))));
alter table "public"."profile_reports" add constraint "profile_reports-pkey" PRIMARY KEY (id);
alter table "public"."profile_reports" add constraint "profile_reports-reason-check" CHECK (((char_length(reason) >= 3) AND (char_length(reason) <= 120)));
alter table "public"."public_profiles" add constraint "public_profiles-display-name-check" CHECK (((char_length(btrim(display_name)) >= 2) AND (char_length(btrim(display_name)) <= 80)));
alter table "public"."public_profiles" add constraint "public_profiles-pkey" PRIMARY KEY (vatra_id);
alter table "public"."public_profiles" add constraint "public_profiles-status-length" CHECK (((status_text IS NULL) OR (char_length(status_text) <= 50)));
alter table "public"."scheduled_feed-posts" add constraint "scheduled_feed-post-content" CHECK (((char_length(btrim(body)) <= 20000) AND ((char_length(btrim(body)) > 0) OR (jsonb_array_length(media_items) > 0) OR (poll IS NOT NULL))));
alter table "public"."scheduled_feed-posts" add constraint "scheduled_feed-post-media-shape" CHECK (((jsonb_typeof(media_items) = 'array'::text) AND (jsonb_array_length(media_items) <= 12) AND (jsonb_array_length(jsonb_path_query_array(media_items, '$[*]?(@."media_kind" == "video")'::jsonpath)) <= 4)));
alter table "public"."scheduled_feed-posts" add constraint "scheduled_feed-post-poll-shape" CHECK (poll_valid(poll));
alter table "public"."scheduled_feed-posts" add constraint "scheduled_feed-posts-attempts-check" CHECK (((attempts >= 0) AND (attempts <= 5)));
alter table "public"."scheduled_feed-posts" add constraint "scheduled_feed-posts-pkey" PRIMARY KEY (id);
alter table "public"."scheduled_feed-posts" add constraint "scheduled_feed-posts-status-check" CHECK ((status = ANY (ARRAY['queued'::text, 'cancelled'::text, 'published'::text, 'failed'::text])));
alter table "public"."scheduled_feed-posts" add constraint "scheduled_feed-posts-visibility-check" CHECK ((visibility = ANY (ARRAY['public'::text, 'friends'::text, 'only_me'::text])));
alter table "public"."scheduled_feed-posts" add constraint "scheduled_no-clip-path" CHECK ((NOT jsonb_path_exists(media_items, '$[*]?(@."media_path" like_regex "^[1-9][0-9]*/clips/")'::jsonpath)));
alter table "public"."site_maintenance" add constraint "site_maintenance-id-check" CHECK ((id = 1));
alter table "public"."site_maintenance" add constraint "site_maintenance-pkey" PRIMARY KEY (id);
alter table "public"."stories" add constraint "stories_body-check" CHECK (((char_length(btrim(body)) <= 260) AND ((char_length(btrim(body)) >= 1) OR (media_path IS NOT NULL))));
alter table "public"."stories" add constraint "stories_media-fields-check" CHECK (((((media_kind IS NULL) AND (media_path IS NULL)) OR ((media_kind = 'image'::text) AND (media_path IS NOT NULL) AND (media_path ~ (('^'::text || (author_vatra_id)::text) || '/(stories|story-media)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|png|webp)$'::text))) OR ((media_kind = 'video'::text) AND (media_path IS NOT NULL) AND (media_path ~ (('^'::text || (author_vatra_id)::text) || '/(stories|story-media)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](mp4|webm)$'::text)))) IS TRUE));
alter table "public"."stories" add constraint "stories_pkey" PRIMARY KEY (id);
alter table "public"."stories" add constraint "stories_theme-check" CHECK (((theme >= 0) AND (theme <= 4)));
alter table "public"."stories" add constraint "stories_visibility-check" CHECK ((visibility = ANY (ARRAY['friends'::text, 'public'::text])));
alter table "public"."story_reactions" add constraint "story_reactions-pkey" PRIMARY KEY (story_id, reactor_vatra_id);
alter table "public"."story_reactions" add constraint "story_reactions-reaction-check" CHECK ((reaction = ANY (ARRAY['like'::text, 'heart'::text, 'laugh'::text, 'wow'::text, 'sad'::text, 'fire'::text])));
alter table "public"."story_views" add constraint "story_views-pkey" PRIMARY KEY (story_id, viewer_vatra_id);
alter table "public"."verification_requests" add constraint "verification_requests-check" CHECK (((status = 'pending'::text) = (decided_at IS NULL)));
alter table "public"."verification_requests" add constraint "verification_requests-pkey" PRIMARY KEY (vatra_id);
alter table "public"."verification_requests" add constraint "verification_requests-request-id-key" UNIQUE (request_id);
alter table "public"."verification_requests" add constraint "verification_requests-statement-check" CHECK (((char_length(statement) >= 10) AND (char_length(statement) <= 1500)));
alter table "public"."verification_requests" add constraint "verification_requests-status-check" CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])));
alter table "public"."verified_accounts" add constraint "verified_accounts-pkey" PRIMARY KEY (vatra_id);
alter table "security_private"."site_owner" add constraint "owner_pkey" PRIMARY KEY (user_id);
alter table "session_api"."browser_sessions" add constraint "browser_sessions-pkey" PRIMARY KEY (session_id);
alter table "admin_private"."account_restrictions" add constraint "account_restrictions-member-id-fkey" FOREIGN KEY (vatra_id) REFERENCES accounts(vatra_id) ON DELETE CASCADE;
alter table "admin_private"."admin_staff" add constraint "admin_staff-user-id-fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table "public"."accounts" add constraint "accounts_user-id-fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table "public"."album_photo-likes" add constraint "album_photo-likes-liker-id-fkey" FOREIGN KEY (liker_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table "public"."album_photo-likes" add constraint "album_photo-likes-photo-id-fkey" FOREIGN KEY (photo_id) REFERENCES album_photos(id) ON DELETE CASCADE;
alter table "public"."album_photos" add constraint "album_photos-album-id-fkey" FOREIGN KEY (album_id) REFERENCES photo_albums(id) ON DELETE CASCADE;
alter table "public"."album_photos" add constraint "album_photos-owner-member-id-fkey" FOREIGN KEY (owner_vatra_id) REFERENCES accounts(vatra_id) ON DELETE CASCADE;
alter table "public"."avatar_comment-likes" add constraint "avatar_comment-likes-comment-id-fkey" FOREIGN KEY (comment_id) REFERENCES avatar_comments(id) ON DELETE CASCADE;
alter table "public"."avatar_comments" add constraint "avatar_comments-author-id-fkey" FOREIGN KEY (author_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table "public"."avatar_comments" add constraint "avatar_comments-author-member-id-fkey" FOREIGN KEY (author_vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."avatar_comments" add constraint "avatar_comments-owner-member-id-fkey" FOREIGN KEY (owner_vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."avatar_likes" add constraint "avatar_likes-liker-id-fkey" FOREIGN KEY (liker_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table "public"."avatar_likes" add constraint "avatar_likes-owner-member-id-fkey" FOREIGN KEY (owner_vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."avatar_photo-descriptions" add constraint "avatar_photo-descriptions-owner-member-id-fkey" FOREIGN KEY (owner_vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."avatar_photo-tags" add constraint "avatar_photo-tags-created-by-fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table "public"."avatar_photo-tags" add constraint "avatar_photo-tags-owner-member-id-fkey" FOREIGN KEY (owner_vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."avatar_photo-tags" add constraint "avatar_photo-tags-tagged-member-id-fkey" FOREIGN KEY (tagged_vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."communities" add constraint "communities_owner-id-fkey" FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table "public"."community_follows" add constraint "community_follows-club-id-fkey" FOREIGN KEY (club_id) REFERENCES communities(club_id) ON DELETE CASCADE;
alter table "public"."community_follows" add constraint "community_follows-member-member-id-fkey" FOREIGN KEY (member_vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."community_posts" add constraint "community_posts-author-member-id-fkey" FOREIGN KEY (author_vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."community_posts" add constraint "community_posts-club-id-fkey" FOREIGN KEY (club_id) REFERENCES communities(club_id) ON DELETE CASCADE;
alter table "public"."feed_posts" add constraint "feed_posts-author-id-fkey" FOREIGN KEY (author_id) REFERENCES accounts(user_id) ON DELETE CASCADE;
alter table "public"."feed_posts" add constraint "feed_posts-author-member-id-fkey" FOREIGN KEY (author_vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."friendships" add constraint "friendships_recipient-id-fkey" FOREIGN KEY (recipient_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."friendships" add constraint "friendships_requester-id-fkey" FOREIGN KEY (requester_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."marketplace_listings" add constraint "marketplace_listings-seller-id-fkey" FOREIGN KEY (seller_id) REFERENCES accounts(user_id) ON DELETE CASCADE;
alter table "public"."marketplace_listings" add constraint "marketplace_listings-seller-member-id-fkey" FOREIGN KEY (seller_vatra_id) REFERENCES accounts(vatra_id) ON DELETE CASCADE;
alter table "public"."marketplace_moderators" add constraint "market_moderators-user-id-fkey" FOREIGN KEY (user_id) REFERENCES accounts(user_id) ON DELETE CASCADE;
alter table "public"."marketplace_suspensions" add constraint "market_suspensions-seller-member-id-fkey" FOREIGN KEY (seller_vatra_id) REFERENCES accounts(vatra_id) ON DELETE CASCADE;
alter table "public"."member_blocks" add constraint "blocks_blocked-member-id-fkey" FOREIGN KEY (blocked_vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."member_blocks" add constraint "blocks_blocker-member-id-fkey" FOREIGN KEY (blocker_vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."member_directory" add constraint "directory_member-id-fkey" FOREIGN KEY (vatra_id) REFERENCES accounts(vatra_id) ON DELETE CASCADE;
alter table "public"."member_notifications" add constraint "member_notifications-actor-member-id-fkey" FOREIGN KEY (actor_vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."member_notifications" add constraint "member_notifications-recipient-member-id-fkey" FOREIGN KEY (recipient_vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."onboarding_done" add constraint "onboarding_done-member-id-fkey" FOREIGN KEY (vatra_id) REFERENCES accounts(vatra_id) ON DELETE CASCADE;
alter table "public"."photo_album-comments" add constraint "photo_album-comments-album-id-fkey" FOREIGN KEY (album_id) REFERENCES photo_albums(id) ON DELETE CASCADE;
alter table "public"."photo_album-comments" add constraint "photo_album-comments-author-id-fkey" FOREIGN KEY (author_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table "public"."photo_album-comments" add constraint "photo_album-comments-author-member-id-fkey" FOREIGN KEY (author_vatra_id) REFERENCES accounts(vatra_id) ON DELETE CASCADE;
alter table "public"."photo_album-comments" add constraint "photo_album-comments-photo-album-fkey" FOREIGN KEY (photo_id, album_id) REFERENCES album_photos(id, album_id) ON UPDATE CASCADE ON DELETE CASCADE;
alter table "public"."photo_albums" add constraint "photo_albums-owner-member-id-fkey" FOREIGN KEY (owner_vatra_id) REFERENCES accounts(vatra_id) ON DELETE CASCADE;
alter table "public"."post_comment-likes" add constraint "post_comment-likes-comment-id-fkey" FOREIGN KEY (comment_id) REFERENCES post_comments(id) ON DELETE CASCADE;
alter table "public"."post_comments" add constraint "post_comments-author-member-id-fkey" FOREIGN KEY (author_vatra_id) REFERENCES accounts(vatra_id);
alter table "public"."post_comments" add constraint "post_comments-parent-comment-id-fkey" FOREIGN KEY (parent_comment_id) REFERENCES post_comments(id) ON DELETE CASCADE;
alter table "public"."post_comments" add constraint "post_comments-person-post-fk" FOREIGN KEY ("person_post-id") REFERENCES feed_posts(id) ON DELETE CASCADE;
alter table "public"."post_like-members" add constraint "post_like-members-liker-member-id-fkey" FOREIGN KEY ("liker_member-id") REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."post_likes" add constraint "post_likes-person-post-fk" FOREIGN KEY ("person_post-id") REFERENCES feed_posts(id) ON DELETE CASCADE;
alter table "public"."post_poll-counts" add constraint "post_poll-counts-post-id-fkey" FOREIGN KEY (post_id) REFERENCES feed_posts(id) ON DELETE CASCADE;
alter table "public"."post_poll-visible-choices" add constraint "post_poll-visible-choices-post-id-fkey" FOREIGN KEY (post_id) REFERENCES feed_posts(id) ON DELETE CASCADE;
alter table "public"."post_poll-visible-choices" add constraint "post_poll-visible-choices-voter-member-id-fkey" FOREIGN KEY ("voter_member-id") REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."post_poll-votes" add constraint "post_poll-votes-post-id-fkey" FOREIGN KEY (post_id) REFERENCES feed_posts(id) ON DELETE CASCADE;
alter table "public"."post_poll-votes" add constraint "post_poll-votes-voter-id-fkey" FOREIGN KEY (voter_id) REFERENCES accounts(user_id) ON DELETE CASCADE;
alter table "public"."post_poll-votes" add constraint "post_poll-votes-voter-member-id-fkey" FOREIGN KEY ("voter_member-id") REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."post_saves" add constraint "post_saves-owner-member-id-fkey" FOREIGN KEY (owner_vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."post_saves" add constraint "post_saves-person-post-fk" FOREIGN KEY ("person_post-id") REFERENCES feed_posts(id) ON DELETE CASCADE;
alter table "public"."profile_details" add constraint "profile_details-member-id-fkey" FOREIGN KEY (vatra_id) REFERENCES accounts(vatra_id) ON DELETE CASCADE;
alter table "public"."profile_gifts" add constraint "profile_gifts-recipient-member-id-fkey" FOREIGN KEY (recipient_vatra_id) REFERENCES accounts(vatra_id) ON DELETE CASCADE;
alter table "public"."profile_media" add constraint "profile_media-member-id-fkey" FOREIGN KEY (vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."profile_preferences" add constraint "profile_preferences-member-id-fkey" FOREIGN KEY (vatra_id) REFERENCES accounts(vatra_id) ON DELETE CASCADE;
alter table "public"."profile_presence" add constraint "profile_presence-member-id-fkey" FOREIGN KEY (vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."profile_reports" add constraint "profile_reports-reporter-user-id-fkey" FOREIGN KEY ("reporter_user-id") REFERENCES auth.users(id) ON DELETE CASCADE;
alter table "public"."profile_reports" add constraint "profile_reports-target-member-id-fkey" FOREIGN KEY (target_vatra_id) REFERENCES accounts(vatra_id) ON DELETE CASCADE;
alter table "public"."public_profiles" add constraint "public_profiles-member-id-fkey" FOREIGN KEY (vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."scheduled_feed-posts" add constraint "scheduled_feed-posts-author-id-fkey" FOREIGN KEY (author_id) REFERENCES accounts(user_id) ON DELETE CASCADE;
alter table "public"."scheduled_feed-posts" add constraint "scheduled_feed-posts-author-member-id-fkey" FOREIGN KEY (author_vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."scheduled_feed-posts" add constraint "scheduled_feed-posts-published-post-id-fkey" FOREIGN KEY ("published_post-id") REFERENCES feed_posts(id) ON DELETE SET NULL;
alter table "public"."stories" add constraint "stories_author-member-id-fkey" FOREIGN KEY (author_vatra_id) REFERENCES member_directory(vatra_id) ON DELETE CASCADE;
alter table "public"."story_reactions" add constraint "story_reactions-reactor-member-id-fkey" FOREIGN KEY (reactor_vatra_id) REFERENCES accounts(vatra_id) ON DELETE CASCADE;
alter table "public"."story_reactions" add constraint "story_reactions-story-id-fkey" FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE;
alter table "public"."story_views" add constraint "story_views-story-id-fkey" FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE;
alter table "public"."story_views" add constraint "story_views-viewer-member-id-fkey" FOREIGN KEY (viewer_vatra_id) REFERENCES accounts(vatra_id) ON DELETE CASCADE;
alter table "public"."verification_requests" add constraint "verification_requests-member-id-fkey" FOREIGN KEY (vatra_id) REFERENCES accounts(vatra_id) ON DELETE CASCADE;
alter table "public"."verified_accounts" add constraint "verified_accounts-member-id-fkey" FOREIGN KEY (vatra_id) REFERENCES accounts(vatra_id) ON DELETE CASCADE;
alter table "session_api"."browser_sessions" add constraint "browser_sessions-session-id-fkey" FOREIGN KEY (session_id) REFERENCES auth.sessions(id) ON DELETE CASCADE;
CREATE INDEX "admin_accounts-created-idx" ON public.accounts USING btree (created_at DESC, vatra_id DESC);
CREATE INDEX "album_photo-likes-liker-id-idx" ON public."album_photo-likes" USING btree (liker_id);
CREATE INDEX "album_photos-active-album-idx" ON public.album_photos USING btree (album_id, created_at DESC, id) WHERE (archived_at IS NULL);
CREATE INDEX "album_photos-album-newest-idx" ON public.album_photos USING btree (album_id, created_at DESC);
CREATE INDEX "album_photos-album-pinned-idx" ON public.album_photos USING btree (album_id, pinned_at DESC NULLS LAST, created_at DESC, id DESC);
CREATE INDEX "album_photos-archive-owner-idx" ON public.album_photos USING btree (owner_vatra_id, archived_at DESC, id) WHERE (archived_at IS NOT NULL);
CREATE INDEX "album_photos-owner-member-id-idx" ON public.album_photos USING btree (owner_vatra_id);
CREATE INDEX "avatar_comments-auth-author-idx" ON public.avatar_comments USING btree (author_id);
CREATE INDEX "avatar_comments-author-idx" ON public.avatar_comments USING btree (author_vatra_id);
CREATE INDEX "avatar_comments-owner-newest-idx" ON public.avatar_comments USING btree (owner_vatra_id, avatar_path, created_at DESC, id DESC);
CREATE INDEX "avatar_comments-photo-idx" ON public.avatar_comments USING btree (owner_vatra_id, avatar_path, created_at, id);
CREATE INDEX "avatar_likes-auth-liker-idx" ON public.avatar_likes USING btree (liker_id);
CREATE INDEX "avatar_likes-photo-idx" ON public.avatar_likes USING btree (owner_vatra_id, avatar_path);
CREATE INDEX "avatar_photo-tags-created-by-idx" ON public."avatar_photo-tags" USING btree (created_by);
CREATE INDEX "avatar_photo-tags-photo-lookup" ON public."avatar_photo-tags" USING btree (owner_vatra_id, avatar_path);
CREATE INDEX "avatar_photo-tags-tagged-member-id-idx" ON public."avatar_photo-tags" USING btree (tagged_vatra_id);
CREATE INDEX "communities_category-created-idx" ON public.communities USING btree (category, created_at DESC, club_id DESC);
CREATE INDEX "communities_owner-lookup-idx" ON public.communities USING btree (owner_id);
CREATE INDEX "community_follows-member-idx" ON public.community_follows USING btree (member_vatra_id);
CREATE INDEX "community_posts-author-idx" ON public.community_posts USING btree (author_vatra_id);
CREATE INDEX "community_posts-club-newest-idx" ON public.community_posts USING btree (club_id, created_at DESC, id DESC);
CREATE INDEX "community_posts-guest-page-idx" ON public.community_posts USING btree (club_id, created_at DESC, id DESC) WHERE guest_visible;
CREATE INDEX "clips_created-idx" ON public.feed_posts USING btree (created_at DESC) WHERE (is_clip AND (archived_at IS NULL));
CREATE INDEX "feed_posts-active-shared-ref-idx" ON public.feed_posts USING btree (shared_post_kind, shared_post_id) WHERE ((archived_at IS NULL) AND (shared_post_id IS NOT NULL));
CREATE INDEX "feed_posts-auth-owner-idx" ON public.feed_posts USING btree (author_id);
CREATE INDEX "feed_posts-author-newest-idx" ON public.feed_posts USING btree (author_vatra_id, created_at DESC, id DESC);
CREATE INDEX "feed_posts-newest-idx" ON public.feed_posts USING btree (created_at DESC, id DESC);
CREATE INDEX "feed_posts-owner-archive-idx" ON public.feed_posts USING btree (author_vatra_id, archived_at DESC, id DESC) WHERE (archived_at IS NOT NULL);
CREATE INDEX "feed_posts-visibility-author-created-idx" ON public.feed_posts USING btree (author_vatra_id, visibility, created_at DESC) WHERE (archived_at IS NULL);
CREATE INDEX "feed_posts-visible-newest-idx" ON public.feed_posts USING btree (created_at DESC, id DESC) WHERE (archived_at IS NULL);
CREATE UNIQUE INDEX "feed_posts-one-pin-per-author" ON public.feed_posts USING btree (author_id) WHERE (pinned_at IS NOT NULL);
CREATE INDEX "friendships_recipient-idx" ON public.friendships USING btree (recipient_id);
CREATE INDEX "friendships_requester-idx" ON public.friendships USING btree (requester_id);
CREATE UNIQUE INDEX "friendships_pair-unique" ON public.friendships USING btree (LEAST(requester_id, recipient_id), GREATEST(requester_id, recipient_id));
CREATE INDEX "market_active-idx" ON public.marketplace_listings USING btree (created_at DESC) WHERE (status = 'active'::text);
CREATE INDEX "market_moderation-queue-idx" ON public.marketplace_listings USING btree (moderation_status, created_at);
CREATE INDEX "market_seller-idx" ON public.marketplace_listings USING btree (seller_vatra_id, created_at DESC);
CREATE INDEX "marketplace_listings-seller-id-idx" ON public.marketplace_listings USING btree (seller_id);
CREATE INDEX "blocks_blocked-member-idx" ON public.member_blocks USING btree (blocked_vatra_id, blocker_vatra_id);
CREATE INDEX "member_notifications-recent-idx" ON public.member_notifications USING btree (recipient_vatra_id, created_at DESC, id DESC);
CREATE INDEX "member_notifications-unread-idx" ON public.member_notifications USING btree (recipient_vatra_id, created_at DESC) WHERE (read_at IS NULL);
CREATE INDEX "notification_actor-lookup-idx" ON public.member_notifications USING btree (actor_vatra_id);
CREATE INDEX "photo_album-comments-album-idx" ON public."photo_album-comments" USING btree (album_id, created_at DESC);
CREATE INDEX "photo_album-comments-author-id-idx" ON public."photo_album-comments" USING btree (author_id);
CREATE INDEX "photo_album-comments-author-member-id-idx" ON public."photo_album-comments" USING btree (author_vatra_id);
CREATE INDEX "photo_album-comments-photo-album-fk-idx" ON public."photo_album-comments" USING btree (photo_id, album_id);
CREATE INDEX "photo_album-comments-photo-newest-idx" ON public."photo_album-comments" USING btree (photo_id, created_at DESC, id DESC) WHERE (photo_id IS NOT NULL);
CREATE INDEX "photo_albums-owner-newest-idx" ON public.photo_albums USING btree (owner_vatra_id, created_at DESC);
CREATE UNIQUE INDEX "photo_albums-one-personal-per-owner-idx" ON public.photo_albums USING btree (owner_vatra_id) WHERE is_personal;
CREATE INDEX "post_comments-author-idx" ON public.post_comments USING btree (author_vatra_id);
CREATE INDEX "post_comments-order-idx" ON public.post_comments USING btree (post_kind, post_id, created_at DESC, id DESC);
CREATE INDEX "post_comments-parent-fk-idx" ON public.post_comments USING btree (parent_comment_id) WHERE (parent_comment_id IS NOT NULL);
CREATE INDEX "post_comments-person-post-fk-idx" ON public.post_comments USING btree ("person_post-id");
CREATE INDEX "post_comments-thread-index" ON public.post_comments USING btree (post_kind, post_id, parent_comment_id, created_at DESC);
CREATE INDEX "post_like-members-liker-fk-idx" ON public."post_like-members" USING btree ("liker_member-id");
CREATE INDEX "post_like-members-recent-idx" ON public."post_like-members" USING btree (post_kind, post_id, liked_at DESC);
CREATE INDEX "post_likes-person-post-fk-idx" ON public.post_likes USING btree ("person_post-id");
CREATE INDEX "post_likes-post-idx" ON public.post_likes USING btree (post_kind, post_id);
CREATE INDEX "post_poll-visible-choices-member-id-idx" ON public."post_poll-visible-choices" USING btree ("voter_member-id");
CREATE INDEX "post_poll-votes-member-id-idx" ON public."post_poll-votes" USING btree ("voter_member-id");
CREATE INDEX "post_poll-votes-voter-id-idx" ON public."post_poll-votes" USING btree (voter_id);
CREATE INDEX "post_saves-owner-latest-idx" ON public.post_saves USING btree (owner_vatra_id, saved_at DESC);
CREATE INDEX "post_saves-person-post-fk-idx" ON public.post_saves USING btree ("person_post-id");
CREATE INDEX "profile_details-visibility-idx" ON public.profile_details USING btree (vatra_id, visibility);
CREATE INDEX "profile_gifts-recent-idx" ON public.profile_gifts USING btree (recipient_vatra_id, created_at DESC);
CREATE INDEX "admin_presence-recent-idx" ON public.profile_presence USING btree (last_seen_at DESC);
CREATE INDEX "admin_profile-reports-resolved-idx" ON public.profile_reports USING btree (resolved_at DESC) WHERE (resolved_at IS NOT NULL);
CREATE INDEX "profile_reports-target-recent-idx" ON public.profile_reports USING btree (target_vatra_id, created_at DESC);
CREATE UNIQUE INDEX "profile_reports-unique-target-reason-photo" ON public.profile_reports USING btree ("reporter_user-id", target_vatra_id, category, reason, COALESCE(photo_path, ''::text), COALESCE((album_id)::text, ''::text));
CREATE INDEX "admin_profiles-name-search-idx" ON public.public_profiles USING gin (lower(COALESCE(display_name, ''::text)) gin_trgm_ops);
CREATE INDEX "scheduled_feed-posts-author-member-id-idx" ON public."scheduled_feed-posts" USING btree (author_vatra_id);
CREATE INDEX "scheduled_feed-posts-due-idx" ON public."scheduled_feed-posts" USING btree (publish_at, id) WHERE (status = 'queued'::text);
CREATE INDEX "scheduled_feed-posts-owner-idx" ON public."scheduled_feed-posts" USING btree (author_id, created_at DESC);
CREATE INDEX "scheduled_feed-posts-published-post-id-idx" ON public."scheduled_feed-posts" USING btree ("published_post-id") WHERE ("published_post-id" IS NOT NULL);
CREATE INDEX "stories_recent-idx" ON public.stories USING btree (author_vatra_id, expires_at DESC);
CREATE INDEX "story_owner-archived-idx" ON public.stories USING btree (author_vatra_id, created_at DESC);
CREATE UNIQUE INDEX "stories_media-path-uq" ON public.stories USING btree (media_path) WHERE (media_path IS NOT NULL);
CREATE INDEX "story_reactions-reactor-idx" ON public.story_reactions USING btree (reactor_vatra_id);
CREATE INDEX "story_views-story-time-idx" ON public.story_views USING btree (story_id, viewed_at DESC, viewer_vatra_id);
CREATE INDEX "story_views-viewer-idx" ON public.story_views USING btree (viewer_vatra_id);
CREATE INDEX "browser_sessions-key-idx" ON session_api.browser_sessions USING btree (browser_key);
create view "public"."album_photo_likes" with (security_invoker=true) as SELECT photo_id,
    liker_id,
    created_at
   FROM "album_photo-likes";
create view "public"."avatar_comment_likes" with (security_invoker=true) as SELECT comment_id,
    liker_id,
    created_at
   FROM "avatar_comment-likes";
create view "public"."avatar_photo_descriptions" with (security_invoker=true) as SELECT owner_vatra_id,
    avatar_path,
    caption
   FROM "avatar_photo-descriptions";
create view "public"."avatar_photo_tags" with (security_invoker=true) as SELECT id,
    owner_vatra_id,
    avatar_path,
    tagged_vatra_id,
    x_pct,
    y_pct,
    created_by,
    created_at
   FROM "avatar_photo-tags";
create view "public"."photo_album-summaries" with (security_invoker=true) as SELECT id,
    owner_vatra_id,
    title,
    description,
    visibility,
    comments_mode,
    show_in_photos,
    created_at,
    ( SELECT (count(*))::integer AS count
           FROM album_photos p
          WHERE ((p.album_id = a.id) AND (p.archived_at IS NULL))) AS photo_count,
    ( SELECT p.media_path
           FROM album_photos p
          WHERE ((p.album_id = a.id) AND (p.archived_at IS NULL))
          ORDER BY p.created_at DESC, p.id DESC
         LIMIT 1) AS cover_path,
    is_personal
   FROM photo_albums a;
create view "public"."photo_album_comments" with (security_invoker=true) as SELECT id,
    album_id,
    author_id,
    author_vatra_id,
    body,
    created_at,
    photo_id
   FROM "photo_album-comments";
create view "public"."photo_album_summaries" with (security_invoker=true) as SELECT id,
    owner_vatra_id,
    title,
    description,
    visibility,
    comments_mode,
    show_in_photos,
    created_at,
    photo_count,
    cover_path,
    is_personal
   FROM "photo_album-summaries";
create view "public"."post_comment_likes" with (security_invoker=true) as SELECT comment_id,
    liker_id,
    created_at
   FROM "post_comment-likes";
create view "public"."post_poll-voters" with (security_invoker=true) as SELECT votes.post_id,
    votes.choices,
    votes."voter_member-id" AS vatra_id,
    COALESCE(NULLIF(btrim(profiles.display_name), ''::text), ('VATRA ID '::text || (votes."voter_member-id")::text)) AS display_name
   FROM (("post_poll-visible-choices" votes
     JOIN feed_posts posts ON ((posts.id = votes.post_id)))
     LEFT JOIN public_profiles profiles ON ((profiles.vatra_id = votes."voter_member-id")))
  WHERE ((posts.poll IS NOT NULL) AND ((posts.poll ->> 'anonymous'::text) = 'false'::text) AND (posts.archived_at IS NULL));
create view "public"."post_poll_counts" with (security_invoker=true) as SELECT post_id,
    counts,
    total_voters,
    updated_at
   FROM "post_poll-counts";
create view "public"."post_poll_voters" with (security_invoker=true) as SELECT post_id,
    choices,
    vatra_id,
    display_name
   FROM "post_poll-voters";
create view "public"."post_poll_votes" with (security_invoker=true) as SELECT post_id,
    voter_id,
    "voter_member-id" AS voter_vatra_id,
    choices,
    created_at,
    updated_at
   FROM "post_poll-votes";
create view "public"."scheduled_feed_posts" with (security_invoker=true) as SELECT id,
    author_id,
    author_vatra_id,
    body,
    visibility,
    media_items,
    poll,
    publish_at,
    status,
    "published_post-id" AS published_post_id,
    attempts,
    last_error,
    "next_attempt-at" AS next_attempt_at,
    created_at,
    updated_at
   FROM "scheduled_feed-posts";
alter view "public"."album_photo_likes" alter column "created_at" set default now();
alter view "public"."avatar_comment_likes" alter column "created_at" set default now();
alter view "public"."avatar_comment_likes" alter column "liker_id" set default auth.uid();
alter view "public"."avatar_photo_descriptions" alter column "caption" set default ''::text;
alter view "public"."avatar_photo_tags" alter column "created_at" set default now();
alter view "public"."avatar_photo_tags" alter column "id" set default gen_random_uuid();
alter view "public"."photo_album_comments" alter column "created_at" set default now();
alter view "public"."photo_album_comments" alter column "id" set default gen_random_uuid();
alter view "public"."post_comment_likes" alter column "created_at" set default now();
alter view "public"."post_comment_likes" alter column "liker_id" set default auth.uid();
alter view "public"."post_poll_votes" alter column "created_at" set default now();
alter view "public"."post_poll_votes" alter column "updated_at" set default now();
alter view "public"."scheduled_feed_posts" alter column "attempts" set default 0;
alter view "public"."scheduled_feed_posts" alter column "body" set default ''::text;
alter view "public"."scheduled_feed_posts" alter column "created_at" set default now();
alter view "public"."scheduled_feed_posts" alter column "id" set default gen_random_uuid();
alter view "public"."scheduled_feed_posts" alter column "media_items" set default '[]'::jsonb;
alter view "public"."scheduled_feed_posts" alter column "status" set default 'queued'::text;
alter view "public"."scheduled_feed_posts" alter column "updated_at" set default now();
alter view "public"."scheduled_feed_posts" alter column "visibility" set default 'public'::text;
CREATE TRIGGER on_vatra_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION private."assign_member-id"();
CREATE TRIGGER vatra_auth_state_changed AFTER UPDATE OF banned_until, deleted_at ON auth.users FOR EACH ROW EXECUTE FUNCTION private."sync_account-state"();
CREATE TRIGGER account_deleted AFTER DELETE ON public.accounts FOR EACH ROW EXECUTE FUNCTION private."record_deleted-account"();
CREATE TRIGGER "award_beta-member-gift" AFTER INSERT ON public.accounts FOR EACH ROW EXECUTE FUNCTION internal."award_beta-member-gift"();
CREATE TRIGGER "award_welcome-gift" AFTER INSERT ON public.accounts FOR EACH ROW EXECUTE FUNCTION internal."award_welcome-gift"();
CREATE TRIGGER "album_photo-preserve-source" BEFORE INSERT OR UPDATE ON public.album_photos FOR EACH ROW EXECUTE FUNCTION "album_photo-preserve-source"();
CREATE TRIGGER "notify_avatar-comment-like" AFTER INSERT ON public."avatar_comment-likes" FOR EACH ROW EXECUTE FUNCTION private."emit_member-notification"();
CREATE TRIGGER "notify_avatar-like" AFTER INSERT ON public.avatar_likes FOR EACH ROW EXECUTE FUNCTION private."emit_member-notification"();
CREATE TRIGGER "avatar_description-preserve-source" BEFORE UPDATE ON public."avatar_photo-descriptions" FOR EACH ROW EXECUTE FUNCTION "avatar_description-preserve-source"();
CREATE TRIGGER "after_person-post-delete" AFTER DELETE ON public.feed_posts FOR EACH ROW EXECUTE FUNCTION private."on_person-post-delete"();
CREATE TRIGGER "feed_poll-guard" BEFORE INSERT OR UPDATE OF poll ON public.feed_posts FOR EACH ROW EXECUTE FUNCTION "feed_poll-guard"();
CREATE TRIGGER initialize_poll AFTER INSERT ON public.feed_posts FOR EACH ROW EXECUTE FUNCTION scheduler.initialize_poll();
CREATE TRIGGER "notify_friend-request" AFTER INSERT OR UPDATE OF status ON public.friendships FOR EACH ROW EXECUTE FUNCTION private."emit_member-notification"();
CREATE TRIGGER "notify_friend-request-declined" AFTER DELETE OR UPDATE OF status ON public.friendships FOR EACH ROW EXECUTE FUNCTION private."notify_friend-declined"();
CREATE TRIGGER "market_log-case-resolution" AFTER INSERT OR UPDATE ON public.marketplace_cases FOR EACH ROW EXECUTE FUNCTION market_private."log_case-resolution"();
CREATE TRIGGER "market_set-case-seller" BEFORE INSERT ON public.marketplace_cases FOR EACH ROW EXECUTE FUNCTION market_private."set_case-seller"();
CREATE TRIGGER "market_guard-listing" BEFORE INSERT OR UPDATE ON public.marketplace_listings FOR EACH ROW EXECUTE FUNCTION market_private.guard_listing();
CREATE TRIGGER "market_log-listing" AFTER INSERT OR UPDATE ON public.marketplace_listings FOR EACH ROW EXECUTE FUNCTION market_private.log_listing();
CREATE TRIGGER "market_verify-listing-images" BEFORE INSERT ON public.marketplace_listings FOR EACH ROW EXECUTE FUNCTION market_private."verify_listing-images"();
CREATE TRIGGER "market_log-suspension" AFTER INSERT OR DELETE ON public.marketplace_suspensions FOR EACH ROW EXECUTE FUNCTION market_private.log_suspension();
CREATE TRIGGER "on_directory-register-name" AFTER INSERT ON public.member_directory FOR EACH ROW EXECUTE FUNCTION private."publish_registered-vatra-name"();
CREATE TRIGGER "notify_post-comment-like" AFTER INSERT ON public."post_comment-likes" FOR EACH ROW EXECUTE FUNCTION private."emit_member-notification"();
CREATE TRIGGER "after_post-comment-delete" AFTER DELETE ON public.post_comments FOR EACH ROW EXECUTE FUNCTION private."on_post-comment-delete"();
CREATE TRIGGER "validate_comment-reply" BEFORE INSERT OR UPDATE OF parent_comment_id, post_id, post_kind ON public.post_comments FOR EACH ROW EXECUTE FUNCTION private."validate_comment-reply"();
CREATE TRIGGER "notify_post-like" AFTER INSERT ON public.post_likes FOR EACH ROW EXECUTE FUNCTION private."emit_member-notification"();
CREATE TRIGGER "sync_public-post-liker" AFTER INSERT OR DELETE ON public.post_likes FOR EACH ROW EXECUTE FUNCTION private."sync_public-post-liker"();
CREATE TRIGGER "poll_vote-counts" AFTER INSERT OR DELETE OR UPDATE ON public."post_poll-votes" FOR EACH ROW EXECUTE FUNCTION scheduler."refresh_vote-counts"();
CREATE TRIGGER "poll_vote-guard" BEFORE INSERT OR DELETE OR UPDATE ON public."post_poll-votes" FOR EACH ROW EXECUTE FUNCTION validate_vote();
CREATE TRIGGER "sync_visible-poll-choices" AFTER INSERT OR DELETE OR UPDATE ON public."post_poll-votes" FOR EACH ROW EXECUTE FUNCTION scheduler."sync_visible-poll-choices"();
CREATE TRIGGER "stamp_profile-presence" BEFORE INSERT OR UPDATE ON public.profile_presence FOR EACH ROW EXECUTE FUNCTION private."stamp_profile-presence"();
CREATE TRIGGER "scheduled_post-guard" BEFORE INSERT OR UPDATE ON public."scheduled_feed-posts" FOR EACH ROW EXECUTE FUNCTION "scheduled_post-guard"();
