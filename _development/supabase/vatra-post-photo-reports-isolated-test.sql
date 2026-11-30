set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
insert into public.profile_reports(target_vatra_id,category,reason,photo_path,post_id) values
 (101,'specific_photo','Spam','101/posts/00000000-0000-4000-8000-000000000001.jpg','10000000-0000-0000-0000-000000000001'),
 (101,'specific_photo','Spam','101/posts/00000000-0000-4000-8000-000000000002.webp','10000000-0000-0000-0000-000000000002'),
 (101,'specific_photo','Spam','101/avatar/old.jpg',null);
do $$
declare item record;
begin
 for item in select * from (values
  ('10000000-0000-0000-0000-000000000001','101/posts/00000000-0000-4000-8000-000000000002.webp'),
  ('10000000-0000-0000-0000-000000000002','101/posts/00000000-0000-4000-8000-000000000099.webp'),
  ('10000000-0000-0000-0000-000000000003','101/posts/00000000-0000-4000-8000-000000000003.jpg'),
  ('10000000-0000-0000-0000-000000000004','101/posts/00000000-0000-4000-8000-000000000004.jpg')
 ) as v(id,path) loop
  begin
   insert into public.profile_reports(target_vatra_id,category,reason,photo_path,post_id) values(101,'specific_photo','Forged',item.path,item.id::uuid);
   raise exception 'Unexpected report accepted: %',item.id;
  exception when insufficient_privilege then null;end;
 end loop;
 begin
  insert into public.profile_reports(target_vatra_id,category,reason,photo_path,post_id) values(101,'specific_photo','Spam','101/posts/00000000-0000-4000-8000-000000000001.jpg','10000000-0000-0000-0000-000000000001');
  raise exception 'Duplicate accepted';
 exception when unique_violation then null;end;
 begin
  insert into public.profile_reports(target_vatra_id,category,reason,photo_path,post_id,resolution) values(101,'specific_photo','Forged','101/posts/00000000-0000-4000-8000-000000000001.jpg','10000000-0000-0000-0000-000000000001','resolved');
  raise exception 'Client resolved its own report';
 exception when insufficient_privilege then null;end;
end $$;
do $$
declare viewer int;
begin
 for viewer in 3..5 loop
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000'||viewer,false);
  begin
   insert into public.profile_reports(target_vatra_id,category,reason,photo_path,post_id) values(101,'specific_photo','Denied','101/posts/00000000-0000-4000-8000-000000000002.webp','10000000-0000-0000-0000-000000000002');
   raise exception 'Nonfriend/blocked/disabled report accepted';
  exception when insufficient_privilege then null;end;
  if viewer>=4 then
   begin
    insert into public.profile_reports(target_vatra_id,category,reason,photo_path,post_id) values(101,'specific_photo','Denied','101/posts/00000000-0000-4000-8000-000000000001.jpg','10000000-0000-0000-0000-000000000001');
    raise exception 'Blocked/disabled public report accepted';
   exception when insufficient_privilege then null;end;
  end if;
 end loop;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
 begin
  insert into public.profile_reports(target_vatra_id,category,reason,photo_path,post_id) values(101,'specific_photo','Self','101/posts/00000000-0000-4000-8000-000000000001.jpg','10000000-0000-0000-0000-000000000001');
  raise exception 'Self report accepted';
 exception when insufficient_privilege then null;end;
 begin
  perform count(*) from public.profile_reports;
  raise exception 'Reports exposed to ordinary member';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
set role anon;
do $$ begin
 begin
  insert into public.profile_reports(target_vatra_id,category,reason,photo_path,post_id) values(101,'specific_photo','Anon','101/posts/00000000-0000-4000-8000-000000000001.jpg','10000000-0000-0000-0000-000000000001');
  raise exception 'Anonymous report accepted';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
delete from public.feed_posts where id='10000000-0000-0000-0000-000000000001';
do $$ begin
 if (select count(*) from public.profile_reports)<>3 then raise exception 'Unexpected report count';end if;
 if not exists(select 1 from public.profile_reports where post_id='10000000-0000-0000-0000-000000000001') then raise exception 'Moderation reference lost';end if;
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
insert into public.profile_reports(target_vatra_id,category,reason,album_id) values (101,'specific_album','Spam','20000000-0000-0000-0000-000000000001');
insert into public.profile_reports(target_vatra_id,category,reason,album_id,album_photo_id,photo_path) values
 (101,'specific_photo','Spam','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','101/albums/20000000-0000-0000-0000-000000000001/00000000-0000-4000-8000-000000000001.jpg'),
 (101,'specific_photo','Spam','20000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000003','101/albums/20000000-0000-0000-0000-000000000003/00000000-0000-4000-8000-000000000003.jpg');
do $$ declare aid uuid; begin
 for aid in select unnest(array['20000000-0000-0000-0000-000000000002'::uuid,'20000000-0000-0000-0000-000000000003'::uuid]) loop
  begin
   insert into public.profile_reports(target_vatra_id,category,reason,album_id) values(101,'specific_album','Denied',aid);
   raise exception 'Private or personal album report accepted';
  exception when insufficient_privilege then null;end;
 end loop;
 begin
  insert into public.profile_reports(target_vatra_id,category,reason,album_id,album_photo_id,photo_path) values(101,'specific_photo','Denied','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002','101/albums/20000000-0000-0000-0000-000000000001/00000000-0000-4000-8000-000000000002.jpg');
  raise exception 'Archived photo accepted';
 exception when insufficient_privilege then null;end;
 begin
  insert into public.profile_reports(target_vatra_id,category,reason,album_id,album_photo_id,photo_path) values(101,'specific_photo','Forged','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','101/albums/20000000-0000-0000-0000-000000000001/00000000-0000-4000-8000-000000000099.jpg');
  raise exception 'Forged path accepted';
 exception when insufficient_privilege then null;end;
 begin
  insert into public.profile_reports(target_vatra_id,category,reason,album_id) values(101,'specific_album','Spam','20000000-0000-0000-0000-000000000001');
  raise exception 'Duplicate album report accepted';
 exception when unique_violation then null;end;
end $$;
-- Legacy targets must not allow a user to pre-resolve or dismiss their own report.
do $$ begin
 begin
  insert into public.profile_reports(target_vatra_id,category,reason,resolution) values(101,'other','Forged profile resolution','dismissed');
  raise exception 'Pre-resolved profile report accepted';
 exception when insufficient_privilege then null; end;
 begin
  insert into public.profile_reports(target_vatra_id,category,reason,photo_path,resolved_at) values(101,'specific_photo','Forged avatar resolution','101/avatar/old.jpg',now());
  raise exception 'Pre-resolved avatar report accepted';
 exception when insufficient_privilege then null; end;
end $$;
-- Album reports must keep the same authorization boundaries as post reports.
do $$ declare viewer int; begin
 foreach viewer in array array[1,4,5] loop
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000'||viewer,false);
  begin
   insert into public.profile_reports(target_vatra_id,category,reason,album_id) values(101,'specific_album','Denied','20000000-0000-0000-0000-000000000001');
   raise exception 'Self, blocked or disabled album report accepted: %',viewer;
  exception when insufficient_privilege then null;end;
  begin
   insert into public.profile_reports(target_vatra_id,category,reason,album_id,album_photo_id,photo_path) values(101,'specific_photo','Denied','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','101/albums/20000000-0000-0000-0000-000000000001/00000000-0000-4000-8000-000000000001.jpg');
   raise exception 'Self, blocked or disabled album photo report accepted: %',viewer;
  exception when insufficient_privilege then null;end;
 end loop;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
 begin
  insert into public.profile_reports(target_vatra_id,category,reason,album_id) values(999,'specific_album','Forged owner','20000000-0000-0000-0000-000000000001');
  raise exception 'Forged album owner accepted';
 exception when insufficient_privilege then null;end;
 begin
  insert into public.profile_reports(target_vatra_id,category,reason,album_id,album_photo_id,photo_path) values(101,'specific_photo','Wrong album','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000003','101/albums/20000000-0000-0000-0000-000000000001/00000000-0000-4000-8000-000000000003.jpg');
  raise exception 'Photo from another album accepted';
 exception when insufficient_privilege then null;end;
 begin
  insert into public.profile_reports(target_vatra_id,category,reason,album_id,resolution) values(101,'specific_album','Forged resolution','20000000-0000-0000-0000-000000000001','resolved');
  raise exception 'Client resolved its own album report';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
set role anon;
do $$ begin
 begin
  insert into public.profile_reports(target_vatra_id,category,reason,album_id) values(101,'specific_album','Anon','20000000-0000-0000-0000-000000000001');
  raise exception 'Anonymous album report accepted';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ begin if (select count(*) from public.profile_reports)<>6 then raise exception 'Unexpected final report count';end if;end $$;
