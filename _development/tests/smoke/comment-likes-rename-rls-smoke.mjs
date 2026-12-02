/* CI-only fixture: comment like naming, counts and notification dispatch. */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {randomUUID} from "node:crypto";
import pg from "pg";
const url=new URL(process.env.DATABASE_URL||"postgresql://invalid");
assert.equal(url.hostname,"localhost");assert.equal(url.port,"5432");assert.equal(url.pathname,"/comment_likes_rename_ci");assert.equal(url.username,"vatra_test");assert.equal(process.env.GITHUB_ACTIONS,"true");
const db=new pg.Client({connectionString:url.href});await db.connect();
const q=(sql,params=[])=>db.query(sql,params);
const rows=async(sql,params=[]) => (await q(sql,params)).rows;
const alice=randomUUID(),bob=randomUUID(),post=randomUUID(),avatarComment=randomUUID(),postComment=randomUUID(),hiddenAvatar=randomUUID(),hiddenPost=randomUUID();
const root=()=>q("reset role");
const as=async(user,active=true)=>{
 await root();await q("set role authenticated");
 await q("select set_config('request.jwt.claim.sub',$1,false),set_config('test.account_active',$2,false)",[user,active?"yes":"no"]);
};
const reject=async(sql,params,code)=>{
 await q("savepoint expected_denial");
 try{await assert.rejects(q(sql,params),e=>e.code===code);}
 finally{await q("rollback to savepoint expected_denial");await q("release savepoint expected_denial");}
};
try{
 await q("begin");
 await q(await readFile("_development/supabase/comment-likes-rename-ci-fixture.sql","utf8"));
 await q("insert into auth.users values($1),($2)",[alice,bob]);
 await q("insert into public.accounts values($1,1),($2,2)",[alice,bob]);
 await q("insert into public.avatar_comments(id,author_vatra_id,owner_vatra_id,avatar_path,body,fixture_private) values($1,1,1,'fixture-avatar','public comment',false),($2,1,1,'fixture-avatar','private comment',true)",[avatarComment,hiddenAvatar]);
 await q("insert into public.post_comments(id,author_vatra_id,post_kind,post_id,body,fixture_private) values($1,1,'person',$3,'public comment',false),($2,1,'person',$3,'private comment',true)",[postComment,hiddenPost,post]);
 const identity=await rows("select 'public.avatar_comment_likes'::regclass::oid avatar,'public.post_comment_likes'::regclass::oid post");
 await q(await readFile("_development/supabase/comment-likes-rename-candidate.sql","utf8"));
 assert.deepEqual(await rows(`select 'public."avatar_comment-likes"'::regclass::oid avatar,'public."post_comment-likes"'::regclass::oid post`),identity);
 const targets=[
  {old:"public.avatar_comment_likes",canonical:'public."avatar_comment-likes"',id:avatarComment,hidden:hiddenAvatar,event:"avatar_comment_like",kind:"avatar_comment_like"},
  {old:"public.post_comment_likes",canonical:'public."post_comment-likes"',id:postComment,hidden:hiddenPost,event:"post_comment_like",kind:"comment_like"}
 ];
 for(const t of targets){
  await as(bob);
  const inserted=(await rows("insert into "+t.old+"(comment_id) values($1) returning liker_id,created_at",[t.id]))[0];
  assert.equal(inserted.liker_id,bob);assert.ok(inserted.created_at);
  assert.equal((await rows("select count(*)::int n from "+t.canonical+" where comment_id=$1",[t.id]))[0].n,1);
  await reject("insert into "+t.canonical+"(comment_id,liker_id) values($1,$2)",[t.id,bob],"23505");
  await reject("insert into "+t.old+"(comment_id,liker_id) values($1,$2)",[t.id,alice],"42501");
  await reject("insert into "+t.canonical+"(comment_id) values($1)",[t.hidden],"42501");
  await root();
  const expectedKey=t.event+":"+t.id+":"+bob;
  assert.deepEqual(await rows("select recipient_vatra_id::int recipient,actor_vatra_id::int actor,kind,event_key from public.member_notifications where event_key=$1",[expectedKey]),[{recipient:1,actor:2,kind:t.kind,event_key:expectedKey}]);
  await as(alice);
  assert.equal((await q("delete from "+t.old+" where comment_id=$1 and liker_id=$2",[t.id,bob])).rowCount,0);
  // Self reactions must not generate notifications.
  await q("insert into "+t.canonical+"(comment_id) values($1)",[t.id]);
  await q("delete from "+t.canonical+" where comment_id=$1 and liker_id=$2",[t.id,alice]);
  await root();
  assert.equal((await rows("select count(*)::int n from public.member_notifications where target_id=$1",[t.id]))[0].n,1);
  await as(bob,false);
  assert.equal((await rows("select count(*)::int n from "+t.old+" where comment_id=$1",[t.id]))[0].n,0);
  assert.equal((await q("delete from "+t.canonical+" where comment_id=$1",[t.id])).rowCount,0);
  await as(bob);
  assert.equal((await q("delete from "+t.canonical+" where comment_id=$1 returning comment_id",[t.id])).rowCount,1);
  await q("insert into "+t.canonical+"(comment_id) values($1)",[t.id]);
  await root();
  assert.equal((await rows("select count(*)::int n from public.member_notifications where event_key=$1",[expectedKey]))[0].n,1);
 }
 await as(bob);
 assert.equal((await rows('select likes::int n from public."avatar_comment-page"(1,\'fixture-avatar\') where id=$1',[avatarComment]))[0].n,1);
 assert.equal((await rows("select likes::int n from public.comment_page('person',$1) where id=$2",[post,postComment]))[0].n,1);
 assert.equal((await rows('select likes::int n from public."comment_thread-page"(\'person\',$1) where id=$2',[post,postComment]))[0].n,1);
 for(const t of targets){assert.equal((await q("delete from "+t.old+" where comment_id=$1 returning comment_id",[t.id])).rowCount,1);}
 await root();await q("set role anon");
 for(const t of targets){await reject("select * from "+t.old,[],"42501");await reject("select * from "+t.canonical,[],"42501");}
 await root();
 console.log("VATRA comment likes rename: OIDs, defaults, duplicate/ownership/active-account denials, three RPC counts, notification dispatch and deduplication passed.");
}finally{try{await q("rollback");}finally{await db.end();}}
