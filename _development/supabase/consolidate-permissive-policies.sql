-- Consolidate two permissive policy pairs using the same OR semantics. No authorization change.
begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
set local search_path=public,extensions;
lock table public.friendships,public.marketplace_listings in access exclusive mode;
do $guard$
declare r record;
begin
 for r in select * from (values
 ('friendships','friends_read-accepted-or-own','r','6b290a4a72348186a39ec3f7060d89b9'),
 ('friendships','friends_read-public-accepted','r','ae00a4f0098a08fea346c998e62d8aaa'),
 ('marketplace_listings','market_moderator-update','w','2c64baeb9679eb23aa0d118ad33a9f7b'),
 ('marketplace_listings','market_update','w','1b76870fe1eb4f611fd4be70a5055c12')
 ) v(tbl,policy,cmd,hash)
 loop
 if not exists(select 1 from pg_policy p where p.polrelid=to_regclass('public.'||r.tbl) and p.polname=r.policy and p.polcmd::text=r.cmd and p.polpermissive and p.polroles=array['authenticated'::regrole::oid] and md5(coalesce(pg_get_expr(p.polqual,p.polrelid),'')||'|'||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),''))=r.hash and obj_description(p.oid,'pg_policy') is null) then raise exception 'Unexpected policy: %',r.policy; end if;
 end loop;
end
$guard$;
drop policy "friends_read-accepted-or-own" on public."friendships";
drop policy "friends_read-public-accepted" on public."friendships";
create policy "friends_read" on public."friendships" as permissive for select to authenticated using (((EXISTS ( SELECT 1
   FROM accounts a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (a.vatra_id = ANY (ARRAY[friendships.requester_id, friendships.recipient_id])))))) OR (((status = 'accepted'::text) AND (NOT (EXISTS ( SELECT 1
   FROM profile_preferences p
  WHERE ((p.vatra_id = ANY (ARRAY[friendships.requester_id, friendships.recipient_id])) AND (p.profile_visibility <> 'public'::text))))))));
drop policy "market_update" on public."marketplace_listings";
drop policy "market_moderator-update" on public."marketplace_listings";
create policy "market_update" on public."marketplace_listings" as permissive for update to authenticated using (((seller_id = ( SELECT auth.uid() AS uid))) OR (( SELECT market_private.is_moderator() AS is_moderator))) with check (((seller_id = ( SELECT auth.uid() AS uid))) OR (( SELECT market_private.is_moderator() AS is_moderator)));
commit;
