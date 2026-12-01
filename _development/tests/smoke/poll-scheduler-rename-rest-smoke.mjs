/* Disposable local PostgreSQL + actual PostgREST HTTP contract test.
 * No production credentials, requests, or accounts. Run after the historical poll/scheduler regression.
 */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {randomUUID,randomBytes,createHmac} from "node:crypto";
import {execFileSync} from "node:child_process";
import pg from "pg";
const url=new URL(process.env.DATABASE_URL||"postgresql://invalid");
assert.equal(url.hostname,"localhost");assert.equal(url.port,"5432");
assert.equal(url.pathname,"/vatra_test");assert.equal(url.username,"vatra_test");
assert.equal(process.env.GITHUB_ACTIONS,"true","CI-only disposable environment");
const db=new pg.Client({connectionString:url.href});await db.connect();
const secret=randomBytes(48).toString("hex"),password=randomBytes(24).toString("hex");
const container="vatra-poll-scheduler-rest-"+randomUUID();
const api="http://127.0.0.1:37654";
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
 // Bring this disposable historical fixture to the already-migrated naming
 // state. The production candidate checks the exact five routine hashes.
 await db.query(`
 alter schema vatra_scheduler rename to scheduler;
 alter table public.post_poll_counts rename to "post_poll-counts";
 alter table public.post_poll_visible_choices rename to "post_poll-visible-choices";
 alter function scheduler.refresh_vote_counts() rename to "refresh_vote-counts";
 alter function scheduler.sync_visible_poll_choices() rename to "sync_visible-poll-choices";
 alter function scheduler.publish_due_posts() rename to "publish_due-posts";
 alter function public.vatra_validate_vote() rename to validate_vote;
 alter function public.vatra_scheduled_post_guard() rename to "scheduled_post-guard";
 do $fixture$
 declare f oid;
 begin
  foreach f in array array['scheduler.initialize_poll()'::regprocedure::oid,'scheduler."refresh_vote-counts"()'::regprocedure::oid,'scheduler."sync_visible-poll-choices"()'::regprocedure::oid] loop
   execute replace(replace(pg_get_functiondef(f),'public.post_poll_counts','public."post_poll-counts"'),'public.post_poll_visible_choices','public."post_poll-visible-choices"');
  end loop;
 end $fixture$;
 create or replace function auth.uid() returns uuid language sql stable as $fn$
  select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
 $fn$;
 `);
 await db.query("create role poll_scheduler_rest_authenticator login noinherit password '"+password+"'; grant anon,authenticated to poll_scheduler_rest_authenticator");
 const identities=await rows("select 'public.post_poll_votes'::regclass::oid votes,'public.scheduled_feed_posts'::regclass::oid schedules");
 await db.query(await readFile("_development/supabase/poll-scheduler-rename-candidate.sql","utf8"));
 assert.deepEqual(await rows(`select 'public."post_poll-votes"'::regclass::oid votes,'public."scheduled_feed-posts"'::regclass::oid schedules`),identities);
 const docker=()=>execFileSync("docker",["run","--rm","-d","--network","host","--name",container,
  "-e","PGRST_DB_URI=postgresql://poll_scheduler_rest_authenticator:"+password+"@127.0.0.1:5432/vatra_test",
  "-e","PGRST_DB_SCHEMAS=public","-e","PGRST_DB_ANON_ROLE=anon","-e","PGRST_JWT_SECRET="+secret,
  "-e","PGRST_SERVER_HOST=127.0.0.1","-e","PGRST_SERVER_PORT=37654",
  "postgrest/postgrest:v14.18"],{stdio:["ignore","pipe","pipe"],timeout:120000});
 docker();started=true;
 let ready=false;
 for(let i=0;i<40;i++){
  try{const r=await request("/post_poll_votes?limit=0",{user:bob});if(r.status===200){ready=true;break;}}
  catch{}
  await new Promise(resolve=>setTimeout(resolve,500));
 }
 assert.ok(ready,"Local PostgREST did not become ready");
 const oldVotes="/post_poll_votes",newVotes="/post_poll-votes",oldSchedules="/scheduled_feed_posts",newSchedules="/scheduled_feed-posts";
 const makePoll=async(anonymous,allow_revote=true)=>(await rows("insert into public.feed_posts(author_id,author_vatra_id,body,poll) values($1,$2,'',$3) returning id",[alice.user_id,alice.vatra_id,JSON.stringify({question:"Synthetic poll",options:["A","B"],multiple:false,anonymous,allow_revote})]))[0].id;
 const counts=async(id,expected,total)=>{
  const c=(await rows('select counts,total_voters from public."post_poll-counts" where post_id=$1',[id]))[0];
  assert.deepEqual(c.counts,expected);assert.equal(Number(c.total_voters),total);
 };
 for(const [write,read] of [[oldVotes,newVotes],[newVotes,oldVotes]]){
  const id=await makePoll(true),named=await makePoll(false),fixed=await makePoll(false,false);
  const payload={post_id:id,voter_id:bob.user_id,choices:[0]},filter="?post_id=eq."+id;
  const v=await request(write+"?select=post_id,voter_vatra_id,choices",{method:"POST",user:bob,body:payload,prefer:"return=representation",expected:201});
  assert.equal(v.data.length,1);assert.equal(Number(v.data[0].voter_vatra_id),Number(bob.vatra_id));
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
 const retry=(await request(oldSchedules,{method:"POST",user:alice,body:payload("Synthetic retry test"),prefer:"return=representation",expected:201})).data[0].id;
 await db.query("alter table public.feed_posts add constraint fixture_retry_failure check(body <> 'Synthetic retry test')");
 await db.query('update public."scheduled_feed-posts" set publish_at=now()-interval \'1 minute\' where id=any($1::uuid[])',[[...due,...cancelled,retry]]);
 assert.equal((await rows('select scheduler."publish_due-posts"() n'))[0].n,2);
 assert.equal((await rows('select scheduler."publish_due-posts"() n'))[0].n,0);
 const completed=await rows('select status,published_post_id from public."scheduled_feed-posts" where id=any($1::uuid[])',[due]);assert.equal(completed.length,2);assert.ok(completed.every(x=>x.status==="published"&&x.published_post_id));
 const stopped=await rows('select status,published_post_id from public."scheduled_feed-posts" where id=any($1::uuid[])',[cancelled]);assert.ok(stopped.every(x=>x.status==="cancelled"&&!x.published_post_id));
 const pending=(await rows('select status,attempts,next_attempt_at,last_error from public."scheduled_feed-posts" where id=$1',[retry]))[0];assert.equal(pending.status,"queued");assert.equal(pending.attempts,1);assert.ok(pending.next_attempt_at&&pending.last_error);
 await db.query("alter table public.feed_posts drop constraint fixture_retry_failure");
 await db.query('update public."scheduled_feed-posts" set next_attempt_at=now()-interval \'1 minute\' where id=$1',[retry]);
 assert.equal((await rows('select scheduler."publish_due-posts"() n'))[0].n,1);
 assert.equal((await rows('select scheduler."publish_due-posts"() n'))[0].n,0);
 assert.equal((await rows("select count(*)::int n from public.feed_posts where body='Synthetic retry test'"))[0].n,1);
 for(const endpoint of [oldVotes,newVotes,oldSchedules,newSchedules])await request(endpoint,{expected:401});
 console.log("VATRA poll/scheduler rename REST: original OIDs, both names, vote validation/privacy/counts, reschedule/cancel, protected fields, exactly-once worker and retry passed (cron stub).");
}finally{
 if(started){try{execFileSync("docker",["rm","-f",container],{stdio:"ignore",timeout:15000});}catch{}}
 await db.end();
}
