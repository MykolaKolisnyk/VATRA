// Only for the disposable PostgreSQL service in integration CI. No production endpoints.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import pg from "pg";
const read=name=>readFile("_development/supabase/"+name+".sql","utf8");
const removeLine=(s,prefix)=>{
 const matches=s.split("\n").filter(line=>line.startsWith(prefix));
 assert.equal(matches.length,1,"Fixture contract changed: "+prefix);
 return s.replace(matches[0]+"\n","");
};
const [appeals,articleSource,officialSource]=await Promise.all([
 read("vatra-restriction-appeals-ci-fixture"),read("articles-ci-fixture"),read("vatra-official-notifications-ci-fixture")
]);
// Reuse the original fixtures, not duplicate their table definitions.
// The appeal fixture owns shared Auth/accounts/admin objects and identities.
let articles=articleSource;
for(const prefix of ["create schema auth;","create function auth.uid()","create table public.accounts(","insert into public.accounts values "])articles=removeLine(articles,prefix);
articles=removeLine(articles,"create function security_private.allowed()");
articles=articles.replace("create schema security_private;",()=>"create schema security_private;\n"+
 "create function security_private.allowed() returns boolean language sql stable security definer set search_path='' as $$ select coalesce(current_setting('vatra.test.blocked',true),'')<>'yes' and not exists(select 1 from public.account_states s join public.accounts a using(member_id) where a.user_id=auth.uid() and s.state='blocked') $$;");
articles=articles.replace("00000000-0000-0000-0000-000000000002","00000000-0000-4000-8000-000000000002");
assert.ok(articles.includes("as $$ select coalesce")&&articles.includes("s.state=\'blocked\') $$;"),"SQL function dollar quoting must survive fixture assembly");
const start=officialSource.indexOf("create table public.member_directory("),end=officialSource.indexOf("insert into auth.users values");
assert.ok(start>=0&&end>start);
let official=officialSource.slice(start,end);
official=removeLine(official,"create table admin_private.admin_audit(");
official=removeLine(official,"create function admin_private.require_staff()");
official+="\ninsert into public.member_directory select member_id from public.accounts;\n"+
 "insert into public.member_notifications(\"recipient_member-id\",\"actor_member-id\",kind,target_kind,event_key) values(4,1,'post_like','person','combined-legacy');";
const base="postgresql://vatra_test:test_password@127.0.0.1:5432/";
const admin=new pg.Client({connectionString:base+"postgres"});
await admin.connect();
try{await admin.query("CREATE DATABASE combined_release_ci");}finally{await admin.end();}
const db=new pg.Client({connectionString:base+"combined_release_ci"});
await db.connect();
try{
 const execute=async(label,sql)=>{try{await db.query(sql);console.log("Combined "+label+": passed");}catch(error){throw new Error("Combined "+label+" failed ("+(error.code||"unknown")+", position "+(error.position||"unknown")+"): "+error.message,{cause:error});}};
 for(const [label,sql] of [["appeals fixture",appeals],["articles fixture",articles],["notifications fixture",official]])await execute(label,sql);
 for(const name of ["articles-staged","vatra-restriction-appeals-staged","vatra-restriction-password-proof-staged","vatra-official-notifications-staged"])await execute(name,await read(name));
 for(const name of ["articles-release-postflight","restriction-appeals-release-postflight","official-notifications-release-postflight"]){
  const {rows}=await db.query(await read(name));
  assert.ok(rows.length);
  assert.deepEqual(rows.filter(r=>r.ok!==true),[],name);
  console.log("Combined "+name+": "+rows.length+" checks passed");
 }
 await execute("combined release scenario",await read("combined-release-isolated-test"));
 console.log("VATRA: combined migrations, restricted access, appeal review, article visibility and official notification isolation passed.");
}finally{await db.end();}
