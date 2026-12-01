import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import pg from "pg";
import {createCatalogRestCheck} from "./full-column-catalog-rest.mjs";
const url=new URL(process.env.DATABASE_URL||"postgresql://invalid");
assert.equal(url.hostname,"localhost");
assert.equal(url.port,"5432");
assert.equal(url.username,"postgres");
assert.equal(url.pathname,"/vatra_full_column_ci");
assert.equal(process.env.GITHUB_ACTIONS,"true");
const db=new pg.Client({connectionString:url.href});
const read=path=>readFile("_development/"+path,"utf8");
const manifests=await Promise.all(["content-social","member-identity"].map(n=>read("docs/"+n+"-column-batch-manifest.json").then(JSON.parse)));
const first=[["marketplace_cases","seller_vatra_id","seller_member-id"],["marketplace_listings","rules_accepted_at","rules_accepted-at"],["marketplace_listings","seller_vatra_id","seller_member-id"],["marketplace_moderation-history","seller_vatra_id","seller_member-id"],["marketplace_suspensions","seller_vatra_id","seller_member-id"],["member_blocks","blocked_vatra_id","blocked_member-id"],["member_blocks","blocker_vatra_id","blocker_member-id"],["profile_presence","last_seen_at","last_seen-at"]].map(([relation,from,to])=>({schema:"public",relation,from,to}));
const groups=[first,...manifests.map(m=>m.columns.map(c=>({schema:"public",...c})))];
const names=["market-block-presence","content-social","member-identity"];
assert.deepEqual(groups.map(g=>g.length),[8,30,13]);
const columns=groups.flat();
const quote=s=>'"'+s.replaceAll('"','""')+'"';
const rel=c=>quote(c.schema)+"."+quote(c.relation);
await db.connect();
let rest;
const restFailures=[];
async function checkRest(canonical){
 try{await rest.verify(canonical);}catch(error){restFailures.push(error);console.error("VATRA "+(canonical?"canonical":"legacy")+" HTTP regression: "+error.message);}
}
try{
 assert.equal((await db.query("select current_database() db,current_user as role")).rows[0].db,"vatra_full_column_ci");
 assert.equal((await db.query("select count(*)::int n from pg_class where relnamespace='public'::regnamespace and relkind in ('r','v')")).rows[0].n,0);
 await db.query("create role anon nologin; create role authenticated nologin; create role service_role nologin");
 for(const file of ["tables","routines-a","routines-b","defaults","relations","policies","grants"]){
  await db.query(await read("supabase/column-catalog-ci/"+file+".sql"));
  console.log("VATRA catalog fixture: "+file+" loaded");
 }
 await db.query("set check_function_bodies=on");
 const inventory=await db.query("select count(*)::int n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname=any($1)",[["public","private","admin_private","internal","market_private","scheduler","guest_private","restriction_private","session_api","security_private"]]);
 assert.equal(inventory.rows[0].n,93);
 const relationMetadata=async()=> (await db.query("select c.oid::text as oid,c.relname,c.relrowsecurity,c.relforcerowsecurity,c.relacl::text acl,c.reloptions from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname=any($1) and c.relkind in ('r','v') order by c.oid",[["public","private","admin_private","internal","market_private","scheduler","guest_private","restriction_private","session_api","security_private"]])).rows;
 const baseline=await relationMetadata();
 assert.equal(baseline.length,67);
 async function checkColumn(c,name){
  const result=await db.query("select a.attnum,format_type(a.atttypid,a.atttypmod) type,a.attnotnull,a.attacl::text acl from pg_attribute a where a.attrelid=to_regclass($1) and a.attname=$2 and not a.attisdropped",[rel(c),name]);
  return result.rows[0]||null;
 }
 const alice="10000000-0000-4000-8000-000000000001",bob="10000000-0000-4000-8000-000000000002",post="30000000-0000-4000-8000-000000000001",comment="30000000-0000-4000-8000-000000000002";
 await db.query("insert into private.id_counter(singleton,last_assigned) values(true,100)");
 await db.query("insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values($1,'alice@example.invalid',now(),'{}',$3::jsonb),($2,'bob@example.invalid',now(),'{}',$4::jsonb)",[alice,bob,JSON.stringify({first_name:"Alice",last_name:"Synthetic",gender:"female"}),JSON.stringify({first_name:"Bob",last_name:"Synthetic",gender:"male"})]);
 await db.query("insert into public.profile_preferences(vatra_id) values(101),(102)");
 await db.query("insert into public.feed_posts(id,author_id,author_vatra_id,body) values($1,$2,101,'Synthetic post')",[post,alice]);
 await db.query("insert into public.post_comments(id,post_kind,post_id,author_id,author_vatra_id,body) values($1,'person',$2,$3,101,'Synthetic comment')",[comment,post,alice]);
 await db.query("insert into public.photo_albums(owner_vatra_id,title) values(101,'Synthetic album'); insert into public.stories(author_vatra_id,body,visibility) values(101,'Synthetic story','public'); insert into public.profile_presence(vatra_id) values(101),(102)");
 async function snapshotRows(){
  const tables=(await db.query("select n.nspname schema,c.relname,array_agg(a.attname::text order by a.attnum) cols from pg_class c join pg_namespace n on n.oid=c.relnamespace join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped where n.nspname=any($1) and c.relkind='r' group by 1,2 order by 1,2",[["public","private","admin_private","internal","market_private","scheduler","guest_private","restriction_private","session_api","security_private"]])).rows;
  const out=[];
  for(const t of tables){
   const row="jsonb_build_array("+t.cols.map(quote).join(",")+")";
   const r=await db.query("select coalesce(jsonb_agg(x order by x::text),'[]'::jsonb) rows from (select "+row+" x from "+quote(t.schema)+"."+quote(t.relname)+") v");
   out.push([t.schema,t.relname,r.rows[0].rows]);
  }
  return out;
 }
 const seeded=await snapshotRows();
 async function behavior(canonical){
  const beforeScenario=await snapshotRows();
  const field=(table,old)=>quote(canonical?(columns.find(c=>c.schema==="public"&&c.relation===table&&c.from===old)?.to||old):old);
  const member=field("accounts","vatra_id"),blocker=field("member_blocks","blocker_vatra_id"),blocked=field("member_blocks","blocked_vatra_id");
  const recipient=field("member_notifications","recipient_vatra_id"),actor=field("member_notifications","actor_vatra_id");
  const presence=field("profile_presence","vatra_id");
  const scalar=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0];
  const claims=async(user)=>db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify(user?{sub:user,role:"authenticated"}:{role:"anon"})]);
  await db.query("begin");
  try{
   await claims(null);
   assert.equal(await scalar("select guest_private.active_member(101)"),true);
   assert.equal(await scalar("select guest_private.public_name(101)"),true);
   assert.equal(await scalar("select guest_private.active_member(999)"),false);
   await claims(bob);
   await db.query("set local role authenticated");
   assert.equal(await scalar("select "+member+"::text from public.accounts"),"102");
   assert.equal(await scalar("select count(*)::int from public.feed_posts where id=$1",[post]),1);
   assert.equal(await scalar("select author_vatra_id::text from public.comment_page('person',$1)",[post]),"101");
   assert.equal(await scalar("select author_vatra_id::text from public.\"comment_thread-page\"('person',$1)",[post]),"101");
   await db.query("insert into public.post_likes(post_kind,post_id,liker_id) values('person',$1,$2)",[post,bob]);
   assert.equal(await scalar("select like_count::int from public.\"post_engagement-page\"($1::jsonb)",[JSON.stringify([{kind:"person",id:post}])]),1);
   assert.equal(await scalar("select count(*)::int from public.member_notifications"),0);
   await db.query("reset role");
   assert.equal(await scalar("select count(*)::int from public.member_notifications where "+recipient+"=101 and "+actor+"=102 and kind='post_like'"),1);
   assert.equal(await scalar("select count(*)::int from public.\"post_like-members\" where \"liker_member-id\"=102 and post_id=$1",[post]),1);
   assert.equal(await scalar("select form from public.profile_presence where "+presence+"=102"),"masculine");
   await db.query("set local role authenticated");
   await db.query("insert into public.member_blocks("+blocker+","+blocked+") values(102,101)");
   assert.equal(await scalar("select public.\"has_block-between\"(101)"),true);
   assert.equal(await scalar("select count(*)::int from public.feed_posts where id=$1",[post]),0);
   await db.query("delete from public.member_blocks where "+blocker+"=102 and "+blocked+"=101");
   assert.equal(await scalar("select public.\"has_block-between\"(101)"),false);
   await db.query("reset role");
   await db.query("update auth.users set banned_until=now()+interval '1 day' where id=$1",[bob]);
   assert.equal(await scalar("select security_private.allowed()"),false);
   await db.query("set local role authenticated");
   assert.equal(await scalar("select count(*)::int from public.feed_posts where id=$1",[post]),0);
   await db.query("reset role");
   await db.query("update auth.users set banned_until=null where id=$1",[bob]);
   assert.equal(await scalar("select security_private.allowed()"),true);
  }finally{await db.query("rollback");}
  assert.deepEqual(await snapshotRows(),beforeScenario,"Synthetic scenario did not roll back");
  console.log("VATRA seeded behavior: "+(canonical?"canonical":"legacy")+" registration, guest identity, comments, like/notification, presence, block and ban passed");
 }
 await behavior(false);
 rest=await createCatalogRestCheck(db,url,columns,bob,post);
 await checkRest(false);
 const start=new Map();
 const originalRoutines=(await db.query("select oid::text,md5(prosrc) hash,to_jsonb(p)-'prosrc' metadata from pg_proc p where p.pronamespace in (select oid from pg_namespace where nspname=any($1)) order by p.oid",[["public","private","admin_private","internal","market_private","scheduler","guest_private","restriction_private","session_api","security_private"]])).rows;
 for(const c of columns){const key=rel(c)+"."+c.from;const old=await checkColumn(c,c.from);assert.ok(old,key+" missing");assert.equal(await checkColumn(c,c.to),null,key+" collision");start.set(key,old);}
 for(let i=0;i<groups.length;i++){
  await db.query("begin");
  try{
   await db.query(await read("supabase/"+names[i]+"-column-batch-candidate.sql"));
   await db.query("commit");
  }catch(error){await db.query("rollback");throw new Error(names[i]+" migration: "+error.message,{cause:error});}
  for(const c of groups[i]){const key=rel(c)+"."+c.from;assert.equal(await checkColumn(c,c.from),null,key+" legacy exists");assert.deepEqual(await checkColumn(c,c.to),start.get(key),key+" metadata changed");}
  assert.deepEqual(await relationMetadata(),baseline,"Table/view security metadata changed");
  console.log("VATRA sequential migration: "+names[i]+" "+groups[i].length+" fields passed");
 }
 const invalid=await db.query("select count(*)::int n from pg_index where not indisvalid");
 const unvalidated=await db.query("select count(*)::int n from pg_constraint where contype='f' and not convalidated");
 assert.equal(invalid.rows[0].n,0);assert.equal(unvalidated.rows[0].n,0);
 const proof=JSON.parse(await read("docs/bulk-column-source-preflight.json"));
 const finalHashes=new Map(proof.routines.map(r=>[r.sig,r.target_hash]));
 for(const [sig,hash] of finalHashes){const r=await db.query("select md5(prosrc) hash from pg_proc where oid=to_regprocedure($1)",[sig]);assert.equal(r.rows[0]?.hash,hash,sig);}
 assert.deepEqual(await snapshotRows(),seeded,"51 renames changed seeded row values");
 await behavior(true);
 await checkRest(true);
 // Test exact all-or-nothing rollback and reapply, without touching any live data.
 const rollback=await read("supabase/full-column-batch-rollback.sql");
 const assertLegacy=async()=>{
  for(const c of columns){assert.deepEqual(await checkColumn(c,c.from),start.get(rel(c)+"."+c.from));assert.equal(await checkColumn(c,c.to),null);}
  assert.deepEqual(await relationMetadata(),baseline);
  assert.deepEqual(await snapshotRows(),seeded);
  const routines=(await db.query("select oid::text,md5(prosrc) hash,to_jsonb(p)-'prosrc' metadata from pg_proc p where p.pronamespace in (select oid from pg_namespace where nspname=any($1)) order by p.oid",[["public","private","admin_private","internal","market_private","scheduler","guest_private","restriction_private","session_api","security_private"]])).rows;
  assert.deepEqual(routines,originalRoutines,"Rollback must restore exact routine source and metadata");
 };
 await db.query("begin");
 try{await db.query(rollback);await db.query("commit");}catch(error){await db.query("rollback");throw error;}
 await assertLegacy();await behavior(false);
 await db.query("begin");
 try{await assert.rejects(db.query(rollback),/Rollback column state drift/);}finally{await db.query("rollback");}
 await assertLegacy();
 await db.query("begin");
 try{for(const name of names)await db.query(await read("supabase/"+name+"-column-batch-candidate.sql"));await db.query("commit");}catch(error){await db.query("rollback");throw error;}
 for(const c of columns){assert.equal(await checkColumn(c,c.from),null);assert.deepEqual(await checkColumn(c,c.to),start.get(rel(c)+"."+c.from));}
 for(const [sig,hash] of finalHashes){const r=await db.query("select md5(prosrc) hash from pg_proc where oid=to_regprocedure($1)",[sig]);assert.equal(r.rows[0]?.hash,hash,sig);}
 assert.deepEqual(await relationMetadata(),baseline);assert.deepEqual(await snapshotRows(),seeded);await behavior(true);
 console.log("VATRA all 51 columns and 41 distinct routines: exact guarded rollback, repeated-rollback rejection, atomic three-batch reapply and row preservation verified.");
 console.log("VATRA catalog-backed 51-column sequential migration, final routine hashes and seeded row preservation passed; synthetic managed services.");

 // Exercise the exact two applied production session consolidations in the same disposable catalog.
 // Only the synthetic fixture grants were ordered differently than the live ACL arrays.
 for(const sig of ['my_sessions()','"my_sessions-v2"()','"my_sessions-v3"()','"register_browser-session"(uuid,uuid)','"revoke_browser-sessions"(uuid)','revoke_session(uuid)']){
  await db.query("revoke execute on function public."+sig+" from authenticated,service_role");
  await db.query("grant execute on function public."+sig+" to service_role");
  await db.query("grant execute on function public."+sig+" to authenticated");
 }
 await db.query("create schema cron; create table cron.job(command text)");
 const sessionIds=Array.from({length:6},(_,i)=>"20000000-0000-4000-8000-00000000000"+(i+1));
 const [current,same,other,sibling,foreign,expired]=sessionIds;
 const key="40000000-0000-4000-8000-000000000001",otherKey="40000000-0000-4000-8000-000000000002";
 for(const id of sessionIds)await db.query("insert into auth.sessions(id,user_id,created_at,user_agent,not_after) values($1::uuid,$2::uuid,now(),'Synthetic browser',case when $1::uuid=$3::uuid then now()-interval '1 hour' else null end)",[id,id===foreign?bob:alice,expired]);
 await db.query("insert into session_api.browser_sessions(session_id,browser_key) values($1,$2),($3,$4),($5,$4),($6,$4)",[same,key,other,otherKey,sibling,foreign]);
 const sessionRows=async()=> (await db.query("select id::text,user_id::text from auth.sessions order by id")).rows;
 const sessionsBefore=await sessionRows();
 const allBefore=await snapshotRows();
 const migrations=["session-list-consolidation","session-management-consolidation"];
 for(const name of migrations)await db.query(await read("supabase/"+name+".sql"));
 assert.deepEqual(await sessionRows(),sessionsBefore,"Migration must not revoke any session");
 assert.deepEqual(await snapshotRows(),allBefore,"Migration must not change application rows");
 for(const sig of ['public."my_sessions-v2"()','public.vatra_my_sessions()','public.vatra_my_sessions_v2()','session_api.my_sessions_v2()','session_api.my_sessions_v3()','public.revoke_session(uuid)','session_api.revoke_session(uuid)','public.vatra_revoke_session(uuid)']){
  assert.equal((await db.query("select to_regprocedure($1)::text sig",[sig])).rows[0].sig,null,sig);
 }
 async function sessionBehavior(aliasesRetired=false){
  await db.query("begin");
  const scalar=async(sql,params=[])=>Object.values((await db.query(sql,params)).rows[0])[0];
  const claims=async(user,id)=>db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({role:"authenticated",sub:user,session_id:id})]);
  try{
   await claims(alice,current);await db.query("set local role authenticated");
   assert.equal(await scalar('select public."register_browser-session"($1,$2)',[current,key]),true);
   assert.equal(await scalar('select public."register_browser-session"($1,$2)',[foreign,key]),false);
   const grouped=(await db.query("select * from public.my_sessions()")).rows;
   assert.equal(grouped.length,2);assert.ok(grouped.some(x=>x.session_id===current&&x.current_session&&x.session_count===2));
   if(!aliasesRetired){
   assert.deepEqual((await db.query('select * from public."my_sessions-v3"()')).rows,grouped);
   assert.deepEqual((await db.query("select * from public.vatra_my_sessions_v3()")).rows,grouped);
   }else{
    for(const signature of ['public."my_sessions-v3"()','public.vatra_my_sessions_v3()']){
     assert.equal(await scalar("select to_regprocedure($1)::text",[signature]),null);
    }
   }
   for(const id of [current,same,foreign,expired])assert.equal(await scalar('select public."revoke_browser-sessions"($1)',[id]),false);
   assert.equal(await scalar('select public."revoke_browser-sessions"($1)',[other]),true);
   assert.equal(await scalar('select public."revoke_browser-sessions"($1)',[other]),false);
   await claims(alice,expired);assert.equal(await scalar("select count(*)::int from public.my_sessions()"),0);
   await claims(bob,foreign);assert.equal(await scalar("select count(*)::int from public.my_sessions()"),1);
   await db.query("reset role");assert.deepEqual((await sessionRows()).map(x=>x.id),[current,same,foreign,expired].sort());
   await db.query("set local role anon");await db.query("savepoint deny_anon");
   await assert.rejects(db.query("select * from public.my_sessions()"),e=>e.code==="42501");
   await db.query("rollback to savepoint deny_anon");
  }finally{await db.query("rollback");}
  assert.deepEqual(await sessionRows(),sessionsBefore,"Synthetic revocation scenario must roll back");
  assert.deepEqual(await snapshotRows(),allBefore);
 }
 await sessionBehavior();
 for(const name of [...migrations].reverse())await db.query(await read("supabase/"+name+"-rollback.sql"));
 assert.deepEqual(await sessionRows(),sessionsBefore);
 assert.deepEqual(await snapshotRows(),allBefore);
 assert.equal((await db.query("select count(*)::int n from pg_proc where oid in (to_regprocedure('session_api.my_sessions_v2()'),to_regprocedure('session_api.my_sessions_v3()'),to_regprocedure('session_api.revoke_session(uuid)'))")).rows[0].n,3);
 // The rollback grants reproduce the same privileges; reorder the canonical arrays for the guarded reapply.
 for(const sig of ['my_sessions()','"my_sessions-v2"()','"my_sessions-v3"()','revoke_session(uuid)']){
  await db.query("revoke execute on function public."+sig+" from authenticated,service_role");
  await db.query("grant execute on function public."+sig+" to service_role");
  await db.query("grant execute on function public."+sig+" to authenticated");
 }
 for(const name of migrations)await db.query(await read("supabase/"+name+".sql"));
 await sessionBehavior();
 console.log("VATRA applied session migrations: grouped listing, registration, own/foreign/current/expired protection, revocation, anonymous denial, exact data preservation, rollback and reapply passed.");


 // Exact compatibility alias retirement is a separate post-release operation.
 const aliasManifest=JSON.parse(await read("docs/final-alias-retirement-manifest.json"));
 assert.equal(aliasManifest.views.length,11);assert.equal(aliasManifest.functions.length,5);
 const sqlLiteral=s=>s==null?"NULL":"'"+s.replaceAll("'","''")+"'";
 const aliasNames=new Set(aliasManifest.views.map(v=>v.name));
 // The catalog fixture omits object comments; restore only captured public alias descriptions.
 for(const v of aliasManifest.views)await db.query("comment on view public."+quote(v.name)+" is "+sqlLiteral(v.description));
 for(const f of aliasManifest.functions)await db.query("comment on function "+f.signature+" is "+sqlLiteral(f.description));
 async function aliasState(){
  const views=[],functions=[];
  for(const v of aliasManifest.views){
   const r=(await db.query("select pg_get_viewdef(c.oid,false) definition,c.reloptions,obj_description(c.oid,'pg_class') description,(select jsonb_agg(x::text order by x::text) from aclexplode(c.relacl) x) acl from pg_class c where c.oid=to_regclass($1)",["public."+quote(v.name)])).rows[0];
   views.push(r??null);
  }
  for(const f of aliasManifest.functions){
   const r=(await db.query("select pg_get_functiondef(p.oid) definition,obj_description(p.oid,'pg_proc') description,(select jsonb_agg(x::text order by x::text) from aclexplode(p.proacl) x) acl from pg_proc p where p.oid=to_regprocedure($1)",[f.signature])).rows[0];
   functions.push(r??null);
  }
  return {views,functions};
 }
 const aliasesBefore=await aliasState();
 assert.ok(aliasesBefore.views.every(Boolean)&&aliasesBefore.functions.every(Boolean));
 const relationsBeforeRetirement=await relationMetadata();
 const aliasForward=await read("supabase/final-alias-retirement-candidate.sql");
 const aliasRollback=await read("supabase/final-alias-retirement-rollback.sql");
 async function aliasTransaction(sql){await db.query("begin");try{await db.query(sql);await db.query("commit");}catch(error){await db.query("rollback");throw error;}}
 // A dependent object must abort the whole removal; no CASCADE.
 await db.query("create view public.synthetic_alias_dependency as select * from public.album_photo_likes");
 await db.query("begin");
 try{await assert.rejects(db.query(aliasForward),/Unreviewed alias reference|dependent objects/);}finally{await db.query("rollback");}
 assert.deepEqual(await aliasState(),aliasesBefore);
 await db.query("drop view public.synthetic_alias_dependency");
 await aliasTransaction(aliasForward);
 assert.deepEqual(await aliasState(),{views:Array(11).fill(null),functions:Array(5).fill(null)});
 assert.deepEqual(await relationMetadata(),relationsBeforeRetirement.filter(r=>!aliasNames.has(r.relname)));
 assert.deepEqual(await snapshotRows(),allBefore);
 await behavior(true);await sessionBehavior(true);
 await aliasTransaction(aliasRollback);
 assert.deepEqual(await aliasState(),aliasesBefore,"Exact alias definitions, grants and descriptions must survive rollback");
 assert.deepEqual(await snapshotRows(),allBefore);
 await aliasTransaction(aliasForward);
 assert.deepEqual(await aliasState(),{views:Array(11).fill(null),functions:Array(5).fill(null)});
 assert.deepEqual(await snapshotRows(),allBefore);
 assert.deepEqual(await sessionRows(),sessionsBefore);
 await behavior(true);await sessionBehavior(true);
 console.log("VATRA final alias candidate: 11 views and 5 RPCs removed, dependent-object rejection, exact rollback/reapply, canonical behavior and row/session preservation passed.");

 if(restFailures.length)throw new AggregateError(restFailures,"HTTP regression remains unresolved; SQL and session checks above ran independently");
}finally{try{await rest?.stop();}finally{await db.end();}}
