// CI-only HTTP checks for the actual browser contract on the disposable full catalog.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
import {randomBytes,randomUUID,createHmac} from "node:crypto";
import {execFileSync,spawnSync} from "node:child_process";

export async function createCatalogRestCheck(db,url,columns,viewer,post){
 assert.equal(process.env.GITHUB_ACTIONS,"true");
 assert.equal(url.hostname,"localhost");
 assert.equal(url.pathname,"/vatra_full_column_ci");
 assert.equal((await db.query("select current_database() db")).rows[0].db,"vatra_full_column_ci");
 const scope={window:{}};
 const publishedScope={window:{},document:{currentScript:{dataset:{columnSchema:"canonical"}}}};
 await runInNewContext(await readFile("assets/js/column-contract.js","utf8"),scope);
 await runInNewContext(await readFile("assets/js/column-contract.js","utf8"),publishedScope);
 const {run}=scope.window.VATRA_COLUMN_CONTRACT;
 const published=publishedScope.window.VATRA_COLUMN_CONTRACT;
 const secret=randomBytes(48).toString("hex"),password=randomBytes(24).toString("hex");
 const container="vatra-full-column-rest-"+randomUUID(),api="http://127.0.0.1:37658";
 const health="http://127.0.0.1:37659/ready";
 const encode=value=>Buffer.from(JSON.stringify(value)).toString("base64url");
 const input=encode({alg:"HS256",typ:"JWT"})+"."+encode({role:"authenticated",sub:viewer,exp:Math.floor(Date.now()/1000)+900});
 const jwt=input+"."+createHmac("sha256",secret).update(input).digest("base64url");
 const client={};
 const publicColumns=columns.filter(c=>c.schema==="public");
 const grouped=new Map();
 for(const c of publicColumns){
  // SELECT privileges are part of the fixture, not granted by the test.
  const privilege=await db.query("select has_column_privilege('authenticated',to_regclass($1),$2,'SELECT') allowed",['public."'+c.relation+'"',c.from]);
  if(!privilege.rows[0].allowed)continue;
  // These two marketplace relations are server-owned, not browser adapter relations.
  if(["marketplace_cases","marketplace_moderation-history","verification_requests"].includes(c.relation))continue;
  if(!grouped.has(c.relation))grouped.set(c.relation,[]);
  grouped.get(c.relation).push(c);
 }
 assert.equal(grouped.size,33,"Readable browser relation inventory changed");
 assert.equal([...grouped.values()].flat().length,45,"Readable browser column inventory changed");
 await db.query("create role full_column_rest_authenticator login noinherit password '"+password+"'; grant anon,authenticated to full_column_rest_authenticator; alter role full_column_rest_authenticator set statement_timeout='12s'; alter role full_column_rest_authenticator set jit=off");
 let started=false;
 async function request(table,query,authenticated=true){
  const diagnostic=setTimeout(async()=>{
   try{
    const active=await db.query("select state,wait_event_type,wait_event,extract(epoch from clock_timestamp()-query_start)::int seconds,left(query,500) query from pg_stat_activity where datname=current_database() and usename='full_column_rest_authenticator' and state<>'idle'");
    console.error("VATRA HTTP slow request "+table+" "+JSON.stringify(active.rows));
   }catch(error){console.error("Database diagnostic unavailable: "+error.message);}
  },3000);
  try{
   const response=await fetch(api+"/"+table+"?"+new URLSearchParams(query),{headers:{Connection:"close",...(authenticated?{Authorization:"Bearer "+jwt}:{})},signal:AbortSignal.timeout(20000)});
   const data=await response.json();
   return {status:response.status,data:response.ok?data:null,error:response.ok?null:data};
  }catch(error){throw Error("PostgREST request failed: "+table+" "+JSON.stringify(query)+" ("+error.name+")",{cause:error});}
  finally{clearTimeout(diagnostic);}
 }
 async function stop(){
  if(started){
   execFileSync("docker",["rm","-f",container],{stdio:"ignore",timeout:15000});
   started=false;
   // A disconnected HTTP client does not necessarily cancel server-side SQL immediately.
   // Only terminate the synthetic authenticator on this explicitly guarded disposable DB.
   assert.equal((await db.query("select current_database() db")).rows[0].db,"vatra_full_column_ci");
   await db.query("select pg_terminate_backend(pid,5000) from pg_stat_activity where datname=current_database() and usename='full_column_rest_authenticator' and pid<>pg_backend_pid()");
   const remaining=await db.query("select count(*)::int n from pg_stat_activity where datname=current_database() and usename='full_column_rest_authenticator'");
   assert.equal(remaining.rows[0].n,0,"Synthetic HTTP sessions must not hold locks during migration");
  }
 }
 async function start(canonical){
  assert.equal(started,false);
  execFileSync("docker",["run","--rm","-d","--network","host","--name",container,
   "-e","PGRST_DB_URI=postgresql://full_column_rest_authenticator:"+password+"@127.0.0.1:5432/vatra_full_column_ci",
   "-e","PGRST_DB_SCHEMAS=public","-e","PGRST_DB_ANON_ROLE=anon","-e","PGRST_JWT_SECRET="+secret,
   "-e","PGRST_SERVER_HOST=127.0.0.1","-e","PGRST_SERVER_PORT=37658",
   "-e","PGRST_ADMIN_SERVER_PORT=37659","-e","PGRST_DB_EXTRA_SEARCH_PATH=extensions",
   "-e","PGRST_DB_POOL=4","-e","PGRST_DB_POOL_ACQUISITION_TIMEOUT=5","postgrest/postgrest:v14.18"],
   {stdio:["ignore","pipe","pipe"],timeout:120000});
  started=true;
  for(let i=0;i<80;i++){
   try{
    const response=await fetch(health,{headers:{Connection:"close"},signal:AbortSignal.timeout(1500)});
    await response.arrayBuffer();
    if(response.ok){
     const probe=await request("accounts",{select:canonical?"member_id":"vatra_id",limit:"0"});
     if(probe.status!==200)throw Error("Authenticated readiness probe returned "+probe.status+": "+JSON.stringify(probe.error));
     console.log("VATRA full-catalog PostgREST ready: "+(canonical?"canonical":"legacy"));return;
    }
   }catch(error){if(error.message.startsWith("Authenticated readiness")||error.message.startsWith("PostgREST request failed"))throw error;}
   await new Promise(resolve=>setTimeout(resolve,500));
  }
  throw Error("Full-catalog local PostgREST health endpoint did not become ready");
 }
 const checked=(r,context)=>{assert.equal(r.status,200,context+": "+JSON.stringify(r.error));return r.data;};
 let baseline;
 async function verify(canonical){
  // Check the suspect relation in SQL as the real authenticated role, with its original RLS intact.
  const col=canonical?'"owner_member-id"':"owner_vatra_id";
  await db.query("begin");
  try{
   await db.query("set local statement_timeout='8s'; set local jit=off; set local role authenticated");
   await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({role:"authenticated",sub:viewer})]);
   const startedAt=Date.now();
   await db.query('explain (costs off) select '+col+' from public."avatar_photo-descriptions" where '+col+' is not null limit 0');
   console.log("VATRA SQL planning probe "+(canonical?"canonical":"legacy")+" avatar_photo-descriptions: "+(Date.now()-startedAt)+"ms");
  }catch(error){console.error("VATRA SQL planning probe failed "+(canonical?"canonical":"legacy")+": "+error.code+" "+error.message);}
  finally{await db.query("rollback");}
  try{
   await start(canonical);
   let fieldsChecked=0,retries=0;
   for(const [table,items] of grouped){
    console.log("VATRA HTTP "+(canonical?"canonical":"legacy")+" "+table);
    const projection=items.map(c=>c.from).join(",");
    let attempts=0;
    const result=await run(client,table,f=>{
     attempts++;
     const query={select:f.select(projection),limit:"0"};
     for(const c of items)query[f.column(c.from)]="not.is.null";
     return request(table,query);
    });
    assert.deepEqual(checked(result,table),[]);
    if(canonical){assert.ok(attempts>=2,table+" did not exercise missing-column fallback");retries+=attempts-1;}
    else assert.equal(attempts,1,table+" legacy read should not retry");
    const cached=await run(client,table,f=>{
     assert.equal(f.select(projection),items.map(c=>canonical?c.from+":"+c.to:c.from).join(","));
     return request(table,{select:f.select(projection),limit:"0"});
    });
    checked(cached,table+" cached contract");
    if(canonical){
     let productionAttempts=0;
     const direct=await published.run({},table,f=>{
      productionAttempts++;
      const query={select:f.select(projection),limit:"0"};
      for(const c of items)query[f.column(c.from)]="not.is.null";
      return request(table,query);
     });
     checked(direct,table+" canonical-first published contract");
     assert.equal(productionAttempts,1,table+" published contract must avoid a failed legacy probe");
    }
    fieldsChecked+=items.length;
   }
   const account=checked(await run(client,"accounts",f=>request("accounts",{select:f.select("vatra_id"),limit:"10"})),"own account");
   assert.deepEqual(account,[{vatra_id:102}],"Authenticated account read must remain owner-only");
   const feed=checked(await run(client,"feed_posts",f=>request("feed_posts",{select:f.select("id,author_vatra_id,body,shared_post_kind,shared_post_id"),id:"eq."+post})),"visible feed");
   assert.equal(feed.length,1);assert.equal(feed[0].author_vatra_id,101);
   assert.equal(feed[0].body,"Synthetic post");
   const comments=checked(await run(client,"post_comments",f=>request("post_comments",{select:f.select("id,author_vatra_id,parent_comment_id,body"),post_id:"eq."+post})),"visible comments");
   assert.equal(comments.length,1);assert.equal(comments[0].author_vatra_id,101);
   const denied=await request("accounts",{select:canonical?"member_id":"vatra_id"},false);
   assert.ok([401,403].includes(denied.status),"Anonymous access to accounts must remain denied");
   if(canonical)assert.deepEqual({account,feed,comments},baseline,"HTTP payload values and legacy response keys changed");
   else baseline={account,feed,comments};
   console.log("VATRA full-catalog HTTP "+(canonical?"canonical":"legacy")+": "+grouped.size+" relations, "+fieldsChecked+" readable columns, "+retries+" missing-column retries; authenticated projections/filters, seeded RLS and response keys verified.");
  }catch(error){
   if(started){
    try{
     const output=spawnSync("docker",["logs","--tail","80",container],{encoding:"utf8",timeout:10000});
     const logs=(output.stdout||"")+"\n"+(output.stderr||"");
     console.error(logs.replaceAll(password,"[redacted]").replaceAll(secret,"[redacted]").replaceAll(jwt,"[redacted]"));
    }catch(_){console.error("PostgREST diagnostics unavailable");}
   }
   throw error;
  }finally{await stop();}
 }
 return {verify,stop};
}
