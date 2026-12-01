import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import pg from "pg";
const url=new URL(process.env.DATABASE_URL||"postgresql://invalid");
assert.equal(process.env.GITHUB_ACTIONS,"true");
assert.equal(url.hostname,"localhost");
assert.equal(url.username,"postgres");
assert.equal(url.port,"5432");
assert.equal(url.pathname,"/vatra_storage_policy_ci");
const db=new pg.Client({connectionString:url.href});
const read=p=>readFile("_development/"+p,"utf8");
const quote=s=>'"'+s.replaceAll('"','""')+'"';
await db.connect();
try{
 assert.equal((await db.query("select current_database() db")).rows[0].db,"vatra_storage_policy_ci");
 assert.equal((await db.query("select to_regnamespace('storage') is null empty")).rows[0].empty,true);
 await db.query("create role anon nologin; create role authenticated nologin; create role service_role nologin");
 for(const name of ["tables","routines-a","routines-b","defaults","relations","policies","grants"])await db.query(await read("supabase/column-catalog-ci/"+name+".sql"));
 const forward=await read("supabase/storage-policy-name-batch-candidate.sql"),rollback=await read("supabase/storage-policy-name-batch-rollback.sql");
 const plan=[...forward.matchAll(/^ \('([^']+)','([^']+)','(?:PERMISSIVE|RESTRICTIVE)'/gm)].map(m=>[m[1],m[2]]);
 assert.equal(plan.length,35);assert.equal(new Set(plan.map(r=>r[1])).size,35);
 const state=async()=> (await db.query("select to_jsonb(p) metadata from pg_policy p where polrelid='storage.objects'::regclass order by p.oid")).rows.map(r=>r.metadata);
 const table=async()=> (await db.query("select to_jsonb(c) metadata from pg_class c where oid='storage.objects'::regclass")).rows[0].metadata;
 const rows=async()=> (await db.query("select to_jsonb(o) row from storage.objects o order by id")).rows;
 await db.query("insert into storage.objects(bucket_id,name) values ('avatars','101/avatar/synthetic.webp'),('covers','101/cover/synthetic.webp'),('album-photos','101/albums/synthetic.webp')");
 const before=await state(),tableBefore=await table(),rowsBefore=await rows();
 assert.equal(before.length,35);
 const renamed=before.map(p=>({...p,polname:plan.find(r=>r[0]===p.polname)?.[1]}));
 assert.ok(renamed.every(p=>p.polname));
 async function transaction(sql){await db.query("begin");try{await db.query(sql);await db.query("commit");}catch(error){await db.query("rollback");throw error;}}
 async function reject(sql,pattern){await db.query("begin");try{await assert.rejects(db.query(sql),pattern);}finally{await db.query("rollback");}}
 await reject("set local role authenticated; "+forward,/Storage owner required|permission denied/);
 assert.deepEqual(await state(),before);
 // Name collision: rename only one original policy before testing atomic rejection.
 await db.query("begin");
 try{
  await db.query("alter policy "+quote(plan[1][0])+" on storage.objects rename to "+quote(plan[0][1]));
  const drift=await state();
  await db.query("savepoint collision");
  await assert.rejects(db.query(forward),/Storage policy name collision|query returned no rows/);
  await db.query("rollback to savepoint collision");
  assert.deepEqual(await state(),drift);
 }finally{await db.query("rollback");}
 async function visible(){
  await db.query("begin");
  try{await db.query("set local role anon; set local jit=off; set local statement_timeout='10s'");return (await db.query("select bucket_id,name from storage.objects order by bucket_id,name")).rows;}
  finally{await db.query("rollback");}
 }
 // Fixture's anon role has no direct table grant by default. Test public policy semantics with
 // a synthetic grant only on this disposable DB, preserving the exact policy definitions.
 await db.query("grant select on storage.objects to anon");
 const accessTable=await table(),visibleBefore=await visible();
 assert.deepEqual(visibleBefore.map(r=>r.bucket_id),["avatars","covers"]);
 await transaction(forward);
 assert.deepEqual(await state(),renamed);
 assert.deepEqual(await table(),accessTable);assert.deepEqual(await rows(),rowsBefore);assert.deepEqual(await visible(),visibleBefore);
 await reject(forward,/query returned no rows|Storage policy name collision/);
 assert.deepEqual(await state(),renamed);
 await transaction(rollback);
 assert.deepEqual(await state(),before);assert.deepEqual(await table(),accessTable);assert.deepEqual(await rows(),rowsBefore);assert.deepEqual(await visible(),visibleBefore);
 await transaction(forward);
 assert.deepEqual(await state(),renamed);assert.deepEqual(await visible(),visibleBefore);assert.deepEqual(await rows(),rowsBefore);
 await transaction(rollback);
 await db.query("revoke select on storage.objects from anon");
 assert.deepEqual(await state(),before);assert.deepEqual(await table(),tableBefore);assert.deepEqual(await rows(),rowsBefore);
 console.log("VATRA Storage: 35 exact policy OIDs/predicates/roles, owner denial, collision, repeat rejection, rollback/reapply, unchanged public visibility and rows verified.");
}finally{await db.end();}
