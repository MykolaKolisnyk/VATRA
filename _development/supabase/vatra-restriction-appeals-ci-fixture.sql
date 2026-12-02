-- Synthetic disposable database only.
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end $$;
create schema auth;
create schema admin_private;
grant usage on schema auth,public,admin_private to authenticated;
grant usage on schema auth,public to anon,service_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create table auth.users(id uuid primary key,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz);
create table public.accounts(user_id uuid primary key references auth.users(id),member_id bigint unique not null);
create table public.account_states(member_id bigint primary key,state text not null,blocked_until timestamptz,changed_at timestamptz not null default now());
create table admin_private.account_restrictions(member_id bigint primary key,reason text not null,description text not null,blocked_at timestamptz not null,blocked_until timestamptz not null);
create table admin_private.admin_audit(id bigint generated always as identity primary key,actor uuid not null,action text not null,target text not null,reason text not null,after_data jsonb);
create function admin_private.require_staff() returns text language sql stable as $$ select case when auth.uid()='00000000-0000-4000-8000-000000000001'::uuid then 'owner' else 'member' end $$;
insert into auth.users values
 ('00000000-0000-4000-8000-000000000001',now(),null,null),
 ('00000000-0000-4000-8000-000000000002',now(),null,'2099-12-01T00:00:00Z'),
 ('00000000-0000-4000-8000-000000000003',now(),null,'2099-12-01T00:00:00Z'),
 ('00000000-0000-4000-8000-000000000004',now(),null,null);
insert into public.accounts select id,row_number() over(order by id) from auth.users;
insert into public.account_states(member_id,state,blocked_until) values(2,'blocked','2099-12-01T00:00:00Z'),(3,'blocked','2099-12-01T00:00:00Z');
insert into admin_private.account_restrictions values(2,'test','test','2026-11-30T00:00:00Z','2099-12-01T00:00:00Z'),(3,'test','test','2026-11-30T00:00:00Z','2099-12-01T00:00:00Z');

create schema extensions;
create extension if not exists pgcrypto with schema extensions;
alter table auth.users add column email text unique,add column encrypted_password text,add column is_sso_user boolean default false,add column is_anonymous boolean default false;
create table auth.mfa_factors(user_id uuid references auth.users(id),status text not null);
update auth.users set email=case when id='00000000-0000-4000-8000-000000000002' then 'blocked@example.test' when id='00000000-0000-4000-8000-000000000003' then 'second@example.test' else id::text||'@example.test' end,encrypted_password=extensions.crypt('SyntheticTestPassword!',extensions.gen_salt('bf',4));
