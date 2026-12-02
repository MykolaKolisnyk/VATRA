/* CI-only actual HTTP contract tests for session function naming and isolation. */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {randomUUID,randomBytes,createHmac} from "node:crypto";
import {execFileSync} from "node:child_process";
import pg from "pg";
const url=new URL(process.env.DATABASE_URL||"postgresql://invalid");
assert.equal(url.hostname,"localhost");assert.equal(url.port,"5432");assert.equal(url.pathname,"/session_function_rename_ci");assert.equal(url.username,"vatra_test");assert.equal(process.env.GITHUB_ACTIONS,"true");
const db=new pg.Client({connectionString:url.href});await db.connect();
const secret=randomBytes(48).toString("hex"),password=randomBytes(24).toString("hex");
const container="vatra-session-rest-"+randomUUID(),api="http://127.0.0.1:37655";
const alice=randomUUID(),bob=randomUUID(),current=randomUUID(),same=randomUUID(),other=randomUUID(),sibling=randomUUID(),foreign=randomUUID(),expired=randomUUID(),missing=randomUUID(),key=randomUUID(),otherKey=randomUUID(),differentKey=randomUUID();
const q=(sql,params=[])=>db.query(sql,params);
const rows=async(sql,params=[]) => (await q(sql,params)).rows;
const token=(user,session)=>{
 const enc=v=>Buffer.from(JSON.stringify(v)).toString("base64url");
 const input=enc({alg:"HS256",typ:"JWT"})+"."+enc({role:"authenticated",sub:user,session_id:session,exp:Math.floor(Date.now()/1000)+600});
 return input+"."+createHmac("sha256",secret).update(input).digest("base64url");
};
const request=async(path,{user,session=current,method="GET",body,prefer,expected,profile}={})=>{
 const headers={};
 if(user)headers.Authorization="Bearer "+token(user,session);
 if(profile){headers['Accept-Profile']=profile;headers['Content-Profile']=profile;}
 if(body!==undefined)headers["Content-Type"]="application/json";
 if(prefer)headers.Prefer=prefer;
 const response=await fetch(api+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
 const raw=await response.text();let data;try{data=JSON.parse(raw);}catch{data=raw;}
 if(expected!==undefined)assert.equal(response.status,expected,method+" "+path+" returned "+response.status+": "+raw.slice(0,400));
 return {status:response.status,data,headers:response.headers};
};
let started=false;
try{
 await q(await readFile("_development/supabase/session-function-rename-ci-fixture.sql","utf8"));
 for(const [id,user] of [[current,alice],[same,alice],[other,alice],[sibling,alice],[foreign,bob],[expired,alice]])await q("insert into auth.sessions(id,user_id,user_agent,not_after) values($1::uuid,$2::uuid,'Synthetic browser',case when $1::uuid=$3::uuid then now()-interval '1 hour' else null end)",[id,user,expired]);
 await q("insert into session_api.browser_sessions values($1,$2),($3,$4),($5,$4),($6,$4)",[same,key,other,otherKey,sibling,foreign]);
 await q("create role session_rest_authenticator login noinherit password '"+password+"'; grant anon,authenticated to session_rest_authenticator");
 await q(await readFile("_development/supabase/session-function-rename-candidate.sql","utf8"));
 execFileSync("docker",["run","--rm","-d","--network","host","--name",container,
 "-e","PGRST_DB_URI=postgresql://session_rest_authenticator:"+password+"@127.0.0.1:5432/session_function_rename_ci",
 "-e","PGRST_DB_SCHEMAS=public","-e","PGRST_DB_ANON_ROLE=anon","-e","PGRST_JWT_SECRET="+secret,
 "-e","PGRST_SERVER_HOST=127.0.0.1","-e","PGRST_SERVER_PORT=37655","postgrest/postgrest:v14.18"],
 {stdio:["ignore","pipe","pipe"],timeout:120000});
 started=true;
 let ready=false;
 for(let i=0;i<40;i++){try{if((await request("/rpc/my_sessions-v2",{user:alice})).status===200){ready=true;break;}}catch{}await new Promise(resolve=>setTimeout(resolve,500));}
 assert.ok(ready,"Local PostgREST did not become ready");
 const rpc=async(name,body={},opts={})=>(await request("/rpc/"+name,{method:"POST",user:alice,body,expected:200,...opts})).data;
 const first=await rpc("my_sessions-v2");assert.equal(first.length,4);assert.ok(first.every(x=>x.session_id!==foreign&&x.session_id!==expired));
 assert.deepEqual(await rpc("vatra_my_sessions_v2"),first);
 for(const name of ["register_browser-session","vatra_register_browser_session"]){
  assert.equal(await rpc(name,{expected_session:current,browser_key:key}),true);
  assert.equal(await rpc(name,{expected_session:current,browser_key:differentKey}),false);
  assert.equal(await rpc(name,{expected_session:foreign,browser_key:key}),false);
  assert.equal(await rpc(name,{expected_session:other,browser_key:key}),false);
 }
 const grouped=await rpc("my_sessions-v3");assert.equal(grouped.length,2);assert.ok(grouped.some(x=>x.current_session&&x.session_id===current&&x.session_count===2));
 assert.deepEqual(await rpc("vatra_my_sessions_v3"),grouped);
 for(const name of ["revoke_browser-sessions","vatra_revoke_browser_sessions"]){
  for(const id of [current,same,foreign,expired])assert.equal(await rpc(name,{target_session:id}),false);
  assert.equal(await rpc(name,{target_session:other},{session:missing}),false);
 }
 assert.deepEqual(await rpc("my_sessions-v3",{},{session:missing}),[]);
 assert.deepEqual(await rpc("my_sessions-v2",{},{session:expired}),[]);
 assert.equal(await rpc("register_browser-session",{expected_session:expired,browser_key:key},{session:expired}),false);
 // Deliberately limit this local API to public; this is not evidence of live API settings.
 await request("/rpc/my_sessions-v3",{method:"POST",user:alice,body:{},profile:"session_api",expected:406});
 for(const name of ["my_sessions-v2","my_sessions-v3","vatra_my_sessions_v2","vatra_my_sessions_v3"])await request("/rpc/"+name,{method:"POST",body:{},expected:401});
 await request("/rpc/register_browser-session",{method:"POST",body:{expected_session:current,browser_key:key},expected:401});
 await request("/rpc/revoke_browser-sessions",{method:"POST",body:{target_session:other},expected:401});
 assert.equal(await rpc("vatra_revoke_browser_sessions",{target_session:other}),true);
 assert.equal(await rpc("revoke_browser-sessions",{target_session:other}),false);
 assert.deepEqual((await rows("select id from auth.sessions order by id")).map(x=>x.id),[current,same,foreign,expired].sort());
 assert.equal((await rpc("my_sessions-v3",{},{user:bob,session:foreign})).length,1);
 console.log("VATRA session REST rename: public canonical and legacy RPCs, JWT session claims, grouping, registration, synthetic revocation, isolation and anonymous/private-schema denials passed.");
}finally{
 if(started){try{execFileSync("docker",["rm","-f",container],{stdio:"ignore",timeout:15000});}catch{}}
 await db.end();
}
