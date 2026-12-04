set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
do $$
declare pub uuid; friends uuid; private uuid; n integer; payload jsonb;
begin
 payload:=jsonb_build_array(jsonb_build_object('type','paragraph','text',repeat('ї',20000)));
 pub:=public."publish-article"('Public article',payload,'public',false);
 friends:=public."publish-article"('Friends article',payload,'friends',true);
 private:=public."publish-article"('Private article',payload,'only_me',true);
 if (select char_length(body) from public.feed_posts where id=pub)<>280 or (select comments_enabled from public.feed_posts where id=pub) then raise exception 'Preview or comment settings failed';end if;
 if (select char_length(blocks->0->>'text') from public.articles where post_id=pub)<>20000 then raise exception 'Content lost';end if;
 begin
  perform public."publish-article"('Too long',jsonb_build_array(jsonb_build_object('type','paragraph','text',repeat('a',200001))),'public',true);
  raise exception 'Oversize article accepted';
 exception when invalid_parameter_value then null;end;
 begin
  perform public."publish-article"('HTML', '[{"type":"html","text":"x"}]'::jsonb,'public',true);
  raise exception 'Unsupported block accepted';
 exception when invalid_parameter_value then null;end;
 select count(*) into n from public.feed_posts;if n<>3 then raise exception 'Partial write';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
 if (select count(*) from public.articles)<>2 or exists(select 1 from public.articles where post_id=private) then raise exception 'Friend visibility failed';end if;
 begin
  insert into public.articles(post_id,title,blocks) values(pub,'Hijack',payload);
  raise exception 'Unauthorized write accepted';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);
 if (select count(*) from public.articles)<>1 then raise exception 'Public visibility failed';end if;
 perform set_config('vatra.test.hide','yes',false);
 if exists(select 1 from public.articles) then raise exception 'Block visibility failed';end if;
 perform set_config('vatra.test.hide','no',false);
 perform set_config('vatra.test.blocked','yes',false);
 if exists(select 1 from public.articles) then raise exception 'Inactive account visibility failed';end if;
 perform set_config('vatra.test.blocked','no',false);
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
 update public.feed_posts set archived_at=now() where id=pub;
 if exists(select 1 from public.articles where post_id=pub) then raise exception 'Archived article visible';end if;
 delete from public.feed_posts where id=private;
end;
$$;
reset role;
do $$begin if (select count(*) from public.articles)<>2 then raise exception 'Cascade failed';end if;end;$$;
set role anon;
do $$begin
 begin perform count(*) from public.articles;raise exception 'Anon article read accepted';exception when insufficient_privilege then null;end;
 begin perform public."publish-article"('Anon','[]'::jsonb,'public',true);raise exception 'Anon RPC accepted';exception when insufficient_privilege then null;end;
end;$$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
do $$
declare draft uuid; pub uuid; fake uuid; n integer;
begin
 insert into public.article_drafts default values returning id into draft;
 if not exists(select 1 from public.article_drafts where id=draft and title='' and blocks='[]'::jsonb) then raise exception 'Empty draft unavailable';end if;
 begin
  perform public."publish_article-draft"(draft,0);
  raise exception 'Empty draft published';
 exception when invalid_parameter_value then null;end;
 if not exists(select 1 from public.article_drafts where id=draft) then raise exception 'Failed publish lost draft';end if;
 update public.article_drafts set title='Private draft',blocks='[{"type":"paragraph","text":"Private text"}]'::jsonb,visibility='friends',comments_enabled=false where id=draft;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
 if exists(select 1 from public.article_drafts where id=draft) then raise exception 'Foreign draft readable';end if;
 update public.article_drafts set title='Tampered' where id=draft;
 get diagnostics n=row_count;if n<>0 then raise exception 'Foreign draft changed';end if;
 delete from public.article_drafts where id=draft;
 get diagnostics n=row_count;if n<>0 then raise exception 'Foreign draft deleted';end if;
 begin
  perform public."publish_article-draft"(draft);
  raise exception 'Foreign draft published';
 exception when insufficient_privilege then null;end;
 begin
  insert into public.article_drafts(user_id) values('00000000-0000-0000-0000-000000000001');
  raise exception 'Foreign draft created';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
 perform set_config('vatra.test.blocked','yes',false);
 if exists(select 1 from public.article_drafts where id=draft) then raise exception 'Inactive owner read draft';end if;
 begin
  perform public."publish_article-draft"(draft);
  raise exception 'Inactive owner published draft';
 exception when insufficient_privilege then null;end;
 perform set_config('vatra.test.blocked','no',false);
 begin
  update public.article_drafts set blocks=jsonb_build_array(jsonb_build_object('type','paragraph','text',repeat('x',200001))) where id=draft;
  raise exception 'Oversize draft accepted';
 exception when check_violation then null;end;
 if (select revision from public.article_drafts where id=draft)<>1 then raise exception 'Draft revision not advanced';end if;
 begin
  update public.article_drafts set id=gen_random_uuid() where id=draft;
  raise exception 'Draft identity changed directly';
 exception when insufficient_privilege then null;end;
 begin
  update public.article_drafts set revision=0 where id=draft;
  raise exception 'Draft revision changed directly';
 exception when insufficient_privilege then null;end;
 begin
  update public.article_drafts set updated_at=now() where id=draft;
  raise exception 'Draft timestamp changed directly';
 exception when insufficient_privilege then null;end;
 insert into public.feed_posts(author_id,"author_member-id",body,visibility,comments_enabled)
 values(auth.uid(),1,'Unrelated post','friends',false) returning id into fake;
 begin
  insert into public.articles(post_id,title,blocks,draft_revision)
   values(fake,'Forged receipt','[{"type":"paragraph","text":"Unrelated post"}]'::jsonb,1);
  raise exception 'Receipt without matching draft accepted';
 exception when insufficient_privilege then null;end;
 delete from public.feed_posts where id=fake;
 begin
  insert into public.feed_posts(id,author_id,"author_member-id",body,visibility,comments_enabled)
   values(draft,auth.uid(),1,'Different text','public',false);
  insert into public.articles(post_id,title,blocks,draft_revision)
   values(draft,'Private draft','[{"type":"paragraph","text":"Private text"}]'::jsonb,1);
  raise exception 'Draft audience changed during direct article insert';
 exception when insufficient_privilege then null;end;
 if exists(select 1 from public.feed_posts where id=draft) then raise exception 'Rejected receipt left a post';end if;
 begin
  perform public."publish_article-draft"(draft);
  raise exception 'Missing revision published';
 exception when serialization_failure then null;end;
 begin
  perform public."publish_article-draft"(draft,null);
  raise exception 'Null revision published';
 exception when serialization_failure then null;end;
 if not exists(select 1 from public.article_drafts where id=draft) then raise exception 'Missing revision lost draft';end if;
 begin
  perform public."publish_article-draft"(draft,0);
  raise exception 'Stale revision published';
 exception when serialization_failure then null;end;
 if not exists(select 1 from public.article_drafts where id=draft) then raise exception 'Stale publish lost draft';end if;
 pub:=public."publish_article-draft"(draft,1);
 if pub<>draft then raise exception 'Publication identity changed';end if;
 if public."publish_article-draft"(draft,1) is distinct from pub then raise exception 'Retry changed publication identity';end if;
 if (select count(*) from public.articles where post_id=pub)<>1 then raise exception 'Duplicate publication';end if;
 begin perform public."publish_article-draft"(draft,0);raise exception 'Stale publication retry accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
 begin perform public."publish_article-draft"(draft,1);raise exception 'Foreign publication retry accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
 if exists(select 1 from public.article_drafts where id=draft) then raise exception 'Published draft retained';end if;
 if not exists(select 1 from public.articles where post_id=pub and title='Private draft' and blocks->0->>'text'='Private text') then raise exception 'Draft contents lost';end if;
 if not exists(select 1 from public.feed_posts where id=pub and visibility='friends' and not comments_enabled) then raise exception 'Draft settings lost';end if;
 begin
  perform public."publish_article-draft"(draft);
  raise exception 'Duplicate publish accepted';
 exception when insufficient_privilege then null;end;
end;
$$;
reset role;
set role anon;
do $$begin
 begin perform count(*) from public.article_drafts;raise exception 'Anon draft read accepted';exception when insufficient_privilege then null;end;
 begin perform public."publish_article-draft"(gen_random_uuid());raise exception 'Anon draft publish accepted';exception when insufficient_privilege then null;end;
end;$$;
reset role;

-- Media publication is atomic and inherits the existing parent-gallery access rules.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
do $fn$
declare photo jsonb:='{"media_kind":"image","media_path":"1/posts/00000000-0000-4000-8000-000000000010.webp","preview_path":"1/posts/00000000-0000-4000-8000-000000000011.webp"}';
 video jsonb:='{"media_kind":"video","media_path":"1/posts/00000000-0000-4000-8000-000000000012.mp4"}';
 foreign_media jsonb:='{"media_kind":"image","media_path":"2/posts/00000000-0000-4000-8000-000000000013.webp"}';
 missing jsonb:='{"media_kind":"image","media_path":"1/posts/00000000-0000-4000-8000-000000000099.webp"}';
 payload jsonb; draft uuid; published uuid; n bigint;
begin
 payload:=jsonb_build_array(jsonb_build_object('type','media','media',photo,'caption','Photo'),jsonb_build_object('type','media','media',video,'caption','Video'));
 if public."article_media-items"(payload,photo,1)<>jsonb_build_array(photo,video) then raise exception 'Cover order or deduplication failed';end if;
 if public."article_media-items"(payload,foreign_media,1) is not null then raise exception 'Foreign cover accepted';end if;
 if public."article_media-items"(payload,photo||'{"preview_path":"https://example.invalid/preview.webp"}'::jsonb,1) is not null then raise exception 'External preview accepted';end if;
 if public."article_media-items"(payload,video,1) is not null then raise exception 'Video cover accepted';end if;
 if public."article_media-items"(payload,photo-'preview_path',1) is not null then raise exception 'Conflicting duplicate accepted';end if;
 select count(*) into n from public.feed_posts;
 begin
  perform public."publish-article"('Missing file',payload,'public',true,missing);
  raise exception 'Missing storage object accepted';
 exception when invalid_parameter_value then null;end;
 if (select count(*) from public.feed_posts)<>n then raise exception 'Partial media publication';end if;
 begin
  insert into public.article_drafts(title,blocks,cover) values('Foreign cover',payload,foreign_media);
  raise exception 'Foreign draft media accepted';
 exception when insufficient_privilege then null;end;
 insert into public.article_drafts(title,blocks,cover,visibility) values('Media article',payload,photo,'only_me') returning id into draft;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
 if exists(select 1 from public.article_drafts where id=draft) then raise exception 'Foreign media draft readable';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
 published:=public."publish_article-draft"(draft,0);
 if not exists(select 1 from public.articles a join public.feed_posts p on p.id=a.post_id where a.post_id=published and a.cover=photo and a.blocks=payload and p.media_items=jsonb_build_array(photo,video)) then raise exception 'Media publication lost content';end if;
 if exists(select 1 from public.article_drafts where id=draft) then raise exception 'Media draft retained';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
 if exists(select 1 from public.articles where post_id=published) then raise exception 'Private media article readable';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
 delete from public.feed_posts where id=published;
 if exists(select 1 from public.articles where post_id=published) then raise exception 'Media article cascade failed';end if;
end;
$fn$;
reset role;

-- Draft references are protected from the existing service-only cleanup worker.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
insert into public.article_drafts(id,title,blocks,cover) values(
 '00000000-0000-4000-8000-000000000100','Cleanup draft',
 '[{"type":"media","media":{"media_kind":"image","media_path":"1/posts/00000000-0000-4000-8000-000000000010.webp","preview_path":"1/posts/00000000-0000-4000-8000-000000000011.webp"},"caption":""},{"type":"media","media":{"media_kind":"video","media_path":"1/posts/00000000-0000-4000-8000-000000000012.mp4"},"caption":""}]',
 '{"media_kind":"image","media_path":"1/posts/00000000-0000-4000-8000-000000000010.webp","preview_path":"1/posts/00000000-0000-4000-8000-000000000011.webp"}'
);
do $test$ begin
 begin perform public."claim_post-media-cleanup"('fixture-only-token');raise exception 'Authenticated cleanup claim accepted';exception when insufficient_privilege then null;end;
end; $test$;
reset role;
insert into private."post_media-cleanup-queue"(bucket,object_path) values
 ('post-images','1/posts/00000000-0000-4000-8000-000000000010.webp'),
 ('post-images','1/posts/00000000-0000-4000-8000-000000000011.webp'),
 ('videos','1/posts/00000000-0000-4000-8000-000000000012.mp4')
 on conflict do nothing;
set role service_role;
do $test$ begin
 if exists(select 1 from public."claim_post-media-cleanup"('fixture-only-token')) then raise exception 'Draft attachment claimed';end if;
 begin perform public."claim_post-media-cleanup"('wrong-token');raise exception 'Wrong cleanup token accepted';exception when insufficient_privilege then null;end;
end; $test$;
reset role;
set role authenticated;
update public.article_drafts set cover=null where id='00000000-0000-4000-8000-000000000100';
reset role;
set role service_role;
do $test$ begin
 if exists(select 1 from public."claim_post-media-cleanup"('fixture-only-token')) then raise exception 'Inline image or preview claimed after cover removal';end if;
end; $test$;
reset role;
set role authenticated;
update public.article_drafts set blocks='[{"type":"media","media":{"media_kind":"video","media_path":"1/posts/00000000-0000-4000-8000-000000000012.mp4"},"caption":""}]'
 where id='00000000-0000-4000-8000-000000000100';
reset role;
set role service_role;
do $test$ declare n integer;begin
 select count(*) into n from public."claim_post-media-cleanup"('fixture-only-token');if n<>2 then raise exception 'Expected image and preview cleanup claims, got %',n;end if;
end; $test$;
reset role;
set role authenticated;
do $test$ begin
 begin
  update public.article_drafts set cover='{"media_kind":"image","media_path":"1/posts/00000000-0000-4000-8000-000000000010.webp"}'
   where id='00000000-0000-4000-8000-000000000100';
  raise exception 'Leased media reattached';
 exception when serialization_failure then null;end;
 if exists(select 1 from public.article_drafts where id='00000000-0000-4000-8000-000000000100' and cover is not null) then raise exception 'Leased cover retained';end if;
end; $test$;
delete from public.article_drafts where id='00000000-0000-4000-8000-000000000100';
reset role;
set role service_role;
do $test$ declare n integer;begin
 select count(*) into n from public."claim_post-media-cleanup"('fixture-only-token');if n<>1 then raise exception 'Deleted draft video not queued';end if;
end; $test$;
reset role;
