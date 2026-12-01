-- Staged: only the display name, not the full profile.
begin;
create function admin_private.restricted_member_names(member_ids bigint[])
returns table(member_id bigint,display_name text)
language sql stable security definer set search_path='' as $fn$
 select p.vatra_id,p.display_name
 from public.public_profiles p
 join public.account_states s on s.vatra_id=p.vatra_id
 where auth.uid() is not null
   and coalesce(cardinality(member_ids),0) between 1 and 100
   and exists(select 1 from public.accounts a where a.user_id=auth.uid())
   and not exists(select 1 from public.accounts a join public.account_states x on x.vatra_id=a.vatra_id
    where a.user_id=auth.uid() and (x.state='deleted' or (x.state='blocked' and (x.blocked_until is null or x.blocked_until>now()))))
   and p.vatra_id=any(member_ids)
   and s.state='blocked' and (s.blocked_until is null or s.blocked_until>now())
   and not exists(select 1 from public.accounts a join public.member_blocks b
    on (b.blocker_vatra_id=a.vatra_id and b.blocked_vatra_id=p.vatra_id)
      or (b.blocked_vatra_id=a.vatra_id and b.blocker_vatra_id=p.vatra_id)
    where a.user_id=auth.uid())
$fn$;
revoke all on function admin_private.restricted_member_names(bigint[]) from public,anon,authenticated;
grant execute on function admin_private.restricted_member_names(bigint[]) to authenticated;
create function public.restricted_member_names(member_ids bigint[])
returns table(member_id bigint,display_name text)
language sql stable security invoker set search_path='' as $fn$
 select * from admin_private.restricted_member_names(member_ids)
$fn$;
revoke all on function public.restricted_member_names(bigint[]) from public,anon,authenticated;
grant execute on function public.restricted_member_names(bigint[]) to authenticated;
create function admin_private.search_restricted_members(search_term text, result_limit integer default 20)
returns table(member_id bigint,display_name text)
language sql stable security definer set search_path='' as $fn$
 with q as (
  select left(btrim(coalesce(search_term,'')),120) as term
 ), args as (
  select term,substring(lower(term) from '^(?:(?:vatra *)?id *#? *)?([1-9][0-9]{0,18})$') as exact_id,
    '%'||replace(replace(replace(term,chr(92),chr(92)||chr(92)),'%',chr(92)||'%'),'_',chr(92)||'_')||'%' as pattern
  from q where char_length(term)>=2 or term ~ '^[1-9]$'
 )
 select p.vatra_id,p.display_name
 from public.public_profiles p join public.account_states s on s.vatra_id=p.vatra_id cross join args
 where auth.uid() is not null
   and exists(select 1 from public.accounts a where a.user_id=auth.uid())
   and not exists(select 1 from public.accounts a join public.account_states x on x.vatra_id=a.vatra_id
    where a.user_id=auth.uid() and (x.state='deleted' or (x.state='blocked' and (x.blocked_until is null or x.blocked_until>now()))))
   and s.state='blocked' and (s.blocked_until is null or s.blocked_until>now())
   and ((args.exact_id is not null and p.vatra_id::text=args.exact_id) or (args.exact_id is null and p.display_name ilike args.pattern))
   and not exists(select 1 from public.accounts a join public.member_blocks b
    on (b.blocker_vatra_id=a.vatra_id and b.blocked_vatra_id=p.vatra_id)
      or (b.blocked_vatra_id=a.vatra_id and b.blocker_vatra_id=p.vatra_id)
    where a.user_id=auth.uid())
 order by p.display_name,p.vatra_id limit greatest(1,least(coalesce(result_limit,20),20))
$fn$;
revoke all on function admin_private.search_restricted_members(text,integer) from public,anon,authenticated;
grant execute on function admin_private.search_restricted_members(text,integer) to authenticated;
create function public.search_restricted_members(search_term text,result_limit integer default 20)
returns table(member_id bigint,display_name text)
language sql stable security invoker set search_path='' as $fn$
 select * from admin_private.search_restricted_members(search_term,result_limit)
$fn$;
revoke all on function public.search_restricted_members(text,integer) from public,anon,authenticated;
grant execute on function public.search_restricted_members(text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
