-- STAGED ONLY. Do not apply until the password-proof gateway and private
-- attachment storage are verified. No password, OTP, Auth session or ban changes.
begin;
create table admin_private.restriction_appeals (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 member_id bigint not null,
 blocked_at timestamptz not null,
 blocked_until timestamptz not null,
 statement text not null check(char_length(btrim(statement)) between 20 and 3000),
 status text not null default 'pending' check(status in ('pending','resolved','rejected')),
 response text check(response is null or char_length(btrim(response)) between 1 and 3000),
 reviewed_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 reviewed_at timestamptz,
 unique(user_id,blocked_at),
 check((status='pending' and response is null and reviewed_at is null) or
       (status<>'pending' and response is not null and reviewed_at is not null))
);
alter table admin_private.restriction_appeals enable row level security;
revoke all on admin_private.restriction_appeals from public,anon,authenticated;
create index restriction_appeals_pending_idx on admin_private.restriction_appeals(created_at,id) where status='pending';

-- Only the trusted gateway may supply a user ID, derived from server-side proof.
-- Never forward a client-supplied ID. No grants to anonymous or social sessions.
create or replace function admin_private.restriction_appeal_owner(p_verified_user_id uuid,p_verified_blocked_at timestamptz,p_statement text default null)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare r record; ticket admin_private.restriction_appeals%rowtype;
begin
 if p_verified_user_id is null or p_verified_blocked_at is null then return jsonb_build_object('ok',false); end if;
 select a.member_id,b.blocked_at,b.blocked_until into r
 from public.accounts a join auth.users u on u.id=a.user_id
 join public.account_states s on s.member_id=a.member_id
 join admin_private.account_restrictions b on b.member_id=a.member_id
 where a.user_id=p_verified_user_id and u.email_confirmed_at is not null and u.deleted_at is null
 and s.state='blocked' and b.blocked_at=p_verified_blocked_at and b.blocked_until>clock_timestamp() and s.blocked_until=b.blocked_until
 and u.banned_until=b.blocked_until
 for share of a,u,s,b;
 if not found then return jsonb_build_object('ok',false); end if;
 if p_statement is not null then
  if char_length(btrim(p_statement)) not between 20 and 3000 then return jsonb_build_object('ok',false); end if;
  insert into admin_private.restriction_appeals(user_id,member_id,blocked_at,blocked_until,statement)
  values(p_verified_user_id,r.member_id,r.blocked_at,r.blocked_until,btrim(p_statement))
  on conflict(user_id,blocked_at) do nothing;
 end if;
 select * into ticket from admin_private.restriction_appeals where user_id=p_verified_user_id and blocked_at=r.blocked_at;
 if not found then return jsonb_build_object('ok',true,'ticket',null); end if;
 return jsonb_build_object('ok',true,'ticket',jsonb_build_object('id',ticket.id,'status',ticket.status,'statement',ticket.statement,'response',ticket.response,'created_at',ticket.created_at,'reviewed_at',ticket.reviewed_at));
end;
$fn$;
revoke all on function admin_private.restriction_appeal_owner(uuid,timestamptz,text) from public,anon,authenticated;
grant execute on function admin_private.restriction_appeal_owner(uuid,timestamptz,text) to service_role;
grant usage on schema admin_private to service_role;
create or replace function public.restriction_appeal_owner(p_verified_user_id uuid,p_verified_blocked_at timestamptz,p_statement text default null)
returns jsonb language sql security invoker set search_path='' as $fn$
 select admin_private.restriction_appeal_owner(p_verified_user_id,p_verified_blocked_at,p_statement)
$fn$;
revoke all on function public.restriction_appeal_owner(uuid,timestamptz,text) from public,anon,authenticated;
grant execute on function public.restriction_appeal_owner(uuid,timestamptz,text) to service_role;

-- Owner-only until the project explicitly defines a support staff role.
-- Existing unlocked admin session check is required on every read/review.
create or replace function admin_private.restriction_appeal_list(p_offset integer default 0)
returns jsonb language plpgsql security definer set search_path='' as $fn$
begin
 if admin_private.require_staff() is distinct from 'owner' then raise exception 'Access denied' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id) from
 (select id,member_id,blocked_at,blocked_until,statement,status,response,created_at,reviewed_at
 from admin_private.restriction_appeals order by created_at desc,id limit 25 offset greatest(coalesce(p_offset,0),0)) q),'[]'::jsonb);
end;
$fn$;
create or replace function admin_private.restriction_appeal_review(p_id uuid,p_status text,p_response text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare t admin_private.restriction_appeals%rowtype;
begin
 if admin_private.require_staff() is distinct from 'owner' then raise exception 'Access denied' using errcode='42501'; end if;
 if p_status is null or p_status not in ('resolved','rejected') or p_response is null or char_length(btrim(p_response)) not between 1 and 3000 then raise exception 'Invalid review'; end if;
 update admin_private.restriction_appeals set status=p_status,response=btrim(p_response),reviewed_at=clock_timestamp(),reviewed_by=auth.uid()
 where id=p_id and status='pending' returning * into t;
 if not found then return jsonb_build_object('ok',false); end if;
 insert into admin_private.admin_audit(actor,action,target,reason,after_data)
 values(auth.uid(),'restriction_appeal_review',t.member_id::text,'Appeal review',jsonb_build_object('appeal_id',t.id,'status',t.status));
 return jsonb_build_object('ok',true,'id',t.id,'status',t.status);
end;
$fn$;
revoke all on function admin_private.restriction_appeal_list(integer),admin_private.restriction_appeal_review(uuid,text,text) from public,anon,authenticated;
grant execute on function admin_private.restriction_appeal_list(integer),admin_private.restriction_appeal_review(uuid,text,text) to authenticated;
create or replace function public.restriction_appeal_list(p_offset integer default 0)
returns jsonb language sql security invoker set search_path='' as $fn$ select admin_private.restriction_appeal_list(p_offset) $fn$;
create or replace function public.restriction_appeal_review(p_id uuid,p_status text,p_response text)
returns jsonb language sql security invoker set search_path='' as $fn$ select admin_private.restriction_appeal_review(p_id,p_status,p_response) $fn$;
revoke all on function public.restriction_appeal_list(integer),public.restriction_appeal_review(uuid,text,text) from public,anon,authenticated;
grant execute on function public.restriction_appeal_list(integer),public.restriction_appeal_review(uuid,text,text) to authenticated;
commit;
