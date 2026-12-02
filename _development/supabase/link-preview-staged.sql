-- Staged only. Recovery rehearsal and isolated SQL/REST tests required.
begin;
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $migration$
declare rel text; obj regclass; def text; updated text;
begin
 if to_regnamespace('private') is null then raise exception 'Private schema unavailable'; end if;
 foreach rel in array array['feed_posts','community_posts','scheduled_feed-posts'] loop
  obj:=to_regclass(format('public.%I',rel));
  if obj is null or not exists(select 1 from pg_class where oid=obj and relkind='r' and relrowsecurity) or exists(select 1 from pg_attribute where attrelid=obj and attname='link_preview' and not attisdropped) then raise exception 'Unexpected preview table contract: %',rel;end if;
 end loop;
 def:=pg_get_functiondef('scheduler."publish_due-posts"()'::regprocedure);
 if md5(def)<>'b90beb7413bf3c271ccb755564f02f2e' then raise exception 'Scheduler definition changed';end if;
 foreach rel in array array['feed_posts','community_posts','scheduled_feed-posts'] loop
  execute format('alter table public.%I add column link_preview jsonb',rel);
  execute format($check$alter table public.%I add constraint link_preview_shape check (
   link_preview is null or case when jsonb_typeof(link_preview)='object' then
   coalesce(jsonb_typeof(link_preview->'url')='string'
   and char_length(link_preview->>'url') between 9 and 4096
   and (link_preview->>'url') ~* '^https://[a-zA-Z0-9]'
   and strpos(coalesce(body,''),link_preview->>'url')>0
   and octet_length(link_preview::text)<=24576
   and ((link_preview->'dismissed'='true'::jsonb and link_preview-array['url','dismissed']='{}'::jsonb)
    or (link_preview-array['url','title','description','domain','thumbnail']='{}'::jsonb
     and (not (link_preview ? 'thumbnail') or (jsonb_typeof(link_preview->'thumbnail')='string' and char_length(link_preview->>'thumbnail') between 60 and 10924 and (link_preview->>'thumbnail') ~ '^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}
     and jsonb_typeof(link_preview->'title')='string' and char_length(link_preview->>'title')<=200
     and jsonb_typeof(link_preview->'description')='string' and char_length(link_preview->>'description')<=320
     and jsonb_typeof(link_preview->'domain')='string' and char_length(link_preview->>'domain') between 1 and 253
     and (btrim(link_preview->>'title')<>'' or btrim(link_preview->>'description')<>''))),false)
   else false end)$check$,rel);
 end loop;
 updated:=replace(def,'INSERT INTO public.feed_posts(author_id,"author_member-id",body,visibility,media_items,poll)','INSERT INTO public.feed_posts(author_id,"author_member-id",body,visibility,media_items,poll,link_preview)');
 updated:=replace(updated,'VALUES(queued.author_id,queued."author_member-id",queued.body,queued.visibility,queued.media_items,queued.poll)','VALUES(queued.author_id,queued."author_member-id",queued.body,queued.visibility,queued.media_items,queued.poll,queued.link_preview)');
 if updated=def or strpos(updated,'poll,link_preview)')=0 or strpos(updated,'queued.poll,queued.link_preview)')=0 then raise exception 'Scheduler patch anchors unavailable';end if;
 execute updated;
end
$migration$;
create function private.clear_stale_link_preview() returns trigger language plpgsql security invoker set search_path=pg_catalog as $fn$
begin
 if new.body is distinct from old.body and new.link_preview is not distinct from old.link_preview and new.link_preview is not null and strpos(coalesce(new.body,''),new.link_preview->>'url')=0 then new.link_preview:=null;end if;
 return new;
end
$fn$;
revoke all on function private.clear_stale_link_preview() from public,anon,authenticated;
create trigger clear_stale_link_preview before update of body on public.feed_posts for each row execute function private.clear_stale_link_preview();
create trigger clear_stale_link_preview before update of body on public.community_posts for each row execute function private.clear_stale_link_preview();
create trigger clear_stale_link_preview before update of body on public."scheduled_feed-posts" for each row execute function private.clear_stale_link_preview();
notify pgrst,'reload schema';
commit;
))
     and jsonb_typeof(link_preview->'title')='string' and char_length(link_preview->>'title')<=200
     and jsonb_typeof(link_preview->'description')='string' and char_length(link_preview->>'description')<=320
     and jsonb_typeof(link_preview->'domain')='string' and char_length(link_preview->>'domain') between 1 and 253
     and (btrim(link_preview->>'title')<>'' or btrim(link_preview->>'description')<>''))),false)
   else false end)$check$,rel);
 end loop;
 updated:=replace(def,'INSERT INTO public.feed_posts(author_id,"author_member-id",body,visibility,media_items,poll)','INSERT INTO public.feed_posts(author_id,"author_member-id",body,visibility,media_items,poll,link_preview)');
 updated:=replace(updated,'VALUES(queued.author_id,queued."author_member-id",queued.body,queued.visibility,queued.media_items,queued.poll)','VALUES(queued.author_id,queued."author_member-id",queued.body,queued.visibility,queued.media_items,queued.poll,queued.link_preview)');
 if updated=def or strpos(updated,'poll,link_preview)')=0 or strpos(updated,'queued.poll,queued.link_preview)')=0 then raise exception 'Scheduler patch anchors unavailable';end if;
 execute updated;
end
$migration$;
create function private.clear_stale_link_preview() returns trigger language plpgsql security invoker set search_path=pg_catalog as $fn$
begin
 if new.body is distinct from old.body and new.link_preview is not distinct from old.link_preview and new.link_preview is not null and strpos(coalesce(new.body,''),new.link_preview->>'url')=0 then new.link_preview:=null;end if;
 return new;
end
$fn$;
revoke all on function private.clear_stale_link_preview() from public,anon,authenticated;
create trigger clear_stale_link_preview before update of body on public.feed_posts for each row execute function private.clear_stale_link_preview();
create trigger clear_stale_link_preview before update of body on public.community_posts for each row execute function private.clear_stale_link_preview();
create trigger clear_stale_link_preview before update of body on public."scheduled_feed-posts" for each row execute function private.clear_stale_link_preview();
notify pgrst,'reload schema';
commit;
