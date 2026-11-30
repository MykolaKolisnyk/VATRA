-- Restricted-account notice proof: deliberately no access token or session.
-- Uses only fresh Supabase Auth recovery email codes (SHA-224 of email + OTP, optional PKCE prefix).
-- This is an Auth-internal compatibility dependency. Fail closed on incompatible token formats.
begin;
alter table admin_private.account_restrictions
 add column if not exists notice_window_at timestamptz,
 add column if not exists notice_attempts integer not null default 0 check(notice_attempts between 0 and 5),
 add column if not exists notice_used_sent_at timestamptz;
create schema if not exists vatra_restriction_private;
revoke all on schema vatra_restriction_private from public,anon,authenticated;
grant usage on schema vatra_restriction_private to service_role;
create or replace function vatra_restriction_private.read_notice(p_email text,p_code text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare vid bigint; stamp timestamptz:=clock_timestamp(); result jsonb;
begin
 if p_email is null or char_length(p_email)>254 or p_email<>lower(btrim(p_email))
 or p_code is null or p_code !~ '^[0-9]{6,10}$' then return null; end if;
 select a.vatra_id into vid from auth.users u
 join public.accounts a on a.user_id=u.id
 join public.account_states s on s.vatra_id=a.vatra_id
 join admin_private.account_restrictions b on b.vatra_id=a.vatra_id
 where u.email=p_email and u.aud='authenticated' and not coalesce(u.is_sso_user,false)
 and u.email_confirmed_at is not null and u.deleted_at is null
 and s.state='blocked' and s.blocked_until>stamp and s.blocked_until=b.blocked_until and u.banned_until=s.blocked_until
 and u.recovery_sent_at>=b.blocked_at and u.recovery_sent_at between stamp-interval '5 minutes' and stamp;
 if vid is null then return null; end if;
 -- Serialize attempts per restricted account. A resend must not reset this window.
 update admin_private.account_restrictions b
 set notice_attempts=case when b.notice_window_at is null or b.notice_window_at<=stamp-interval '30 minutes' then 1 else b.notice_attempts+1 end,
 notice_window_at=case when b.notice_window_at is null or b.notice_window_at<=stamp-interval '30 minutes' then stamp else b.notice_window_at end
 where b.vatra_id=vid and (b.notice_window_at is null or b.notice_window_at<=stamp-interval '30 minutes' or b.notice_attempts<5);
 if not found then return null; end if;
 -- A fresh Auth email code is proof of mailbox ownership only. Never create a session,
 -- return a recovery token or modify the managed Auth credential/token records.
 update admin_private.account_restrictions b
 set notice_used_sent_at=u.recovery_sent_at
 from public.accounts a join auth.users u on u.id=a.user_id
 join public.account_states s on s.vatra_id=a.vatra_id
 where b.vatra_id=vid and a.vatra_id=b.vatra_id and u.email=p_email
 and u.aud='authenticated' and not coalesce(u.is_sso_user,false)
 and u.email_confirmed_at is not null and u.deleted_at is null
 and s.state='blocked' and s.blocked_until>stamp and b.blocked_until=s.blocked_until and u.banned_until=s.blocked_until
 and u.recovery_sent_at>=b.blocked_at and u.recovery_sent_at between stamp-interval '5 minutes' and stamp
 and b.notice_used_sent_at is distinct from u.recovery_sent_at
 and u.recovery_token in (encode(sha224(convert_to(u.email||p_code,'UTF8')),'hex'),'pkce_'||encode(sha224(convert_to(u.email||p_code,'UTF8')),'hex'))
 returning jsonb_build_object('reason',b.reason,'description',b.description,'blocked_at',b.blocked_at,'blocked_until',b.blocked_until) into result;
 return result;
end;
$fn$;
revoke all on function vatra_restriction_private.read_notice(text,text) from public,anon,authenticated;
grant execute on function vatra_restriction_private.read_notice(text,text) to service_role;
create or replace function public.vatra_restriction_notice(p_email text,p_code text)
returns jsonb language sql security invoker set search_path='' as $fn$
 select vatra_restriction_private.read_notice(p_email,p_code);
$fn$;
revoke all on function public.vatra_restriction_notice(text,text) from public,anon,authenticated;
grant execute on function public.vatra_restriction_notice(text,text) to service_role;
commit;
