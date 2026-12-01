-- Applied migration 20261130163042; reversible visibility only, no deleted content.
set local lock_timeout='3s';
set local statement_timeout='20s';
create policy hide_restricted_author on public.feed_posts as restrictive for select to authenticated using (not exists(select 1 from public.account_states s where s.vatra_id=feed_posts.author_vatra_id and (s.state='deleted' or (s.state='blocked' and (s.blocked_until is null or s.blocked_until>now())))));
create policy hide_restricted_author on public.community_posts as restrictive for select to authenticated using (not exists(select 1 from public.account_states s where s.vatra_id=community_posts.author_vatra_id and (s.state='deleted' or (s.state='blocked' and (s.blocked_until is null or s.blocked_until>now())))));
create policy hide_restricted_identity on public.public_profiles as restrictive for select to authenticated using (not exists(select 1 from public.account_states s where s.vatra_id=public_profiles.vatra_id and (s.state='deleted' or (s.state='blocked' and (s.blocked_until is null or s.blocked_until>now())))));
create policy hide_restricted_identity on public.profile_media as restrictive for select to authenticated using (not exists(select 1 from public.account_states s where s.vatra_id=profile_media.vatra_id and (s.state='deleted' or (s.state='blocked' and (s.blocked_until is null or s.blocked_until>now())))));
