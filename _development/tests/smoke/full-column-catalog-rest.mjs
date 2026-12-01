// CI-only HTTP checks for the actual browser contract on the disposable full catalog.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
import {randomBytes,randomUUID,createHmac} from "node:crypto";
import {execFileSync} from "node:child_process";

export async function createCatalogRestCheck(db,url,columns,viewer,post){
 assert.equal(process.env.GITHUB_ACTIONS,"true");
 assert.equal(url.hostname,"localhost");
 assert.equal(url.pathname,"/vatra_full_column_ci");
 assert.equal((await db.query("select current_database() db")).rows[0].db,"vatra_full_column_ci");
 const scope={window:{}};
 await runInNewContext(await readFile("assets/js/column-contract.js","utf8"),scope);
 const {run}=scope.window.VATRA_COLUMN_CONTRACT;
 const secret=randomBytes(48).toString("hex"),password=randomBytes(24).toString("hex");
 const container="vatra-full-column-rest-"+randomUUID(),api="http://127.0.0.1:37658";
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
 assert.ok(grouped.size>=24,"Expected broad browser-facing column coverage");
 assert.ok([...grouped.values()].flat().length>=40,"Expected broad readable column coverage");
 await db.query("create role full_column_rest_authenticator login noinherit password '"+password+"'; grant anon,authenticated to full_column_rest_authenticator");
 let started=false;
 async function request(table,query,authenticated=true){
  const response=await fetch(api+"/"+table+"?"+new URLSearchParams(query),{headers:authenticated?{Authorization:"Bearer "+jwt}:{},signal:AbortSignal.timeout(10000)});
  const data=await response.json();
  return {status:response.status,data:response.ok?data:null,error:response.ok?null:data};
 }
 async function stop(){
  if(started){
   execFileSync("docker",["rm","-f",container],{stdio:"ignore",timeout:15000});
   started=false;
  }
 }
 async function start(canonical){
  assert.equal(started,false);
  execFileSync("docker",["run","--rm","-d","--network","host","--name",container,
   "-e","PGRST_DB_URI=postgresql://full_column_rest_authenticator:"+password+"@127.0.0.1:5432/vatra_full_column_ci",
   "-e","PGRST_DB_SCHEMAS=public","-e","PGRST_DB_ANON_ROLE=anon","-e","PGRST_JWT_SECRET="+secret,
   "-e","PGRST_SERVER_HOST=127.0.0.1","-e","PGRST_SERVER_PORT=37658","postgrest/postgrest:v14.18"],
   {stdio:["ignore","pipe","pipe"],timeout:120000});
  started=true;
  for(let i=0;i<40;i++){
   try{if((await request("accounts",{select:canonical?"member_id":"vatra_id",limit:"0"})).status===200)return;}catch{}
   await new Promise(resolve=>setTimeout(resolve,500));
  }
  throw Error("Full-catalog local PostgREST did not become ready");
 }
 const checked=(r,context)=>{assert.equal(r.status,200,context+": "+JSON.stringify(r.error));return r.data;};
 let baseline;
 async function verify(canonical){
  await start(canonical);
  try{
   let fieldsChecked=0,retries=0;
   for(const [table,items] of grouped){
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
  }finally{await stop();}
 }
 return {verify,stop};
}
