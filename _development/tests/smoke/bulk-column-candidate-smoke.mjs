/* CI-only structural and fail-closed checks for the staged bulk migrations. */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import pg from "pg";
const url=new URL(process.env.DATABASE_URL||"postgresql://invalid");
assert.equal(url.hostname,"localhost");
assert.equal(url.port,"5432");
assert.equal(url.pathname,"/bulk_column_candidate_ci");
assert.equal(url.username,"vatra_test");
assert.equal(process.env.GITHUB_ACTIONS,"true");
const read=path=>readFile("_development/"+path,"utf8");
const proof=JSON.parse(await read("docs/bulk-column-source-preflight.json"));
assert.equal(proof.routines.length,46);
assert.ok(proof.routines.every(r=>r.ok&&/^[a-f0-9]{32}$/.test(r.target_hash)));
assert.equal(new Set(proof.routines.map(r=>r.sig)).size,35);
const db=new pg.Client({connectionString:url.href});
await db.connect();
try{
 for(const [stage,name,tag,columns,routines] of [
  ["content","content-social-column-batch","batch",30,19],
  ["identity","member-identity-column-batch","identity",13,27]
 ]){
  const sql=await read("supabase/"+name+"-candidate.sql");
  const manifest=JSON.parse(await read("docs/"+name+"-manifest.json"));
  assert.equal(manifest.columns.length,columns);
  assert.equal(manifest.routines.length,routines);
  assert.ok(sql.length<40000,"Unexpected repeated or oversized SQL");
  const marker="$"+tag+"$";
  assert.equal(sql.split(marker).length,3,"Exactly one DO body");
  const body=sql.split(marker)[1];
  const rows=sql.split("\n").filter(line=>line.startsWith(" ('"));
  assert.equal(rows.length,columns+routines,"Exact column and routine row count");
  const hashes=new Map(proof.routines.filter(r=>r.stage===stage).map(r=>[r.sig,r.target_hash]));
  assert.equal(hashes.size,routines);
  for(const r of manifest.routines){
   const prefix=" ('"+r.signature+"','"+(r.expectedSourceHash??r.expectedHash)+"','"+hashes.get(r.signature)+"',";
   assert.equal(rows.filter(line=>line.startsWith(prefix)).length,1,"Missing or duplicate source/target guard "+r.signature);
  }
  assert.match(body,/md5\(target\)<>r\.target_hash/);
  await db.query("begin");
  try{
   await db.query("set local check_function_bodies=on");
   await db.query("create function pg_temp.verify_bulk_candidate() returns void language plpgsql as "+marker+body+marker);
   await db.query("rollback");
  }catch(error){await db.query("rollback");throw error;}
  await db.query("begin");
  try{
   await assert.rejects(db.query(sql),error=>stage==="identity"?error.message.includes("Preceding content batch not applied"):error.code==="42P01");
  }finally{await db.query("rollback");}
 }
 const result=await db.query("select count(*)::int n from pg_class where relnamespace='public'::regnamespace and relkind in ('r','v')");
 assert.equal(result.rows[0].n,0,"No application relations created in empty CI database");
 console.log("VATRA bulk candidate: 43 column targets, 46 source/target hash guards, single DO blocks, PL/pgSQL compilation and missing-prerequisite rejection passed. Runtime migration still requires full schema fixture.");
}finally{await db.end();}
