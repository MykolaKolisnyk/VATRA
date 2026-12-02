-- Restore the exact previous policies.
begin;
set local lock_timeout='3s';
set local search_path=public,extensions;
lock table public.friendships,public.marketplace_listings in access exclusive mode;
drop policy "friends_read" on public."friendships";
create policy "friends_read-accepted-or-own" on public."friendships" as permissive for select to authenticated using ((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = ANY (ARRAY[friendships.requester_id, friendships.recipient_id]))))));
create policy "friends_read-public-accepted" on public."friendships" as permissive for select to authenticated using (((status = 'accepted'::text) AND (NOT (EXISTS ( SELECT 1
   FROM profile_preferences p
  WHERE ((p.vatra_id = ANY (ARRAY[friendships.requester_id, friendships.recipient_id])) AND (p.profile_visibility <> 'public'::text)))))));
drop policy "market_update" on public."marketplace_listings";
create policy "market_update" on public."marketplace_listings" as permissive for update to authenticated using ((seller_id = ( SELECT auth.uid() AS uid))) with check ((seller_id = ( SELECT auth.uid() AS uid)));
create policy "market_moderator-update" on public."marketplace_listings" as permissive for update to authenticated using (( SELECT market_private.is_moderator() AS is_moderator)) with check (( SELECT market_private.is_moderator() AS is_moderator));
commit;
