set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
do $$
declare pub uuid; friends uuid; private uuid; n integer; payload jsonb;
begin
 payload:=jsonb_build_array(jsonb_build_object('type','paragraph','text',repeat('ї',20000)));
 pub:=public.vatra_publish_text_article('Public article',payload,'public',false);
 friends:=public.vatra_publish_text_article('Friends article',payload,'friends',true);
 private:=public.vatra_publish_text_article('Private article',payload,'only_me',true);
 if (select char_length(body) from public.feed_posts where id=pub)<>280 or (select comments_enabled from public.feed_posts where id=pub) then raise exception 'Preview or comment settings failed';end if;
 if (select char_length(blocks->0->>'text') from public.articles where post_id=pub)<>20000 then raise exception 'Content lost';end if;
 begin
  perform public.vatra_publish_text_article('Too long',jsonb_build_array(jsonb_build_object('type','paragraph','text',repeat('a',200001))),'public',true);
  raise exception 'Oversize article accepted';
 exception when invalid_parameter_value then null;end;
 begin
  perform public.vatra_publish_text_article('HTML', '[{"type":"html","text":"x"}]'::jsonb,'public',true);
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
 begin perform public.vatra_publish_text_article('Anon','[]'::jsonb,'public',true);raise exception 'Anon RPC accepted';exception when insufficient_privilege then null;end;
end;$$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
do $$
declare draft uuid; pub uuid; n integer;
begin
 insert into public.article_drafts default values returning id into draft;
 if not exists(select 1 from public.article_drafts where id=draft and title='' and blocks='[]'::jsonb) then raise exception 'Empty draft unavailable';end if;
 begin
  perform public.vatra_publish_article_draft(draft);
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
  perform public.vatra_publish_article_draft(draft);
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
  perform public.vatra_publish_article_draft(draft);
  raise exception 'Inactive owner published draft';
 exception when insufficient_privilege then null;end;
 perform set_config('vatra.test.blocked','no',false);
 begin
  update public.article_drafts set blocks=jsonb_build_array(jsonb_build_object('type','paragraph','text',repeat('x',200001))) where id=draft;
  raise exception 'Oversize draft accepted';
 exception when check_violation then null;end;
 if (select revision from public.article_drafts where id=draft)<>1 then raise exception 'Draft revision not advanced';end if;
 begin
  perform public.vatra_publish_article_draft(draft,0);
  raise exception 'Stale revision published';
 exception when serialization_failure then null;end;
 if not exists(select 1 from public.article_drafts where id=draft) then raise exception 'Stale publish lost draft';end if;
 pub:=public.vatra_publish_article_draft(draft,1);
 if exists(select 1 from public.article_drafts where id=draft) then raise exception 'Published draft retained';end if;
 if not exists(select 1 from public.articles where post_id=pub and title='Private draft' and blocks->0->>'text'='Private text') then raise exception 'Draft contents lost';end if;
 if not exists(select 1 from public.feed_posts where id=pub and visibility='friends' and not comments_enabled) then raise exception 'Draft settings lost';end if;
 begin
  perform public.vatra_publish_article_draft(draft);
  raise exception 'Duplicate publish accepted';
 exception when insufficient_privilege then null;end;
end;
$$;
reset role;
set role anon;
do $$begin
 begin perform count(*) from public.article_drafts;raise exception 'Anon draft read accepted';exception when insufficient_privilege then null;end;
 begin perform public.vatra_publish_article_draft(gen_random_uuid());raise exception 'Anon draft publish accepted';exception when insufficient_privilege then null;end;
end;$$;
reset role;
