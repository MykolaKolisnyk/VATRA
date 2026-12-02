import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import pg from "pg";
const source=new URL(process.env.DATABASE_URL||"");
if(!["localhost","127.0.0.1"].includes(source.hostname)||source.pathname!=="/postgres"||source.username!=="vatra_test")throw Error("Disposable CI database only");
const target=new URL(source);target.pathname="/link_preview_ci";
const admin=new pg.Client({connectionString:source.href});
await admin.connect();try{await admin.query("CREATE DATABASE link_preview_ci");}finally{await admin.end();}
const db=new pg.Client({connectionString:target.href});await db.connect();
const a="00000000-0000-4000-8000-000000000001",b="00000000-0000-4000-8000-000000000002";
const url="HTTPS://EXAMPLE.COM/news";
const thumbnail="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/qcAAAAASUVORK5CYII=";
const preview={url,domain:"example.com",title:"Publisher title",description:"Description",thumbnail};
const dismissed={url,dismissed:true};
const same=async()=>await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('vatra_test.member_id','1',false)",[a]);
try{
 await db.query(await readFile("_development/supabase/link-preview-ci-fixture.sql","utf8"));
 const before=(await db.query("select md5(pg_get_functiondef('scheduler.\"publish_due-posts\"()'::regprocedure)) as hash")).rows[0].hash;
 assert.equal(before,"b90beb7413bf3c271ccb755564f02f2e","Fixture must reproduce production-reviewed scheduler definition");
 const preflight=await readFile("_development/supabase/link-preview-release-preflight.sql","utf8");
 const ready=(await db.query(preflight)).rows;
 assert.ok(ready.length>=20&&ready.every(x=>x.ok===true),JSON.stringify(ready.filter(x=>!x.ok)));
 const postflight=await readFile("_development/supabase/link-preview-release-postflight.sql","utf8");
 const notInstalled=(await db.query(postflight)).rows;
 assert.ok(notInstalled.some(x=>!x.ok&&x.name==="nullable JSONB preview: feed_posts"));
 await db.query(await readFile("_development/supabase/link-preview-staged.sql","utf8"));
 const installed=(await db.query(postflight)).rows;
 assert.equal(installed.length,20);
 assert.ok(installed.every(x=>x.ok===true),JSON.stringify(installed.filter(x=>!x.ok)));
 // Simulate privilege and trigger drift only in the disposable database.
 await db.query("begin");
 try{
  await db.query("grant update(link_preview) on public.community_posts to authenticated");
  await db.query("alter table public.feed_posts disable trigger clear_stale_link_preview");
  const drift=(await db.query(postflight)).rows;
  assert.deepEqual(drift.filter(x=>!x.ok).map(x=>x.name).sort(),["community update remains restricted","enabled stale-preview trigger: feed_posts"]);
 }finally{await db.query("rollback");}
 assert.ok((await db.query(postflight)).rows.every(x=>x.ok===true),"Reverted drift restores the catalog contract");
 const applied=(await db.query(preflight)).rows;
 assert.ok(applied.some(x=>!x.ok&&x.name==="preview columns absent"),"Preflight must detect already installed schema");
 await db.query("insert into public.accounts values ($1,1),($2,2)",[a,b]);
 await db.query("insert into public.account_states values (2,'blocked',null)");
 const old=(await db.query("insert into public.feed_posts(author_id,body) values ($1,'Legacy post') returning link_preview",[a])).rows[0];
 assert.equal(old.link_preview,null);
 await db.query("set role authenticated");await same();
 for(const table of ["feed_posts"]){
  const created=(await db.query('insert into public.'+table+'(author_id,body,link_preview) values ($1,$2,$3) returning id,link_preview',[a,"Read "+url,preview])).rows[0];
  assert.deepEqual(created.link_preview,preview);
  const updated=(await db.query('update public.'+table+' set body=$1 where id=$2 returning link_preview',["Updated text "+url,created.id])).rows[0];
  assert.deepEqual(updated.link_preview,preview,"Unchanged link remains valid after text edit");
  await assert.rejects(db.query('update public.'+table+' set link_preview=$1 where id=$2',[{...preview,title:"x".repeat(201)},created.id]),e=>e.code==="23514");
  await assert.rejects(db.query('update public.'+table+' set link_preview=$1 where id=$2',[{...preview,image:"https://other.example/x"},created.id]),e=>e.code==="23514");
  for(const bad of ["https://other.example/x","iVBORw0KGgo"+"A".repeat(10913),"iVBORw0KGgo"+"A".repeat(10917),null])await assert.rejects(db.query('update public.'+table+' set link_preview=$1 where id=$2',[{...preview,thumbnail:bad},created.id]),e=>e.code==="23514");
  await assert.rejects(db.query('update public.'+table+' set link_preview=$1 where id=$2',[{...preview,url:"https://other.example/x"},created.id]),e=>e.code==="23514");
  assert.deepEqual((await db.query('update public.'+table+' set link_preview=$1 where id=$2 returning link_preview',[dismissed,created.id])).rows[0].link_preview,dismissed);
  assert.equal((await db.query('update public.'+table+' set body=$1 where id=$2 returning link_preview',["No link",created.id])).rows[0].link_preview,null);
  await assert.rejects(db.query('insert into public.'+table+'(author_id,body,link_preview) values ($1,$2,$3)',[b,url,preview]),e=>e.code==="42501");
 }
 const community=(await db.query('insert into public.community_posts("author_member-id",body,link_preview) values (1,$1,$2) returning id,link_preview',[url,preview])).rows[0];
 assert.deepEqual(community.link_preview,preview);
 await assert.rejects(db.query('update public.community_posts set link_preview=$1 where id=$2',[dismissed,community.id]),e=>e.code==="42501");
 await assert.rejects(db.query('insert into public.community_posts("author_member-id",body,link_preview) values (2,$1,$2)',[url,preview]),e=>e.code==="42501");
 await assert.rejects(db.query('insert into public.community_posts("author_member-id",body,link_preview) values (1,$1,$2)',[url,{...preview,title:"x".repeat(201)}]),e=>e.code==="23514");
 assert.deepEqual((await db.query('insert into public.community_posts("author_member-id",body,link_preview) values (1,$1,$2) returning link_preview',[url,dismissed])).rows[0].link_preview,dismissed);
 await db.query('insert into public."scheduled_feed-posts"(author_id,"author_member-id",body,visibility,media_items,poll,publish_at,link_preview) values ($1,1,$2,\'friends\',\'[]\',null,now()-interval \'1 minute\',$3),($1,1,$2,\'public\',\'[]\',null,now()-interval \'1 minute\',$4)',[a,url,preview,dismissed]);
 await db.query("reset role");
 await db.query('insert into public."scheduled_feed-posts"(author_id,"author_member-id",body,publish_at,link_preview) values ($1,2,$2,now()-interval \'1 minute\',$3)',[b,url,preview]);
 assert.equal((await db.query('select scheduler."publish_due-posts"() as count')).rows[0].count,2);
 const published=(await db.query('select s.status,s.link_preview,p.link_preview as published_preview,p.visibility from public."scheduled_feed-posts" s left join public.feed_posts p on p.id=s."published_post-id" order by s.status')).rows;
 assert.equal(published.filter(x=>x.status==="published").length,2);
 for(const row of published.filter(x=>x.status==="published"))assert.deepEqual(row.published_preview,row.link_preview);
 assert.equal(published.find(x=>x.status==="failed").published_preview,null);
 await db.query("set role authenticated");await db.query("select set_config('request.jwt.claim.sub',$1,false)",[b]);
 assert.equal((await db.query("select count(*)::int as n from public.feed_posts where link_preview is not null")).rows[0].n,0);
 await db.query("select set_config('vatra_test.member_id','2',false)");
 assert.equal((await db.query("select count(*)::int as n from public.community_posts")).rows[0].n,0);
 await db.query("reset role");
 console.log("VATRA link preview SQL: constraints, legacy posts, owner isolation, edit cleanup, scheduled publication and blocked-author gate passed.");
}finally{await db.end();}
