-- Disposable database only. Roles and data are synthetic.
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end $$;
create schema auth;
create schema admin_private;
create schema security_private;
grant usage on schema security_private to authenticated;
create function security_private.allowed() returns boolean language sql stable as $$ select current_setting('request.jwt.claim.active',true) is distinct from 'false' $$;
grant usage on schema auth,public,admin_private to authenticated;
grant usage on schema auth,public to anon;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create table auth.users(id uuid primary key,email_confirmed_at timestamptz,deleted_at timestamptz);
create table public.accounts(user_id uuid primary key references auth.users(id),member_id bigint unique not null);
create table public.member_directory(member_id bigint primary key references public.accounts(member_id));
create table public.verified_accounts(member_id bigint primary key references public.accounts(member_id));
create table admin_private.admin_audit(id bigint generated always as identity primary key,actor uuid not null,action text not null,target text not null,reason text not null,after_data jsonb);
create function admin_private.require_staff() returns text language sql stable as $$ select case when auth.uid()='00000000-0000-4000-8000-000000000001'::uuid then 'owner' else 'member' end $$;
create function public."has_block-between"(bigint) returns boolean language sql stable as $$ select $1=1 and auth.uid()='00000000-0000-4000-8000-000000000002'::uuid $$;
create table public.member_notifications(
 id uuid primary key default gen_random_uuid(),"recipient_member-id" bigint not null references public.member_directory(member_id),
 "actor_member-id" bigint not null references public.member_directory(member_id),
 kind text not null constraint "member_notifications-kind-check" check(kind in ('friend_request','friend_accepted','friend_declined','post_like','comment_like','avatar_like','avatar_comment_like')),
 target_kind text not null constraint "member_notifications-target-kind-check" check(target_kind in ('friend','person','group','post_comment','avatar','avatar_comment')),
 target_id uuid,context_id uuid,"avatar_owner-member-id" bigint,event_key text not null,
 created_at timestamptz not null default now(),read_at timestamptz,unique("recipient_member-id",event_key));
grant select on public.accounts to authenticated;
grant select,update,delete on public.member_notifications to authenticated;
alter table public.member_notifications enable row level security;
create policy active_account on public.member_notifications as restrictive for all to authenticated using((select security_private.allowed())) with check((select security_private.allowed()));
create policy "block_hide-member-notifications" on public.member_notifications as restrictive for select to authenticated using(not public."has_block-between"("actor_member-id"));
create policy member_notifications_read_self on public.member_notifications for select to authenticated using(exists(select 1 from public.accounts a where a.member_id="recipient_member-id" and a.user_id=auth.uid()));
create policy member_notifications_update_self on public.member_notifications for update to authenticated using(exists(select 1 from public.accounts a where a.member_id="recipient_member-id" and a.user_id=auth.uid())) with check(exists(select 1 from public.accounts a where a.member_id="recipient_member-id" and a.user_id=auth.uid()));
create policy member_notifications_delete_self on public.member_notifications for delete to authenticated using(exists(select 1 from public.accounts a where a.member_id="recipient_member-id" and a.user_id=auth.uid()));
insert into auth.users values
 ('00000000-0000-4000-8000-000000000001',now(),null),
 ('00000000-0000-4000-8000-000000000002',now(),null),
 ('00000000-0000-4000-8000-000000000003',now(),null),
 ('00000000-0000-4000-8000-000000000004',null,null),
 ('00000000-0000-4000-8000-000000000005',now(),now());
insert into public.accounts select id,row_number() over(order by id) from auth.users;
insert into public.member_directory select member_id from public.accounts;
insert into public.member_notifications("recipient_member-id","actor_member-id",kind,target_kind,event_key) values(2,3,'comment_like','post_comment','legacy');

insert into public.member_notifications("recipient_member-id","actor_member-id",kind,target_kind,event_key) values(2,1,'post_like','person','blocked-actor');
