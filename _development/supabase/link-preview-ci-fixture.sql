create schema private;
create schema scheduler;
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin;end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin;end if;
end $$;
create table public.accounts(user_id uuid primary key,member_id bigint not null unique);
create table public.account_states(member_id bigint primary key,state text,blocked_until timestamptz);
create table public.feed_posts(id uuid primary key default gen_random_uuid(),author_id uuid not null,"author_member-id" bigint,body text,visibility text,media_items jsonb,poll jsonb);
create table public.community_posts(id uuid primary key default gen_random_uuid(),"author_member-id" bigint not null,body text,media_items jsonb);
create table public."scheduled_feed-posts"(id uuid primary key default gen_random_uuid(),author_id uuid not null,"author_member-id" bigint,body text,visibility text,media_items jsonb,poll jsonb,status text default 'queued',publish_at timestamptz not null,"next_attempt-at" timestamptz,"published_post-id" uuid,updated_at timestamptz,last_error text,attempts int default 0);
do $$ declare rel text;begin
 foreach rel in array array['feed_posts','scheduled_feed-posts'] loop
  execute format('alter table public.%I enable row level security',rel);
  execute format('create policy own on public.%I to authenticated using (author_id=current_setting(''request.jwt.claim.sub'',true)::uuid) with check (author_id=current_setting(''request.jwt.claim.sub'',true)::uuid)',rel);
  execute format('grant select,insert,update,delete on public.%I to authenticated',rel);
 end loop;
end $$;
-- Match the reviewed production privilege boundary: no direct community update.
alter table public.community_posts enable row level security;
create policy own on public.community_posts to authenticated
 using ("author_member-id"=current_setting('vatra_test.member_id',true)::bigint)
 with check ("author_member-id"=current_setting('vatra_test.member_id',true)::bigint);
grant select,insert,delete on public.community_posts to authenticated;
CREATE OR REPLACE FUNCTION scheduler."publish_due-posts"()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE queued public."scheduled_feed-posts"%ROWTYPE; new_post uuid; published_count integer:=0;
BEGIN
 FOR queued IN
  SELECT * FROM public."scheduled_feed-posts"
   WHERE status='queued' AND publish_at<=now()
    AND coalesce("next_attempt-at",publish_at)<=now()
   ORDER BY publish_at,id LIMIT 25 FOR UPDATE SKIP LOCKED
 LOOP
  BEGIN
   -- The worker bypasses RLS, so enforce the same account moderation gate
   -- for the actual author rather than the worker's (empty) auth.uid().
   IF NOT EXISTS (
    SELECT 1 FROM public.accounts a
     WHERE a.user_id=queued.author_id AND a.member_id=queued."author_member-id"
   ) OR EXISTS (
    SELECT 1 FROM public.account_states s WHERE s.member_id=queued."author_member-id"
     AND (s.state='deleted' OR (s.state='blocked'
      AND (s.blocked_until IS NULL OR s.blocked_until>now())))
   ) THEN
    UPDATE public."scheduled_feed-posts"
     SET status='failed',last_error='Author account is not active',
      "next_attempt-at"=NULL,updated_at=now()
     WHERE id=queued.id;
    CONTINUE;
   END IF;
   INSERT INTO public.feed_posts(author_id,"author_member-id",body,visibility,media_items,poll)
    VALUES(queued.author_id,queued."author_member-id",queued.body,queued.visibility,queued.media_items,queued.poll)
    RETURNING id INTO new_post;
   UPDATE public."scheduled_feed-posts"
    SET status='published',"published_post-id"=new_post,updated_at=now(),last_error=NULL
    WHERE id=queued.id;
   published_count:=published_count+1;
  EXCEPTION WHEN others THEN
   UPDATE public."scheduled_feed-posts"
    SET attempts=least(attempts+1,5),
        status=CASE WHEN attempts>=4 THEN 'failed' ELSE 'queued' END,
        "next_attempt-at"=now()+interval '5 minutes',
        last_error=left(SQLERRM,400),updated_at=now()
    WHERE id=queued.id;
  END;
 END LOOP;
 RETURN published_count;
END;
$function$;
revoke all on function scheduler."publish_due-posts"() from public,anon,authenticated;
