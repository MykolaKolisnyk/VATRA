-- STAGED: no production changes; verify gateway, Auth compatibility, rate limits and logging before release.
begin;
create table admin_private.restriction_password_budget (
 bucket smallint primary key check(bucket=1), window_at timestamptz not null, attempts integer not null check(attempts between 1 and 30)
);
create table admin_private.restriction_password_attempts (
 user_id uuid primary key references auth.users(id) on delete cascade,window_at timestamptz not null,attempts integer not null check(attempts between 1 and 5)
);
create table admin_private.restriction_capabilities (
 user_id uuid primary key references auth.users(id) on delete cascade,
 token_digest bytea not null unique, password_version bytea not null,
 blocked_at timestamptz not null,blocked_until timestamptz not null,expires_at timestamptz not null
);
alter table admin_private.restriction_password_budget enable row level security;
alter table admin_private.restriction_password_attempts enable row level security;
alter table admin_private.restriction_capabilities enable row level security;
revoke all on admin_private.restriction_password_budget,admin_private.restriction_password_attempts,admin_private.restriction_capabilities from public,anon,authenticated;

create function admin_private.restriction_password_proof(p_email text,p_password text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare r record; token text; budget integer; current_time_at timestamptz:=clock_timestamp();
begin
 if p_email is null or char_length(p_email)>254 or p_email<>lower(btrim(p_email)) or p_password is null or octet_length(p_password) not between 1 and 72 then return jsonb_build_object('ok',false);end if;
 -- Bounded global budget also covers unknown identities; no unknown addresses are stored.
 insert into admin_private.restriction_password_budget(bucket,window_at,attempts) values(1,current_time_at,1)
 on conflict(bucket) do update set
 window_at=case when restriction_password_budget.window_at<=current_time_at-interval '1 minute' then current_time_at else restriction_password_budget.window_at end,
 attempts=case when restriction_password_budget.window_at<=current_time_at-interval '1 minute' then 1 else restriction_password_budget.attempts+1 end
 where restriction_password_budget.window_at<=current_time_at-interval '1 minute' or restriction_password_budget.attempts<30
 returning attempts into budget;
 if not found then return jsonb_build_object('ok',false);end if;
 select u.id,u.encrypted_password,a.vatra_id,b.blocked_at,b.blocked_until,b.reason,b.description into r
 from auth.users u join public.accounts a on a.user_id=u.id join public.account_states s on s.vatra_id=a.vatra_id
 join admin_private.account_restrictions b on b.vatra_id=a.vatra_id
 where u.email=p_email and u.email_confirmed_at is not null and u.deleted_at is null
 and not coalesce(u.is_sso_user,false) and not coalesce(u.is_anonymous,false)
 and not exists(select 1 from auth.mfa_factors m where m.user_id=u.id and m.status::text='verified')
 and s.state='blocked' and b.blocked_until>current_time_at and s.blocked_until=b.blocked_until and u.banned_until=b.blocked_until
 and u.encrypted_password ~ '^\$2a\$(0[4-9]|1[0-4])\$[./A-Za-z0-9]{53}$';
 if not found then return jsonb_build_object('ok',false);end if;
 insert into admin_private.restriction_password_attempts(user_id,window_at,attempts) values(r.id,current_time_at,1)
 on conflict(user_id) do update set
 window_at=case when restriction_password_attempts.window_at<=current_time_at-interval '15 minutes' then current_time_at else restriction_password_attempts.window_at end,
 attempts=case when restriction_password_attempts.window_at<=current_time_at-interval '15 minutes' then 1 else restriction_password_attempts.attempts+1 end
 where restriction_password_attempts.window_at<=current_time_at-interval '15 minutes' or restriction_password_attempts.attempts<5
 returning attempts into budget;
 if not found then return jsonb_build_object('ok',false);end if;
 if extensions.crypt(p_password,r.encrypted_password) is distinct from r.encrypted_password then return jsonb_build_object('ok',false);end if;
 token:=encode(extensions.gen_random_bytes(32),'hex');
 insert into admin_private.restriction_capabilities(user_id,token_digest,password_version,blocked_at,blocked_until,expires_at)
 values(r.id,extensions.digest(token,'sha256'),extensions.digest(r.encrypted_password,'sha256'),r.blocked_at,r.blocked_until,current_time_at+interval '10 minutes')
 on conflict(user_id) do update set token_digest=excluded.token_digest,password_version=excluded.password_version,blocked_at=excluded.blocked_at,blocked_until=excluded.blocked_until,expires_at=excluded.expires_at;
 delete from admin_private.restriction_password_attempts where user_id=r.id;
 return jsonb_build_object('ok',true,'token',token,'expires_in',600,'notice',jsonb_build_object('reason',r.reason,'description',r.description,'blocked_at',r.blocked_at,'blocked_until',r.blocked_until));
end;
$fn$;
revoke all on function admin_private.restriction_password_proof(text,text) from public,anon,authenticated;
grant execute on function admin_private.restriction_password_proof(text,text) to service_role;
create function public.restriction_password_proof(p_email text,p_password text)
returns jsonb language sql security invoker set search_path='' as $fn$ select admin_private.restriction_password_proof(p_email,p_password) $fn$;
revoke all on function public.restriction_password_proof(text,text) from public,anon,authenticated;
grant execute on function public.restriction_password_proof(text,text) to service_role;

create function admin_private.restriction_capability_action(p_token text,p_statement text default null,p_revoke boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare r record;
begin
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' or (p_statement is not null and char_length(btrim(p_statement)) not between 20 and 3000) then return jsonb_build_object('ok',false);end if;
 select c.user_id,c.blocked_at into r from admin_private.restriction_capabilities c
 join auth.users u on u.id=c.user_id join public.accounts a on a.user_id=u.id
 join public.account_states s on s.vatra_id=a.vatra_id join admin_private.account_restrictions b on b.vatra_id=a.vatra_id
 where c.token_digest=extensions.digest(p_token,'sha256') and c.expires_at>clock_timestamp()
 and c.password_version=extensions.digest(u.encrypted_password,'sha256')
 and u.email_confirmed_at is not null and u.deleted_at is null and not coalesce(u.is_sso_user,false) and not coalesce(u.is_anonymous,false)
 and not exists(select 1 from auth.mfa_factors m where m.user_id=u.id and m.status::text='verified')
 and s.state='blocked' and b.blocked_at=c.blocked_at and b.blocked_until=c.blocked_until and b.blocked_until>clock_timestamp()
 and s.blocked_until=b.blocked_until and u.banned_until=b.blocked_until
 for share of c,u,a,s,b;
 if not found then return jsonb_build_object('ok',false);end if;
 if p_revoke then delete from admin_private.restriction_capabilities where user_id=r.user_id;return jsonb_build_object('ok',true);end if;
 return admin_private.restriction_appeal_owner(r.user_id,r.blocked_at,p_statement);
end;
$fn$;
revoke all on function admin_private.restriction_capability_action(text,text,boolean) from public,anon,authenticated;
grant execute on function admin_private.restriction_capability_action(text,text,boolean) to service_role;
create function public.restriction_capability_action(p_token text,p_statement text default null,p_revoke boolean default false)
returns jsonb language sql security invoker set search_path='' as $fn$ select admin_private.restriction_capability_action(p_token,p_statement,p_revoke) $fn$;
revoke all on function public.restriction_capability_action(text,text,boolean) from public,anon,authenticated;
grant execute on function public.restriction_capability_action(text,text,boolean) to service_role;
commit;
