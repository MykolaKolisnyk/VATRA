/* Disposable local PostgreSQL + actual PostgREST HTTP contract test.
 * No production credentials, requests, or accounts. Run after the disposable photo REST regression.
 */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {randomUUID,randomBytes,createHmac} from "node:crypto";
import {execFileSync} from "node:child_process";
import pg from "pg";
const url=new URL(process.env.DATABASE_URL||"postgresql://invalid");
assert.equal(url.hostname,"localhost");assert.equal(url.port,"5432");
assert.equal(url.pathname,"/vatra_photo_test");assert.equal(url.username,"vatra_test");
assert.equal(process.env.GITHUB_ACTIONS,"true","CI-only disposable environment");
const db=new pg.Client({connectionString:url.href});await db.connect();
const secret=randomBytes(48).toString("hex"),password=randomBytes(24).toString("hex");
const container="vatra-avatar-metadata-rest-"+randomUUID();
const api="http://127.0.0.1:37653";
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
 const [alice,bob,charlie]=await rows("select user_id,vatra_id from public.accounts order by vatra_id offset 3 limit 3");assert.ok(charlie);
 const avatar=alice.vatra_id+"/avatar/"+randomUUID()+".webp";
 const alternate=alice.vatra_id+"/avatar/"+randomUUID()+".webp";
 await db.query("insert into storage.objects(bucket_id,name) values('avatars',$1),('avatars',$2)",[avatar,alternate]);
 await db.query("do $roles$ begin if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin;end if;end $roles$;");
 await db.query(await readFile("_development/supabase/migrations/20261120132558_create_avatar_photo_tags_with_owner_and_member_rls.sql","utf8"));
 await db.query("insert into public.profile_preferences(vatra_id,profile_visibility) values($1,'public') on conflict(vatra_id) do update set profile_visibility=excluded.profile_visibility",[alice.vatra_id]);
 const identity=await rows("select 'public.avatar_photo_descriptions'::regclass::oid descriptions,'public.avatar_photo_tags'::regclass::oid tags");
 await db.query("create role avatar_metadata_rest_authenticator login noinherit password '"+password+"'; grant anon,authenticated to avatar_metadata_rest_authenticator");
 await db.query(await readFile("_development/supabase/avatar-metadata-rename-candidate.sql","utf8"));
 assert.deepEqual(await rows(`select 'public."avatar_photo-descriptions"'::regclass::oid descriptions,'public."avatar_photo-tags"'::regclass::oid tags`),identity);
 const docker=()=>execFileSync("docker",["run","--rm","-d","--network","host","--name",container,
  "-e","PGRST_DB_URI=postgresql://avatar_metadata_rest_authenticator:"+password+"@127.0.0.1:5432/vatra_photo_test",
  "-e","PGRST_DB_SCHEMAS=public","-e","PGRST_DB_ANON_ROLE=anon","-e","PGRST_JWT_SECRET="+secret,
  "-e","PGRST_SERVER_HOST=127.0.0.1","-e","PGRST_SERVER_PORT=37653",
  "postgrest/postgrest:v14.18"],{stdio:["ignore","pipe","pipe"],timeout:120000});
 docker();started=true;
 let ready=false;
 for(let i=0;i<40;i++){
  try{const r=await request("/avatar_photo_descriptions?limit=0",{user:bob});if(r.status===200){ready=true;break;}}
  catch{}
  await new Promise(resolve=>setTimeout(resolve,500));
 }
 assert.ok(ready,"Local PostgREST did not become ready");
 const oldDescriptions="/avatar_photo_descriptions",newDescriptions="/avatar_photo-descriptions",oldTags="/avatar_photo_tags",newTags="/avatar_photo-tags";
 const owner=Number(alice.vatra_id),tagged=Number(bob.vatra_id);
 const filter="?owner_vatra_id=eq."+owner+"&avatar_path=eq."+encodeURIComponent(avatar);
 const description={owner_vatra_id:owner,avatar_path:avatar};
 for(const [write,read] of [[oldDescriptions,newDescriptions],[newDescriptions,oldDescriptions]]){
  const inserted=await request(write,{method:"POST",user:alice,body:description,prefer:"return=representation",expected:201});
  assert.equal(inserted.data.length,1);assert.equal(inserted.data[0].caption,"");
  await request(read,{method:"POST",user:alice,body:description,expected:409});
  const changed=await request(read+filter,{method:"PATCH",user:alice,body:{caption:"Synthetic caption"},prefer:"return=representation",expected:200});
  assert.equal(changed.data.length,1);assert.equal(changed.data[0].caption,"Synthetic caption");
  const viewed=await request(write+filter,{user:bob,expected:200});assert.equal(viewed.data[0].caption,"Synthetic caption");
  const denied=await request(write+filter,{method:"PATCH",user:bob,body:{caption:"Not permitted"},prefer:"return=representation",expected:200});assert.deepEqual(denied.data,[]);
  await request(write+filter,{method:"PATCH",user:alice,body:{avatar_path:alternate},expected:400});
  await request(write,{method:"POST",user:bob,body:{...description,avatar_path:alternate},expected:403});
  await db.query("update public.profile_preferences set profile_visibility='private' where vatra_id=$1",[owner]);
  assert.deepEqual((await request(read+filter,{user:charlie,expected:200})).data,[]);
  assert.equal((await request(read+filter,{user:alice,expected:200})).data.length,1);
  await db.query("update public.profile_preferences set profile_visibility='public' where vatra_id=$1",[owner]);
  assert.deepEqual((await request(read+filter,{method:"DELETE",user:bob,prefer:"return=representation",expected:200})).data,[]);
  assert.equal((await request(read+filter,{method:"DELETE",user:alice,prefer:"return=representation",expected:200})).data.length,1);
 }
 const tag={...description,tagged_vatra_id:tagged,x_pct:25,y_pct:75,created_by:alice.user_id};
 for(const [write,read] of [[oldTags,newTags],[newTags,oldTags]]){
  const created=await request(write,{method:"POST",user:alice,body:tag,prefer:"return=representation",expected:201});
  assert.equal(created.data.length,1);const row=created.data[0];assert.ok(row.id&&row.created_at);
  const byId="?id=eq."+row.id;
  await request(read,{method:"POST",user:alice,body:tag,expected:409});
  await request(read,{method:"POST",user:charlie,body:{...tag,created_by:charlie.user_id,avatar_path:alternate},expected:403});
  await db.query("update public.profile_preferences set profile_visibility='private' where vatra_id=$1",[owner]);
  assert.deepEqual((await request(read+byId,{user:charlie,expected:200})).data,[]);
  assert.equal((await request(read+byId,{user:bob,expected:200})).data.length,1);
  await db.query("update public.profile_preferences set profile_visibility='public' where vatra_id=$1",[owner]);
  assert.deepEqual((await request(read+byId,{method:"DELETE",user:charlie,prefer:"return=representation",expected:200})).data,[]);
  assert.equal((await request(read+byId,{method:"DELETE",user:bob,prefer:"return=representation",expected:200})).data.length,1);
 }
 for(const endpoint of [oldDescriptions,newDescriptions,oldTags,newTags])await request(endpoint,{expected:401});
 console.log("VATRA avatar metadata REST: original OIDs, both names, caption defaults and edits, immutable source, tag defaults and uniqueness, owner/tagged-member authorization and private-profile visibility passed.");
}finally{
 if(started){try{execFileSync("docker",["rm","-f",container],{stdio:"ignore",timeout:15000});}catch{}}
 await db.end();
}
