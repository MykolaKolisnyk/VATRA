import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import pg from "pg";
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
 const start=new Map();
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
 console.log("VATRA catalog-backed 51-column sequential migration and final routine hashes passed; synthetic managed services, empty application schema.");
}finally{await db.end();}
