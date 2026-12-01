/* CI-only HTTP contract test using a disposable PostgreSQL database. */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
import {randomUUID,randomBytes,createHmac} from "node:crypto";
import {execFileSync} from "node:child_process";
import pg from "pg";

const url=new URL(process.env.DATABASE_URL||"postgresql://invalid");
assert.equal(url.hostname,"localhost");
assert.equal(url.port,"5432");
assert.equal(url.pathname,"/market_block_presence_ci");
assert.equal(url.username,"vatra_test");
assert.equal(process.env.GITHUB_ACTIONS,"true");
const db=new pg.Client({connectionString:url.href});
await db.connect();
const q=(sql,args=[])=>db.query(sql,args);
const scope={window:{}};
runInNewContext(await readFile("assets/js/column-contract.js","utf8"),scope);
const {run}=scope.window.VATRA_COLUMN_CONTRACT;
const secret=randomBytes(48).toString("hex"),password=randomBytes(24).toString("hex");
const container="vatra-market-column-rest-"+randomUUID(),api="http://127.0.0.1:37657";
const seller={id:randomUUID(),session:randomUUID(),member:101};
const buyer={id:randomUUID(),session:randomUUID(),member:102};
const staff={id:randomUUID(),session:randomUUID(),member:103};
const token=user=>{
 const enc=value=>Buffer.from(JSON.stringify(value)).toString("base64url");
 const input=enc({alg:"HS256",typ:"JWT"})+"."+enc({role:"authenticated",sub:user.id,session_id:user.session,exp:Math.floor(Date.now()/1000)+600});
 return input+"."+createHmac("sha256",secret).update(input).digest("base64url");
};
let started=false;
const request=async(user,table,{method="GET",query={},body,prefer}={})=>{
 const headers={};
 if(user)headers.Authorization="Bearer "+token(user);
 if(body!==undefined)headers["Content-Type"]="application/json";
 if(prefer)headers.Prefer=prefer;
 const search=new URLSearchParams(query).toString();
 const response=await fetch(api+"/"+table+(search?"?"+search:""),{method,headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
 const raw=await response.text();
 let data=null;
 if(raw)data=JSON.parse(raw);
 return {status:response.status,data:response.ok?data:null,error:response.ok?null:data};
};
const checked=(result,status)=>{
 assert.equal(result.status,status,JSON.stringify(result.error));
 return result.data;
};
const start=async()=>{
 execFileSync("docker",["run","--rm","-d","--network","host","--name",container,
 "-e","PGRST_DB_URI=postgresql://market_columns_rest_authenticator:"+password+"@127.0.0.1:5432/market_block_presence_ci",
 "-e","PGRST_DB_SCHEMAS=public","-e","PGRST_DB_ANON_ROLE=anon","-e","PGRST_JWT_SECRET="+secret,
 "-e","PGRST_SERVER_HOST=127.0.0.1","-e","PGRST_SERVER_PORT=37657","postgrest/postgrest:v14.18"],
 {stdio:["ignore","pipe","pipe"],timeout:120000});
 started=true;
 for(let i=0;i<40;i++){
  try{if((await request(seller,"profile_presence",{query:{select:"vatra_id",limit:"0"}})).status===200)return;}catch{}
  await new Promise(resolve=>setTimeout(resolve,500));
 }
 throw Error("Local PostgREST did not become ready");
};
const stop=()=>{
 if(started){
  execFileSync("docker",["rm","-f",container],{stdio:"ignore",timeout:15000});
  started=false;
 }
};
const adapted=async(user,table,operation,expectedAttempts=1)=>{
 let attempts=0;
 const result=await run(user,table,fields=>{attempts++;return operation(fields);});
 assert.equal(attempts,expectedAttempts,table+" attempts: "+JSON.stringify(result.error));
 return result;
};
const listingProjection="id,seller_vatra_id,rules_accepted_at,moderation_status";
const presenceProjection="vatra_id,last_seen_at,form,device_type";
const createListing=(user,attempts=1,member=user.member)=>adapted(user,"marketplace_listings",f=>request(user,"marketplace_listings",{
 method:"POST",query:{select:f.select(listingProjection)},prefer:"return=representation",
 body:f.payload({seller_vatra_id:member,title:"Synthetic listing",description:"Test listing",category:"item",price:25,rules_accepted:true})
}),attempts);
const readListing=(user,id,attempts=1)=>adapted(user,"marketplace_listings",f=>request(user,"marketplace_listings",{
 query:{select:f.select(listingProjection),[f.column("seller_vatra_id")]:"eq.101",id:"eq."+id}
}),attempts);
const upsertPresence=(user,attempts=1,member=user.member)=>adapted(user,"profile_presence",f=>request(user,"profile_presence",{
 method:"POST",query:{on_conflict:"vatra_id",select:"vatra_id"},
 prefer:"resolution=merge-duplicates,return=representation",
 body:f.payload({vatra_id:member,last_seen_at:"2000-01-01T00:00:00Z",form:"neutral",device_type:"desktop"})
}),attempts);
const readPresence=(user,member,attempts=1)=>adapted(user,"profile_presence",f=>request(user,"profile_presence",{
 query:{select:f.select(presenceProjection),vatra_id:"eq."+member}
}),attempts);
const readBlocks=(user,attempts=1)=>adapted(user,"member_blocks",f=>request(user,"member_blocks",{
 query:{select:f.select("blocker_vatra_id,blocked_vatra_id,created_at"),[f.column("blocker_vatra_id")]:"eq."+user.member}
}),attempts);
const writeBlock=(user,other,attempts=1)=>adapted(user,"member_blocks",f=>request(user,"member_blocks",{
 method:"POST",query:{select:f.select("blocker_vatra_id,blocked_vatra_id")},
 prefer:"return=representation",body:f.payload({blocker_vatra_id:user.member,blocked_vatra_id:other})
}),attempts);
const deleteBlock=(user,other)=>adapted(user,"member_blocks",f=>request(user,"member_blocks",{
 method:"DELETE",query:{[f.column("blocker_vatra_id")]:"eq."+user.member,[f.column("blocked_vatra_id")]:"eq."+other},prefer:"return=representation"
}));
const moderate=async id=>{
 await q("begin");
 try{
  await q("set local role authenticated");
  await q("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:staff.id,session_id:staff.session})]);
  const r=await q("select admin_private.mutate('market_moderate',$1,'approved','Synthetic approval') result",[id]);
  assert.equal(r.rows[0].result.ok,true);
  await q("commit");
 }catch(error){await q("rollback");throw error;}
};
const assertListing=item=>{
 assert.ok(item.id&&item.rules_accepted_at);
 assert.equal(Number(item.seller_vatra_id),101);
 assert.ok(!Object.hasOwn(item,"seller_member-id"));
 assert.ok(!Object.hasOwn(item,"rules_accepted-at"));
};
try{
 await q("begin");
 await q(await readFile("_development/supabase/market-block-presence-column-batch-ci-fixture.sql","utf8"));
 await q(await readFile("_development/supabase/admin-session-column-rename-candidate.sql","utf8"));
 for(const user of [seller,buyer,staff]){
  await q("insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values($1,$2,now(),'{\"gender\":\"male\"}')",[user.id,user.id+"@invalid.example"]);
  await q("insert into auth.sessions(id,user_id) values($1,$2)",[user.session,user.id]);
  await q("insert into public.accounts(user_id,vatra_id) values($1,$2)",[user.id,user.member]);
  await q("insert into public.member_directory values($1)",[user.member]);
 }
 await q("insert into admin_private.admin_staff(user_id,role,\"unlocked_session-id\",unlocked_until) values($1,'owner',$2,now()+interval '15 minutes')",[staff.id,staff.session]);
 await q("create role market_columns_rest_authenticator login noinherit password '"+password+"'; grant anon,authenticated to market_columns_rest_authenticator");
 await q("commit");
 await start();
 const first=checked(await createListing(seller),201)[0];
 assertListing(first);
 checked(await upsertPresence(seller),201);
 assert.equal(checked(await readPresence(seller,101),200)[0].form,"masculine");
 assert.deepEqual(checked(await readListing(buyer,first.id),200),[]);
 await moderate(first.id);
 assertListing(checked(await readListing(buyer,first.id),200)[0]);
 assert.deepEqual(checked(await readBlocks(buyer),200),[]);
 const suspensions=user=>adapted(user,"marketplace_suspensions",f=>request(user,"marketplace_suspensions",{query:{select:f.select("seller_vatra_id,reason"),[f.column("seller_vatra_id")]:"eq.101"}}));
 assert.deepEqual(checked(await suspensions(buyer),200),[]);
 stop();

 await q("begin");
 await q(await readFile("_development/supabase/market-block-presence-column-batch-candidate.sql","utf8"));
 await q("commit");
 await start();

 const legacy=await request(seller,"marketplace_listings",{query:{select:"seller_vatra_id"}});
 assert.ok(["42703","PGRST204"].includes(legacy.error?.code),JSON.stringify(legacy));
 const second=checked(await createListing(seller,2),201)[0];
 assertListing(second);
 assertListing(checked(await readListing(seller,second.id),200)[0]);
 assert.equal((await q("select count(*)::int n from public.marketplace_listings")).rows[0].n,2);
 checked(await createListing(seller,1,102),403);
 assert.deepEqual(checked(await readListing(buyer,second.id,2),200),[]);
 await moderate(second.id);
 assertListing(checked(await readListing(buyer,second.id),200)[0]);

 assert.deepEqual(checked(await upsertPresence(seller,2),200),[{vatra_id:101}]);
 assert.deepEqual(checked(await upsertPresence(seller),200),[{vatra_id:101}]);
 const p=checked(await readPresence(seller,101),200)[0];
 assert.equal(p.form,"masculine");
 assert.ok(new Date(p.last_seen_at).getUTCFullYear()>2000);
 assert.equal((await q("select count(*)::int n from public.profile_presence")).rows[0].n,1);
 checked(await upsertPresence(seller,1,102),403);
 assert.equal(checked(await readPresence(buyer,101,2),200).length,1);

 const block=checked(await writeBlock(buyer,101,2),201)[0];
 assert.equal(Number(block.blocked_vatra_id),101);
 assert.equal(Number(block.blocker_vatra_id),102);
 assert.equal(checked(await readBlocks(buyer),200).length,1);
 checked(await writeBlock(buyer,101),409);
 assert.deepEqual(checked(await readListing(buyer,second.id),200),[]);
 assert.deepEqual(checked(await readPresence(buyer,101),200),[]);
 assert.equal(checked(await deleteBlock(buyer,101),200).length,1);
 assert.equal(checked(await readPresence(buyer,101),200).length,1);
 assertListing(checked(await readListing(buyer,second.id),200)[0]);

 const report=checked(await request(buyer,"marketplace_cases",{method:"POST",query:{select:"id,seller_vatra_id:seller_member-id"},prefer:"return=representation",body:{listing_id:second.id,kind:"report",reason:"Synthetic report"}}),201)[0];
 assert.equal(Number(report.seller_vatra_id),101);
 const history=checked(await request(staff,"marketplace_moderation-history",{query:{select:"event,seller_vatra_id:seller_member-id","seller_member-id":"eq.101"}}),200);
 assert.ok(history.some(item=>item.event==="report_submitted"&&Number(item.seller_vatra_id)===101));

 const suspend=checked(await request(staff,"marketplace_suspensions",{method:"POST",prefer:"return=representation",body:{"seller_member-id":101,reason:"Synthetic suspension"}}),201);
 assert.equal(Number(suspend[0]["seller_member-id"]),101);
 let attempts=0;
 const suspension=await run(buyer,"marketplace_suspensions",f=>{attempts++;return request(buyer,"marketplace_suspensions",{query:{select:f.select("seller_vatra_id,reason"),[f.column("seller_vatra_id")]:"eq.101"}});});
 assert.equal(attempts,2);
 checked(suspension,200);
 assert.deepEqual(checked(await readListing(buyer,second.id),200),[]);
 checked(await request(staff,"marketplace_suspensions",{method:"DELETE",query:{"seller_member-id":"eq.101"}}),204);
 assertListing(checked(await readListing(buyer,second.id),200)[0]);
 for(const [table,select] of [["marketplace_listings","seller_member-id"],["profile_presence","last_seen-at"],["member_blocks","blocked_member-id"],["marketplace_cases","seller_member-id"],["marketplace_moderation-history","seller_member-id"],["marketplace_suspensions","seller_member-id"]]){
  checked(await request(null,table,{query:{select}}),401);
 }
 stop();
 await q("begin");
 await q(await readFile("_development/supabase/market-block-presence-column-batch-rollback.sql","utf8"));
 await q("commit");
 await start();
 assertListing(checked(await readListing(seller,second.id,2),200)[0]);
 assert.deepEqual(checked(await upsertPresence(seller,2),200),[{vatra_id:101}]);
 assert.equal(checked(await readPresence(seller,101),200)[0].form,"masculine");
 assert.deepEqual(checked(await readBlocks(buyer,2),200),[]);
 assert.equal((await q("select count(*)::int n from public.marketplace_listings")).rows[0].n,2);
 assert.equal((await q("select count(*)::int n from public.profile_presence")).rows[0].n,1);
 assert.equal((await q("select count(*)::int n from public.marketplace_cases")).rows[0].n,1);
 console.log("VATRA market/block/presence REST: legacy-to-canonical transition, actual HTTP missing-column retries, alias projections, filters, upserts, duplicate/ownership denials, moderation, block visibility and guarded rollback passed (synthetic auth/moderator helpers).");
}finally{
 try{stop();}finally{await db.end();}
}
