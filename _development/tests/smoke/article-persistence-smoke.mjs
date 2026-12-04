import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
import {randomUUID} from "node:crypto";
const window={};
for(const name of ["article-model","article-persistence"])runInNewContext(await readFile("assets/js/"+name+".js","utf8"),{window,crypto:{randomUUID},AbortController,setTimeout,clearTimeout});
const {create,list,removeDraft,loadPublished,convertPost}=window.ARTICLE_PERSISTENCE;
const uid=randomUUID(),other=randomUUID(),post=randomUUID(),rows=new Map(),receipts=new Map(),calls=[];
let failPublish=false,losePublishResponse=false,insertFailure=null,updateFailure=null,alterReceipt=null;
const client={
 from(table){
  assert.equal(table,"article_drafts");
  let op="select",payload,fields,filters=[],orders=[],range;
  const q={
   select(value){fields=value;return q;},insert(value){op="insert";payload=value;return q;},update(value){op="update";payload=value;return q;},delete(){op="delete";return q;},
   eq(key,value){filters.push([key,value]);return q;},order(key,value){orders.push([key,value]);return q;},range(a,b){range=[a,b];return q;},
   async single(){return q.maybeSingle();},
   async maybeSingle(){
    calls.push({op,filters,fields});
    if(op==="insert"){
     assert.equal(rows.has(payload.id),false,"A retry must not duplicate an existing draft");
     if(insertFailure==="before"){insertFailure=null;throw Error("Network interrupted before insert");}
     const row={...payload,revision:0,updated_at:"2026-12-04T08:00:00.123456+00:00"};rows.set(row.id,row);
     if(insertFailure==="after"){insertFailure=null;return {error:Error("Response lost after insert")};}
     if(alterReceipt){const changed=alterReceipt(row);alterReceipt=null;return {data:changed};}
     return {data:row};
    }
    const row=[...rows.values()].find(r=>filters.every(([k,v])=>r[k]===v));
    if(!row)return {data:null};
    if(op==="delete"){rows.delete(row.id);return {data:{id:row.id}};}
    if(op==="update"){
     if(updateFailure==="before"){updateFailure=null;throw Error("Network interrupted before update");}
     const next={...row,...payload,revision:row.revision+1};rows.set(next.id,next);
     if(updateFailure==="after"){updateFailure=null;return {error:Error("Response lost after update")};}
     if(alterReceipt){const changed=alterReceipt(next);alterReceipt=null;return {data:changed};}
     return {data:next};
    }
    return {data:row};
   },
   then(resolve,reject){calls.push({op,filters,fields,orders,range});return Promise.resolve({data:[...rows.values()].filter(r=>filters.every(([k,v])=>r[k]===v)).map(({blocks,cover,user_id,...r})=>r)}).then(resolve,reject);}
  };return q;
 },
 async rpc(name,args){
  assert.equal(name,"publish_article-draft");
  const row=rows.get(args.p_id);
  if(!row){
   if(receipts.get(args.p_id)!==args.p_revision)return {error:Error("Draft unavailable")};
   return {data:args.p_id};
  }
  if(row.revision!==args.p_revision)return {error:Error("Draft changed")};
  if(failPublish)return {error:Error("publish failed")};
  rows.delete(args.p_id);receipts.set(args.p_id,args.p_revision);
  if(losePublishResponse){losePublishResponse=false;return {error:Error("Response lost after publish")};}
  return {data:args.p_id};
 }
};
const value=(title,text="Body")=>({title,blocks:[{type:"paragraph",text}],cover:null,visibility:"friends",comments_enabled:false});
const a=create(client,{userId:uid,owner:"42"});
assert.equal((await a.load()).title,"");
await Promise.all([a.saveDraft(value("First")),a.saveDraft(value("Second"))]);
const id=a.getId();assert.equal(rows.size,1);assert.equal(rows.get(id).title,"Second");
const b=create(client,{userId:uid,owner:"42",draftId:id});
assert.equal((await b.load()).title,"Second");
await a.saveDraft(value("Third"));
await assert.rejects(b.saveDraft(value("Stale")),/conflict/);assert.equal(rows.get(id).title,"Third");
await assert.rejects(create(client,{userId:other,owner:"99",draftId:id}).load(),/unavailable/);
const summaries=await list(client,uid);assert.equal(summaries.length,1);assert.equal(calls.at(-1).fields.includes("blocks"),false);assert.deepEqual(calls.at(-1).range,[0,29]);
failPublish=true;await assert.rejects(a.publish(value("Final")),/publish failed/);assert.equal(rows.get(id).title,"Final");
failPublish=false;assert.equal(await a.publish(value("Final")),id);assert.equal(rows.size,0);
await assert.rejects(a.saveDraft(value("After publication")),/closed/);
b.dispose();await assert.rejects(b.load(),/closed/);
const publishRetry=create(client,{userId:uid,owner:"42"});
losePublishResponse=true;
await assert.rejects(publishRetry.publish(value("Published once")),/Response lost/);
const retryId=publishRetry.getId(),receiptCount=receipts.size;
assert.equal(rows.has(retryId),false);
await assert.rejects(publishRetry.publish(value("Changed after publication")),/conflict/);
assert.equal(await publishRetry.publish(value("Published once")),retryId);
assert.equal(receipts.size,receiptCount);
await assert.rejects(publishRetry.publish(value("Published once")),/closed/);
publishRetry.dispose();
const original="  "+"т".repeat(19996)+"\n ";
const convertedId=await convertPost(client,{userId:uid,owner:"42",body:original,visibility:"friends",comments_enabled:false});
assert.equal(rows.get(convertedId).blocks[0].text,original);
assert.equal(rows.get(convertedId).visibility,"friends");
assert.equal(rows.get(convertedId).comments_enabled,false);
assert.equal(rows.get(convertedId).user_id,uid);
assert.equal((await create(client,{userId:uid,owner:"42",draftId:convertedId}).load()).blocks[0].text,original);
await assert.rejects(create(client,{userId:other,owner:"99",draftId:convertedId}).load(),/unavailable/);
const disposable=create(client,{userId:uid,owner:"42"});
const deleteId=await disposable.saveDraft(value("Delete me"));
await assert.rejects(removeDraft(client,other,deleteId,0),/conflict/);
assert.equal(rows.has(deleteId),true);
await disposable.saveDraft(value("Changed elsewhere"));
await assert.rejects(removeDraft(client,uid,deleteId,0),/conflict/);
assert.equal(rows.has(deleteId),true);
await assert.rejects(removeDraft(client,uid,deleteId,-1),/options/);
assert.equal(await removeDraft(client,uid,deleteId,1),true);
assert.equal(rows.has(deleteId),false);
await assert.rejects(removeDraft(client,uid,deleteId,1),/conflict/);
assert.equal(rows.has(convertedId),true);
disposable.dispose();
for(const failure of ["before","after"]){
 const recovery=create(client,{userId:uid,owner:"42"});
 const sizeBefore=rows.size;insertFailure=failure;
 await assert.rejects(recovery.saveDraft(value("Initial")),/Network interrupted|Response lost/);
 const stableId=recovery.getId();assert.ok(stableId);
 assert.equal(rows.size,sizeBefore+(failure==="after"?1:0));
 assert.equal(await recovery.saveDraft(value("Recovered")),stableId);
 assert.equal(rows.size,sizeBefore+1);
 assert.equal(rows.get(stableId).title,"Recovered");
 recovery.dispose();
}
for(const operation of ["insert","update"]){
 for(const failure of ["before","after"]){
  const recovery=create(client,{userId:uid,owner:"42"});
  if(operation==="update")await recovery.saveDraft(value("Before retry"));
  if(operation==="insert")insertFailure=failure;else updateFailure=failure;
  const payload=value("Same payload on retry");
  await assert.rejects(recovery.saveDraft(payload),/Network interrupted|Response lost/);
  const stableId=recovery.getId(),start=calls.length;
  assert.equal(await recovery.saveDraft(payload),stableId);
  const retryCalls=calls.slice(start);
  assert.equal(retryCalls.filter(c=>c.op==="insert"||c.op==="update").length,failure==="after"?0:1,"Only an uncommitted request needs a new write");
  assert.equal(rows.get(stableId).revision,operation==="insert"?0:1);
  assert.equal(rows.get(stableId).title,payload.title);
  recovery.dispose();
 }
}
{
 const recovery=create(client,{userId:uid,owner:"42"});
 const stableId=await recovery.saveDraft(value("Earlier draft"));
 updateFailure="after";
 const payload=value("Publish after uncertain save");
 await assert.rejects(recovery.saveDraft(payload),/Response lost/);
 const start=calls.length;
 assert.equal(await recovery.publish(payload),stableId);
 assert.equal(calls.slice(start).filter(c=>c.op==="update"||c.op==="insert").length,0);
 assert.equal(receipts.get(stableId),1,"Publish uses the already confirmed revision");
 recovery.dispose();
}
{
 const session=create(client,{userId:uid,owner:"42"});
 const payload=value("Already saved");
 const stableId=await session.saveDraft(payload),start=calls.length;
 assert.equal(await session.publish(payload),stableId);
 assert.equal(calls.length,start,"An identical confirmed draft needs no additional database read or write before publication");
 assert.equal(receipts.get(stableId),0);
}
{
 const session=create(client,{userId:uid,owner:"42"});
 const payload=value("Saved in first tab");
 const stableId=await session.saveDraft(payload);
 const competing=create(client,{userId:uid,owner:"42",draftId:stableId});
 await competing.load();await competing.saveDraft(value("Changed in second tab"));
 const start=calls.length;
 await assert.rejects(session.publish(payload),/Draft changed/);
 assert.equal(calls.length,start,"The publish RPC must reject the stale revision without overwriting the other tab");
 assert.equal(rows.get(stableId).title,"Changed in second tab");
 assert.equal(receipts.has(stableId),false);
 session.dispose();competing.dispose();
}
{
 const session=create(client,{userId:uid,owner:"42"});
 const payload=value("Loaded draft");
 const stableId=await session.saveDraft(payload);session.dispose();
 const loaded=create(client,{userId:uid,owner:"42",draftId:stableId});
 const restored=await loaded.load(),start=calls.length;
 assert.equal(await loaded.publish(restored),stableId);
 assert.equal(calls.length,start,"A loaded and unchanged draft needs only the publish RPC");
 assert.equal(receipts.get(stableId),0);
}
{
 const session=create(client,{userId:uid,owner:"42"});
 const original=value("Original confirmed content"),stableId=await session.saveDraft(original);
 updateFailure="after";
 await assert.rejects(session.saveDraft(value("Uncertain update")),/Response lost/);
 const start=calls.length;
 assert.equal(await session.publish(original),stableId);
 assert.equal(calls.slice(start).filter(c=>c.op==="update").length,1,"An unresolved update must be reconciled even if the requested content matches the older snapshot");
 assert.equal(receipts.get(stableId),2);
}
const uncertain=create(client,{userId:uid,owner:"42"});
insertFailure="after";await assert.rejects(uncertain.saveDraft(value("Initial")),/Response lost/);
const uncertainId=uncertain.getId();
const otherTab=create(client,{userId:uid,owner:"42",draftId:uncertainId});
await assert.rejects(otherTab.saveDraft(value("Without load")),/load-required/);
await otherTab.load();await otherTab.saveDraft(value("Other tab"));
await assert.rejects(uncertain.saveDraft(value("Stale retry")),/conflict/);
assert.equal(rows.get(uncertainId).title,"Other tab");
uncertain.dispose();otherTab.dispose();
for(const failure of ["before","after"]){
 const recovery=create(client,{userId:uid,owner:"42"});
 const stableId=await recovery.saveDraft(value("Original"));
 updateFailure=failure;
 await assert.rejects(recovery.saveDraft(value("Attempted update")),/Network interrupted|Response lost/);
 assert.equal(rows.get(stableId).revision,failure==="after"?1:0);
 assert.equal(await recovery.saveDraft(value("Recovered update")),stableId);
 assert.equal(rows.get(stableId).title,"Recovered update");
 assert.equal(rows.get(stableId).revision,failure==="after"?2:1);
 recovery.dispose();
}
for(const failure of ["before","after"]){
 const recovery=create(client,{userId:uid,owner:"42"});
 const stableId=await recovery.saveDraft(value("Original"));
 updateFailure=failure;
 await assert.rejects(recovery.saveDraft(value("Attempted update")),/Network interrupted|Response lost/);
 const competing=create(client,{userId:uid,owner:"42",draftId:stableId});
 await competing.load();await competing.saveDraft(value("Other tab update"));
 await assert.rejects(recovery.saveDraft(value("Stale retry")),/conflict/);
 assert.equal(rows.get(stableId).title,"Other tab update");
 const reloaded=await recovery.load();assert.equal(reloaded.title,"Other tab update");
 const latest=rows.get(stableId).revision;
 assert.equal(await recovery.saveDraft(value("After explicit reload")),stableId);
 assert.equal(rows.get(stableId).title,"After explicit reload");
 assert.equal(rows.get(stableId).revision,latest+1);
 recovery.dispose();competing.dispose();
}
{
 const recovery=create(client,{userId:uid,owner:"42"});
 insertFailure="after";await assert.rejects(recovery.saveDraft(value("Original insert")),/Response lost/);
 const stableId=recovery.getId();
 rows.set(stableId,{...rows.get(stableId),title:"Unexpected row"});
 await assert.rejects(recovery.saveDraft(value("Do not overwrite")),/conflict/);
 assert.equal(rows.get(stableId).title,"Unexpected row");
 assert.equal((await recovery.load()).title,"Unexpected row");
 await recovery.saveDraft(value("Explicitly recovered"));
 assert.equal(rows.get(stableId).title,"Explicitly recovered");
 recovery.dispose();
}
{
 const recovery=create(client,{userId:uid,owner:"42"});
 const stableId=await recovery.saveDraft(value("Original"));
 const originalRow=rows.get(stableId);
 rows.set(stableId,{...originalRow,revision:1,blocks:null});
 await assert.rejects(recovery.load(),/article-block-count/);
 rows.set(stableId,{...originalRow,revision:1});
 await assert.rejects(recovery.saveDraft(value("Stale after malformed load")),/conflict/);
 assert.equal(rows.get(stableId).title,"Original");
 await recovery.load();await recovery.saveDraft(value("Validated reload"));
 assert.equal(rows.get(stableId).revision,2);
 recovery.dispose();
}
for(const operation of ["insert","update"]){
 for(const alter of [r=>({...r,revision:r.revision+1}),r=>({...r,title:"Wrong receipt"}),r=>({...r,comments_enabled:!r.comments_enabled})]){
  const recovery=create(client,{userId:uid,owner:"42"});
  if(operation==="update")await recovery.saveDraft(value("Before"));
  const intended=value("Exact write receipt");
  alterReceipt=alter;
  await assert.rejects(recovery.saveDraft(intended),/article-draft-receipt/);
  const stableId=recovery.getId(),start=calls.length;
  assert.equal(rows.get(stableId).title,intended.title);
  assert.equal(await recovery.saveDraft(intended),stableId);
  assert.equal(calls.slice(start).filter(c=>c.op==="insert"||c.op==="update").length,0,"Reconcile the exact committed draft, not the misleading write receipt");
  assert.equal(rows.get(stableId).revision,operation==="insert"?0:1);
  recovery.dispose();
 }
}
{
 const session=create(client,{userId:uid,owner:"42"}),payload=value("Publish exact revision");
 alterReceipt=r=>({...r,visibility:"public"});
 await assert.rejects(session.publish(payload),/article-draft-receipt/);
 const stableId=session.getId();assert.equal(receipts.has(stableId),false,"Never publish after an unverified write receipt");
 assert.equal(rows.get(stableId).visibility,"friends");
 assert.equal(await session.publish(payload),stableId);
 assert.equal(receipts.get(stableId),0);
 session.dispose();
}
{
 const session=create(client,{userId:uid,owner:"42"}),stableId=await session.saveDraft(value("Confirmed content"));
 updateFailure="before";
 await assert.rejects(session.saveDraft(value("Uncertain write")),/Network interrupted/);
 const original=rows.get(stableId);rows.set(stableId,{...original,title:"Different content at same revision"});
 const start=calls.length;
 await assert.rejects(session.saveDraft(value("Must not overwrite")),/article-draft-conflict/);
 assert.equal(calls.slice(start).filter(c=>c.op==="update").length,0);
 assert.equal(rows.get(stableId).title,"Different content at same revision");
 rows.set(stableId,original);
 assert.equal(await session.saveDraft(value("Now safe")),stableId);
 session.dispose();
}
console.log("Article write receipts: exact snapshot and revision validation, safe reconciliation, no unverified publication passed.");
{
 const good={id:randomUUID(),title:"Valid draft",visibility:"friends",comments_enabled:false,revision:0,updated_at:"2026-12-04T08:00:00.123456+00:00"};
 let response=[good],requests=0;
 const listClient={from(){requests++;const q={select(){return q;},eq(){return q;},order(){return q;},range(){return q;},then(resolve){return Promise.resolve({data:response}).then(resolve);}};return q;}};
 assert.equal((await list(listClient,uid,{limit:1}))[0].id,good.id);
 for(const malformed of [null,{},[good,good],[good,{...good,id:good.id.toUpperCase()}],[{...good,id:"not-a-uuid"}],[{...good,title:"😀".repeat(201)}],[{...good,visibility:"unknown"}],[{...good,comments_enabled:0}],[{...good,revision:-1}],[{...good,revision:1.5}]]){
  response=malformed;await assert.rejects(list(listClient,uid,{limit:2}),/article-list-response/);
 }
 response=[good,{...good,id:randomUUID()}];await assert.rejects(list(listClient,uid,{limit:1}),/article-list-response/);
 response=[];assert.equal((await list(listClient,uid)).length,0);
 assert.ok(requests>0);
 console.log("Article list: malformed, duplicate, oversized and out-of-contract draft summaries rejected before rendering.");
}
const controller=new AbortController();
let publishedRow={post_id:post,title:"Published",blocks:[{type:"paragraph",text:"Full text"}],parent:{id:post,author_member_id:42,created_at:"2026-12-02T12:00:00Z",visibility:"friends",comments_enabled:false}},reads=0,readError=null;
const readerClient={from(table){
 assert.equal(table,"articles");reads++;
 const q={select(fields){assert.equal(fields,"post_id,title,blocks,cover,parent:feed_posts!inner(id,author_member_id:author_member-id,visibility,comments_enabled,created_at)");return q;},eq(field,value){assert.equal(field,"post_id");assert.equal(value,post);return q;},abortSignal(signal){assert.ok(signal instanceof AbortSignal);assert.equal(signal.aborted,false);return q;},async maybeSingle(){return {data:publishedRow,error:readError};}};
 return q;
}};
const published=await loadPublished(readerClient,post.toUpperCase(),{signal:controller.signal});
assert.equal(published.postId,post);assert.equal(published.owner,"42");assert.equal(published.createdAt,"2026-12-02T12:00:00Z");assert.equal(published.article.blocks[0].text,"Full text");assert.equal(published.article.comments_enabled,false);assert.equal(published.article.visibility,"friends");
for(const owner of [Number.MAX_SAFE_INTEGER+1,"9223372036854775808","042",0,{}]){
 publishedRow.parent.author_member_id=owner;await assert.rejects(loadPublished(readerClient,post),/article-owner/);
 assert.throws(()=>create(readerClient,{userId:uid,owner}),/article-session/);
}
publishedRow.parent.author_member_id="9223372036854775807";assert.equal((await loadPublished(readerClient,post)).owner,"9223372036854775807");publishedRow.parent.author_member_id=42;
for(const malformed of ["invalid","2026-02-30T12:00:00Z","2026-12-01T24:00:00Z"]) {publishedRow.parent.created_at=malformed;assert.equal((await loadPublished(readerClient,post)).createdAt,null);}
publishedRow.parent.created_at="2024-02-29T12:00:00.123456+00:00";assert.equal((await loadPublished(readerClient,post)).createdAt,publishedRow.parent.created_at);
publishedRow={...publishedRow,parent:null};assert.equal(await loadPublished(readerClient,post),null);
publishedRow=null;assert.equal(await loadPublished(readerClient,post),null);
readError=new Error("Network unavailable");await assert.rejects(loadPublished(readerClient,post),/Network unavailable/);
const before=reads;await assert.rejects(loadPublished(readerClient,"invalid"),/article-id/);assert.equal(reads,before);
console.log("VATRA article persistence: serialized writes, owner scope, stale revision rejection, bounded listing and atomic publish contract");


{
 const source=await readFile("assets/js/post-interactions.js","utf8");
 const start=source.indexOf(" const relativeRoot=()=>{"),end=source.indexOf(" const dateValue=",start);
 assert.ok(start>=0&&end>start,"Article preview helpers must exist");
 const make=(tag,className,text)=>({tag,className,textContent:text,children:[],append(...items){this.children.push(...items);}});
 const location={pathname:"/VATRA/feed",origin:"https://example.com"};
 const validUUID=value=>/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(String(value||""));
 const validId=value=>/^[1-9]\d{0,18}$/.test(String(value||""));
 const coverCalls=[],window={VATRA_POST_MEDIA:{mountArticleCover:(...args)=>coverCalls.push(args)}};
 const preview=runInNewContext(source.slice(start,end)+"\n({articleProjection,articleRead,articleTitle,appendArticlePreview,permalink});",{make,location,URL,validUUID,validId,window});
 const fields={select:projection=>projection.replace("author_vatra_id","author_vatra_id:author_member-id")};
 assert.equal(preview.articleProjection(fields,"id,author_vatra_id,body"),"id,author_vatra_id:author_member-id,body,article:articles(title)");
 assert.ok(!preview.articleProjection(fields,"id,body").includes("blocks"),"Feed must not download full article content");
 assert.equal(preview.articleProjection(fields,"id,body",false),"id,body");
 const queries=[];
 const missing={code:"PGRST200",message:"Could not find a relationship between 'feed_posts' and 'articles' in the schema cache"};
 let firstError=missing,plainResult={data:[{id:post,body:"Normal post"}],error:null};
 window.COLUMN_CONTRACT={run:async(client,table,operation)=>operation(fields)};
 const read=table=>preview.articleRead({},table,async(f,includeArticle)=>{
  queries.push(preview.articleProjection(f,"id,body",includeArticle));
  return includeArticle&&firstError?{data:null,error:firstError}:plainResult;
 });
 const recovered=await read("feed_posts");
 assert.equal(recovered.data[0].body,"Normal post");assert.equal(recovered.data[0].articleUnavailable,true);
 assert.equal(plainResult.data[0].articleUnavailable,undefined);
 assert.deepEqual(queries,["id,body,article:articles(title)","id,body"]);
 for(const error of [{code:"42501",message:"Permission denied"},{code:"PGRST200",message:"Could not find a relationship between 'feed_posts' and 'other' in the schema cache"},{code:"NETWORK",message:"offline"}]){
  queries.length=0;firstError=error;assert.equal((await read("feed_posts")).error,error);assert.equal(queries.length,1);
 }
 firstError=missing;queries.length=0;assert.equal((await read("community_posts")).error,missing);assert.equal(queries.length,1);
 firstError=missing;plainResult={data:{id:post},error:null};assert.equal((await read("feed_posts")).data.articleUnavailable,true);
 plainResult={data:null,error:{code:"42501"}};assert.equal((await read("feed_posts")).error.code,"42501");
 firstError=null;plainResult={data:[{id:post,article:{title:"Article"}}],error:null};queries.length=0;
 assert.equal((await read("feed_posts")).data[0].article.title,"Article");assert.equal(queries.length,1,"Recovered schema must be used on next read");
 assert.ok(source.includes("if(!header||post?.articleUnavailable)return null;"),"Unknown article metadata disables owner actions");
 assert.ok(source.includes("if(post?.articleUnavailable||articleTitle(post)||document.querySelector"),"Article excerpt cannot be edited through fallback");
 const article={id:post,kind:"person",article:{title:"<img src=x onerror=alert(1)>"},body:"ї".repeat(300)};
 const container=make("div","");
 assert.equal(preview.appendArticlePreview(container,article),true);
 assert.equal(container.children.length,1);
 const link=container.children[0];
 assert.equal(link.href,"https://example.com/VATRA/article?id="+post);
 assert.equal(link.children[0].textContent,article.article.title);
 assert.equal(Array.from(link.children[1].textContent).length,280);
 const cardClient={},mediaContainer=make("div","");
 assert.equal(preview.appendArticlePreview(mediaContainer,article,cardClient),true);
 assert.equal(coverCalls.length,1);assert.equal(coverCalls[0][0],cardClient);assert.equal(coverCalls[0][1],article);assert.equal(coverCalls[0][2],mediaContainer.children[0]);
 assert.equal(preview.appendArticlePreview(container,{...article,kind:"group"}),false);
 assert.equal(preview.appendArticlePreview(container,{...article,id:"invalid"}),false);
 assert.equal(preview.appendArticlePreview(container,{...article,article:{title:"x".repeat(201)}}),false);
 assert.equal(preview.permalink({id:post,kind:"person",article:null}),"https://example.com/VATRA/feed?post="+post);
 assert.ok(source.includes("if(articleCard)row.append(like,share);else row.append(like,commentsButton,share);"));
 assert.ok(source.includes("if(articleCard)return;"));
 assert.ok(source.includes('if(!articleTitle(post))option("edit"'),"Excerpt must not be edited as the complete article");
 for(const file of ["feed","profile"]){
  const script=await readFile("assets/js/"+file+".js","utf8");
  assert.ok(script.includes("articleProjection?.(fields,")&&script.includes("appendArticlePreview?.("));
  assert.ok(script.includes("if(!articleCard&&(post.media_items?.length"),"Article cards must not mount the entire media gallery");
 }
 console.log("Article previews: bounded projection, literal text, reader links, ordinary post compatibility and card actions verified.");
}

{
 const item={media_kind:"image",media_path:"42/posts/00000000-0000-4000-8000-000000000010.webp",preview_path:"42/posts/00000000-0000-4000-8000-000000000011.webp"};
 const rich={...value("Media"),cover:item,blocks:[{type:"media",media:item,caption:"Photo"}]};
 const session=create(client,{userId:uid,owner:"42"});const draft=await session.saveDraft(rich);
 const restored=await create(client,{userId:uid,owner:"42",draftId:draft}).load();
 assert.equal(restored.cover.preview_path,item.preview_path);assert.equal(restored.blocks[0].media.media_path,item.media_path);
 assert.equal(await session.publish(rich),draft);
 readError=null;publishedRow={post_id:post,title:"Media",blocks:rich.blocks,cover:item,parent:{id:post,author_member_id:42,visibility:"friends",comments_enabled:false}};
 const media=await loadPublished(readerClient,post);
 assert.equal(media.article.cover.media_path,item.media_path);assert.equal(media.article.blocks[0].caption,"Photo");
 console.log("Article persistence: cover, preview, media blocks and draft restoration verified.");
}

{
 const isolated={};
 const timers=new Map();let serial=0,now=1000;
 const clock={Date:{now:()=>now},setTimeout(fn,ms){assert.equal(ms,12000);const key=++serial;timers.set(key,fn);return key;},clearTimeout(key){timers.delete(key);}};
 for(const name of ["article-model","article-persistence"])runInNewContext(await readFile("assets/js/"+name+".js","utf8"),{window:isolated,crypto:{randomUUID},AbortController,...clock});
 const api=isolated.ARTICLE_PERSISTENCE,requests=[];
 const stalled={from(table){
  const request={table,signal:null};requests.push(request);
  let finish;const pending=new Promise(resolve=>{finish=resolve;});request.finish=finish;
  const q={select(){return q;},eq(){return q;},order(){return q;},range(){return q;},abortSignal(signal){request.signal=signal;return q;},maybeSingle(){return pending;},then(resolve,reject){return pending.then(resolve,reject);}};
  return q;
 }};
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 const caller=new AbortController();
 const listing=api.list(stalled,uid,{signal:caller.signal});await tick();
 assert.equal(requests.length,1);assert.equal(timers.size,1);
 caller.abort();await assert.rejects(listing,/article-read-cancelled/);
 assert.equal(requests[0].signal.aborted,true);assert.equal(timers.size,0);
 requests[0].finish({data:[],error:null});await tick();
 await assert.rejects(api.list(stalled,uid,{signal:caller.signal}),/article-read-cancelled/);
 assert.equal(requests.length,1,"Do not start a query with an already aborted signal");
 const published=api.loadPublished(stalled,post);await tick();
 assert.equal(requests[1].table,"articles");
 [...timers.values()][0]();
 await assert.rejects(published,/article-read-timeout/);
 assert.equal(requests[1].signal.aborted,true);assert.equal(timers.size,0);
 requests[1].finish({data:publishedRow,error:null});await tick();
 const retry=api.list(stalled,uid);await tick();
 requests[2].finish({data:[],error:null});assert.equal((await retry).length,0);assert.equal(timers.size,0);
 const draft=api.create(stalled,{userId:uid,owner:"42",draftId:post});
 const loading=draft.load();await tick();assert.equal(requests[3].table,"article_drafts");
 draft.dispose();await assert.rejects(loading,/article-read-cancelled/);
 assert.equal(requests[3].signal.aborted,true);assert.equal(timers.size,0);
 requests[3].finish({data:{id:post,user_id:uid,...value("Late"),revision:0},error:null});await tick();
 await assert.rejects(draft.saveDraft(value("Do not write after disposal")),/closed/);
 assert.equal(requests.length,4);
 const beforeDispatch=api.list(stalled,uid),expired=assert.rejects(beforeDispatch,/article-read-timeout/);now+=12001;
 await tick();assert.equal(requests.length,4,"Expired work must not dispatch");await expired;assert.equal(timers.size,0);
 const delayed=api.list(stalled,uid);await tick();now+=12001;
 requests[4].finish({data:[],error:null});await assert.rejects(delayed,/article-read-timeout/);
 assert.equal(requests[4].signal.aborted,true);assert.equal(timers.size,0);
 const fresh=api.list(stalled,uid);await tick();requests[5].finish({data:[],error:null});assert.equal((await fresh).length,0);
 console.log("Article read lifecycle: absolute deadlines, pre-dispatch expiry, cancellation, late result isolation and retry passed.");
}

{
 const script=await readFile("assets/js/article-route.js","utf8");
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 const routeId=post;
 const run=(immediateSignout=false)=>{
  const elements=new Map(["#vatra-article-app","#vatra-article-status","#vatra-article-home"].map(key=>[key,{textContent:"",hidden:false,replaceChildren(){}}]));
  const listeners=new Map(),calls=[],navigation=[];let signal,resolveAccount,unsubscribed=0;
  const client={auth:{getUser:async()=>({data:{user:{id:uid,email_confirmed_at:"yes"}},error:null}),onAuthStateChange(fn){if(immediateSignout)fn("SIGNED_OUT",null);return {data:{subscription:{unsubscribe(){unsubscribed++;}}}};}},from(table){
   calls.push(table);const q={select(){return q;},eq(){return q;},abortSignal(value){signal=value;return q;},maybeSingle(){return new Promise(done=>{resolveAccount=done;});}};return q;
  }};
  const win={VATRA_HOST_ALLOWED:true,VATRA_LANGUAGE:{ready:Promise.resolve(),locale:"uk"},supabase:{createClient:()=>client},VATRA_FEATURES:{articleStorage:()=>true,load:()=>{throw Error("No feature load expected");}},addEventListener(name,fn){listeners.set(name,fn);}};
  const location={href:"https://example.com/VATRA/article?id="+routeId,replace(url){navigation.push(url);}};
  runInNewContext(script,{window:win,document:{querySelector:key=>elements.get(key),documentElement:{lang:"uk"}},location,URL,AbortController,setTimeout,clearTimeout});
  return {listeners,calls,navigation,signal:()=>signal,finish:()=>resolveAccount?.({data:{member_id:42},error:null}),unsubscribed:()=>unsubscribed};
 };
 const active=run();await tick();assert.deepEqual(active.calls,["accounts"]);
 active.listeners.get("pagehide")();assert.equal(active.signal().aborted,true);
 active.finish();await tick();assert.deepEqual(active.calls,["accounts"],"Do not read account state after route disposal");assert.equal(active.unsubscribed(),1);
 const signedOut=run(true);await tick();assert.equal(signedOut.calls.length,0,"A synchronous sign-out must prevent account lookups");assert.equal(signedOut.unsubscribed(),1);assert.equal(signedOut.navigation.length,1);
 console.log("Article route lifecycle: pagehide cancels account read, late results ignored and synchronous auth teardown passed.");
}

{
 const isolated={},timers=new Map(),requests=[],draftRows=new Map(),published=new Map();let sequence=0;
 const clock={setTimeout(fn,ms){assert.ok([12000,20000].includes(ms));timers.set(++sequence,{fn,ms});return sequence;},clearTimeout(id){timers.delete(id);}};
 for(const name of ["article-model","article-persistence"])runInNewContext(await readFile("assets/js/"+name+".js","utf8"),{window:isolated,crypto:{randomUUID},AbortController,...clock});
 const api=isolated.ARTICLE_PERSISTENCE;
 const stalled={from(table){
  assert.equal(table,"article_drafts");let op="read",payload,filters=[],signal;
  const run=()=>{
   const row=[...draftRows.values()].find(r=>filters.every(([k,v])=>r[k]===v));
   if(op==="read")return Promise.resolve({data:row||null});
   return new Promise(resolve=>requests.push({op,signal,apply(){
    if(op==="insert"){if(draftRows.has(payload.id))return {error:Error("duplicate")};const r={...payload,revision:0};draftRows.set(r.id,r);return {data:r};}
    if(!row||!filters.every(([k,v])=>draftRows.get(row.id)?.[k]===v))return {data:null};
    if(op==="delete"){draftRows.delete(row.id);return {data:{id:row.id}};}
    const r={...row,...payload,revision:row.revision+1};draftRows.set(r.id,r);return {data:r};
   },resolve}));
  };
  const q={select(){return q},eq(k,v){filters.push([k,v]);return q},insert(v){op="insert";payload=v;return q},update(v){op="update";payload=v;return q},delete(){op="delete";return q},abortSignal(s){signal=s;return q},single:run,maybeSingle:run};return q;
 },rpc(name,args){
  assert.equal(name,"publish_article-draft");let signal;
  const q={abortSignal(s){signal=s;return q},then(resolve,reject){return new Promise(done=>requests.push({op:"publish",signal,apply(){
   if(published.get(args.p_id)===args.p_revision)return {data:args.p_id};
   if(draftRows.get(args.p_id)?.revision!==args.p_revision)return {error:Error("conflict")};
   draftRows.delete(args.p_id);published.set(args.p_id,args.p_revision);return {data:args.p_id};
  },resolve:done})).then(resolve,reject)}};return q;
 }};
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 const expire=()=>{const pending=[...timers.values()].find(x=>x.ms===20000);assert.ok(pending);pending.fn();};
 const draft=api.create(stalled,{userId:uid,owner:"42"});
 const first=draft.saveDraft(value("First"));await tick();const insert=requests.shift();assert.equal(insert.op,"insert");const id=draft.getId(),inserted=insert.apply();
 expire();await assert.rejects(first,/article-write-timeout/);assert.equal(insert.signal.aborted,true);assert.equal(timers.size,0);
 insert.resolve(inserted);await tick();assert.equal(await draft.saveDraft(value("First")),id);assert.equal(requests.length,0);assert.equal(draftRows.get(id).revision,0);
 assert.equal(await draft.saveDraft(value("First")),id);assert.equal(requests.length,0,"Confirmed identical payload must not write again");
 const update=draft.saveDraft(value("Updated"));await tick();const change=requests.shift();assert.equal(change.op,"update");const updated=change.apply();expire();await assert.rejects(update,/article-write-timeout/);change.resolve(updated);
 assert.equal(await draft.saveDraft(value("Updated")),id);assert.equal(draftRows.get(id).revision,1);assert.equal(requests.length,0);
 const oldWrite=draft.saveDraft(value("Abandoned delayed edit"));await tick();const lateWrite=requests.shift();assert.equal(lateWrite.op,"update");
 expire();await assert.rejects(oldWrite,/article-write-timeout/);assert.equal(lateWrite.signal.aborted,true);
 const reverted=draft.saveDraft(value("Updated"));await tick();const fence=requests.shift();
 assert.equal(fence?.op,"update","Reverting to the confirmed snapshot after an uncertain write must fence its revision");
 fence.resolve(fence.apply());assert.equal(await reverted,id);assert.equal(draftRows.get(id).revision,2);
 const delayed=lateWrite.apply();lateWrite.resolve(delayed);assert.equal(delayed.data,null,"Late old update cannot cross the new revision");
 assert.equal(draftRows.get(id).title,"Updated");assert.equal(timers.size,0);
 const publish=draft.publish(value("Updated"));await tick();const pub=requests.shift();assert.equal(pub.op,"publish");const receipt=pub.apply();expire();await assert.rejects(publish,/article-write-timeout/);pub.resolve(receipt);
 const retry=draft.publish(value("Updated"));await tick();const again=requests.shift();assert.equal(again.op,"publish");again.resolve(again.apply());assert.equal(await retry,id);assert.equal(published.size,1);
 const newDraft=api.create(stalled,{userId:uid,owner:"42"});const pendingWrite=newDraft.saveDraft(value("Closed"));await tick();const write=requests.shift();newDraft.dispose();await assert.rejects(pendingWrite,/article-write-cancelled/);assert.equal(write.signal.aborted,true);write.resolve({data:null});
 const removable=randomUUID();draftRows.set(removable,{id:removable,user_id:uid,revision:0});const caller=new AbortController(),deletion=api.removeDraft(stalled,uid,removable,0,{signal:caller.signal});await tick();const remove=requests.shift();assert.equal(remove.op,"delete");caller.abort();await assert.rejects(deletion,/article-write-cancelled/);assert.equal(remove.signal.aborted,true);remove.resolve({data:null});assert.equal(timers.size,0);
 console.log("Article write lifecycle: lost insert/update/publish receipts, timeout recovery, unchanged autosave deduplication and cancellation passed.");
}

{
 const source=await readFile("assets/js/article-route.js","utf8"),tick=()=>new Promise(resolve=>setImmediate(resolve));
 const setup=({ready=new Promise(()=>{}),path="article?id="+post,state=null,member=42}={})=>{
  const timers=new Map(),reads=[],listeners=new Map();let seq=0,auth=0,mounts=0,unsubscribed=0,routeOptions;const history=[];
  const elements=new Map(["#vatra-article-app","#vatra-article-status","#vatra-article-home"].map(k=>[k,{textContent:"",hidden:false,replaceChildren(){}}]));
  const client={auth:{async getUser(){auth++;return {data:{user:{id:uid,email_confirmed_at:"yes"}}}},onAuthStateChange(){return {data:{subscription:{unsubscribe(){unsubscribed++;}}}}}},from(table){
   reads.push(table);const q={select(){return q},eq(){return q},abortSignal(){return q},async maybeSingle(){return {data:table==="accounts"?{member_id:member}:state,error:null}}};return q;
  }};
  const window={VATRA_HOST_ALLOWED:true,VATRA_LANGUAGE:{ready,locale:"en"},supabase:{createClient:()=>client},VATRA_FEATURES:{articleStorage:()=>true,articleWrite:()=>true,async load(){return {mountRoute(_app,options){mounts++;routeOptions=options;return ()=>{};}}}},history:{state:{keep:true},replaceState(state,_title,url){history.push({state,url});}},addEventListener(k,v){listeners.set(k,v)}};
  runInNewContext(source,{window,document:{querySelector:k=>elements.get(k),documentElement:{lang:"uk"}},location:{href:"https://example.com/VATRA/"+path,replace(){}},URL,AbortController,setTimeout(fn,ms){timers.set(++seq,{fn,ms});return seq},clearTimeout(id){timers.delete(id)}});
  return {timers,reads,listeners,elements,history,routeOptions:()=>routeOptions,counts:()=>[auth,mounts],unsubscribed:()=>unsubscribed,expire(ms){const t=[...timers.values()].find(x=>x.ms===ms);assert.ok(t);t.fn();}};
 };
 const hung=setup();await tick();assert.deepEqual(hung.counts(),[0,0]);hung.expire(5000);await tick();assert.deepEqual(hung.counts(),[1,1]);assert.equal(hung.timers.size,0);
 const invalid=setup({ready:Promise.resolve(),path:"article?id=invalid"});await tick();assert.deepEqual(invalid.counts(),[0,0]);assert.match(invalid.elements.get("#vatra-article-status").textContent,/unavailable/i);
 const malformed=setup({ready:Promise.resolve(),state:{state:"blocked",blocked_until:"invalid"}});await tick();assert.deepEqual(malformed.counts(),[1,0]);assert.equal(malformed.timers.size,0);assert.equal(malformed.unsubscribed(),1,"Failed startup must release Auth subscription");malformed.listeners.get("pagehide")();assert.equal(malformed.unsubscribed(),1);
 for(const member of [Number.MAX_SAFE_INTEGER+1,"9223372036854775808","042",null,{}]){
  const denied=setup({ready:Promise.resolve(),member});await tick();assert.deepEqual(denied.counts(),[1,0]);assert.deepEqual(denied.reads,["accounts"]);assert.equal(denied.unsubscribed(),1);
 }
 const exact=setup({ready:Promise.resolve(),member:"9223372036854775807"});await tick();assert.deepEqual(exact.counts(),[1,1]);
 const editable=setup({ready:Promise.resolve(),path:"article?lang=uk"});await tick();
 editable.routeOptions().onDraftChange(post.toUpperCase());assert.equal(new URL(editable.history[0].url).searchParams.get("draft"),post);assert.equal(new URL(editable.history[0].url).searchParams.get("lang"),"uk");
 const resumed=setup({ready:Promise.resolve(),path:"article?draft="+post+"&lang=uk"});await tick();resumed.routeOptions().onDraftChange(null);assert.equal(new URL(resumed.history[0].url).searchParams.has("draft"),false);assert.equal(new URL(resumed.history[0].url).searchParams.get("lang"),"uk");
 exact.routeOptions().onDraftChange(post);assert.equal(exact.history.length,0,"Reader URL is immutable");
 editable.listeners.get("pagehide")();editable.routeOptions().onDraftChange(post);assert.equal(editable.history.length,1);
 const rejected=setup({ready:Promise.reject(Error("Language offline"))});await tick();assert.deepEqual(rejected.counts(),[1,1]);assert.equal(rejected.timers.size,0);
 const closed=setup();closed.listeners.get("pagehide")();await tick();assert.deepEqual(closed.counts(),[0,0]);assert.equal(closed.timers.size,0);
 console.log("Article route: bounded language startup, invalid links, malformed restrictions, and disposal passed.");
}

{
 const source=await readFile("assets/js/article-ui.js","utf8"),start=source.indexOf("function mediaDeadline("),end=source.indexOf("function mountEditor(",start);
 assert.ok(start>=0&&end>start);
 const timers=new Map();let seq=0,calls=0;
 const scope={AbortController,setTimeout(fn,ms){assert.equal(ms,15000);timers.set(++seq,fn);return seq;},clearTimeout(id){timers.delete(id)}};
 runInNewContext(source.slice(start,end)+"\nglobalThis.run=mediaDeadline;",scope);
 const first=new AbortController(),second=new AbortController();let finish,signal1,signal2;
 const shared=new Promise(resolve=>finish=resolve);
 const a=scope.run(signal=>{calls++;signal1=signal;return shared;},first.signal),b=scope.run(signal=>{calls++;signal2=signal;return shared;},second.signal);
 await Promise.resolve();first.abort();await assert.rejects(a,/interrupted/);assert.equal(signal1.aborted,true);assert.equal(signal2.aborted,false);
 finish("signed");assert.equal(await b,"signed");assert.equal(timers.size,0);assert.equal(calls,2);
 const leaving=new AbortController(),closed=scope.run(()=>{calls++;},leaving.signal);leaving.abort();await assert.rejects(closed,/interrupted/);assert.equal(calls,2,"A disposed preview must never dispatch signing");
 let stale;const pending=scope.run(signal=>{stale=signal;return new Promise(()=>{});});
 await Promise.resolve();[...timers.values()][0]();await assert.rejects(pending,/interrupted/);assert.equal(stale.aborted,true);assert.equal(timers.size,0);
 assert.equal(await scope.run(()=>42),42);assert.equal(timers.size,0);
 console.log("Article media UI deadline: independent cancellation, no deferred signing after disposal, timeout and retry passed.");
}

{
 const source=await readFile("assets/js/article-ui.js","utf8"),start=source.indexOf("function createArticleUploadGate("),end=source.indexOf("function mountEditor(",start);
 assert.ok(start>=0&&end>start);
 const timers=new Map(),uploads=[],discarded=[];let seq=0,idle=0,now=1000;
 const scope={AbortController,Date:{now:()=>now},setTimeout(fn,ms){assert.equal(ms,240000);timers.set(++seq,fn);return seq;},clearTimeout(id){timers.delete(id)}};
 runInNewContext(source.slice(start,end)+"\nglobalThis.make=createArticleUploadGate;",scope);
 const gate=scope.make((file,signal)=>new Promise((resolve,reject)=>uploads.push({file,signal,resolve,reject})),x=>x,item=>discarded.push(item),()=>idle++);
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const first=gate.start("first");await flush();assert.equal(gate.busy(),true);assert.equal(uploads.length,1);
 [...timers.values()][0]();await assert.rejects(first,/interrupted/);assert.equal(uploads[0].signal.aborted,true);assert.equal(gate.busy(),true);assert.equal(timers.size,0);
 await assert.rejects(gate.start("duplicate"),/unavailable/);assert.equal(uploads.length,1);
 uploads[0].resolve("late");await flush();assert.equal(gate.busy(),false);assert.deepEqual(discarded,["late"]);assert.equal(idle,1);
 const retry=gate.start("retry");await flush();uploads[1].resolve("valid");assert.equal(await retry,"valid");assert.equal(gate.busy(),false);assert.equal(timers.size,0);
 const expired=gate.start("expired");await flush();now+=240001;uploads[2].resolve("expired receipt");await assert.rejects(expired,/interrupted|cancelled/);await flush();assert.deepEqual(discarded,["late","expired receipt"]);
 const pre=gate.start("expired before dispatch");now+=240001;await assert.rejects(pre,/interrupted|cancelled/);await flush();assert.equal(uploads.length,3);
 const leaving=gate.start("leaving");await flush();gate.dispose();await assert.rejects(leaving,/interrupted/);assert.equal(uploads[3].signal.aborted,true);uploads[3].resolve("closed");await flush();assert.deepEqual(discarded,["late","expired receipt","closed"]);
 await assert.rejects(gate.start("closed"),/unavailable/);
 const fresh=scope.make(()=>{throw Error("Must not start")},x=>x,()=>{},()=>{});
 const stopped=fresh.start("no dispatch");fresh.dispose();await assert.rejects(stopped,/interrupted/);await flush();assert.equal(fresh.busy(),false);assert.equal(timers.size,0);
 console.log("Article upload gate: bounded UI wait, physical single-flight, late cleanup, retry and cancellation passed.");
}

{
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 function node(tag){
  return {tag,children:[],events:{},value:"",textContent:"",append(...items){for(const item of items){item.parent=this;this.children.push(item);}},replaceChildren(...items){this.children=[];this.append(...items);},remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);},setAttribute(){},addEventListener(name,fn){this.events[name]=fn;},focus(){}};
 }
 const host=node("main"),document={documentElement:{lang:"uk"},createElement:node,createTextNode:text=>({...node("#text"),textContent:text})};
 const window={addEventListener(){},removeEventListener(){}};
 const context={window,document,navigator:{onLine:true},AbortController,setTimeout,clearTimeout,URL};
 for(const name of ["article-model","article-ui"])runInNewContext(await readFile("assets/js/"+name+".js","utf8"),context);
 let writes=0,disposals=0,rows=[],finish;
 window.ARTICLE_PERSISTENCE={list:async()=>rows,create(){return {
  load:async()=>window.ARTICLE_MODEL.fromPost("","only_me",true),
  saveDraft:()=>{writes++;return new Promise((resolve,reject)=>{finish=ok=>{if(ok){rows=[{id:post,title:""}];resolve(post);}else reject(Error("Lost receipt"));};});},
  publish:async()=>post,dispose(){disposals++;}
 };}};
 const walk=n=>[n,...n.children.flatMap(walk)];
 const find=cls=>walk(host).find(n=>n.className===cls);
 const resumed=[];const workspace=window.ARTICLE_UI.mountWorkspace(host,{client:{},userId:uid,owner:"42",onDraftChange:id=>resumed.push(id)});
 await flush();find("vatra-article-workspace-create").events.click();await flush();
 find("vatra-article-save-draft").events.click();await flush();assert.equal(writes,1);
 const back=find("vatra-article-workspace-back"),first=back.events.click();await flush();
 assert.equal(back.disabled,true);assert.equal(disposals,0);
 finish(false);await first;assert.equal(disposals,0);assert.ok(find("vatra-article-editor-title"));assert.deepEqual(resumed,[null]);
 const retry=back.events.click();await flush();assert.equal(writes,2);
 finish(true);await retry;await flush();
 assert.equal(disposals,1);assert.equal(writes,2);assert.ok(find("vatra-article-draft-item"));assert.deepEqual(resumed,[null,post,null],"Only a confirmed save exposes the resumable draft ID, and Back clears it");
 workspace.dispose();
 console.log("Article workspace: pristine manual save is awaited across Back, failed receipt and retry.");
}

{
 const source=await readFile("assets/js/article-ui.js","utf8"),start=source.indexOf("function mediaDeadline("),end=source.indexOf("function createArticleUploadGate(",start);
 assert.ok(start>=0&&end>start);
 const timers=new Map(),calls=[],modules=[];let seq=0,active=true,now=1000;
 const module={signed:(...args)=>{calls.push(["sign",...args]);return "https://media.example.invalid/signed";},forgetFailedSignedURL:(...args)=>{calls.push(["forget",...args]);}};
 const window={VATRA_FEATURES:{load:name=>{assert.equal(name,"comment-media");return new Promise(resolve=>modules.push(resolve));}}};
 const scope={window,AbortController,Date:{now:()=>now},setTimeout(fn,ms){assert.equal(ms,15000);timers.set(++seq,fn);return seq;},clearTimeout(id){timers.delete(id);}};
 runInNewContext(source.slice(start,end)+"\nglobalThis.run=mediaDeadline;globalThis.make=articleMediaAccess;",scope);
 const client={},media={media_kind:"image",media_path:"42/posts/original.png",preview_path:"42/posts/preview.webp"},access=scope.make(client,()=>active),flush=()=>new Promise(resolve=>setImmediate(resolve));
 const timedOut=scope.run(signal=>access.resolve(media,true,signal));await flush();
 assert.equal(modules.length,1);[...timers.values()][0]();await assert.rejects(timedOut,/interrupted/);
 modules.shift()(module);await flush();assert.equal(calls.length,0,"Late module must not dispatch signed URL lookup");
 const useful=scope.run(signal=>access.resolve(media,true,signal));await flush();
 modules.shift()(module);assert.equal(await useful,"https://media.example.invalid/signed");assert.equal(calls[0][3],media.preview_path);
 const parent=new AbortController(),staleForget=scope.run(signal=>access.forget(media,"https://media.example.invalid/old",false,signal),parent.signal);
 await flush();parent.abort();await assert.rejects(staleForget,/interrupted/);
 modules.shift()(module);await flush();assert.equal(calls.length,1,"Cancelled retry must not invalidate a shared signed URL");
 const usefulForget=scope.run(signal=>access.forget(media,"https://media.example.invalid/old",false,signal));await flush();modules.shift()(module);await usefulForget;
 assert.equal(calls[1][0],"forget");assert.equal(calls[1][3],media.media_path);
 const delayed=scope.run((signal,check)=>access.resolve(media,false,signal,check));await flush();now+=15001;
 modules.shift()(module);await assert.rejects(delayed,/interrupted/);assert.equal(calls.length,2,"An expired module must not dispatch signing even before its timer runs");
 const beforeDispatch=scope.run((signal,check)=>access.resolve(media,false,signal,check));now+=15001;await assert.rejects(beforeDispatch,/interrupted/);assert.equal(modules.length,0);
 let late;const lateReceipt=scope.run(()=>new Promise(resolve=>late=resolve));await flush();now+=15001;late("signed");await assert.rejects(lateReceipt,/interrupted/);
 const staleRoute=scope.run(signal=>access.resolve(media,false,signal));await flush();active=false;modules.shift()(module);await assert.rejects(staleRoute,/cancelled/);
 assert.equal(calls.length,2);assert.equal(timers.size,0);await assert.rejects(scope.run(signal=>access.resolve(media,false,signal)),/cancelled/);assert.equal(modules.length,0);
 console.log("Article media adapters: deadline and route cancellation prevent late signing and invalidation; active retry uses the correct media path.");
}

{
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 function node(tag){return {tag,children:[],events:{},value:"",textContent:"",append(...items){for(const item of items){item.parent=this;this.children.push(item);}},replaceChildren(...items){this.children=[];this.append(...items);},remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);},setAttribute(){},addEventListener(name,fn){this.events[name]=fn;},focus(){}};}
 const host=node("main"),document={documentElement:{lang:"uk"},createElement:node,createTextNode:text=>({...node("#text"),textContent:text})};
 const window={addEventListener(){},removeEventListener(){}};
 const context={window,document,navigator:{onLine:true},AbortController,setTimeout,clearTimeout,URL};
 for(const name of ["article-model","article-ui"])runInNewContext(await readFile("assets/js/"+name+".js","utf8"),context);
 const a={id:"first",title:"Delete",revision:1},b={id:"second",title:"Retained",revision:2},requests=[],deletes=[];
 let calls=0;
 window.ARTICLE_PERSISTENCE={list:async(client,user,{before})=>{requests.push(before);calls++;if(calls===1)return [a,b];if(calls===2)throw Error("Refresh failed");return [{...b,title:"Updated"}];},removeDraft:async(client,user,id,rev)=>deletes.push([id,rev])};
 const walk=n=>[n,...n.children.flatMap(walk)],items=()=>walk(host).filter(n=>n.className==="vatra-article-draft-item"),find=cls=>walk(host).find(n=>n.className===cls);
 const workspace=window.ARTICLE_UI.mountWorkspace(host,{client:{},userId:uid,owner:"42"});
 await flush();assert.deepEqual(items().map(x=>x.textContent),["Delete","Retained"]);
 const staleRemove=find("vatra-article-draft-delete"),staleConfirm=find("vatra-article-draft-confirm"),staleItem=find("vatra-article-draft-item");
 await staleConfirm.events.click();assert.equal(deletes.length,0,"Hidden confirmation cannot delete");
 staleRemove.events.click();await staleConfirm.events.click();await flush();
 assert.deepEqual(deletes,[["first",1]]);assert.deepEqual(items().map(x=>x.textContent),["Retained"],"Confirmed deletion is removed, other verified drafts survive failed refresh");
 assert.equal(find("vatra-article-draft-retry").hidden,false);
 find("vatra-article-draft-retry").events.click();await flush();
 assert.deepEqual(items().map(x=>x.textContent),["Updated"]);assert.deepEqual(requests,[null,null,null]);assert.equal(deletes.length,1);
 staleRemove.events.click();await staleConfirm.events.click();staleItem.events.click();await flush();assert.equal(deletes.length,1,"Detached draft controls cannot delete again");assert.deepEqual(requests,[null,null,null]);
 const refresh=find("vatra-article-workspace-refresh");assert.equal(refresh.hidden,false);
 refresh.events.click();refresh.events.click();await flush();assert.deepEqual(requests,[null,null,null,null],"Explicit refresh is single-flight and restarts keyset pagination");
 workspace.dispose();refresh.events.click();await flush();assert.equal(requests.length,4);
 console.log("Article workspace: failed full refresh retains confirmed drafts, removes only the confirmed deletion, and retries without deleting again; manual refresh is single-flight.");
}

{
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 function node(tag){return {tag,children:[],events:{},value:"",textContent:"",append(...items){for(const item of items){item.parent=this;this.children.push(item);}},replaceChildren(...items){this.children=[];this.append(...items);},remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);},setAttribute(){},addEventListener(name,fn){this.events[name]=fn;},focus(){}};}
 const host=node("main"),listeners=new Map(),document={documentElement:{lang:"uk"},createElement:node,createTextNode:text=>({...node("#text"),textContent:text})};
 const window={addEventListener(name,fn){listeners.set(name,fn);},removeEventListener(name,fn){if(listeners.get(name)===fn)listeners.delete(name);}};
 const navigator={onLine:true},context={window,document,navigator,AbortController,setTimeout,clearTimeout,URL};
 for(const name of ["article-model","article-ui"])runInNewContext(await readFile("assets/js/"+name+".js","utf8"),context);
 const walk=n=>[n,...n.children.flatMap(walk)],find=cls=>walk(host).find(n=>n.className===cls);
 const writes=[];let publishes=0;
 const editor=window.ARTICLE_UI.mountEditor(host,{owner:"42",initial:window.ARTICLE_MODEL.fromPost("Body","friends",true),saveDraft:value=>new Promise((resolve,reject)=>writes.push({value,resolve,reject})),publish:async()=>{publishes++;throw Error("Uncertain publication");}});
 const title=find("vatra-article-editor-title"),edit=value=>{title.value=value;title.events.input();};
 const online=()=>listeners.get("online")?.();
 edit("First edit");const first=editor.save();await flush();assert.equal(writes.length,1);
 navigator.onLine=false;online();navigator.onLine=true;online();online();
 edit("Latest edit");writes[0].reject(Error("Old network failure"));await flush();
 assert.equal(writes.length,2,"Online event before the response must trigger a single retry");
 assert.equal(writes[1].value.title,"Latest edit");writes[1].resolve(post);assert.equal(await first,true);
 assert.equal(listeners.has("online"),false);assert.equal(listeners.has("beforeunload"),false);
 edit("Another edit");const second=editor.save();await flush();online();writes[2].resolve(post);await second;await flush();
 assert.equal(writes.length,3,"A successful in-flight save must not be repeated");
 edit("Fails twice");const third=editor.save();await flush();online();online();writes[3].reject(Error("first"));await flush();
 assert.equal(writes.length,5);writes[4].reject(Error("second"));assert.equal(await third,false);await flush();
 assert.equal(writes.length,5,"No automatic retry loop without another reconnect");
 assert.equal(listeners.has("beforeunload"),true);
 const publish=find("vatra-article-editor").events.submit({preventDefault(){}});
 await publish;online();await flush();assert.equal(publishes,1);assert.equal(writes.length,5,"Reconnect never repeats an uncertain publication");
 edit("Dispose during save");const leaving=editor.save();await flush();online();editor.dispose();writes[5].reject(Error("Closed"));await leaving;await flush();
 assert.equal(writes.length,6);assert.equal(listeners.has("online"),false);assert.equal(listeners.has("beforeunload"),false);
 console.log("Article autosave: reconnect during pending write, latest edit, one retry, no publish retry, and teardown passed.");
 const next=window.ARTICLE_UI.mountEditor(host,{owner:"42",initial:window.ARTICLE_MODEL.fromPost("Body","friends",true),saveDraft:value=>new Promise(resolve=>writes.push({value,resolve})),publish:async()=>{publishes++;return post;}});
 const title2=find("vatra-article-editor-title");title2.value="Safe";title2.events.input();
 const stopped=next.save();navigator.onLine=false;assert.equal(await stopped,false);assert.equal(writes.length,6);
 navigator.onLine=true;const inflight=next.save();await flush();assert.equal(writes.length,7);
 const send=find("vatra-article-editor").events.submit({preventDefault(){}});navigator.onLine=false;writes[6].resolve(post);await inflight;await send;
 assert.equal(publishes,1,"Do not dispatch publication if offline after waiting for autosave");
 navigator.onLine=true;title2.value="Another";title2.events.input();const deferred=next.save();next.dispose();assert.equal(await deferred,false);assert.equal(writes.length,7,"Disposed editor cannot dispatch deferred autosave");
 console.log("Article editor: offline and teardown guards before deferred autosave and after pending publication waits passed.");

}

{
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 function node(tag){return {tag,children:[],events:{},attrs:new Map(),hidden:false,textContent:"",append(...items){for(const item of items){item.parent=this;this.children.push(item);}},replaceChildren(...items){this.children=[];this.append(...items);},remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);},setAttribute(k,v){this.attrs.set(k,v);},removeAttribute(k){this.attrs.delete(k);},addEventListener(k,v){this.events[k]=v;},click(){return this.events.click?.();}};}
 const host=node("main"),window={},document={documentElement:{lang:"en"},createElement:node};
 const scope={window,document,URL,AbortController,setTimeout,clearTimeout,queueMicrotask};
 for(const name of ["article-model","article-ui"])runInNewContext(await readFile("assets/js/"+name+".js","utf8"),scope);
 const requests=[],visibility=[],destroyed=[];
 const destroy=window.ARTICLE_UI.mountReader(host,{owner:"42",postId:post,root:"https://example.com/VATRA/",article:{...value("Reader"),comments_enabled:true},mountComments(panel,id,{signal}){
  return new Promise((resolve,reject)=>requests.push({signal,resolve,reject}));
 }});
 const walk=n=>[n,...n.children.flatMap(walk)],find=cls=>walk(host).find(n=>n.className===cls);
 const toggle=find("vatra-article-comments-toggle"),panel=find("ui-vatra-article-comments-panel");
 assert.equal(requests.length,0);
 const first=toggle.click();await tick();assert.equal(requests.length,1);assert.equal(panel.attrs.get("aria-busy"),"true");
 await toggle.click();assert.equal(requests[0].signal.aborted,true);assert.equal(panel.hidden,true);assert.equal(panel.attrs.has("aria-busy"),false);
 const second=toggle.click();await tick();assert.equal(requests.length,2);
 requests[0].resolve(()=>destroyed.push("old"));await first;assert.deepEqual(destroyed,["old"]);assert.equal(panel.attrs.get("aria-busy"),"true");
 requests[1].reject(Error("Current mount failed"));await second;assert.equal(panel.textContent,"Comments unavailable.");assert.equal(panel.attrs.has("aria-busy"),false);
 await toggle.click();const third=toggle.click();await tick();assert.equal(panel.textContent,"","Clear previous failure while retrying comments");
 const active=()=>destroyed.push("active");active.setVisible=value=>visibility.push(value);
 requests[2].resolve(active);await third;assert.deepEqual(visibility,[true]);
 await toggle.click();await toggle.click();assert.deepEqual(visibility,[true,false,true]);assert.equal(requests.length,3);
 destroy();destroy();assert.deepEqual(destroyed,["old","active"]);
 const late=window.ARTICLE_UI.mountReader(host,{owner:"42",postId:post,root:"https://example.com/VATRA/",article:{...value("Reader"),comments_enabled:true},mountComments(panel,id,{signal}){return new Promise(resolve=>requests.push({signal,resolve}));}});
 const pending=find("vatra-article-comments-toggle").click();await tick();late();assert.equal(requests[3].signal.aborted,true);
 requests[3].resolve(()=>destroyed.push("late"));await pending;assert.deepEqual(destroyed,["old","active","late"]);
 console.log("Article reader comments: close during lazy mount, immediate reopen, stale cleanup, retry and disposal passed.");
 const client={},names=[],bindings=[],lookups=[];
 window.ARTICLE_PERSISTENCE={loadPublished:async()=>({postId:post,owner:"42",createdAt:"2026-12-02T12:00:00Z",article:{...value("Reader"),comments_enabled:false}})};
 window.VATRA_FEATURES={load(name){assert.equal(name,"comment-names");names.push(name);return Promise.resolve({
  bindViewer(c,id){assert.equal(c,client);bindings.push(id);},
  get(c,ids){assert.equal(c,client);assert.equal(ids.length,1);assert.equal(ids[0],"42");return new Promise(resolve=>lookups.push(resolve));}
 });}};
 const options={client,userId:uid,root:"https://example.com/VATRA/",url:"https://example.com/VATRA/article?id="+post};
 const unmount=window.ARTICLE_UI.mountRoute(host,options);await tick();
 const byline=find("vatra-article-reader-byline"),date=byline.textContent;
 assert.ok(date.includes("2026"),"Publication date is visible before the author lookup finishes");
 assert.equal(find("vatra-article-reader-title").textContent,"Reader");
 assert.deepEqual(names,["comment-names"]);assert.deepEqual(bindings,[uid]);assert.equal(lookups.length,1);
 lookups[0]({data:[{vatra_id:7,display_name:"Wrong"},{vatra_id:42,display_name:"VATRA Author"}],error:null});await tick();
 assert.equal(byline.textContent,"VATRA Author · "+date);unmount();
 const close=window.ARTICLE_UI.mountRoute(host,options);await tick();const stale=find("vatra-article-reader-byline");close();
 lookups[1]({data:[{vatra_id:42,display_name:"Stale"}],error:null});await tick();assert.equal(stale.textContent,date);
 const reject=window.ARTICLE_UI.mountRoute(host,options);await tick();lookups[2]({data:[],error:Error("Name unavailable")});await tick();
 assert.equal(find("vatra-article-reader-byline").textContent,date);reject();
 console.log("Article metadata: date, lazy public name, account binding, wrong-author filtering and disposal passed.");

}

{
 const tick=()=>new Promise(resolve=>setImmediate(resolve)),timers=new Map(),modules=[];let seq=0,mountComments,mounts=0;
 const elements=new Map(["#vatra-article-app","#vatra-article-status","#vatra-article-home"].map(k=>[k,{textContent:"",hidden:false,replaceChildren(){}}]));
 const client={auth:{getUser:async()=>({data:{user:{id:uid,email_confirmed_at:"yes"}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},from(table){
  const q={select(){return q;},eq(){return q;},abortSignal(){return q;},async maybeSingle(){return {data:table==="accounts"?{member_id:42}:{state:"active"}};}};return q;
 }};
 const window={VATRA_HOST_ALLOWED:true,VATRA_LANGUAGE:{ready:Promise.resolve(),locale:"en"},supabase:{createClient:()=>client},addEventListener(){},VATRA_FEATURES:{articleStorage:()=>true,load(name){
  if(name==="article")return Promise.resolve({mountRoute(app,options){mountComments=options.mountComments;return ()=>{};}});
  assert.equal(name,"article-comments");return new Promise(resolve=>modules.push(resolve));
 }}};
 runInNewContext(await readFile("assets/js/article-route.js","utf8"),{window,document:{querySelector:k=>elements.get(k),documentElement:{lang:"en"}},location:{href:"https://example.com/VATRA/article?id="+post},URL,AbortController,setTimeout(fn,ms){timers.set(++seq,{fn,ms});return seq;},clearTimeout(id){timers.delete(id);}});
 await tick();assert.equal(typeof mountComments,"function");assert.equal(timers.size,0);
 const panel={isConnected:true},context={owner:"77",article:{title:"Reader",comments_enabled:true}},controller=new AbortController();
 const module={mount(){mounts++;return ()=>{};}};
 const pending=mountComments(panel,post,{...context,signal:controller.signal});
 await tick();assert.equal(modules.length,1);assert.equal(timers.size,1);
 controller.abort();await assert.rejects(pending,/closed/);assert.equal(timers.size,0);
 modules.shift()(module);await tick();assert.equal(mounts,0,"A hidden reader must not mount comments after the shared module resolves");
 await mountComments(panel,post,{...context,signal:controller.signal});assert.equal(modules.length,0,"Do not dispatch an already cancelled mount");
 const reopened=mountComments(panel,post,context);await tick();modules.shift()(module);
 assert.equal(typeof await reopened,"function");assert.equal(mounts,1);assert.equal(timers.size,0);
 console.log("Article comment route: aborted wait releases deadline and ignores stale module result; reopen mounts exactly once.");
}

{
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 function node(tag){return {tag,children:[],events:{},value:"",textContent:"",append(...items){for(const item of items){item.parent=this;this.children.push(item);}},replaceChildren(...items){this.children=[];this.append(...items);},remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);},setAttribute(){},addEventListener(k,v){this.events[k]=v;},focus(){}};}
 const host=node("main"),document={documentElement:{lang:"en"},createElement:node,createTextNode:text=>({...node("#text"),textContent:text})},window={addEventListener(){},removeEventListener(){}};
 for(const name of ["article-model","article-ui"])runInNewContext(await readFile("assets/js/"+name+".js","utf8"),{window,document,navigator:{onLine:true},AbortController,setTimeout,clearTimeout,URL});
 const stamp="2026-12-04T08:00:00.123456+00:00",first=Array.from({length:30},(_,i)=>({id:randomUUID(),title:"Draft "+i,revision:0,updated_at:stamp})),next={id:randomUUID(),title:"Next page",revision:0,updated_at:stamp},cursors=[];
 window.ARTICLE_PERSISTENCE={list:async(client,user,{before})=>{cursors.push(before?.id??null);return before===null?first:[next];},create(){return {load:async()=>{throw Error("Draft temporarily unavailable");},dispose(){}};}};
 const workspace=window.ARTICLE_UI.mountWorkspace(host,{client:{},userId:uid,owner:"42"});
 const walk=n=>[n,...n.children.flatMap(walk)],find=cls=>walk(host).find(n=>n.className===cls);
 await tick();const more=find("vatra-article-draft-more");assert.equal(more.hidden,false);
 find("vatra-article-draft-item").events.click();await tick();
 assert.equal(find("vatra-article-draft-retry").hidden,false);assert.equal(more.hidden,false,"A failed draft open must not remove access to later pages");
 more.events.click();await tick();assert.deepEqual(cursors,[null,first.at(-1).id]);assert.equal(more.hidden,true);assert.equal(find("vatra-article-draft-retry").hidden,true);
 assert.equal(walk(host).filter(n=>n.className==="vatra-article-draft-item").length,31);
 workspace.dispose();
 const recovered=[];cursors.length=0;
 const direct=window.ARTICLE_UI.mountWorkspace(host,{client:{},userId:uid,owner:"42",draftId:post,onDraftChange:id=>recovered.push(id)});
 await tick();assert.equal(find("vatra-article-workspace-back").hidden,false,"An unavailable deep-linked draft must offer recovery to the list");
 assert.equal(find("vatra-article-draft-retry").hidden,false);assert.deepEqual(cursors,[]);
 find("vatra-article-draft-retry").events.click();await tick();assert.equal(find("vatra-article-workspace-back").hidden,false);
 await find("vatra-article-workspace-back").events.click();await tick();
 assert.deepEqual(recovered,[null]);assert.deepEqual(cursors,[null]);assert.equal(find("vatra-article-workspace-back").hidden,true);assert.equal(walk(host).filter(n=>n.className==="vatra-article-draft-item").length,30);
 direct.dispose();
 const searches=[];
 window.ARTICLE_PERSISTENCE={list:async(_client,user,{before,search})=>{
  assert.equal(user,uid);searches.push([search,before?.id??null]);
  if(search==="failure")throw Error("Network");
  if(search==="all results")return before?[next]:first;
  if(search==="next")return [next];
  return search?[]:first;
 }};
 const searchWorkspace=window.ARTICLE_UI.mountWorkspace(host,{client:{},userId:uid,owner:"42"});
 await tick();const searchField=find("vatra-article-draft-search-input"),form=find("ui-vatra-article-draft-search"),clear=find("vatra-article-draft-search-clear");
 const submit=term=>{searchField.value=term;form.events.submit({preventDefault(){}});};
 const resultCount=()=>walk(host).filter(n=>n.className==="vatra-article-draft-item").length;
 submit("  next  ");await tick();assert.equal(resultCount(),1);assert.equal(searchField.value,"next");assert.equal(clear.hidden,false);
 submit("missing");await tick();assert.equal(resultCount(),0);assert.equal(find("vatra-article-workspace-status").textContent,"No drafts match this search.");
 submit("all results");await tick();assert.equal(resultCount(),30);find("vatra-article-draft-more").events.click();await tick();assert.equal(resultCount(),31);
 submit("failure");await tick();assert.equal(resultCount(),0,"A failed new search must not show results from another query");find("vatra-article-draft-retry").events.click();await tick();
 clear.events.click();await tick();assert.equal(resultCount(),30);assert.equal(clear.hidden,true);
 assert.deepEqual(searches,[["",null],["next",null],["missing",null],["all results",null],["all results",first.at(-1).id],["failure",null],["failure",null],["",null]]);
 searchWorkspace.dispose();submit("late");await tick();assert.equal(searches.length,8);
 console.log("Draft title search: full server query, pagination, no-results, stale-results clearing, retry, reset and disposal passed.");
 console.log("Article workspace: failed draft open preserves pagination and retry; unavailable deep link can return to confirmed list.");
}

{
 let focused;
 function node(tag){return {tag,children:[],events:{},value:"",textContent:"",disabled:false,append(...items){for(const item of items){item.parent=this;this.children.push(item);}},replaceChildren(...items){this.children=[];this.append(...items);},remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);},before(other){other.remove();this.parent.children.splice(this.parent.children.indexOf(this),0,other);other.parent=this.parent;},after(other){other.remove();this.parent.children.splice(this.parent.children.indexOf(this)+1,0,other);other.parent=this.parent;},setAttribute(){},addEventListener(name,fn){this.events[name]=fn;},focus(){if(!this.disabled)focused=this;}};}
 const host=node("main"),document={documentElement:{lang:"en"},createElement:node,createTextNode:text=>({...node("#text"),textContent:text})},window={addEventListener(){},removeEventListener(){}};
 for(const name of ["article-model","article-ui"])runInNewContext(await readFile("assets/js/"+name+".js","utf8"),{window,document,navigator:{onLine:true},AbortController,setTimeout,clearTimeout,URL});
 const editor=window.ARTICLE_UI.mountEditor(host,{owner:"42",initial:{...value("Reordering"),blocks:[{type:"paragraph",text:"One"},{type:"paragraph",text:"Two"},{type:"paragraph",text:"Three"}]},saveDraft:async()=>{},publish:async()=>post});
 const walk=n=>[n,...n.children.flatMap(walk)],findAll=cls=>walk(host).filter(n=>n.className===cls);
 const up=findAll("vatra-article-block-up")[1],second=findAll("vatra-article-block-text")[1],down=findAll("vatra-article-block-down")[1];
 focused=null;up.events.click();assert.equal(editor.read().blocks[0].text,"Two");assert.equal(focused,second,"Moving to the first position must focus the moved block instead of its disabled button");
 down.events.click();assert.equal(editor.read().blocks[1].text,"Two");assert.equal(focused,down,"Keep the move control focused while another move remains possible");
 focused=null;down.events.click();assert.equal(editor.read().blocks[2].text,"Two");assert.equal(focused,second,"Moving to the last position must focus the moved block");
 const remove=findAll("vatra-article-block-remove")[2];remove.events.click();
 assert.equal(editor.read().blocks.length,2);
 const counter=findAll("vatra-article-counter")[0].value;
 remove.events.click();up.events.click();down.events.click();second.value="Detached text";second.events.input();
 assert.equal(editor.read().blocks.length,2,"Detached controls must not delete or reorder another block");
 assert.equal(editor.read().blocks[0].text,"One");assert.equal(editor.read().blocks[1].text,"Three");
 assert.equal(findAll("vatra-article-counter")[0].value,counter,"Detached input must not modify the counter");
 const add=findAll("vatra-article-add-block")[0];
 editor.dispose();add.events.click();assert.equal(editor.read().blocks.length,2,"Disposed editor cannot add blocks");
 const mediaEditor=window.ARTICLE_UI.mountEditor(host,{owner:"42",initial:{...value("😀".repeat(200)),blocks:[{type:"media",media:{media_kind:"image",media_path:"42/posts/00000000-0000-4000-8000-000000000010.webp"},caption:"Caption"}]},saveDraft:async()=>{},publish:async()=>post});
 const [titleCount,captionCount]=findAll("vatra-article-field-counter"),title=findAll("vatra-article-editor-title")[0],caption=findAll("vatra-article-block-caption")[0];
 assert.equal(titleCount.value,"200 / 200");assert.equal(captionCount.value,"7 / 200");
 title.value="ї".repeat(201);title.events.input();assert.equal(titleCount.value,"201 / 200");assert.throws(()=>mediaEditor.read(),/article-text-limit/);
 title.value="Title";title.events.input();caption.value="😀".repeat(200);caption.events.input();assert.equal(captionCount.value,"200 / 200");assert.equal(findAll("vatra-article-counter")[0].value,"200 / 200000");
 caption.value="ї".repeat(201);caption.events.input();assert.equal(captionCount.value,"201 / 200");assert.throws(()=>mediaEditor.read(),/article-text-limit/);
 findAll("vatra-article-block-remove")[0].events.click();caption.value="Detached";caption.events.input();assert.equal(captionCount.value,"201 / 200");assert.equal(findAll("vatra-article-counter")[0].value,"0 / 200000");
 mediaEditor.dispose();
 let previewWrites=0,previewPublishes=0;
 const draftEditor=window.ARTICLE_UI.mountEditor(host,{owner:"42",initial:{...value("Preview title"),blocks:[{type:"heading",text:"First section"},{type:"quote",text:"Private quote"},{type:"heading",text:"Second section"},{type:"heading",text:"  "},{type:"list",text:"One\nTwo"}]},saveDraft:async()=>{previewWrites++;return post;},publish:async()=>{previewPublishes++;return post;}});
 const openPreview=findAll("vatra-article-draft-preview-toggle")[0],closePreview=findAll("vatra-article-draft-preview-close")[0],editorFields=findAll("ui-vatra-article-editor-fields")[0],previewPanel=findAll("ui-vatra-article-draft-preview")[0],draftForm=findAll("vatra-article-editor")[0];
 openPreview.events.click();assert.equal(editorFields.hidden,true);assert.equal(previewPanel.hidden,false);assert.equal(findAll("vatra-article-reader-title")[0].textContent,"Preview title");
 assert.equal(findAll("vatra-article-reading-time")[0].textContent,"About 1 min read");
 assert.equal(findAll("vatra-article-reader-quote")[0].textContent,"Private quote");assert.deepEqual(findAll("vatra-article-reader-list-item").map(x=>x.textContent),["One","Two"]);assert.equal(findAll("vatra-article-comments-toggle").length,0);
 const links=findAll("vatra-article-contents-link");assert.deepEqual(links.map(x=>x.textContent),["First section","Second section"]);
 links[1].events.click();assert.equal(focused,findAll("vatra-article-reader-heading")[1]);
 await draftForm.events.submit({preventDefault(){}});assert.equal(previewPublishes,0);assert.equal(previewWrites,0);
 closePreview.events.click();assert.equal(editorFields.hidden,false);assert.equal(focused,openPreview);assert.equal(findAll("vatra-article-reader").length,0);assert.equal(draftEditor.read().blocks[1].text,"Private quote");focused=null;links[1].events.click();assert.equal(focused,null,"Detached contents cannot steal focus");
 openPreview.events.click();draftEditor.dispose();assert.equal(findAll("vatra-article-reader").length,0);openPreview.events.click();assert.equal(previewWrites,0);
 let writes=0,publishes=0,resolveSave;
 const quick=window.ARTICLE_UI.mountEditor(host,{owner:"42",initial:{...value("Quick editing"),blocks:[{type:"heading",text:"One two"},{type:"quote",text:"Three"}]},saveDraft:()=>{writes++;return new Promise(resolve=>{resolveSave=resolve;});},publish:async()=>{publishes++;return post;}});
 const stat=()=>findAll("vatra-article-word-count")[0].textContent,estimate=()=>findAll("vatra-article-editor-reading-time")[0].textContent;
 assert.equal(stat(),"Words: 3");assert.equal(estimate(),"About 1 min read");
 const duplicate=findAll("vatra-article-block-duplicate")[0];duplicate.events.click();
 assert.deepEqual(Array.from(quick.read().blocks,x=>[x.type,x.text]),[["heading","One two"],["heading","One two"],["quote","Three"]]);assert.equal(stat(),"Words: 5");assert.equal(focused,findAll("vatra-article-block-text")[1]);
 const insertBelow=findAll("vatra-article-block-insert")[1];insertBelow.events.click();
 assert.deepEqual(Array.from(quick.read().blocks,x=>x.type),["heading","heading","paragraph","quote"]);assert.equal(focused,findAll("vatra-article-block-text")[2]);
 const inserted=findAll("vatra-article-block-text")[2];inserted.value="word ".repeat(200);inserted.events.input();assert.equal(stat(),"Words: 205");assert.equal(estimate(),"About 2 min read");
 const removeCopy=findAll("vatra-article-block-remove")[1];removeCopy.events.click();assert.equal(stat(),"Words: 203");insertBelow.events.click();assert.equal(quick.read().blocks.length,3);
 const form=findAll("vatra-article-editor")[0];let prevented=false;
 const key=(extra={})=>form.events.keydown({key:"s",ctrlKey:true,preventDefault(){prevented=true;},...extra});
 key({shiftKey:true});assert.equal(prevented,false);key();assert.equal(prevented,true);await Promise.resolve();assert.equal(writes,1);assert.equal(findAll("vatra-article-editor-status")[0].textContent,"Saving draft…");
 key({repeat:true});assert.equal(writes,1);resolveSave(post);await new Promise(resolve=>setImmediate(resolve));assert.equal(findAll("vatra-article-editor-status")[0].textContent,"Draft saved");
 findAll("vatra-article-draft-preview-toggle")[0].events.click();key();await Promise.resolve();assert.equal(writes,1);assert.equal(publishes,0);findAll("vatra-article-draft-preview-close")[0].events.click();
 inserted.value="x".repeat(100001);inserted.events.input();assert.equal(findAll("vatra-article-block-duplicate")[1].disabled,true);findAll("vatra-article-block-duplicate")[1].events.click();assert.equal(quick.read().blocks.length,3);
 quick.dispose();key();await Promise.resolve();assert.equal(writes,1);
 const max=window.ARTICLE_UI.mountEditor(host,{owner:"42",initial:{...value("Block limit"),blocks:Array.from({length:1000},()=>({type:"paragraph",text:""}))},saveDraft:async()=>{},publish:async()=>post});
 assert.ok(findAll("vatra-article-block-insert").every(b=>b.disabled));assert.ok(findAll("vatra-article-block-duplicate").every(b=>b.disabled));findAll("vatra-article-block-insert")[0].events.click();assert.equal(max.read().blocks.length,1000);max.dispose();
 console.log("Article editor: live word statistics, adjacent insertion, text duplication, focus, block/text limits, save shortcut and private preview safety passed.");
 console.log("Article reorder: keyboard focus, detached row events, counter safety and disposal passed.");
}

{
 const stamp="2026-12-04T08:00:00.123456+00:00",older="2026-12-04T08:00:00.123455+00:00";
 const summary=(i,updated_at=stamp)=>({id:"00000000-0000-4000-8000-"+String(i).padStart(12,"0"),title:"Draft "+i,revision:0,visibility:"friends",comments_enabled:true,updated_at});
 let available=[summary(3),summary(2),summary(1),summary(4,older)],requests=[];
 const fake={from(table){
  assert.equal(table,"article_drafts");let filter=null,range=null;const orders=[];
  const q={select(){return q;},eq(key,val){assert.equal(key,"user_id");assert.equal(val,uid);return q;},or(value){filter=value;return q;},order(key,opts){orders.push([key,opts.ascending]);return q;},range(a,b){range=[a,b];return q;},then(resolve,reject){
   requests.push({filter,range,orders});let result=available.slice().sort((a,b)=>b.updated_at.localeCompare(a.updated_at)||b.id.localeCompare(a.id));
   if(filter){const match=/^updated_at\.lt\.(.+),and\(updated_at\.eq\.(.+),id\.lt\.(.+)\)$/.exec(filter);assert.ok(match);assert.equal(match[1],match[2]);result=result.filter(r=>r.updated_at<match[1]||r.updated_at===match[1]&&r.id<match[3]);}
   return Promise.resolve({data:result.slice(range[0],range[1]+1)}).then(resolve,reject);
  }};return q;
 }};
 const first=await list(fake,uid,{limit:2});assert.deepEqual(first.map(r=>r.id),[summary(3).id,summary(2).id]);
 const cursor={id:first[1].id,updated_at:first[1].updated_at};
 available=available.filter(r=>r.id!==first[0].id&&r.id!==first[1].id);available.push(summary(9,"2026-12-04T09:00:00Z"));
 const next=await list(fake,uid,{limit:2,before:cursor});assert.deepEqual(next.map(r=>r.id),[summary(1).id,summary(4).id],"Deleting both previous rows must not skip unseen rows");
 assert.equal(requests[1].filter,"updated_at.lt."+stamp+",and(updated_at.eq."+stamp+",id.lt."+cursor.id+")");
 assert.deepEqual(requests[1].range,[0,1]);assert.deepEqual(requests[1].orders,[["updated_at",false],["id",false]]);
 for(const before of [{...cursor,updated_at:stamp+",id.neq.x"},{...cursor,updated_at:"invalid"},{...cursor,id:"wrong"}])await assert.rejects(list(fake,uid,{before}),/article-list-options/);
 for(const updated_at of ["2026-02-29T12:00:00Z","2026-04-31T00:00:00Z","2026-12-01T24:00:00Z","2026-12-01T00:00:00+00:60"])await assert.rejects(list(fake,uid,{before:{...cursor,updated_at}}),/article-list-options/);
 assert.equal(requests.length,2,"Malformed cursors must be rejected before any query");
 available=[summary(5,"wrong timestamp")];await assert.rejects(list(fake,uid),/article-list-response/);
 let receipt=[];
 const unordered={from(){const q={select(){return q;},eq(){return q;},or(){return q;},order(){return q;},range(){return q;},then(resolve){return Promise.resolve({data:receipt}).then(resolve);}};return q;}};
 for(const updated_at of ["2026-02-30T00:00:00Z","1900-02-29T00:00:00Z","2026-12-01T24:00:00Z"]){receipt=[summary(1,updated_at)];await assert.rejects(list(unordered,uid),/article-list-response/);}
 receipt=[summary(1,"2000-02-29T00:00:00.123456Z")];assert.equal((await list(unordered,uid))[0].id,summary(1).id);
 receipt=[summary(1),summary(3)];await assert.rejects(list(unordered,uid),/article-list-response/);
 receipt=[summary(2)];await assert.rejects(list(unordered,uid,{before:cursor}),/article-list-response/);
 receipt=[summary(1,"2026-12-04T09:00:00.123457+01:00")];await assert.rejects(list(unordered,uid,{before:cursor}),/article-list-response/);
 receipt=[summary(3,"2026-12-04T09:00:00.123455+01:00")];assert.equal((await list(unordered,uid,{before:cursor}))[0].id,summary(3).id);
 receipt=[{...summary(3),id:"AAAAAAAA-0000-4000-8000-000000000001"}];assert.equal((await list(unordered,uid))[0].id,"aaaaaaaa-0000-4000-8000-000000000001");
 const searchRequests=[];
 const searchClient={from(table){assert.equal(table,"article_drafts");const q={select(fields){assert.ok(!fields.includes("blocks"));return q;},eq(key,id){assert.equal(key,"user_id");assert.equal(id,uid);return q;},ilike(key,pattern){assert.equal(key,"title");searchRequests.push(pattern);return q;},or(){return q;},order(){return q;},range(){return q;},then(resolve){return Promise.resolve({data:[summary(1)]}).then(resolve);}};return q;}};
 await list(searchClient,uid,{search:"  VATRA  "});await list(searchClient,uid,{search:"100%_\\",before:cursor});
 assert.deepEqual(searchRequests,["%VATRA%","%100\\%\\_\\\\%"]);
 for(const search of [null,123,"x".repeat(201),"\u0000","\ud800"])await assert.rejects(list(searchClient,uid,{search}),/article-list-options/);
 assert.equal(searchRequests.length,2);
 console.log("Draft title query: owner scope, summary projection, escaped wildcard inputs, bounded length and keyset compatibility passed.");
 console.log("Article draft keyset: exact microseconds and tie-breaker, deleted page boundary, concurrent insert, invalid cursor and receipt validation passed.");
}

{
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 const node=tag=>({tagName:tag.toUpperCase(),children:[],events:{},append(...items){for(const item of items){item.parent=this;this.children.push(item);}},replaceChildren(...items){this.children=[];this.append(...items);},remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);},setAttribute(){},removeAttribute(){},addEventListener(k,fn){this.events[k]=fn;},removeEventListener(k,fn){if(this.events[k]===fn)delete this.events[k];}});
 const host=node("main"),window={},document={documentElement:{lang:"en"},createElement:node};
 for(const name of ["article-model","article-ui"])runInNewContext(await readFile("assets/js/"+name+".js","utf8"),{window,document,URL,AbortController,setTimeout,clearTimeout});
 let calls=0;const cover={media_kind:"image",media_path:"42/posts/"+randomUUID()+".png"};
 const dispose=window.ARTICLE_UI.mountReader(host,{owner:"42",postId:post,root:"https://example.com/VATRA/",article:{...value("Reader"),cover,comments_enabled:false},resolveMedia:async()=>{if(++calls===1)throw Error("First read failed");return "https://media.example.invalid/image.png";}});
 const walk=n=>[n,...n.children.flatMap(walk)],find=cls=>walk(host).find(n=>n.className===cls);
 await tick();const previous=find("vatra-article-media-retry");assert.ok(previous);
 previous.events.click();await tick();assert.equal(calls,2);assert.ok(find("vatra-article-reader-media"));
 previous.events.click();await tick();assert.equal(calls,2,"Detached reader retry cannot restart a loaded preview");
 dispose();dispose();assert.equal(host.children.length,0);
 console.log("Article reader: detached media retry cannot restart a successful preview; teardown is idempotent.");
}

{
 const conversion=window.ARTICLE_PERSISTENCE.createPostConversion(client,{userId:uid,owner:"42"}),before=rows.size,body="🔥".repeat(10000)+"  preserve trailing whitespace  ";
 insertFailure="after";
 await assert.rejects(conversion.save({body,visibility:"friends"}),/Response lost/);
 assert.equal(rows.size,before+1);
 const id=await conversion.save({body,visibility:"friends"});
 assert.equal(rows.size,before+1,"Conversion retries must reconcile the original draft identity");
 assert.equal(rows.get(id).blocks[0].text,body);
 assert.equal(await conversion.save({body:body+"!",visibility:"only_me"}),id);
 assert.equal(rows.get(id).blocks[0].text,body+"!");assert.equal(rows.get(id).visibility,"only_me");
 conversion.dispose();await assert.rejects(conversion.save({body,visibility:"friends"}),/closed/);
 console.log("Post conversion: ambiguous insert receipt, stable draft ID, exact Unicode text and changed audience preserved.");
}
{
 const source=await readFile("assets/js/post-composer-ui.js","utf8"),start=source.indexOf("function createArticleConversion("),end=source.indexOf("function bind(",start);
 assert.ok(start>=0&&end>start);
 const scope={};runInNewContext(source.slice(start,end)+"\nglobalThis.make=createArticleConversion;",scope);
 let active=true,errors=0,creates=0,disposed=0;const locks=[],nav=[],loads=[],writes=[];
 const controller=scope.make({load:()=>new Promise(resolve=>loads.push(resolve)),create:()=>{creates++;return {save:snapshot=>new Promise((resolve,reject)=>writes.push({snapshot,resolve,reject})),dispose:()=>disposed++};},active:()=>active,navigate:id=>nav.push(id),failed:()=>errors++,lock:value=>locks.push(value)});
 const tick=()=>new Promise(resolve=>setImmediate(resolve)),snapshot={body:"Full original text ",visibility:"friends"};
 const first=controller.run(snapshot);assert.equal(controller.busy(),true);await controller.run(snapshot);assert.equal(loads.length,1);
 loads.shift()();await tick();writes[0].reject(Error("Lost receipt"));await first;assert.equal(errors,1);assert.equal(creates,1);assert.deepEqual(nav,[]);
 const retry=controller.run(snapshot);loads.shift()();await tick();assert.equal(creates,1);writes[1].resolve(post);await retry;assert.deepEqual(nav,[post]);assert.equal(disposed,0);
 controller.cancel();assert.equal(disposed,1);
 const leaving=controller.run(snapshot);controller.cancel();loads.shift()();await leaving;assert.equal(creates,1,"Closing composer before module load must not create a new session");
 const pending=controller.run(snapshot);loads.shift()();await tick();assert.equal(creates,2);controller.cancel();assert.equal(disposed,2);
 const next=controller.run(snapshot);loads.shift()();await tick();assert.equal(creates,3);writes[2].resolve(post);await pending;assert.equal(controller.busy(),true,"Stale completion must not unlock a newer conversion");
 writes[3].resolve(post);await next;assert.deepEqual(nav,[post,post]);controller.cancel();
 const stale=controller.run(snapshot);loads.shift()();await tick();active=false;writes[4].resolve(post);await stale;assert.deepEqual(nav,[post,post]);controller.cancel();
 assert.equal(controller.busy(),false);assert.equal(locks.at(-1),false);
 console.log("Post conversion controller: single-flight, same-session retry, late navigation suppression, close and newer action isolation passed.");
}
{
 const source=await readFile("assets/js/article-route.js","utf8"),start=source.indexOf("function deadline("),end=source.indexOf("function accountRead(",start);assert.ok(start>=0&&end>start);
 let now=1000,seq=0,calls=0,finish;const timers=new Map(),lifetime=new AbortController();
 const scope={lifetime,Date:{now:()=>now},setTimeout(fn,ms){timers.set(++seq,fn);return seq;},clearTimeout(id){timers.delete(id);}};
 runInNewContext(source.slice(start,end)+"\nglobalThis.deadline=deadline;",scope);
 const expired=new AbortController(),first=scope.deadline(()=>{calls++;return 1;},15000,expired);now+=15001;
 await assert.rejects(first,/timed out/);assert.equal(calls,0);assert.equal(expired.signal.aborted,true);
 const secondController=new AbortController(),second=scope.deadline(()=>{calls++;return new Promise(resolve=>finish=resolve);},15000,secondController);
 await Promise.resolve();now+=15001;finish("late");await assert.rejects(second,/timed out/);assert.equal(secondController.signal.aborted,true);
 assert.equal(await scope.deadline(()=>42,15000),42);assert.equal(timers.size,0);
 console.log("Article route: delayed browser timer cannot dispatch or accept an expired account/feature request.");
}

{
 const tasks=new Map();let seq=0,created=0;
 function node(tag){if(tag==="li")created++;return {tag,children:[],textContent:"",append(...items){this.children.push(...items);},replaceChildren(...items){this.children=items;},remove(){this.removed=true;},setAttribute(){}};}
 const host=node("main"),window={},document={documentElement:{lang:"en"},createElement:node};
 const scope={window,document,URL,AbortController,setTimeout(fn,ms){assert.equal(ms,0);tasks.set(++seq,fn);return seq;},clearTimeout(id){tasks.delete(id);}};
 for(const name of ["article-model","article-ui"])runInNewContext(await readFile("assets/js/"+name+".js","utf8"),scope);
 const rows=Array.from({length:2000},(_,i)=>i%7===0?"":"line "+i+" 🔥");
 const opts={owner:"42",postId:post,root:"https://example.test/VATRA/",article:{title:"Large lists",visibility:"public",comments_enabled:false,cover:null,blocks:[{type:"list",text:rows.join("\n")},{type:"list",text:"last\n\nend"}]}};
 const walk=n=>[n,...n.children.flatMap(walk)],lists=()=>walk(host).filter(n=>n.tag==="ul");
 const dispose=window.ARTICLE_UI.mountReader(host,opts);assert.ok(created<=256,"Initial reader mount must not build the entire huge list");assert.equal(tasks.size,1);assert.equal(lists()[1].children.length,0);
 while(tasks.size){const [id,run]=tasks.entries().next().value;tasks.delete(id);const before=created;run();assert.ok(created-before<=256);}
 assert.deepEqual(lists()[0].children.map(n=>n.textContent),rows.filter(Boolean));assert.deepEqual(lists()[1].children.map(n=>n.textContent),["last","end"]);dispose();
 const cleanup=window.ARTICLE_UI.mountReader(host,opts),late=[...tasks.values()][0],initial=created;cleanup();assert.equal(tasks.size,0);late();assert.equal(created,initial);
 console.log("Article large lists: bounded DOM batches, line order, Unicode, blank lines and disposal passed.");
}

{
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 function node(tag){return {tag,children:[],events:{},value:"",textContent:"",append(...items){for(const item of items){item.parent=this;this.children.push(item);}},replaceChildren(...items){this.children=[];this.append(...items);},remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);},setAttribute(){},addEventListener(name,fn){this.events[name]=fn;},focus(){}};}
 const host=node("main"),document={documentElement:{lang:"en"},createElement:node,createTextNode:text=>({...node("#text"),textContent:text})},window={addEventListener(){},removeEventListener(){},ARTICLE_PERSISTENCE:{create,list}};
 for(const name of ["article-model","article-ui"])runInNewContext(await readFile("assets/js/"+name+".js","utf8"),{window,document,navigator:{onLine:true},AbortController,setTimeout,clearTimeout,URL});
 const original=create(client,{userId:uid,owner:"42"}),originalId=await original.saveDraft(value("Original before conflict")),ids=[];
 const workspace=window.ARTICLE_UI.mountWorkspace(host,{client,userId:uid,owner:"42",draftId:originalId,onDraftChange:id=>ids.push(id)});
 await flush();const walk=n=>[n,...n.children.flatMap(walk)],find=cls=>walk(host).find(n=>n.className===cls);
 const title=find("vatra-article-editor-title"),save=find("vatra-article-save-draft"),copy=find("vatra-article-save-copy"),submit=find("vatra-article-publish");
 await original.saveDraft(value("Other tab latest"));
 title.value="My unsaved edits";title.events.input();save.events.click();await flush();
 assert.equal(copy.hidden,false);assert.equal(save.disabled,true);assert.equal(submit.disabled,true);assert.match(find("vatra-article-editor-status").textContent,/changed elsewhere/);
 assert.equal(rows.get(originalId).title,"Other tab latest");const before=calls.length;
 save.events.click();await find("vatra-article-editor").events.submit({preventDefault(){}});await flush();assert.equal(calls.length,before);
 insertFailure="after";await copy.events.click();await flush();assert.equal(copy.hidden,false);assert.deepEqual(ids,[originalId]);
 const newRows=[...rows.values()].filter(row=>row.title==="My unsaved edits");assert.equal(newRows.length,1);
 title.value="My updated copy";title.events.input();await copy.events.click();await flush();
 const newId=newRows[0].id;assert.notEqual(newId,originalId);assert.deepEqual(ids,[originalId,newId]);assert.equal(rows.get(newId).title,"My updated copy");assert.equal(rows.get(originalId).title,"Other tab latest");
 assert.equal(copy.hidden,true);assert.equal(save.disabled,false);assert.equal(submit.disabled,false);
 title.value="Continue on copy";title.events.input();save.events.click();await flush();assert.equal(rows.get(newId).title,"Continue on copy");assert.equal(rows.get(originalId).title,"Other tab latest");
 workspace.dispose();original.dispose();
 console.log("Article conflict recovery: explicit new draft, ambiguous copy receipt retry, original preserved, later saves target the copy.");
}


{
 function node(tag){return {tag,children:[],textContent:"",append(...items){for(const item of items){item.parent=this;this.children.push(item);}},replaceChildren(...items){this.children=[];this.append(...items);},remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);},setAttribute(){},addEventListener(){}};}
 const host=node("main"),window={},document={documentElement:{lang:"uk"},createElement:node,createTextNode:text=>({...node("#text"),textContent:text})};
 const scope={window,document,URL,AbortController,setTimeout,clearTimeout,IntersectionObserver:class{observe(){}disconnect(){}unobserve(){}}};
 for(const name of ["article-model","article-ui"])runInNewContext(await readFile("assets/js/"+name+".js","utf8"),scope);
 const media={media_kind:"image",media_path:"42/posts/00000000-0000-4000-8000-000000000010.webp"};
 const walk=n=>[n,...n.children.flatMap(walk)],time=()=>walk(host).find(n=>n.className==="vatra-article-reading-time")?.textContent;
 const render=(blocks,locale="uk",draftPreview=false)=>{
  document.documentElement.lang=locale;
  const dispose=window.ARTICLE_UI.mountReader(host,{owner:"42",postId:post,root:"https://example.test/VATRA/",author:"Автор",date:"4 грудня",article:{...value("Test title"),comments_enabled:false,blocks},draftPreview});
  const result=time();dispose();return result;
 };
 const blocks=[{type:"paragraph",text:"слово ".repeat(197)},{type:"heading",text:"п’ять"},{type:"quote",text:"e\u0301cole"},{type:"list",text:"будь-який"},{type:"media",media,caption:"підпис"}];
 const locales={uk:"Приблизно 2 хв читання",en:"About 2 min read",pl:"Około 2 min czytania",de:"Ca. 2 Min. Lesezeit",fr:"Environ 2 min de lecture",it:"Circa 2 min di lettura",ka:"კითხვის დრო: დაახლოებით 2 წთ",bg:"Около 2 мин четене"};
 for(const [locale,label] of Object.entries(locales))assert.equal(render(blocks,locale),label);
 assert.equal(render(blocks.slice(0,-1),"en"),"About 1 min read");
 assert.equal(render(blocks,"en",true),"About 2 min read");
 assert.equal(render([{type:"media",media,caption:""}]),undefined);
 assert.equal(render([{type:"paragraph",text:"🔥 …"}],"en",true),undefined);
 assert.equal(render([{type:"paragraph",text:"x ".repeat(100000)}],"en"),"About 500 min read");
 console.log("Article reading time: eight locales, Unicode, captions, exact boundaries, private preview and maximum text verified.");
}
