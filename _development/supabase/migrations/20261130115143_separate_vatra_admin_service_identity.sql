-- Applied to production on 2026-11-30. One-time guarded repair of the reserved service identity; not a fresh environment bootstrap.
begin;
set local lock_timeout='3s';
set local statement_timeout='25s';
-- Only a trusted Auth-admin provisioned identity can bypass social registration.
create or replace function private.assign_vatra_id() returns trigger
language plpgsql security definer set search_path='' as $function$
declare new_number bigint;
begin
 if lower(new.email)='admin@vatra.example'
    and new.raw_app_meta_data->'vatra_service_account'='true'::jsonb then
   return new;
 end if;
 update private.vatra_id_counter set last_assigned=last_assigned+1 where singleton=true returning last_assigned into new_number;
 if new_number is null then raise exception 'VATRA ID counter missing'; end if;
 insert into public.accounts(user_id,vatra_id) values(new.id,new_number);
 insert into public.member_directory(vatra_id) values(new_number);
 return new;
end;
$function$;
-- One-time repair. Abort on any unexpected identity, counter or dependent data.
do $repair$
declare uid uuid; vid bigint; created timestamptz; last_id bigint; c record; n bigint;
begin
 select last_assigned into last_id from private.vatra_id_counter where singleton=true for update;
 select a.user_id,a.vatra_id,a.created_at into strict uid,vid,created
 from public.accounts a join auth.users u on u.id=a.user_id
 join admin_private.admin_staff s on s.user_id=a.user_id
 where lower(u.email)='admin@vatra.example' and s.role='owner' and u.email_confirmed_at is not null and u.deleted_at is null
 for update of a,u,s;
 if vid<>39 or last_id is distinct from vid or exists(select 1 from public.accounts where vatra_id>vid)
 then raise exception 'Unexpected allocation; do not rewind the counter'; end if;
 lock table public.member_directory in share row exclusive mode;
 lock table public.profile_gifts in share row exclusive mode;
 if (select count(*) from public.member_directory where vatra_id=vid)<>1 then raise exception 'Unexpected directory state'; end if;
 if (select count(*) from public.profile_gifts where recipient_vatra_id=vid)<>1
 or not exists(select 1 from public.profile_gifts where recipient_vatra_id=vid and gift_code='first_flame' and created_at=created)
 then raise exception 'Unexpected gift data'; end if;
 for c in select t.table_name from information_schema.tables t where t.table_schema='public' and t.table_type='BASE TABLE'
 and t.table_name not in ('accounts','member_directory','profile_gifts') order by t.table_name loop
  execute format('lock table public.%I in share mode',c.table_name);
 end loop;
 for c in select col.table_name,col.column_name,col.data_type from information_schema.columns col join information_schema.tables t using(table_schema,table_name)
 where col.table_schema='public' and t.table_type='BASE TABLE' and col.table_name not in ('accounts','member_directory','profile_gifts')
 and ((col.data_type='bigint' and (col.column_name like '%vatra_id' or col.column_name in ('requester_id','recipient_id')))
 or (col.data_type='uuid' and col.column_name in ('user_id','author_id','liker_id','seller_id','reporter_user_id','submitter','owner_id','voter_id','actor_id'))) loop
  if c.data_type='uuid' then execute format('select count(*) from public.%I where %I=$1',c.table_name,c.column_name) into n using uid;
  else execute format('select count(*) from public.%I where %I=$1',c.table_name,c.column_name) into n using vid; end if;
  if n<>0 then raise exception 'Unexpected dependent record: %.%',c.table_name,c.column_name; end if;
 end loop;
 if exists(select 1 from storage.objects where name like vid::text||'/%' or owner_id=uid::text)
 or exists(select 1 from admin_private.admin_audit where target=vid::text)
 then raise exception 'Unexpected storage or moderation reference'; end if;
 -- No social data except the automatically granted welcome gift and directory row.
 -- Preserve the auth.users row, all auth sessions, admin_staff and UUID audit history.
 delete from public.accounts where user_id=uid and vatra_id=vid;
 -- The existing deletion trigger creates a tombstone; this was never a real member.
 delete from public.account_states where vatra_id=vid and state='deleted';
 update auth.users set raw_app_meta_data=coalesce(raw_app_meta_data,'{}'::jsonb)||jsonb_build_object('vatra_service_account',true) where id=uid;
 update private.vatra_id_counter set last_assigned=vid-1 where singleton=true and last_assigned=vid;
 if exists(select 1 from public.accounts where user_id=uid or vatra_id=vid)
 or exists(select 1 from public.member_directory where vatra_id=vid)
 or exists(select 1 from public.profile_gifts where recipient_vatra_id=vid)
 or exists(select 1 from public.account_states where vatra_id=vid)
 or not exists(select 1 from auth.users u join admin_private.admin_staff s on s.user_id=u.id where u.id=uid and s.role='owner' and u.raw_app_meta_data->'vatra_service_account'='true'::jsonb)
 or (select last_assigned from private.vatra_id_counter where singleton=true) is distinct from vid-1
 then raise exception 'Service identity separation verification failed'; end if;
end;
$repair$;
commit;
