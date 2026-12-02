-- Guarded reverse of the five-field social batch. Coordinate with clients before use.
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $rollback$
declare r record; m record; f oid; t oid; a smallint; src text; restored text; definition text; fm jsonb; fn jsonb; bm jsonb; am jsonb; bd jsonb; ad jsonb;
begin
 lock table public."post_like-members",public."post_poll-visible-choices",public."post_poll-votes",public."scheduled_feed-posts" in access exclusive mode;
 if (select count(*) from pg_proc where prosrc ~ '(liker_member-id|voter_member-id|next_attempt-at|published_post-id)')<>5 then raise exception 'Unexpected routine inventory'; end if;
 for r in select * from (values
 ('post_like-members','liker_member-id','liker_vatra_id'),
 ('post_poll-visible-choices','voter_member-id','voter_vatra_id'),
 ('post_poll-votes','voter_member-id','voter_vatra_id'),
 ('scheduled_feed-posts','next_attempt-at','next_attempt_at'),
 ('scheduled_feed-posts','published_post-id','published_post_id')
 ) as x(rel,current_name,old_name)
 loop
  t:=to_regclass(format('public.%I',r.rel));
  select attnum,to_jsonb(x)-'attname' into strict a,bm from pg_attribute x where attrelid=t and attname=r.current_name and not attisdropped;
  if exists(select 1 from pg_attribute where attrelid=t and attname=r.old_name and not attisdropped) then raise exception 'Column collision'; end if;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into bd from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
  execute format('alter table public.%I rename column %I to %I',r.rel,r.current_name,r.old_name);
  select to_jsonb(x)-'attname' into strict am from pg_attribute x where attrelid=t and attnum=a and attname=r.old_name;
  select coalesce(jsonb_agg(to_jsonb(d) order by to_jsonb(d)::text),'[]'::jsonb) into ad from pg_depend d where refclassid='pg_class'::regclass and refobjid=t and refobjsubid=a;
  if bm is distinct from am or bd is distinct from ad then raise exception 'Column metadata changed'; end if;
 end loop;
 for r in select * from (values
 ('public."scheduled_post-guard"()','1abe72d5e27764b4beddc8bcbe5d5fd5'),
 ('private."sync_public-post-liker"()','5a21d7e57d4eddfd63516d26484536c7'),
 ('scheduler."publish_due-posts"()','e5bbbac16ec7fc4e60a06fafce81ffbd'),
 ('scheduler."sync_visible-poll-choices"()','ede238aee9ff4098da62f5eb9e6127d8'),
 ('public.validate_vote()','0d0fba7a64212cffc83c7b0aac6ddac6')
 ) as x(signature,source_hash)
 loop
  f:=to_regprocedure(r.signature);
  select to_jsonb(p)-'prosrc',p.prosrc into strict fm,src from pg_proc p where oid=f and proowner=current_user::regrole;
  restored:=src; definition:=pg_get_functiondef(f);
  for m in select * from (values ('liker_member-id','liker_vatra_id'),('voter_member-id','voter_vatra_id'),('next_attempt-at','next_attempt_at'),('published_post-id','published_post_id')) as x(current_name,old_name)
  loop
   restored:=replace(restored,quote_ident(m.current_name),m.old_name);
   definition:=replace(definition,quote_ident(m.current_name),m.old_name);
  end loop;
  if md5(restored)<>r.source_hash then raise exception 'Routine changed since batch'; end if;
  execute definition;
  select to_jsonb(p)-'prosrc',p.prosrc into strict fn,src from pg_proc p where oid=f;
  if fm is distinct from fn or restored is distinct from src then raise exception 'Routine metadata changed'; end if;
 end loop;
 if exists(select 1 from pg_proc where prosrc ~ '(liker_member-id|voter_member-id|next_attempt-at|published_post-id)') then raise exception 'Incomplete rollback'; end if;
end
$rollback$;
notify pgrst,'reload schema';
