/* Disposable local PostgreSQL + actual PostgREST HTTP contract test.
 * No production credentials, requests, or accounts. Run after the historical poll/scheduler regression.
 */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {randomUUID,randomBytes,createHmac} from "node:crypto";
import {execFileSync,spawnSync} from "node:child_process";
import pg from "pg";
const url=new URL(process.env.DATABASE_URL||"postgresql://invalid");
assert.equal(url.hostname,"localhost");assert.equal(url.port,"5432");
assert.equal(url.pathname,"/vatra_test");assert.equal(url.username,"vatra_test");
assert.equal(process.env.GITHUB_ACTIONS,"true","CI-only disposable environment");
const db=new pg.Client({connectionString:url.href});await db.connect();
const secret=randomBytes(48).toString("hex"),password=randomBytes(24).toString("hex");
const container="vatra-social-columns-rest-"+randomUUID();
const api="http://127.0.0.1:37656";
const rows=async(sql,params=[]) => (await db.query(sql,params)).rows;
const token=user=>{
 const enc=v=>Buffer.from(JSON.stringify(v)).toString("base64url");
 const input=enc({alg:"HS256",typ:"JWT"})+"."+enc({role:"authenticated",sub:user.user_id,exp:Math.floor(Date.now()/1000)+600});
 return input+"."+createHmac("sha256",secret).update(input).digest("base64url");
};
const request=async(path,{user,method="GET",body,prefer,expected}={})=>{
 const headers={};
 if(user)headers.Authorization="Bearer "+token(user);
 if(body!==undefined)headers["Content-Type"]="application/json";
 if(prefer)headers.Prefer=prefer;
 const response=await fetch(api+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
 const raw=await response.text();let data;try{data=JSON.parse(raw);}catch{data=raw;}
 if(expected!==undefined)assert.equal(response.status,expected,method+" "+path+" returned "+response.status+": "+raw.slice(0,400));
 return {status:response.status,data,headers:response.headers};
};
let started=false;
try{
 const [alice,bob]=await rows("select a.user_id,a.vatra_id from public.accounts a where not exists(select 1 from public.account_states s where s.vatra_id=a.vatra_id) order by a.vatra_id limit 2");assert.ok(bob);
 // Reuse the disposable database after the table-name HTTP regression.
 await db.query(`
 create schema if not exists private;
 create table public."post_like-members"(post_kind text not null,post_id uuid not null,liker_vatra_id bigint not null references public.member_directory(vatra_id),liked_at timestamptz not null default now(),primary key(post_kind,post_id,liker_vatra_id));
 alter table public."post_like-members" enable row level security;
 grant select on public."post_like-members" to authenticated;
 create policy fixture_read_liker on public."post_like-members" for select to authenticated using (post_kind='person' and exists(select 1 from public.feed_posts p where p.id=post_id) and vatra_admin_private.allowed());
 create view public.post_like_members with(security_invoker=true) as select * from public."post_like-members";
 grant select on public.post_like_members to authenticated;
 create table public.post_likes(post_kind text not null,post_id uuid not null,liker_id uuid not null default auth.uid(),created_at timestamptz not null default now(),primary key(post_kind,post_id,liker_id));
 alter table public.post_likes enable row level security;
 grant select,insert,delete on public.post_likes to authenticated;
 create policy fixture_own_likes on public.post_likes for all to authenticated using(liker_id=auth.uid()) with check(liker_id=auth.uid());
 create view public.post_poll_visible_choices with(security_invoker=true) as select * from public."post_poll-visible-choices";
 grant select on public.post_poll_visible_choices to authenticated;
 CREATE FUNCTION private."sync_public-post-liker"()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
 AS $function$
declare member_id bigint;
begin
 if tg_op='DELETE' then
  select a.vatra_id into member_id from public.accounts a where a.user_id=old.liker_id;
  if member_id is not null then
   delete from public."post_like-members"
   where post_kind=old.post_kind and post_id=old.post_id and liker_vatra_id=member_id;
  end if;
  return old;
 end if;
 select a.vatra_id into member_id from public.accounts a where a.user_id=new.liker_id;
 if member_id is not null then
  insert into public."post_like-members"(post_kind,post_id,liker_vatra_id,liked_at)
  values(new.post_kind,new.post_id,member_id,new.created_at)
  on conflict(post_kind,post_id,liker_vatra_id)
  do update set liked_at=excluded.liked_at;
 end if;
 return new;
end $function$;
 create trigger fixture_sync_liker after insert or update or delete on public.post_likes for each row execute function private."sync_public-post-liker"();
 `);
 await db.query("create role social_columns_rest_authenticator login noinherit password '"+password+"'; grant anon,authenticated to social_columns_rest_authenticator");
 await db.query(await readFile("_development/supabase/social-column-batch-candidate.sql","utf8"));
 const docker=()=>execFileSync("docker",["run","-d","--network","host","--name",container,
  "-e","PGRST_DB_URI=postgresql://social_columns_rest_authenticator:"+password+"@127.0.0.1:5432/vatra_test",
  "-e","PGRST_DB_SCHEMAS=public","-e","PGRST_DB_ANON_ROLE=anon","-e","PGRST_JWT_SECRET="+secret,
  "-e","PGRST_SERVER_HOST=127.0.0.1","-e","PGRST_SERVER_PORT=37656",
  "postgrest/postgrest:v14.18"],{stdio:["ignore","pipe","pipe"],timeout:120000});
 docker();started=true;
 let ready=false,lastStatus="no response";
 const deadline=Date.now()+60000;
 while(Date.now()<deadline){
  try{
   const r=await request("/post_poll_votes?limit=0",{user:bob});
   if(r.status===200){ready=true;break;}
   lastStatus="HTTP "+r.status+" "+JSON.stringify(r.data).slice(0,400);
  }catch(error){lastStatus=String(error?.message||error);}
  await new Promise(resolve=>setTimeout(resolve,500));
 }
 if(!ready){
  const redact=value=>String(value).replaceAll(password,"[redacted]").replaceAll(secret,"[redacted]");
  let logs="unavailable";
  const result=spawnSync("docker",["logs","--tail","40",container],{encoding:"utf8",timeout:10000});
  logs=[result.stdout,result.stderr,result.error?.message].filter(Boolean).join("\n")||logs;
  assert.fail("Local PostgREST did not become ready: "+redact(lastStatus)+"\n"+redact(logs));
 }
 const oldVotes="/post_poll_votes",newVotes="/post_poll-votes",oldSchedules="/scheduled_feed_posts",newSchedules="/scheduled_feed-posts";
 const makePoll=async(anonymous,allow_revote=true)=>(await rows("insert into public.feed_posts(author_id,author_vatra_id,body,poll) values($1,$2,'',$3) returning id",[alice.user_id,alice.vatra_id,JSON.stringify({question:"Synthetic poll",options:["A","B"],multiple:false,anonymous,allow_revote})]))[0].id;
 const counts=async(id,expected,total)=>{
  const c=(await rows('select counts,total_voters from public."post_poll-counts" where post_id=$1',[id]))[0];
  assert.deepEqual(c.counts,expected);assert.equal(Number(c.total_voters),total);
 };
 for(const [write,read] of [[oldVotes,newVotes],[newVotes,oldVotes]]){
  const id=await makePoll(true),named=await makePoll(false),fixed=await makePoll(false,false);
  const payload={post_id:id,voter_id:bob.user_id,choices:[0]},filter="?post_id=eq."+id;
  const v=await request(write+"?select=post_id,"+(write===oldVotes?"voter_vatra_id":"voter_member-id")+",choices",{method:"POST",user:bob,body:payload,prefer:"return=representation",expected:201});
  assert.equal(v.data.length,1);assert.equal(Number(v.data[0][write===oldVotes?"voter_vatra_id":"voter_member-id"]),Number(bob.vatra_id));
  await counts(id,[1,0],1);
  await request(write,{method:"POST",user:bob,body:payload,expected:409});
  await request(write,{method:"POST",user:bob,body:{post_id:named,voter_id:alice.user_id,choices:[0]},expected:403});
  assert.deepEqual((await request(read+filter,{user:alice,expected:200})).data,[]);
  assert.equal((await request(read+filter,{user:bob,expected:200})).data.length,1);
  assert.equal((await request("/post_poll_voters"+filter,{user:alice,expected:200})).data.length,0);
  await request(read+filter,{method:"PATCH",user:bob,body:{choices:[2]},expected:400});
  assert.deepEqual((await request(read+filter,{method:"PATCH",user:alice,body:{choices:[1]},prefer:"return=representation",expected:200})).data,[]);
  const changed=await request(read+filter,{method:"PATCH",user:bob,body:{choices:[1]},prefer:"return=representation",expected:200});assert.equal(changed.data.length,1);await counts(id,[0,1],1);
  const removed=await request(write+filter,{method:"DELETE",user:bob,prefer:"return=representation",expected:200});assert.equal(removed.data.length,1);await counts(id,[0,0],0);
  await request(write,{method:"POST",user:bob,body:{...payload,post_id:named},expected:201});
  assert.equal((await request("/post_poll_voters?post_id=eq."+named,{user:alice,expected:200})).data.length,1);
  await request(write,{method:"POST",user:bob,body:{...payload,post_id:fixed},expected:201});
  assert.deepEqual((await request(read+"?post_id=eq."+fixed,{method:"DELETE",user:bob,prefer:"return=representation",expected:200})).data,[]);
  assert.deepEqual((await request(read+"?post_id=eq."+fixed,{method:"PATCH",user:bob,body:{choices:[1]},prefer:"return=representation",expected:200})).data,[]);
  await counts(fixed,[1,0],1);
 }
 const future=()=>new Date(Date.now()+3600000).toISOString();
 const payload=body=>({author_id:alice.user_id,author_vatra_id:Number(alice.vatra_id),body,publish_at:future()});
 const due=[],cancelled=[];
 for(const [write,read] of [[oldSchedules,newSchedules],[newSchedules,oldSchedules]]){
  const inserted=await request(write,{method:"POST",user:alice,body:payload("Synthetic schedule"),prefer:"return=representation",expected:201});assert.equal(inserted.data.length,1);
  const item=inserted.data[0];assert.ok(item.id&&item.created_at);assert.equal(item.status,"queued");assert.equal(item.attempts,0);
  const filter="?id=eq."+item.id;
  assert.deepEqual((await request(read+filter,{user:bob,expected:200})).data,[]);
  assert.deepEqual((await request(read+filter,{method:"PATCH",user:bob,body:{status:"cancelled"},prefer:"return=representation",expected:200})).data,[]);
  await request(read+filter,{method:"PATCH",user:alice,body:{attempts:1},expected:403});
  await request(read+filter,{method:"PATCH",user:alice,body:{publish_at:new Date().toISOString()},expected:400});
  const moved=await request(read+filter+"&status=eq.queued",{method:"PATCH",user:alice,body:{publish_at:new Date(Date.now()+7200000).toISOString()},prefer:"return=representation",expected:200});assert.equal(moved.data.length,1);due.push(item.id);
  const cancel=(await request(write,{method:"POST",user:alice,body:payload("Synthetic cancellation"),prefer:"return=representation",expected:201})).data[0];
  const stopped=await request(read+"?id=eq."+cancel.id+"&status=eq.queued",{method:"PATCH",user:alice,body:{status:"cancelled"},prefer:"return=representation",expected:200});assert.equal(stopped.data[0].status,"cancelled");cancelled.push(cancel.id);
  await request(write,{method:"POST",user:bob,body:payload("Forged schedule"),expected:403});
 }
 // Only the disposable database is used for worker and retry tests.
 const retry=(await request(oldSchedules,{method:"POST",user:alice,body:payload("Batch retry test"),prefer:"return=representation",expected:201})).data[0].id;
 await db.query("alter table public.feed_posts add constraint fixture_retry_failure check(body <> 'Batch retry test')");
 await db.query('update public."scheduled_feed-posts" set publish_at=now()-interval \'1 minute\' where id=any($1::uuid[])',[[...due,...cancelled,retry]]);
 assert.equal((await rows('select scheduler."publish_due-posts"() n'))[0].n,2);
 assert.equal((await rows('select scheduler."publish_due-posts"() n'))[0].n,0);
 const completed=await rows('select status,"published_post-id" as published_post_id from public."scheduled_feed-posts" where id=any($1::uuid[])',[due]);assert.equal(completed.length,2);assert.ok(completed.every(x=>x.status==="published"&&x.published_post_id));
 const stopped=await rows('select status,"published_post-id" as published_post_id from public."scheduled_feed-posts" where id=any($1::uuid[])',[cancelled]);assert.ok(stopped.every(x=>x.status==="cancelled"&&!x.published_post_id));
 const pending=(await rows('select status,attempts,"next_attempt-at" as next_attempt_at,last_error from public."scheduled_feed-posts" where id=$1',[retry]))[0];assert.equal(pending.status,"queued");assert.equal(pending.attempts,1);assert.ok(pending.next_attempt_at&&pending.last_error);
 await db.query("alter table public.feed_posts drop constraint fixture_retry_failure");
 await db.query('update public."scheduled_feed-posts" set "next_attempt-at"=now()-interval \'1 minute\' where id=$1',[retry]);
 assert.equal((await rows('select scheduler."publish_due-posts"() n'))[0].n,1);
 assert.equal((await rows('select scheduler."publish_due-posts"() n'))[0].n,0);
 assert.equal((await rows("select count(*)::int n from public.feed_posts where body='Batch retry test'"))[0].n,1);
 const likePost=await makePoll(false);
 await request("/post_likes",{method:"POST",user:bob,body:{post_kind:"person",post_id:likePost},expected:201});
 const oldL=(await request("/post_like_members?post_id=eq."+likePost,{user:alice,expected:200})).data;
 const newL=(await request("/post_like-members?post_id=eq."+likePost,{user:alice,expected:200})).data;
 assert.equal(oldL.length,1);assert.equal(newL.length,1);
 assert.equal(Number(oldL[0].liker_vatra_id),Number(bob.vatra_id));
 assert.equal(Number(newL[0]["liker_member-id"]),Number(bob.vatra_id));
 await request("/post_likes?post_id=eq."+likePost,{method:"DELETE",user:bob,expected:204});
 assert.deepEqual((await request("/post_like-members?post_id=eq."+likePost,{user:alice,expected:200})).data,[]);
 const visible=await makePoll(false);
 await request(newVotes,{method:"POST",user:bob,body:{post_id:visible,voter_id:bob.user_id,choices:[0]},expected:201});
 const legacyVisible=(await request("/post_poll_visible_choices?post_id=eq."+visible,{user:alice,expected:200})).data;
 const newVisible=(await request("/post_poll-visible-choices?post_id=eq."+visible,{user:alice,expected:200})).data;
 assert.equal(Number(legacyVisible[0].voter_vatra_id),Number(bob.vatra_id));assert.equal(Number(newVisible[0]["voter_member-id"]),Number(bob.vatra_id));
 const legacySchedule=(await request(oldSchedules+"?id=eq."+due[0],{user:alice,expected:200})).data[0];
 const newSchedule=(await request(newSchedules+"?id=eq."+due[0],{user:alice,expected:200})).data[0];
 assert.ok(legacySchedule.published_post_id);assert.equal(newSchedule["published_post-id"],legacySchedule.published_post_id);
 await request("/post_like-members",{expected:401});
 for(const endpoint of [oldVotes,newVotes,oldSchedules,newSchedules])await request(endpoint,{expected:401});
 console.log("VATRA five-column batch REST: legacy and canonical fields, likes, voter privacy/counts, schedule and worker retry passed (cron stub; synthetic liker fixture).");
}finally{
 if(started){try{execFileSync("docker",["rm","-f",container],{stdio:"ignore",timeout:15000});}catch{}}
 await db.end();
}
