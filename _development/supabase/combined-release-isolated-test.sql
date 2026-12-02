-- Synthetic fixtures only. This scenario is transactional and rolled back.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$ declare r jsonb; begin
 perform public."publish-article"('Combined public','[{"type":"paragraph","text":"Public article"}]'::jsonb,'public',true);
 perform public."publish-article"('Combined private','[{"type":"paragraph","text":"Private article"}]'::jsonb,'only_me',true);
 r:=public.send_official_notification('20000000-0000-4000-8000-000000000001','Combined notice','Synthetic message');
 if r->>'recipients' is distinct from '4' then raise exception 'Combined dispatch recipient mismatch';end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $$ begin
 if exists(select 1 from public.articles) or exists(select 1 from public.member_notifications) then raise exception 'Blocked account has social access';end if;
 begin
  perform public."publish-article"('Blocked article','[{"type":"paragraph","text":"Denied"}]'::jsonb,'public',true);
  raise exception 'Blocked publication accepted';
 exception when insufficient_privilege then null;end;
 begin
  perform public.restriction_appeal_list(0);
  raise exception 'Blocked account obtained administrator appeal list';
 exception when insufficient_privilege then null;end;
 begin
  perform public.send_official_notification('20000000-0000-4000-8000-000000000002','Denied','Denied');
  raise exception 'Blocked account dispatched notice';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role service_role;
do $$ declare proof jsonb; result jsonb; begin
 proof:=public.restriction_password_proof('blocked@example.test','SyntheticTestPassword!');
 if proof->>'ok' is distinct from 'true' or proof ? 'access_token' or proof ? 'refresh_token' then raise exception 'Scoped proof invalid';end if;
 result:=public.restriction_capability_action(proof->>'token','Combined synthetic restriction appeal.');
 if result->'ticket'->>'status' is distinct from 'pending' then raise exception 'Scoped appeal unavailable';end if;
 perform set_config('vatra.test.combined_ticket',result->'ticket'->>'id',true);
 perform set_config('vatra.test.combined_token',proof->>'token',true);
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$ declare r jsonb; begin
 r:=public.restriction_appeal_review(current_setting('vatra.test.combined_ticket')::uuid,'resolved','Synthetic review without unban');
 if r->>'ok' is distinct from 'true' or r->>'status' is distinct from 'resolved' then raise exception 'Combined review failed';end if;
end $$;
reset role;
do $$ begin
 if (select state from public.account_states where member_id=2) is distinct from 'blocked' then raise exception 'Review changed restriction';end if;
 if (select count(*) from admin_private.admin_audit where action='official_notification')<>1 or
 (select count(*) from admin_private.admin_audit where action='restriction_appeal_review')<>1 then raise exception 'Combined audit mismatch';end if;
end $$;
insert into public.verified_accounts values(4);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
do $$ begin
 if (select count(*) from public.articles)<>1 or not exists(select 1 from public.articles where title='Combined public') then raise exception 'Article visibility mismatch';end if;
 if (select count(*) from public.member_notifications)<>3 then raise exception 'Active recipient inbox mismatch';end if;
 if exists(select 1 from public.member_notifications where "recipient_member-id"<>4) then raise exception 'Cross-account notification access';end if;
 update public.member_notifications set read_at=now() where kind='official_announcement';
 if not exists(select 1 from public.member_notifications where kind='official_announcement' and read_at is not null) then raise exception 'Read acknowledgement failed';end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $$ begin
 if exists(select 1 from public.articles) or exists(select 1 from public.member_notifications) then raise exception 'Appeal review restored ordinary access';end if;
end $$;
reset role;
set local role service_role;
do $$ begin
 if public.restriction_capability_action(current_setting('vatra.test.combined_token'))->'ticket'->>'status' is distinct from 'resolved' then raise exception 'Reviewed appeal unavailable';end if;
end $$;
reset role;
rollback;
