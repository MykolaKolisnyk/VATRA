/* CI-only actual HTTP contract tests for comment-like naming and notifications. */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {randomUUID,randomBytes,createHmac} from "node:crypto";
import {execFileSync} from "node:child_process";
import pg from "pg";
const url=new URL(process.env.DATABASE_URL||"postgresql://invalid");
assert.equal(url.hostname,"localhost");assert.equal(url.port,"5432");assert.equal(url.pathname,"/comment_likes_rename_ci");assert.equal(url.username,"vatra_test");assert.equal(process.env.GITHUB_ACTIONS,"true");
const db=new pg.Client({connectionString:url.href});await db.connect();
const secret=randomBytes(48).toString("hex"),password=randomBytes(24).toString("hex");
const container="vatra-comment-rest-"+randomUUID(),api="http://127.0.0.1:37652";
const alice=randomUUID(),bob=randomUUID(),blocked=randomUUID(),post=randomUUID(),avatarComment=randomUUID(),postComment=randomUUID(),hiddenAvatar=randomUUID(),hiddenPost=randomUUID();
const q=(sql,params=[])=>db.query(sql,params);
const rows=async(sql,params=[]) => (await q(sql,params)).rows;
const token=user=>{
 const enc=v=>Buffer.from(JSON.stringify(v)).toString("base64url");
 const input=enc({alg:"HS256",typ:"JWT"})+"."+enc({role:"authenticated",sub:user,exp:Math.floor(Date.now()/1000)+600});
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
 await q(await readFile("_development/supabase/comment-likes-rename-ci-fixture.sql","utf8"));
 await q("insert into auth.users values($1),($2),($3)",[alice,bob,blocked]);
 await q("insert into public.accounts values($1,1),($2,2),($3,3)",[alice,bob,blocked]);
 await q("insert into public.avatar_comments(id,author_vatra_id,owner_vatra_id,avatar_path,body,fixture_private) values($1,1,1,'fixture-avatar','public comment',false),($2,1,1,'fixture-avatar','private comment',true)",[avatarComment,hiddenAvatar]);
 await q("insert into public.post_comments(id,author_vatra_id,post_kind,post_id,body,fixture_private) values($1,1,'person',$3,'public comment',false),($2,1,'person',$3,'private comment',true)",[postComment,hiddenPost,post]);
 // CI-only auth adapters for actual PostgREST claims. No production auth changes.
 await q(`create or replace function auth.uid() returns uuid language sql stable as $fn$
 select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
 $fn$;`);
 await q(`create or replace function security_private.allowed() returns boolean language sql stable as $fn$
 select exists(select 1 from public.accounts a where a.user_id=auth.uid() and a.vatra_id in (1,2))
 $fn$;`);
 await q("create role comment_rest_authenticator login noinherit password '"+password+"'; grant anon,authenticated to comment_rest_authenticator");
 await q(await readFile("_development/supabase/comment-likes-rename-candidate.sql","utf8"));
 execFileSync("docker",["run","--rm","-d","--network","host","--name",container,
 "-e","PGRST_DB_URI=postgresql://comment_rest_authenticator:"+password+"@127.0.0.1:5432/comment_likes_rename_ci",
 "-e","PGRST_DB_SCHEMAS=public","-e","PGRST_DB_ANON_ROLE=anon","-e","PGRST_JWT_SECRET="+secret,
 "-e","PGRST_SERVER_HOST=127.0.0.1","-e","PGRST_SERVER_PORT=37652","postgrest/postgrest:v14.18"],
 {stdio:["ignore","pipe","pipe"],timeout:120000});
 started=true;
 let ready=false;
 for(let i=0;i<40;i++){try{if((await request("/avatar_comment_likes?limit=0",{user:bob})).status===200){ready=true;break;}}catch{}await new Promise(resolve=>setTimeout(resolve,500));}
 assert.ok(ready,"Local PostgREST did not become ready");
 const targets=[
 {old:"/avatar_comment_likes",canonical:"/avatar_comment-likes",id:avatarComment,hidden:hiddenAvatar,event:"avatar_comment_like",kind:"avatar_comment_like"},
 {old:"/post_comment_likes",canonical:"/post_comment-likes",id:postComment,hidden:hiddenPost,event:"post_comment_like",kind:"comment_like"}
 ];
 for(const t of targets){
  for(const [write,read] of [[t.old,t.canonical],[t.canonical,t.old]]){
   const inserted=await request(write+"?select=comment_id,liker_id,created_at",{method:"POST",user:bob,body:{comment_id:t.id},prefer:"return=representation",expected:201});
   assert.equal(inserted.data.length,1);assert.equal(inserted.data[0].liker_id,bob);assert.ok(inserted.data[0].created_at);
   const filter="?comment_id=eq."+t.id;
   const fetched=await request(read+filter,{user:bob,expected:200});assert.equal(fetched.data.length,1);
   const head=await request(read+filter,{method:"HEAD",user:bob,prefer:"count=exact",expected:200});assert.match(head.headers.get("content-range"),/\/1$/);
   await request(write,{method:"POST",user:bob,body:{comment_id:t.id},expected:409});
   await request(write,{method:"POST",user:bob,body:{comment_id:t.id,liker_id:alice},expected:403});
   await request(write,{method:"POST",user:bob,body:{comment_id:t.hidden},expected:403});
   await request(write,{method:"POST",user:blocked,body:{comment_id:t.id},expected:403});
   assert.deepEqual((await request(read+filter,{user:blocked,expected:200})).data,[]);
   assert.deepEqual((await request(read+filter,{method:"DELETE",user:alice,prefer:"return=representation",expected:200})).data,[]);
   const eventKey=t.event+":"+t.id+":"+bob;
   assert.deepEqual(await rows("select recipient_vatra_id::int recipient,actor_vatra_id::int actor,kind,event_key from public.member_notifications where event_key=$1",[eventKey]),[{recipient:1,actor:2,kind:t.kind,event_key:eventKey}]);
   const rpc=t.kind==="avatar_comment_like"?[["/rpc/avatar_comment-page",{p_owner:1,p_avatar_path:"fixture-avatar"}]]:[["/rpc/comment_page",{p_kind:"person",p_post_id:post}],["/rpc/comment_thread-page",{p_kind:"person",p_post_id:post}]];
   for(const [endpoint,body] of rpc){const result=await request(endpoint,{method:"POST",user:bob,body,expected:200});assert.equal(Number(result.data.find(x=>x.id===t.id)?.likes),1);}
   const removed=await request(read+filter+"&liker_id=eq."+bob,{method:"DELETE",user:bob,prefer:"return=representation",expected:200});assert.equal(removed.data.length,1);
  }
  for(const endpoint of [t.old,t.canonical]){await request(endpoint,{expected:401});}
 }
 assert.equal((await rows("select count(*)::int n from public.member_notifications"))[0].n,2);
 console.log("VATRA comment likes REST: both names, default liker, exact counts, ownership and active-account denial, three RPC counts, notifications and deduplication passed.");
}finally{
 if(started){try{execFileSync("docker",["rm","-f",container],{stdio:"ignore",timeout:15000});}catch{}}
 await db.end();
}
