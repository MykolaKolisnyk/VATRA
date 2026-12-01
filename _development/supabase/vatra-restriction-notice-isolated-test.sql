begin;
create temp table fixture_users(id uuid primary key,email text unique,aud text,is_sso_user boolean,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz,recovery_sent_at timestamptz,recovery_token text);
create temp table fixture_accounts(user_id uuid primary key,vatra_id bigint unique);
create temp table fixture_states(vatra_id bigint primary key,state text,blocked_until timestamptz);
create temp table fixture_restrictions(vatra_id bigint primary key,reason text,description text,blocked_at timestamptz,blocked_until timestamptz,notice_window_at timestamptz,notice_attempts integer not null default 0,notice_used_sent_at timestamptz);
create or replace function pg_temp.read_notice(p_email text,p_code text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare vid bigint; stamp timestamptz:=clock_timestamp(); result jsonb;
begin
 if p_email is null or char_length(p_email)>254 or p_email<>lower(btrim(p_email))
 or p_code is null or p_code !~ '^[0-9]{6,10}$' then return null; end if;
 select a.vatra_id into vid from pg_temp.fixture_users u
 join pg_temp.fixture_accounts a on a.user_id=u.id
 join pg_temp.fixture_states s on s.vatra_id=a.vatra_id
 join pg_temp.fixture_restrictions b on b.vatra_id=a.vatra_id
 where u.email=p_email and u.aud='authenticated' and not coalesce(u.is_sso_user,false)
 and u.email_confirmed_at is not null and u.deleted_at is null
 and s.state='blocked' and s.blocked_until>stamp and s.blocked_until=b.blocked_until and u.banned_until=s.blocked_until
 and u.recovery_sent_at>=b.blocked_at and u.recovery_sent_at between stamp-interval '5 minutes' and stamp;
 if vid is null then return null; end if;
 -- Serialize attempts per restricted account. A resend must not reset this window.
 update pg_temp.fixture_restrictions b
 set notice_attempts=case when b.notice_window_at is null or b.notice_window_at<=stamp-interval '30 minutes' then 1 else b.notice_attempts+1 end,
 notice_window_at=case when b.notice_window_at is null or b.notice_window_at<=stamp-interval '30 minutes' then stamp else b.notice_window_at end
 where b.vatra_id=vid and (b.notice_window_at is null or b.notice_window_at<=stamp-interval '30 minutes' or b.notice_attempts<5);
 if not found then return null; end if;
 -- A fresh Auth email code is proof of mailbox ownership only. Never create a session,
 -- return a recovery token or modify the managed Auth credential/token records.
 update pg_temp.fixture_restrictions b
 set notice_used_sent_at=u.recovery_sent_at
 from pg_temp.fixture_accounts a join pg_temp.fixture_users u on u.id=a.user_id
 join pg_temp.fixture_states s on s.vatra_id=a.vatra_id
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
do $test$
declare uid uuid:=gen_random_uuid(); v bigint:=990001; stamp timestamptz:=clock_timestamp(); e text:='fixture@invalid.example'; otp text:='123456'; r jsonb;
begin
 insert into pg_temp.fixture_users values(uid,e,'authenticated',false,stamp-interval '1 day',null,stamp+interval '1 day',stamp-interval '1 minute','pkce_'||encode(sha224(convert_to(e||otp,'UTF8')),'hex'));
 insert into pg_temp.fixture_accounts values(uid,v);
 insert into pg_temp.fixture_states values(v,'blocked',stamp+interval '1 day');
 insert into pg_temp.fixture_restrictions values(v,'Fixture reason','Fixture description',stamp-interval '1 hour',stamp+interval '1 day',null,0,null);
 if pg_temp.read_notice('wrong@invalid.example',otp) is not null then raise exception 'Wrong account leaked data'; end if;
 if pg_temp.read_notice(e,'999999') is not null then raise exception 'Wrong code leaked data'; end if;
 r:=pg_temp.read_notice(e,otp);
 if r is null or r->>'reason'<>'Fixture reason' or r->>'description'<>'Fixture description' or r ? 'recovery_token' or r ? 'session' then raise exception 'Valid proof did not return only expected fields'; end if;
 if pg_temp.read_notice(e,otp) is not null then raise exception 'Replay allowed'; end if;
 update pg_temp.fixture_users set recovery_sent_at=stamp-interval '30 seconds';
 if pg_temp.read_notice(e,'999999') is not null or pg_temp.read_notice(e,'999999') is not null or pg_temp.read_notice(e,otp) is not null then raise exception 'Resend bypassed five-attempt limit'; end if;
 update pg_temp.fixture_restrictions set notice_window_at=stamp-interval '31 minutes';
 update pg_temp.fixture_users set recovery_sent_at=stamp-interval '6 minutes';
 if pg_temp.read_notice(e,otp) is not null then raise exception 'Expired code accepted'; end if;
 update pg_temp.fixture_users set recovery_sent_at=stamp-interval '10 seconds',recovery_token=encode(sha224(convert_to(e||otp,'UTF8')),'hex');
 r:=pg_temp.read_notice(e,otp);if r is null then raise exception 'New proof after cooldown refused'; end if;
 update pg_temp.fixture_users set recovery_sent_at=stamp-interval '1 second',banned_until=null;
 if pg_temp.read_notice(e,otp) is not null then raise exception 'Unblocked account leaked data'; end if;
end;
$test$;
select 'passed synthetic restriction proof: valid, invalid, replay, resend, expiry, unblocked' as result;
rollback;
