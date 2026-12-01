/* Disposable local PostgreSQL + actual PostgREST HTTP contract test.
 * No production credentials, requests, or accounts. Run after photo-management-rls-smoke.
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
const container="vatra-photo-rest-"+randomUUID();
const api="http://127.0.0.1:37651";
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
 const [alice,bob]=await rows("select user_id,vatra_id from public.accounts order by vatra_id offset 3 limit 2");assert.ok(bob);
 const album=randomUUID(),privateAlbum=randomUUID(),photo=randomUUID(),hidden=randomUUID();
 const p=alice.vatra_id+"/albums/"+album+"/"+randomUUID()+".webp";
 const h=alice.vatra_id+"/albums/"+privateAlbum+"/"+randomUUID()+".webp";
 await db.query("insert into public.photo_albums(id,owner_vatra_id,title,visibility) values($1,$3,'REST public','public'),($2,$3,'REST private','private')",[album,privateAlbum,alice.vatra_id]);
 await db.query("insert into storage.objects(bucket_id,name) values('album-photos',$1),('album-photos',$2)",[p,h]);
 await db.query("insert into public.album_photos(id,album_id,owner_vatra_id,media_path) values($1,$3,$5,$6),($2,$4,$5,$7)",[photo,hidden,album,privateAlbum,alice.vatra_id,p,h]);
 await db.query("insert into public.album_photo_likes(photo_id,liker_id) values($1,$2)",[hidden,alice.user_id]);
 // Test fixture only: emulate the claims JSON used by PostgREST while retaining
 // the fixture's legacy claim setting. Production auth.uid is never modified.
 await db.query(`create or replace function auth.uid() returns uuid language sql stable as $fn$
  select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
 $fn$;`);
 await db.query("create role photo_rest_authenticator login noinherit password '"+password+"'; grant anon,authenticated to photo_rest_authenticator");
 await db.query(await readFile("_development/supabase/photo-write-rename-candidate.sql","utf8"));
 const docker=()=>execFileSync("docker",["run","--rm","-d","--network","host","--name",container,
  "-e","PGRST_DB_URI=postgresql://photo_rest_authenticator:"+password+"@127.0.0.1:5432/vatra_photo_test",
  "-e","PGRST_DB_SCHEMAS=public","-e","PGRST_DB_ANON_ROLE=anon","-e","PGRST_JWT_SECRET="+secret,
  "-e","PGRST_SERVER_HOST=127.0.0.1","-e","PGRST_SERVER_PORT=37651",
  "postgrest/postgrest:v14.18"],{stdio:["ignore","pipe","pipe"],timeout:120000});
 docker();started=true;
 let ready=false;
 for(let i=0;i<40;i++){
  try{const r=await request("/album_photo_likes?limit=0",{user:bob});if(r.status===200){ready=true;break;}}
  catch{}
  await new Promise(resolve=>setTimeout(resolve,500));
 }
 assert.ok(ready,"Local PostgREST did not become ready");
 const oldLikes="/album_photo_likes",newLikes="/album_photo-likes",oldComments="/photo_album_comments",newComments="/photo_album-comments";
 const payload={photo_id:photo,liker_id:bob.user_id};
 for(const [write,read] of [[oldLikes,newLikes],[newLikes,oldLikes]]){
  await request(write,{method:"POST",user:bob,body:payload,prefer:"return=minimal",expected:201});
  const result=await request(read+"?photo_id=eq."+photo,{user:bob,expected:200});
  assert.equal(result.data.length,1);assert.ok(result.data[0].created_at);
  const head=await request(read+"?photo_id=eq."+photo,{method:"HEAD",user:bob,prefer:"count=exact",expected:200});
  assert.match(head.headers.get("content-range"),/\/1$/);
  await request(write,{method:"POST",user:bob,body:payload,expected:409});
  await request(write,{method:"POST",user:bob,body:{photo_id:photo,liker_id:alice.user_id},expected:403});
  const denied=await request(read+"?photo_id=eq."+photo+"&liker_id=eq."+bob.user_id,{method:"DELETE",user:alice,prefer:"return=representation",expected:200});
  assert.deepEqual(denied.data,[]);
  const removed=await request(read+"?photo_id=eq."+photo+"&liker_id=eq."+bob.user_id,{method:"DELETE",user:bob,prefer:"return=representation",expected:200});
  assert.equal(removed.data.length,1);
 }
 const comment={album_id:album,photo_id:photo,author_id:bob.user_id,author_vatra_id:Number(bob.vatra_id),body:"Synthetic REST comment"};
 for(const [write,read] of [[oldComments,newComments],[newComments,oldComments]]){
  const inserted=await request(write+"?select=id,body,created_at",{method:"POST",user:bob,body:comment,prefer:"return=representation",expected:201});
  assert.equal(inserted.data.length,1);const row=inserted.data[0];assert.ok(row.id&&row.created_at);
  const fetched=await request(read+"?id=eq."+row.id,{user:bob,expected:200});assert.equal(fetched.data[0].body,comment.body);
  await request(write,{method:"POST",user:bob,body:{...comment,author_id:alice.user_id,author_vatra_id:Number(alice.vatra_id)},expected:403});
  const removed=await request(read+"?id=eq."+row.id,{method:"DELETE",user:bob,prefer:"return=representation",expected:200});
  assert.equal(removed.data.length,1);
 }
 for(const endpoint of [oldLikes,newLikes,oldComments,newComments]){
  const hiddenRows=await request(endpoint+"?photo_id=eq."+hidden,{user:bob,expected:200});assert.deepEqual(hiddenRows.data,[]);
  await request(endpoint,{expected:401});
 }
 console.log("VATRA disposable PostgREST: both names, REST POST/GET/HEAD/DELETE, exact counts, UUID/timestamp defaults, duplicate and RLS denials passed.");
}finally{
 if(started){try{execFileSync("docker",["rm","-f",container],{stdio:"ignore",timeout:15000});}catch{}}
 await db.end();
}
