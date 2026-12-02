-- STAGED: deploy only with compatible UI, isolated migration tests and capacity review.
begin;
alter table public.member_notifications alter column "actor_member-id" drop not null;
alter table public.member_notifications add column official_title text, add column official_body text;
do $fn$
declare name text; expr text; extra text;
begin
 for name,extra in select * from (values ('member_notifications-kind-check','kind in (''official_announcement'',''profile_verified'')'),('member_notifications-target-kind-check','target_kind = ''system''')) v loop
  select pg_get_expr(conbin,conrelid) into strict expr from pg_constraint where conrelid='public.member_notifications'::regclass and conname=name and contype='c';
  execute format('alter table public.member_notifications drop constraint %I, add constraint %I check ((%s) or (%s))',name,name,expr,extra);
 end loop;
end;
$fn$;
alter table public.member_notifications add constraint "member_notifications-official-shape" check (
 (kind='official_announcement' and target_kind='system' and "actor_member-id" is null and official_title is not null and char_length(btrim(official_title)) between 1 and 120 and official_body is not null and char_length(btrim(official_body)) between 1 and 2000)
 or (kind='profile_verified' and target_kind='system' and "actor_member-id" is null and official_title is null and official_body is null)
 or (kind not in ('official_announcement','profile_verified') and target_kind<>'system' and "actor_member-id" is not null and official_title is null and official_body is null)
);
alter policy "block_hide-member-notifications" on public.member_notifications using (
 case when "actor_member-id" is null then kind in ('official_announcement','profile_verified')
 else not public."has_block-between"("actor_member-id") end
);
revoke insert,update on public.member_notifications from public,anon,authenticated;
do $fn$
declare cols text;
begin
 select string_agg(quote_ident(attname),',') into cols from pg_attribute where attrelid='public.member_notifications'::regclass and attnum>0 and not attisdropped;
 execute 'revoke insert ('||cols||'), update ('||cols||') on public.member_notifications from public,anon,authenticated';
end;
$fn$;
grant update(read_at) on public.member_notifications to authenticated;
create table admin_private.official_notification_dispatches(
 id uuid primary key, actor uuid not null references auth.users(id) on delete restrict,
 title text not null check(char_length(btrim(title)) between 1 and 120),
 body text not null check(char_length(btrim(body)) between 1 and 2000),
 recipient_count bigint not null default 0, created_at timestamptz not null default now()
);
alter table admin_private.official_notification_dispatches enable row level security;
revoke all on admin_private.official_notification_dispatches from public,anon,authenticated;
create function admin_private.send_official_notification(p_id uuid,p_title text,p_body text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare n bigint; existing admin_private.official_notification_dispatches%rowtype;
begin
 if admin_private.require_staff() is distinct from 'owner' then raise exception 'Access denied' using errcode='42501'; end if;
 if p_id is null or p_title is null or p_body is null or char_length(btrim(p_title)) not between 1 and 120 or char_length(btrim(p_body)) not between 1 and 2000 then raise exception 'Invalid notification'; end if;
 insert into admin_private.official_notification_dispatches(id,actor,title,body)
 values(p_id,auth.uid(),btrim(p_title),btrim(p_body)) on conflict(id) do nothing;
 if not found then
  select * into strict existing from admin_private.official_notification_dispatches where id=p_id;
  if existing.actor<>auth.uid() or existing.title<>btrim(p_title) or existing.body<>btrim(p_body) then raise exception 'Dispatch conflict'; end if;
  return jsonb_build_object('ok',true,'recipients',existing.recipient_count,'duplicate',true);
 end if;
 insert into public.member_notifications("recipient_member-id","actor_member-id",kind,target_kind,event_key,official_title,official_body)
 select a.member_id,null,'official_announcement','system','official_announcement:'||p_id,btrim(p_title),btrim(p_body)
 from public.accounts a join public.member_directory d using(member_id) join auth.users u on u.id=a.user_id
 where u.email_confirmed_at is not null and u.deleted_at is null
 on conflict("recipient_member-id",event_key) do nothing;
 get diagnostics n=row_count;
 update admin_private.official_notification_dispatches set recipient_count=n where id=p_id;
 insert into admin_private.admin_audit(actor,action,target,reason,after_data)
 values(auth.uid(),'official_notification',p_id::text,'Official notification',jsonb_build_object('recipients',n));
 return jsonb_build_object('ok',true,'recipients',n);
end;
$fn$;
revoke all on function admin_private.send_official_notification(uuid,text,text) from public,anon,authenticated;
grant execute on function admin_private.send_official_notification(uuid,text,text) to authenticated;
create function public.send_official_notification(p_id uuid,p_title text,p_body text)
returns jsonb language sql security invoker set search_path='' as $fn$ select admin_private.send_official_notification(p_id,p_title,p_body) $fn$;
revoke all on function public.send_official_notification(uuid,text,text) from public,anon,authenticated;
grant execute on function public.send_official_notification(uuid,text,text) to authenticated;
create function admin_private.verified_notification() returns trigger
language plpgsql security definer set search_path='' as $fn$
begin
 insert into public.member_notifications("recipient_member-id","actor_member-id",kind,target_kind,event_key)
 select new.member_id,null,'profile_verified','system','profile_verified:'||gen_random_uuid()
 where exists(select 1 from public.member_directory where member_id=new.member_id);
 return new;
end;
$fn$;
revoke all on function admin_private.verified_notification() from public,anon,authenticated;
create trigger verified_account_notification after insert on public.verified_accounts for each row execute function admin_private.verified_notification();
commit;
