-- Synthetic data only; run after schema rename fixture and test.
create schema private;
create table private.vatra_id_counter(singleton boolean primary key,last_assigned bigint not null);
insert into private.vatra_id_counter values(true,120);
alter table private.vatra_id_counter enable row level security;
create table private.vatra_post_media_cleanup_queue(bucket text,object_path text,primary key(bucket,object_path));
insert into private.vatra_post_media_cleanup_queue values('avatars','synthetic.webp');
alter table private.vatra_post_media_cleanup_queue enable row level security;
create sequence public.vatra_market_moderation_history_id_seq start 51;
create table public.test_history(id bigint default nextval('public.vatra_market_moderation_history_id_seq'::regclass));
alter sequence public.vatra_market_moderation_history_id_seq owned by public.test_history.id;
insert into public.test_history default values;
create function private.test_assign() returns bigint language sql security definer set search_path='' as $$ update private.vatra_id_counter set last_assigned=last_assigned+1 where singleton returning last_assigned $$;
revoke all on function private.test_assign() from public;
create function public.test_queue() returns bigint language sql set search_path='' as $$ select count(*) from private.vatra_post_media_cleanup_queue $$;
insert into cron.job values(2,'select 1 where exists(select 1 from private.vatra_post_media_cleanup_queue) and ''vatra_post_media_cleanup_token'' <> ''''',true);
insert into public.test_identity values('counter','private.vatra_id_counter'::regclass::oid),('queue','private.vatra_post_media_cleanup_queue'::regclass::oid),('sequence','public.vatra_market_moderation_history_id_seq'::regclass::oid);
