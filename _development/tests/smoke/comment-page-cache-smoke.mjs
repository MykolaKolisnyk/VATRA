// VATRA: comment pages are viewer-scoped, bounded, short-lived and write-invalidated.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

const full=await readFile("assets/js/post-interactions.js","utf8");
const start=full.indexOf(" const COMMENT_PAGE_TTL_MS=15_000,COMMENT_PAGE_MAX=32;");
const end=full.indexOf(" const engagementQueryCache=new WeakMap()",start);
assert.ok(start>0&&end>start,"Locate the real comment page implementation");
let now=Date.parse("2026-11-14T12:00:00Z");
class FakeDate extends Date{static now(){return now;}}
const env={
 Date:FakeDate,Map,WeakMap,Set,Promise,String,Number,JSON,Error,
 validUUID:value=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value))
};
runInNewContext(full.slice(start,end)+"\nglobalThis.commentCacheTest={commentThreadPage,invalidateComments};",env);
const {commentThreadPage,invalidateComments}=env.commentCacheTest;
const id="94fe25a7-77d5-4abf-b077-cdd932161a52";
const params={p_kind:"person",p_post_id:id,p_sort:"newest",p_parent:null,p_offset:0,p_limit:7};
function fakeClient(){
 let calls=0,listener;
 const requests=[];
 const client={
  auth:{onAuthStateChange(fn){listener=fn;}},
  rpc(name,args){
   assert.equal(name,"comment_thread-page");
   assert.equal(args.p_post_id,id);
   calls++;
   return new Promise(resolve=>requests.push(resolve));
  }
 };
 return {client,requests,get calls(){return calls;},complete(rows=[],error=null){
  const resolve=requests.shift();
  assert.ok(resolve,"Expected a pending RPC");
  resolve({data:rows,error});
 },event(name,session){assert.ok(listener);listener(name,session);}};
}
const row=body=>({id,body,author_vatra_id:"12"});
{
 const a=fakeClient();
 const first=commentThreadPage(a.client,params);
 const second=commentThreadPage(a.client,params);
 assert.equal(a.calls,1,"Identical concurrent page opens should share one RPC");
 a.complete([row("first")]);
 const [x,y]=await Promise.all([first,second]);
 assert.equal(x.error,null);
 assert.equal(y.error,null);
 assert.equal(x.data[0].body,"first");
 x.data[0].body="changed by UI";
 assert.equal((await commentThreadPage(a.client,params)).data[0].body,"first",
  "Callers must not mutate cached rows");
 assert.equal(a.calls,1);
 now+=15_100;
 const expired=commentThreadPage(a.client,params);
 assert.equal(a.calls,2,"TTL expiry should re-read RLS data");
 a.complete([row("fresh")]);
 assert.equal((await expired).data[0].body,"fresh");
 const anotherSort=commentThreadPage(a.client,{...params,p_sort:"relevant"});
 assert.equal(a.calls,3,"Different ordering must have independent cache keys");
 a.complete([row("sorted")]);await anotherSort;
 invalidateComments(a.client,"person",id); // successful insert/comment-like must call this
 const afterWrite=commentThreadPage(a.client,params);
 assert.equal(a.calls,4,"Write invalidation must re-read current comment rows");
 a.complete([row("new comment")]);
 assert.equal((await afterWrite).data[0].body,"new comment");
}
{
 const a=fakeClient();
 const old=commentThreadPage(a.client,params);
 const session={user:{id:"viewer-a"},access_token:"test-token-a"};
 a.event("INITIAL_SESSION",session);a.event("TOKEN_REFRESHED",session);a.event("SIGNED_IN",session);
 assert.equal(a.calls,1);
 a.event("SIGNED_OUT");
 const fresh=commentThreadPage(a.client,params);
 assert.equal(a.calls,2,"Account switches must never reuse prior RPCs");
 a.complete([row("old session")]); // stale first
 const stale=await old;
 assert.ok(stale.error,"Old RPC results must not cross sessions");
 a.complete([row("new session")]);
 assert.equal((await fresh).data[0].body,"new session");
 assert.equal((await commentThreadPage(a.client,params)).data[0].body,"new session");
}
{
 const a=fakeClient(),b=fakeClient();
 const one=commentThreadPage(a.client,params);
 const two=commentThreadPage(b.client,params);
 assert.equal(a.calls,1);assert.equal(b.calls,1);
 a.complete([row("viewer A")]);b.complete([row("viewer B")]);
 assert.equal((await one).data[0].body,"viewer A");
 assert.equal((await two).data[0].body,"viewer B");
}
{
 const a=fakeClient();
 const failed=commentThreadPage(a.client,params);
 a.complete([],Error("PostgREST unavailable"));
 assert.ok((await failed).error);
 const retry=commentThreadPage(a.client,params);
 assert.equal(a.calls,2,"Failures cannot poison the cache");
 a.complete([row("recovered")]);
 assert.equal((await retry).data[0].body,"recovered");
 assert.ok((await commentThreadPage(a.client,{...params,p_sort:"bad"})).error);
 assert.equal(a.calls,2,"Invalid sort should not call RPC");
}
{
 const a=fakeClient(),session={user:{id:"viewer-a"},access_token:"test-token-a"};
 const old=commentThreadPage(a.client,params);
 a.event("INITIAL_SESSION",session);
 a.event("SIGNED_IN",session);
 const shared=commentThreadPage(a.client,params);
 assert.equal(a.calls,1,"Identical auth events must preserve a pending request");
 a.event("TOKEN_REFRESHED",{...session,access_token:"test-token-b"});
 const current=commentThreadPage(a.client,params);
 assert.equal(a.calls,2,"Changed token invalidates the prior session snapshot");
 a.complete([row("old token")]);a.complete([row("new token")]);
 assert.ok((await old).error);assert.ok((await shared).error);
 assert.equal((await current).data[0].body,"new token");
 a.event("INITIAL_SESSION",{user:{id:"viewer-b"},access_token:"test-token-c"});
 const switched=commentThreadPage(a.client,params);
 assert.equal(a.calls,3,"A later initial-session event cannot preserve another viewer's cache");
 a.complete([row("new viewer")]);assert.equal((await switched).data[0].body,"new viewer");
}
console.log("VATRA comment cache: single-flight, TTL, account isolation, writes and failure retry passed.");

{
 const a=fakeClient(),pages=Array.from({length:48},(_,i)=>commentThreadPage(a.client,{...params,p_offset:i}));
 const duplicate=commentThreadPage(a.client,params);
 assert.equal(a.calls,48,"Pending comments must survive pressure on settled cache");
 while(a.requests.length)a.complete([row("ok")]);
 await Promise.all([...pages,duplicate]);
 assert.equal((await commentThreadPage(a.client,{...params,p_offset:47})).data[0].body,"ok");
 assert.equal(a.calls,48);
}
{
 const a=full.indexOf(" const engagementQueryCache="),b=full.indexOf("function appendAudience(",a);
 const ctx={Map,WeakMap,WeakSet,Set,Date,Promise,validUUID:env.validUUID};
 runInNewContext(full.slice(full.indexOf(" function watchViewerCache("),full.indexOf(" const commentPageCaches="))+full.slice(a,b)+"\nglobalThis.api={prefetchEngagement,engagementQueryCache};",ctx);
 let calls=0;const finish=[],client={rpc(){calls++;return new Promise(resolve=>finish.push(resolve));}};
 const posts=i=>[{id:"94fe25a7-77d5-4abf-b077-"+String(i).padStart(12,"0"),kind:"person"}];
 const pages=Array.from({length:24},(_,i)=>ctx.api.prefetchEngagement(client,posts(i)));
 const duplicate=ctx.api.prefetchEngagement(client,posts(0));
 assert.equal(calls,24);
 finish.forEach(resolve=>resolve({data:[],error:null}));
 await Promise.all([...pages,duplicate]);
 assert.equal(ctx.api.engagementQueryCache.get(client).entries.size,16);
}

{
 const otherId="94fe25a7-77d5-4abf-b077-cdd932161a53";
 const requests=[];let auth;
 const client={auth:{onAuthStateChange(fn){auth=fn;}},rpc(name,args){
  assert.equal(name,"comment_thread-page");
  return new Promise(resolve=>requests.push({args,resolve}));
 }};
 const other={...params,p_post_id:otherId};
 const group={...params,p_kind:"group"};
 const reply={...params,p_parent:otherId};
 const first=commentThreadPage(client,params),shared=commentThreadPage(client,params),otherRead=commentThreadPage(client,other),groupRead=commentThreadPage(client,group),replyRead=commentThreadPage(client,reply);
 assert.equal(requests.length,4);
 invalidateComments(client,"person",id);
 const current=commentThreadPage(client,params);
 assert.equal(requests.length,5);
 for(const [i,request] of requests.entries())request.resolve({data:[row("row "+i)],error:null});
 assert.ok((await first).error);assert.ok((await shared).error);assert.ok((await replyRead).error);
 assert.equal((await otherRead).data[0].body,"row 1");
 assert.equal((await groupRead).data[0].body,"row 2");
 assert.equal((await current).data[0].body,"row 4");
 assert.equal((await commentThreadPage(client,other)).data[0].body,"row 1");
 assert.equal((await commentThreadPage(client,group)).data[0].body,"row 2");
 assert.equal(requests.length,5,"Unrelated thread cache entries remain valid");
 auth("SIGNED_OUT");
 const reload=commentThreadPage(client,other);assert.equal(requests.length,6);
 requests[5].resolve({data:[row("new session")],error:null});
 assert.equal((await reload).data[0].body,"new session");
}
console.log("VATRA comments: targeted mutation invalidation, pending reader isolation and global session clearing passed.");

{
 const a=full.indexOf("    let replyOffset=0,"),b=full.indexOf("    expand.hidden=replyCount===0;label();",a);
 assert.ok(a>=0&&b>a);
 const make=()=>({hidden:true,disabled:false,rows:[],addEventListener(){},replaceChildren(){this.rows=[];},append(row){this.rows.push(row);}});
 const viewer={generation:0},requests=[],scope={card:{isConnected:true},panel:{isConnected:true,hidden:false},commentsOnly:true,commentEvents:{signal:{aborted:false}},commentPageState:()=>viewer,tr:a=>a,expand:make(),repliesList:make(),moreReplies:make(),commentThreadPage:()=>new Promise(resolve=>requests.push(resolve)),client:{from:()=>({select:()=>({in:()=>({eq:async()=>({data:[],error:null})})})})},kind:"person",post:{id},commentSort:"newest",item:{id:"parent"},replySize:2,authorMap:async()=>({}),optionalPostRead:operation=>operation(),postReadSignal:query=>query,userId:"viewer",renderComment:row=>row.id,feedback:()=>{},rootReplies:new Map(),initialReplyCount:3};
 runInNewContext(full.slice(a,b)+"\nglobalThis.api={setOpen,loadReplies};",scope);
 const first=scope.api.setOpen(true);
 await scope.api.setOpen(false);
 requests.shift()({data:[{id:"a"},{id:"b"},{id:"c"}],error:null});
 await first;
 assert.ok(scope.repliesList.hidden&&scope.moreReplies.hidden,"Late responses cannot reopen a collapsed thread");
 await scope.api.setOpen(true);
 assert.ok(!scope.repliesList.hidden&&!scope.moreReplies.hidden,"Reopening uses the known pagination state");
 const old=scope.api.loadReplies(true);
 await scope.rootReplies.get("parent").expand(true);
 requests.shift()({data:[{id:"stale"}],error:null});
 await old;
 assert.equal(requests.length,1,"Reload requested while busy must be queued");
 assert.equal(scope.repliesList.rows.length,0);
 requests.shift()({data:[{id:"new"}],error:null});
 for(let i=0;i<10;i++)await Promise.resolve();
 assert.deepEqual(scope.repliesList.rows,["new"]);
 let finishAuthor,finishLikes,likeReads=0;
 scope.authorMap=()=>new Promise(resolve=>{finishAuthor=resolve;});
 scope.client.from=()=>({select:()=>({in:()=>({eq:()=>{likeReads++;return new Promise(resolve=>{finishLikes=resolve;});}})})});
 const stale=scope.api.loadReplies(true);
 requests.shift()({data:[{id:"private-old"}],error:null});
 for(let i=0;i<3;i++)await Promise.resolve();
 assert.equal(likeReads,1,"Likes lookup must start without waiting for author metadata");
 assert.equal(typeof finishAuthor,"function");
 viewer.generation++;
 finishAuthor({});finishLikes({data:[],error:null});
 await stale;
 assert.equal(scope.repliesList.rows.length,0,"Old-session rows cannot render after metadata requests");
 let authorReads=0;
 scope.authorMap=async()=>{authorReads++;return {};};
 const closing=scope.api.loadReplies(true);
 scope.commentEvents.signal.aborted=true;
 requests.shift()({data:[{id:"closed-reader"}],error:null});
 await closing;
 assert.equal(authorReads,0,"Disposed article must not start metadata requests");
 assert.equal(likeReads,1,"Disposed article must not start likes requests");
 assert.equal(scope.repliesList.rows.length,0,"Disposed article cannot render late replies");
 scope.commentEvents.signal.aborted=false;
 const detached=scope.api.loadReplies(true);scope.card.isConnected=false;
 requests.shift()({data:[{id:"detached"}],error:null});await detached;
 assert.equal(authorReads,0,"Removed root cannot start reply metadata requests");
 assert.equal(scope.repliesList.rows.length,0);
}
console.log("VATRA replies: collapse during read and queued refresh passed.");

{
 const source=full.slice(full.indexOf(" function createCommentPager("),full.indexOf(" function mount(client,post,container,settings={})"));
 for(const supported of [true,false]){
  const observers=[],listeners=new Set();
  const document={addEventListener(type,cb,opts){assert.equal(type,"scroll");assert.ok(opts.capture&&opts.passive);listeners.add(cb);},
   removeEventListener(type,cb,capture){assert.equal(type,"scroll");assert.equal(capture,true);listeners.delete(cb);}};
  class IO{constructor(fn){this.fn=fn;observers.push(this);}observe(node){this.node=node;}disconnect(){this.disconnected=true;}}
  const make=new Function("IntersectionObserver","document","innerHeight",source+"return createCommentPager;")(supported?IO:undefined,document,800);
  const panel={hidden:true,isConnected:true},sentinel={getBoundingClientRect(){return {top:100};}};
  let loads=0,ready=true;
  const pager=make(panel,sentinel,()=>ready,()=>loads++);
  assert.equal(observers.length+listeners.size,0,"Closed posts must not allocate pagination observers or scroll listeners");
  panel.hidden=false;pager.start();pager.start();
  assert.equal(supported?observers.length:listeners.size,1);
  const tick=()=>supported?observers.at(-1).fn([{isIntersecting:true}]):[...listeners].forEach(fn=>fn());
  tick();assert.equal(loads,1);
  ready=false;tick();assert.equal(loads,1);ready=true;
  panel.isConnected=false;tick();assert.equal(loads,1);panel.isConnected=true;
  const old=observers.at(-1);panel.hidden=true;pager.stop();pager.stop();
  assert.ok(supported?old.disconnected:!listeners.size);
  panel.hidden=false;pager.start();
  if(supported){old.fn([{isIntersecting:true}]);assert.equal(loads,1,"Ignore stale observer callbacks");}
  tick();assert.equal(loads,2,"Reopening restores pagination");pager.stop();
 }
}
console.log("VATRA comment pagination: lazy allocation, fallback capture, cleanup and reopen passed.");

{
 const source=full.slice(full.indexOf(" function createCommentPager("),full.indexOf(" async function togglePostLike("));
 const listeners=()=>{const events=new Map();return {events,addEventListener(n,f){events.set(n,f);},removeEventListener(n,f){if(events.get(n)===f)events.delete(n);},fire(n,e){events.get(n)?.(e);}};};
 const make=new Function(source+"return createCommentPager;")();
 for(const supported of [true,false]){
  const doc=Object.assign(listeners(),{hidden:false,documentElement:{}}),win=Object.assign(listeners(),{innerHeight:800});
  const ios=[],mos=[];
  class IO{constructor(fn){this.fn=fn;ios.push(this);}observe(){}disconnect(){this.stopped=true;}}
  class MO{constructor(fn){this.fn=fn;mos.push(this);}observe(){}disconnect(){this.stopped=true;}}
  const panel={isConnected:true,hidden:false},sentinel={getBoundingClientRect:()=>({top:100})};
  let loads=0;
  const pager=make(panel,sentinel,()=>true,()=>loads++,{doc,win,Observer:supported?IO:null,Removal:MO});
  const tick=()=>supported?ios.at(-1).fn([{isIntersecting:true}]):doc.fire("scroll");
  pager.start();tick();assert.equal(loads,1);
  doc.hidden=true;doc.fire("visibilitychange");tick();assert.equal(loads,1);
  if(supported)assert.equal(ios[0].stopped,true);else assert.equal(doc.events.has("scroll"),false);
  doc.hidden=false;doc.fire("visibilitychange");tick();assert.equal(loads,2);
  win.fire("pagehide",{persisted:true});tick();assert.equal(loads,2);
  win.fire("pageshow",{persisted:true});tick();assert.equal(loads,3);
  panel.isConnected=false;mos[0].fn();assert.equal(mos[0].stopped,true);assert.equal(doc.events.size+win.events.size,0);tick();assert.equal(loads,3);
  panel.isConnected=true;pager.start();tick();assert.equal(loads,4);
  win.fire("pagehide",{persisted:false});assert.equal(doc.events.size+win.events.size,0);
  assert.equal(mos[1].stopped,true);tick();assert.equal(loads,4);
 }
}

console.log("VATRA comments: foreground-only pagination, detach, BFCache and scroll fallback cleanup passed.");

{
 const start=full.indexOf(" function watchViewerCache("),end=full.indexOf("function appendAudience(",start);
 let serial=0;const timers=new Map(),requests=[];
 const client={rpc(name,args){return {abortSignal(signal){return new Promise(resolve=>requests.push({name,args,signal,resolve}));}};}};
 const api=new Function("validUUID","AbortController","setTimeout","clearTimeout","COMMENT_PAGE_TTL_MS","COMMENT_PAGE_MAX",full.slice(start,end)+"return {commentThreadPage,invalidateComments,prefetchEngagement,invalidateEngagement};")(
 value=>/^[0-9a-f-]{36}$/i.test(String(value)),AbortController,(fn,ms)=>{assert.equal(ms,12000);timers.set(++serial,fn);return serial;},id=>timers.delete(id),15000,32);
 const a=api.commentThreadPage(client,params),b=api.commentThreadPage(client,params);
 assert.equal(requests.length,1);api.invalidateComments(client,"person",id);
 assert.equal(requests[0].signal.aborted,true);assert.equal((await a).error.code,"VATRA_POST_READ_CANCELLED");assert.ok((await b).error);assert.equal(timers.size,0);
 const pages=Array.from({length:64},(_,i)=>api.commentThreadPage(client,{...params,p_offset:i}));
 assert.equal(requests.length,65);const overflow=await api.commentThreadPage(client,{...params,p_offset:999});
 assert.equal(overflow.error.code,"VATRA_POST_READ_BUSY");
 for(const fn of [...timers.values()])fn();
 assert.ok((await Promise.all(pages)).every(r=>r.error?.code==="VATRA_POST_READ_TIMEOUT"));
 assert.equal(timers.size,0);assert.ok(requests.every(r=>r.signal.aborted));
 const fresh=api.commentThreadPage(client,params);requests.at(-1).resolve({data:[{id,body:"new"}],error:null});
 const result=await fresh;assert.equal(result.error,null);assert.equal(result.data[0].body,"new");assert.equal(timers.size,0);
 const post={id,kind:"person"},old=api.prefetchEngagement(client,[post]);
 api.invalidateEngagement(client,"person",id);
 assert.equal(requests.at(-1).signal.aborted,true);assert.equal((await old).size,0);
 const jobs=Array.from({length:32},(_,i)=>api.prefetchEngagement(client,[{kind:"person",id:"94fe25a7-77d5-4abf-b077-"+String(i).padStart(12,"0")}]));
 const count=requests.length;
 assert.equal((await api.prefetchEngagement(client,[post])).size,0);assert.equal(requests.length,count);
 api.invalidateEngagement(client);
 assert.ok((await Promise.all(jobs)).every(r=>r.size===0));assert.equal(timers.size,0);
}

console.log("VATRA post read caches: timeout, capacity, targeted cancellation and recovery passed.");

{
 const start=full.indexOf(" async function optionalPostRead("),end=full.indexOf(" const commentPageCaches=",start);
 let serial=0;const timers=new Map(),requests=[];
 const window={VATRA_PUBLIC_NAMES:{get:async()=>({data:[{vatra_id:"9",display_name:"Name"},{vatra_id:"10",display_name:"Not requested"}],error:null})},VATRA_AVATAR:{paths:()=>new Promise(()=>{})}};
 const client={storage:{from(){return {getPublicUrl(){return {data:{publicUrl:"https://cxrcycxrlkufozomsxcs.supabase.co/a"}}}}}}};
 const api=new Function("window","validId","AbortController","setTimeout","clearTimeout",full.slice(start,end)+"return {authorMap,optionalPostRead};")(
 window,id=>/^[1-9][0-9]*$/.test(id),AbortController,(fn,ms)=>{assert.equal(ms,4000);timers.set(++serial,fn);return serial;},id=>timers.delete(id));
 const pending=api.authorMap(client,[{author_vatra_id:"9"}]);
 for(let i=0;i<8;i++)await Promise.resolve();
 assert.equal(timers.size,1);[...timers.values()][0]();
 const result=await pending;assert.equal(result.names.get("9"),"Name");assert.equal(result.names.size,1);assert.equal(result.images.size,0);assert.equal(timers.size,0);
 const malformed=await api.optionalPostRead(()=>Promise.reject(Error("network")));assert.ok(malformed.error);assert.equal(timers.size,0);
 let signal;const hung=api.optionalPostRead(s=>{signal=s;return new Promise(()=>{});});[...timers.values()][0]();
 assert.equal((await hung).error.code,"VATRA_POST_READ_TIMEOUT");assert.equal(signal.aborted,true);assert.equal(timers.size,0);
}

console.log("VATRA comment metadata: optional deadline, partial author data, response scope and cleanup passed.");

{
 const a=full.indexOf("    let replyOffset=0,"),b=full.indexOf("    expand.hidden=replyCount===0;label();",a);
 const make=()=>({hidden:true,disabled:false,rows:[],handlers:{},addEventListener(n,fn){this.handlers[n]=fn;},replaceChildren(){this.rows=[];},append(row){this.rows.push(row);}});
 const expand=make(),repliesList=make(),moreReplies=make(),rootReplies=new Map(),requests=[];
 const scope={card:{isConnected:true},panel:{isConnected:true,hidden:false},commentsOnly:false,commentPageState:()=>({generation:0}),tr:a=>a,expand,repliesList,moreReplies,commentThreadPage:()=>new Promise(resolve=>requests.push(resolve)),client:{from:()=>({select:()=>({in:()=>({eq:async()=>({data:[],error:null})})})})},kind:"person",post:{id},commentSort:"newest",item:{id:"parent"},replySize:2,authorMap:async()=>({}),optionalPostRead:operation=>operation(),postReadSignal:q=>q,userId:"viewer",renderComment:row=>row.id,feedback(){},rootReplies,initialReplyCount:null};
 const api=new Function(...Object.keys(scope),full.slice(a,b)+"expand.hidden=replyCount===0;label();return {setOpen,loadReplies};")(...Object.values(scope));
 assert.equal(expand.hidden,false,"Unknown count must allow opening replies");
 assert.equal(expand.textContent,"Показати ще відповіді");
 const failed=api.setOpen(true);requests.shift()({data:null,error:Error("offline")});await failed;
 assert.equal(moreReplies.hidden,false);assert.equal(moreReplies.textContent,"Повторити");
 const retry=api.loadReplies(true);requests.shift()({data:[{id:"r"}],error:null});await retry;
 assert.deepEqual(repliesList.rows,["r"]);assert.equal(moreReplies.hidden,true);
 await api.setOpen(false);assert.equal(expand.textContent,"1 відповідь");
 await api.setOpen(true);assert.equal(requests.length,0,"Known completed page must not be re-read");
 rootReplies.get("parent").setCount(3);await api.setOpen(false);assert.equal(expand.textContent,"3 відповідей");
}
assert.ok(full.includes("panel.append(entries,sentinel,more,form)"));
assert.ok(full.includes("canLoadMore&&!busy&&!retryComments"));

console.log("VATRA comment retry: unknown counts, partial recovery and manual pagination controls passed.");

{
 const begin=full.indexOf("  async function loadComments("),end=full.indexOf("  const pager=createCommentPager(",begin);
 assert.ok(begin>=0&&end>begin);
 const helpers=full.slice(full.indexOf(" const commentRefreshSize="),full.indexOf(" const commentPageCaches="));
 const make=()=>({children:[],hidden:false,isConnected:true,disabled:false,dataset:{},setAttribute(){},append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n)}},replaceChildren(...nodes){for(const n of this.children)n.parent=null;this.children=[];this.append(...nodes)},querySelector(sel){return this.children.find(n=>"#"+n.id===sel)},querySelectorAll(){return this.children.filter(n=>n.dataset?.commentId)}});
 const entries=make(),panel=make(),requests=[],viewer={generation:0},rootReplies=new Map(),commentSnapshots=new WeakMap(),status=[];
 const scope={entries,panel,more:make(),sentinel:make(),rootReplies,commentSnapshots,commentPageState:()=>viewer,client:{rpc:async()=>({data:[],error:null}),from:()=>({select:()=>({in:()=>({eq:async()=>({data:[],error:null})})})})},post:{id},kind:"person",commentsOnly:false,commentSort:"newest",pageSize:6,userId:"viewer",tr:a=>a,commentThreadPage:(_client,params)=>new Promise(resolve=>requests.push({params,resolve})),authorMap:async()=>({}),optionalPostRead:operation=>operation(),postReadSignal:query=>query,location:{search:""},URLSearchParams,CSS:{escape:value=>value},validUUID:env.validUUID,feedback:(...args)=>status.push(args),emptyPhotoComments:()=>({dataset:{},empty:true})};
 scope.renderComment=(row)=>{const card={id:"vatra-comment-"+row.id,dataset:{commentId:row.id},body:row.body,scrolls:0,classList:{add(){}},scrollIntoView(){this.scrolls++;},remove(){this.parent.children=this.parent.children.filter(n=>n!==this)}};commentSnapshots.set(card,scope.signature(row));rootReplies.set(row.id,{setCount(){},setLike(count,liked,known){card.like={count,liked,known}}});return card};
 runInNewContext(helpers+"\nlet busy=false,pendingReset=false,pendingKeep=false,ticket=0,retryComments=false,retryReset=false,canLoadMore=false,commentOffset=0,lastLinkedComment=null;\n"+full.slice(begin,end)+"\nglobalThis.api={loadComments,offset:()=>commentOffset};globalThis.signature=commentRowSignature;globalThis.size=commentRefreshSize;",scope);
 const row=(n,body="body "+n)=>({id:"comment-"+n,body,likes:n});
 const complete=(rows,error=null)=>{assert.ok(requests.length);requests.shift().resolve({data:rows,error})};
 let pending=scope.api.loadComments(true);assert.equal(requests[0].params.p_limit,7);complete(Array.from({length:7},(_,i)=>row(i)));await pending;
 const kept=entries.children[0];assert.equal(scope.api.offset(),6);
 pending=scope.api.loadComments(false);assert.equal(requests[0].params.p_offset,6);complete(Array.from({length:7},(_,i)=>row(i+6)));await pending;
 assert.equal(scope.api.offset(),12);assert.equal(entries.children.length,12);
 pending=scope.api.loadComments(true,true);assert.equal(requests[0].params.p_offset,0);assert.equal(requests[0].params.p_limit,12);
 complete(null,Error("unavailable"));await pending;
 assert.equal(entries.children.length,12);assert.equal(scope.api.offset(),12,"Failed refresh preserves confirmed cursor");
 pending=scope.api.loadComments(true,true);assert.equal(requests[0].params.p_limit,12);
 complete([row(0),row(2,"edited"),row(13)]);await pending;
 assert.deepEqual(entries.children.map(n=>n.dataset.commentId),["comment-0","comment-2","comment-13"]);
 assert.equal(entries.children[0],kept,"Unchanged row retains its node");assert.equal(entries.children[1].body,"edited");
 assert.equal(kept.like.count,0);assert.equal(kept.like.known,true);
 assert.equal(rootReplies.size,3);assert.equal(scope.api.offset(),3);assert.equal(scope.more.hidden,true);
 assert.equal(scope.size(4,72,true),11);assert.equal(scope.size(4,0,true),4);assert.equal(scope.size(6,72,false),6);
 pending=scope.api.loadComments(true,true);complete([]);await pending;
 assert.equal(entries.children.length,1);assert.equal(entries.children[0].empty,true);assert.equal(rootReplies.size,0);

 const linked="abcdefab-1234-4321-abcd-abcdefabcdef",linkedRow={id:linked,body:"Linked",likes:0};
 const foreign={scrolls:0,classList:{add(){}},scrollIntoView(){this.scrolls++;}};
 scope.document={getElementById:()=>foreign};
 scope.location.search="?post="+id+"&comment="+linked.toUpperCase();
 pending=scope.api.loadComments(true);complete([linkedRow]);await pending;
 const local=entries.children[0];assert.equal(local.scrolls,1,"Uppercase permalink must scroll only the in-panel comment");
 assert.equal(foreign.scrolls,0,"Never scroll another comment panel");
 pending=scope.api.loadComments(true,true);complete([linkedRow]);await pending;
 assert.equal(local.scrolls,1,"Background refresh must not repeat the initial permalink scroll");
 const another="12345678-1234-4321-abcd-abcdefabcdef",exact={id:another,post_id:id,post_kind:"person",body:"Direct comment",likes:0};
 let returned={...exact,post_id:"55555555-1234-4321-abcd-abcdefabcdef"};
 const originalFrom=scope.client.from;
 scope.client.from=table=>table==="post_comments"?{select(){return this;},eq(){return this;},async maybeSingle(){return {data:returned,error:null};}}:table==="post_comment-likes"?{select(){return this;},in(){return this;},eq(){return this;},async maybeSingle(){return {data:null,error:null};},then(resolve){resolve({data:[],error:null});}}:originalFrom(table);
 scope.window={COLUMN_CONTRACT:{run:(_client,_table,operation)=>operation({select:value=>value})}};
 scope.commentsOnly=true;scope.commentEvents={signal:{aborted:false}};scope.location.search="?id="+id+"&comment="+another;
 pending=scope.api.loadComments(true);complete([]);await pending;
 assert.equal(entries.children[0].empty,true,"Reject a direct comment belonging to a different post");
 returned={...exact,post_kind:"group"};
 pending=scope.api.loadComments(true);complete([]);await pending;assert.equal(entries.children[0].empty,true,"Reject a comment belonging to a different type");
 returned={...exact,id:linked};
 pending=scope.api.loadComments(true);complete([]);await pending;assert.equal(entries.children[0].empty,true,"Reject a different comment ID");
 returned=exact;
 pending=scope.api.loadComments(true);complete([]);await pending;
 assert.equal(entries.children.length,1);assert.equal(entries.children[0].dataset.commentId,another);
 assert.equal(entries.children[0].scrolls,1,"Directly loaded article comment replaces the empty placeholder");

 console.log("VATRA linked comment: canonical UUID, panel scope and one-time scrolling passed.");
 console.log("VATRA comment refresh: authoritative bounded visible window, retry preservation, stale removal, edited rows and cursor passed.");
}

{
 const code=await readFile("assets/js/post-interactions.js","utf8");
 const begin=code.indexOf("  async function publishComment(){"),end=code.indexOf('\n  form.addEventListener("submit"',begin);
 assert.ok(begin>=0&&end>begin);
 const videoEnabled=code.slice(begin,end).includes("prepareVideo(");
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 function fixture(fileKind="image"){
  const events=[],listeners=new Map(),viewer={generation:0},shell={isConnected:true},commentEvents=new AbortController();
  const file={kind:fileKind,ext:fileKind==="video"?"webm":"webp",file:{type:fileKind==="video"?"video/webm":"image/webp"}};
  const input={value:"Original comment"},fileInput={value:"selected"},attachmentPreview={hidden:false},uploads=[],inserts=[],conversions=[],contractWait=[];
  let deferredContract=false;
  const client={storage:{from:bucket=>({upload:(path,media)=>new Promise(resolve=>uploads.push({bucket,path,media,resolve})),remove:async paths=>{events.push(["remove",bucket,...paths]);return {error:null};}})},from:table=>({insert:payload=>new Promise(resolve=>inserts.push({table,payload,resolve}))})};
  const window={addEventListener(name,fn){listeners.set(name,fn);},removeEventListener(name,fn){if(listeners.get(name)===fn)listeners.delete(name);},
   VATRA_POST_MEDIA:{prepareVideo:(file,signal)=>new Promise(resolve=>conversions.push({file,signal,resolve}))},
   COLUMN_CONTRACT:{run:async(client,table,build)=>{if(deferredContract)await new Promise(resolve=>contractWait.push(resolve));return build({payload:value=>value});}}};
  const scope={window,client,viewer,shell,commentEvents,AbortController,crypto:{randomUUID:()=>"00000000-0000-4000-8000-000000000001"},input,fileInput,attachmentPreview,chosenFile:file,
   replyTarget:null,commentsLocked:false,submitting:false,cropping:false,kind:"person",post:{id:"post"},ownId:"42",userId:"user",
   hideMenus(){},validId:()=>true,commentPageState:()=>viewer,tr:(uk,en)=>en,feedback:(...a)=>events.push(["feedback",...a]),
   updateSend(){},invalidateEngagement:()=>events.push(["invalidate-engagement"]),invalidateComments:()=>events.push(["invalidate-comments"]),
   stopReply(){scope.replyTarget=null;},rootReplies:new Map(),loadComments:()=>events.push(["reload"]),refreshSocial:()=>events.push(["refresh"])};
  runInNewContext(code.slice(begin,end)+"\nglobalThis.publish=publishComment;",scope);
  return {scope,events,listeners,viewer,shell,commentEvents,uploads,inserts,conversions,contractWait,deferContract(){deferredContract=true;}};
 }
 const removed=f=>f.events.filter(x=>x[0]==="remove").length;
 {
  const f=fixture(),pending=f.scope.publish();assert.equal(f.uploads.length,1);
  f.shell.isConnected=false;f.commentEvents.abort();f.uploads[0].resolve({error:null});await pending;
  assert.equal(f.inserts.length,0,"Closing a route must prevent late comment insert");assert.equal(removed(f),1,"Confirmed unreferenced upload must be cleaned");assert.equal(f.listeners.size,0);
 }
 {
  const f=fixture(),pending=f.scope.publish();f.viewer.generation++;f.uploads[0].resolve({error:null});await pending;
  assert.equal(f.inserts.length,0);assert.equal(removed(f),0,"Never dispatch cleanup using a different viewer's session");
 }
 {
  const f=fixture();f.deferContract();const pending=f.scope.publish();f.uploads[0].resolve({error:null});await flush();
  assert.equal(f.contractWait.length,1);f.shell.isConnected=false;f.contractWait[0]();await pending;
  assert.equal(f.inserts.length,0);assert.equal(removed(f),1,"Deferred column adapter must also check the route before issuing insert");
 }
 for(const error of [{message:"Lost response"},{code:"NETWORK",message:"Offline"},{code:"42501",message:"Permission denied"}]){
  const f=fixture(),pending=f.scope.publish();f.uploads[0].resolve({error:null});await flush();assert.equal(f.inserts.length,1);
  f.inserts[0].resolve({error});await pending;
  assert.equal(removed(f),error.code==="42501"?1:0,"Only a definite SQL rejection permits deleting a confirmed upload");
  assert.equal(f.scope.input.value,"Original comment");assert.equal(f.listeners.size,0);
 }
 {
  const f=fixture(),pending=f.scope.publish();f.uploads[0].resolve({error:null});await flush();
  f.scope.input.value="New unsent comment";f.scope.chosenFile={kind:"image",file:{type:"image/png"}};f.scope.replyTarget={id:"next"};
  f.inserts[0].resolve({error:null});await pending;
  assert.equal(f.scope.input.value,"New unsent comment");assert.equal(f.scope.chosenFile.file.type,"image/png");assert.equal(f.scope.replyTarget.id,"next");
  assert.equal(removed(f),0);assert.equal(f.events.filter(e=>e[0]==="reload").length,1);
 }
 {
  const f=fixture(),pending=f.scope.publish();f.uploads[0].resolve({error:null});await flush();
  f.commentEvents.abort();f.shell.isConnected=false;f.inserts[0].resolve({error:null});await pending;
  assert.equal(removed(f),0,"Accepted comment must retain its media after route disposal");assert.equal(f.events.filter(e=>e[0]==="reload").length,0);
 }
 if(videoEnabled){
  const f=fixture("video"),pending=f.scope.publish();assert.equal(f.conversions.length,1);
  f.listeners.get("pagehide")();assert.equal(f.conversions[0].signal.aborted,true);
  f.conversions[0].resolve({type:"video/mp4"});await pending;
  assert.equal(f.uploads.length,0,"Late video conversion cannot upload after pagehide");assert.equal(f.inserts.length,0);
 }
 console.log("VATRA comment submission: route/session cancellation, ambiguous receipt safety, confirmed cleanup, and newer composer edits passed.");
}
