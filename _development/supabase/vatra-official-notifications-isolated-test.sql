begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $$ begin
 begin perform public.send_official_notification('10000000-0000-4000-8000-000000000001','Test','Message'); raise exception 'ordinary member dispatched official notice'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$ declare r jsonb; begin
 r:=public.send_official_notification('10000000-0000-4000-8000-000000000001',' Test ',' Message ');
 if r->>'recipients' is distinct from '3' then raise exception 'incorrect recipients: %',r; end if;
 r:=public.send_official_notification('10000000-0000-4000-8000-000000000001','Test','Message');
 if r->>'duplicate' is distinct from 'true' or r->>'recipients' is distinct from '3' then raise exception 'retry not idempotent'; end if;
 begin perform public.send_official_notification('10000000-0000-4000-8000-000000000001','Different','Message'); raise exception 'conflicting dispatch accepted'; exception when raise_exception then if sqlerrm <> 'Dispatch conflict' then raise; end if; end;
end $$;
reset role;
do $$ begin
 if (select count(*) from public.member_notifications where kind='official_announcement')<>3 then raise exception 'incorrect fanout'; end if;
 if (select count(*) from admin_private.admin_audit where action='official_notification')<>1 then raise exception 'duplicate audit'; end if;
 if (select count(*) from public.member_notifications where kind='comment_like')<>1 then raise exception 'legacy event lost'; end if;
end $$;
insert into public.verified_accounts values(2) on conflict do nothing;
insert into public.verified_accounts values(2) on conflict do nothing;
do $$ begin
 if (select count(*) from public.member_notifications where kind='profile_verified' and "recipient_member-id"=2)<>1 then raise exception 'duplicate verification'; end if;
 if exists(select 1 from public.member_notifications where kind='profile_verified' and "recipient_member-id"<>2) then raise exception 'verification sent to wrong member'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $$ begin
 if (select count(*) from public.member_notifications)<>3 then raise exception 'recipient RLS failed'; end if;
 if exists(select 1 from public.member_notifications where event_key='blocked-actor') then raise exception 'blocked actor became visible'; end if;
 perform set_config('request.jwt.claim.active','false',true);
 if exists(select 1 from public.member_notifications) then raise exception 'inactive account saw official notices'; end if;
 perform set_config('request.jwt.claim.active','true',true);
 if exists(select 1 from public.member_notifications where "recipient_member-id"<>2) then raise exception 'cross-account read'; end if;
 begin update public.member_notifications set official_body='spoof'; raise exception 'ordinary member edited official copy'; exception when insufficient_privilege then null; end;
 begin update public.member_notifications set kind='profile_verified'; raise exception 'ordinary member forged official sender'; exception when insufficient_privilege then null; end;
 update public.member_notifications set read_at=now() where kind='official_announcement';
 if not exists(select 1 from public.member_notifications where kind='official_announcement' and read_at is not null) then raise exception 'read status failed'; end if;
 delete from public.member_notifications where kind='official_announcement';
 if exists(select 1 from public.member_notifications where kind='official_announcement') then raise exception 'delete failed'; end if;
end $$;
reset role;
do $$ begin
 if (select count(*) from public.member_notifications where kind='official_announcement')<>2 then raise exception 'recipient deletion affected other users'; end if;
end $$;
rollback;
