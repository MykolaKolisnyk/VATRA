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
-- Ordinary article rows must continue to use a nullable preview field.
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('vatra_test.member_id','1',true);
do $$ begin
 if exists(select 1 from public.feed_posts where id in (select post_id from public.articles) and link_preview is not null) then raise exception 'Article publication acquired an unrelated preview';end if;
 insert into public.feed_posts(id,author_id,"author_member-id",body,visibility,media_items,link_preview)
 values('30000000-0000-4000-8000-000000000001',auth.uid(),1,'https://example.com/combined','only_me','[]','{"url":"https://example.com/combined","dismissed":true}');
 insert into public.community_posts("author_member-id",body,link_preview)
 values(1,'https://example.com/community','{"url":"https://example.com/community","dismissed":true}');
 insert into public."scheduled_feed-posts"(id,author_id,"author_member-id",body,visibility,media_items,publish_at,link_preview)
 values('30000000-0000-4000-8000-000000000002',auth.uid(),1,'https://example.com/scheduled','public','[]',now()-interval '1 minute','{"url":"https://example.com/scheduled","title":"Scheduled link","description":"","domain":"example.com"}');
 begin
  update public.community_posts set body='Changed';
  raise exception 'Community update accepted';
 exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
select set_config('vatra_test.member_id','4',true);
do $$ begin
 if exists(select 1 from public.feed_posts where id='30000000-0000-4000-8000-000000000001') or exists(select 1 from public.community_posts where "author_member-id"=1) then raise exception 'Private preview leaked to another account';end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
select set_config('vatra_test.member_id','2',true);
do $$ begin
 if exists(select 1 from public.feed_posts) then raise exception 'Blocked account obtained feed previews';end if;
 begin
  insert into public."scheduled_feed-posts"(author_id,"author_member-id",body,publish_at) values(auth.uid(),2,'Blocked schedule',now());
  raise exception 'Blocked account scheduled a post';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
-- Simulate a post queued before the user's restriction, with the real scheduler definition.
insert into public."scheduled_feed-posts"(id,author_id,"author_member-id",body,visibility,media_items,publish_at)
values('30000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000002',2,'Previously queued','public','[]',now()-interval '1 minute');
do $$ begin
 if scheduler."publish_due-posts"()<>1 then raise exception 'Unexpected scheduled publish count';end if;
 if not exists(select 1 from public."scheduled_feed-posts" q join public.feed_posts p on p.id=q."published_post-id" where q.id='30000000-0000-4000-8000-000000000002' and q.status='published' and p.link_preview=q.link_preview and p.link_preview->>'title'='Scheduled link') then raise exception 'Scheduled preview was not copied';end if;
 if (select status from public."scheduled_feed-posts" where id='30000000-0000-4000-8000-000000000003') is distinct from 'failed' then raise exception 'Restricted scheduled post was not rejected';end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$ begin
 update public.feed_posts set body='Removed URL' where id='30000000-0000-4000-8000-000000000001';
 if not exists(select 1 from public.feed_posts where id='30000000-0000-4000-8000-000000000001' and link_preview is null) then raise exception 'Stale preview not cleared';end if;
end $$;
reset role;
rollback;
