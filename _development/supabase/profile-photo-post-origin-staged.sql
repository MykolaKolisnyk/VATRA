-- Additive staged migration. Apply and verify before publishing new readers.
begin;
alter table public.feed_posts add column post_origin text;
alter table public.feed_posts add constraint "feed_posts-origin-check"
 check (post_origin is null or post_origin in ('profile_photo','profile_photo_male','profile_photo_female'));
comment on column public.feed_posts.post_origin is 'Presentation-only source of a post; does not grant access or establish verified identity.';
notify pgrst,'reload schema';
commit;
