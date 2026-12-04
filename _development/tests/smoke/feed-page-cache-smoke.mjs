// VATRA: authenticated Feed cursor reuse with bounded TTL and write invalidation.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
const feed=await readFile("assets/js/feed.js","utf8");
const start=feed.indexOf(" const FEED_PAGE_TTL_MS=12_000,FEED_PAGE_MAX=16;");
const end=feed.indexOf(" const makeSourceState=()=>",start);
assert.ok(start>0&&end>start,"Find the real Feed cursor cache");
let now=Date.parse("2026-11-14T12:00:00Z");
class FakeDate extends Date{static now(){return now;}}
const scope={Date:FakeDate,Map,WeakMap,Promise,String,JSON,Error,Number};
runInNewContext(feed.slice(start,end)+
 "\nglobalThis.feedCacheTest={readFeedPage,invalidateFeedPages};",scope);
const {readFeedPage,invalidateFeedPages}=scope.feedCacheTest;
const key=JSON.stringify(["person","all","",0,["10","11"],[]]);
const row=body=>({id:"posted-id",body});
function viewer(){
 let listener,requests=0;
 return {client:{auth:{onAuthStateChange(fn){listener=fn;}}},
  get requests(){return requests;},
  query(data=[],error=null){
   return ()=>{requests++;return Promise.resolve({data,error});};
  },
  event(name){assert.ok(listener);listener(name);}
 };
}
{
 const a=viewer();
 const first=await readFeedPage(a.client,key,a.query([row("one")]));
 assert.equal(first.data.length,1);
 const cached=await readFeedPage(a.client,key,a.query([row("should not be read")]));
 assert.equal(a.requests,1,"Re-opening a filter should reuse its latest RLS cursor");
 cached.data[0].body="mutated by card";
 assert.equal((await readFeedPage(a.client,key,a.query([]))).data[0].body,"one");
 const different=await readFeedPage(a.client,key+"other filter",a.query([row("different")]));
 assert.equal(different.data[0].body,"different");
 assert.equal(a.requests,2,"Different source filters require independent cache keys");
 now+=12_100;
 assert.equal((await readFeedPage(a.client,key,a.query([row("fresh")]))).data[0].body,"fresh");
 assert.equal(a.requests,3,"Expired cursors must be refreshed");
 invalidateFeedPages(a.client);
 assert.equal((await readFeedPage(a.client,key,a.query([row("after write")]))).data[0].body,"after write");
 assert.equal(a.requests,4,"A new post, delete or archive must bypass old cursors");
}
{
 let resolveFirst,listener,calls=0;
 const client={auth:{onAuthStateChange(fn){listener=fn;}}};
 const first=readFeedPage(client,key,()=>{
  calls++;return new Promise(resolve=>{resolveFirst=resolve;});
 });
 const shared=readFeedPage(client,key,()=>{
  calls++;return Promise.resolve({data:[],error:null});
 });
 assert.equal(calls,1,"Two simultaneous cursor requests should share one promise");
 listener("TOKEN_REFRESHED");
 listener("SIGNED_OUT");
 resolveFirst({data:[row("previous viewer")],error:null});
 assert.ok((await first).error,"Previous session's query must not render");
 assert.ok((await shared).error,"Waiting queries must not render stale data");
 const next=await readFeedPage(client,key,()=>{
  calls++;return Promise.resolve({data:[row("new viewer")],error:null});
 });
 assert.equal(calls,2);
 assert.equal(next.data[0].body,"new viewer");
}
{
 const a=viewer(),b=viewer();
 const one=await readFeedPage(a.client,key,a.query([row("viewer 1")]));
 const two=await readFeedPage(b.client,key,b.query([row("viewer 2")]));
 assert.equal(one.data[0].body,"viewer 1");
 assert.equal(two.data[0].body,"viewer 2");
 const failed=await readFeedPage(a.client,key+"err",a.query(null,Error("network")));
 assert.ok(failed.error);
 const retried=await readFeedPage(a.client,key+"err",a.query([row("recovered")]));
 assert.equal(retried.data.length,1);
 assert.equal(a.requests,3,"PostgREST errors must never be cached");
}
console.log("VATRA Feed cursor cache: TTL, single-flight, RLS isolation, writes and retries passed.");

{
 const identity="11111111-1111-4111-8111-111111111111";
 let handler,complete,calls=0;
 const ctx={Date:FakeDate,Map,WeakMap,Promise,String,JSON,Error,Number,user:{id:identity}};
 runInNewContext(feed.slice(start,end)+"\nglobalThis.read=readFeedPage;",ctx);
 const client={auth:{onAuthStateChange(fn){handler=fn;}}};
 const pending=ctx.read(client,key,()=>{
  calls++;return new Promise(resolve=>{complete=resolve;});
 });
 const session={user:{id:identity},access_token:"test-token"};
 handler("INITIAL_SESSION",session);handler("SIGNED_IN",session);
 complete({data:[row("same viewer result")],error:null});
 assert.equal((await pending).data[0].body,"same viewer result","Repeated same-account sign-in must not reject an authorized in-flight response");
 const cached=await ctx.read(client,key,()=>{calls++;return Promise.resolve({data:[],error:null});});
 assert.equal(cached.data[0].body,"same viewer result");
 assert.equal(calls,1);
 const other=ctx.read(client,key+"new",()=>new Promise(resolve=>{complete=resolve;}));
 handler("TOKEN_REFRESHED",{user:{id:"22222222-2222-4222-8222-222222222222"},access_token:"other-token"});
 complete({data:[row("previous viewer")],error:null});
 assert.ok((await other).error,"Actual account changes must still invalidate in-flight responses");
}
console.log("VATRA Feed cursor: repeated same-account SIGNED_IN preserves authorized in-flight reads.");


// Exercise the production cursor merge and lazy query construction on both column contracts.
for(const canonical of [false,true]){
 const begin=feed.indexOf(" const FEED_PAGE_TTL_MS=12_000,FEED_PAGE_MAX=16;");
 const finish=feed.indexOf(" async function loadPosts(",begin);
 assert.ok(begin>=0&&finish>begin);
 let builders=0,requests=0,failGroup=false;
 const rows={
  feed_posts:Array.from({length:12},(_,i)=>({id:"p"+i,author_vatra_id:"10",created_at:new Date(Date.UTC(2026,10,25,12,0,24-i*2)).toISOString()})),
  community_posts:Array.from({length:12},(_,i)=>({id:"g"+i,club_id:"20",created_at:new Date(Date.UTC(2026,10,25,12,0,23-i*2)).toISOString()}))
 };
 const client={from(table){
  builders++;
  let projection="",authorFilter=null;
  const q={select(value){projection=value;return q;},in(key){if(table==="feed_posts")authorFilter=key;return q;},eq:()=>q,is:()=>q,ilike:()=>q,order:()=>q,
   range(a,b){requests++;
    const mapped=projection.includes("author_vatra_id:author_member-id");
    assert.equal(mapped? "author_member-id":"author_vatra_id",table==="feed_posts"?authorFilter:mapped?"author_member-id":"author_vatra_id");
    if(canonical&&!mapped)return Promise.resolve({data:null,error:{code:"42703",message:"column "+table+".author_vatra_id does not exist"}});
    assert.equal(mapped,canonical);
    if(canonical&&table==="feed_posts"){assert.ok(projection.includes("shared_post_kind:shared_post-kind"));assert.ok(projection.includes("shared_post_id:shared_post-id"));}
    if(failGroup&&table==="community_posts")return Promise.resolve({data:null,error:Error("Community unavailable")});
    return Promise.resolve({data:rows[table].slice(a,b+1),error:null});}};
  return q;
 }};
 const ctx={window:{},client,user:{id:"viewer"},vatraId:"10",friends:new Set(["10"]),hiddenPostAuthors:new Set(),followedClubs:new Map([["20","Club"]]),
  feedFilter:"all",searchTerm:"",locale:"uk-UA",PAGE_SIZE:12,Date:FakeDate,Map,WeakMap,Promise,String,JSON,Error,Number,Set,
  feedDeadline:x=>x,feedQueryDeadline:x=>x,sourceState:null,renderedIds:new Set(),lastFeedScope:null};
 runInNewContext(await readFile("assets/js/column-contract.js","utf8"),ctx);
 const extra=canonical?2:0;
 const code=feed.slice(begin,finish);
 // sourceState and renderedIds are defined immediately before the cache slice.
 runInNewContext(code+"\nglobalThis.api={takePage,reset(){sourceState=makeSourceState();renderedIds=new Set();},invalidate:()=>invalidateFeedPages(client)};",ctx);
 ctx.api.reset();
 const first=await ctx.api.takePage();
 assert.equal(first.length,12);
 assert.deepEqual(Array.from(first,r=>r.id),["p0","g0","p1","g1","p2","g2","p3","g3","p4","g4","p5","g5"]);
 assert.equal(builders,2+extra);assert.equal(requests,2+extra);
 const next=await ctx.api.takePage();
 assert.deepEqual(Array.from(next,r=>r.id),["p6","g6","p7","g7","p8","g8","p9","g9","p10","g10","p11","g11"]);
 assert.equal(builders,3+extra);assert.equal(requests,3+extra);
 ctx.api.reset();
 const cached=await ctx.api.takePage();
 assert.deepEqual(Array.from(cached,r=>r.id),Array.from(first,r=>r.id));
 assert.equal(builders,3+extra,"Cache hits must not allocate PostgREST builders");
 assert.equal(requests,3+extra,"Cache hits must not make network requests");
 ctx.api.invalidate();ctx.api.reset();
 await ctx.api.takePage();
 assert.equal(builders,5+extra);assert.equal(requests,5+extra,"Invalidation still fetches fresh authorized rows");
 ctx.api.reset();ctx.api.invalidate();failGroup=true;
 await assert.rejects(ctx.api.takePage(),/Community unavailable/);
 failGroup=false;
 const pending=await ctx.api.takePage({deferCommit:true});
 assert.deepEqual(Array.from(pending.page,r=>r.id),Array.from(first,r=>r.id),"A failed source must not skip the successful source");
 const repeated=await ctx.api.takePage({deferCommit:true});
 assert.deepEqual(Array.from(repeated.page,r=>r.id),Array.from(first,r=>r.id),"A page discarded before visibility checks must not consume its cursor");
 assert.equal(repeated.commit(),true);
 assert.equal(pending.commit(),false,"An obsolete page cannot replace the committed cursor");
 assert.deepEqual(Array.from(await ctx.api.takePage(),r=>r.id),Array.from(next,r=>r.id));
 ctx.api.reset();
 const stale=await ctx.api.takePage({deferCommit:true,isCurrent:()=>false});
 assert.equal(stale.page.length,0);assert.equal(stale.commit(),false);
}
console.log("VATRA Feed: chronological merge, pagination, lazy query construction and invalidation passed.");

{
 const client={},finish=[];let requests=0;
 const query=()=>{requests++;return new Promise(resolve=>finish.push(resolve));};
 const pages=Array.from({length:40},(_,i)=>readFeedPage(client,"pressure-"+i,query));
 const duplicate=readFeedPage(client,"pressure-0",query);
 assert.equal(requests,40,"Pending cursor must survive pressure on settled cache");
 finish.forEach(resolve=>resolve({data:[row("ok")],error:null}));
 await Promise.all([...pages,duplicate]);
 assert.equal((await readFeedPage(client,"pressure-39",query)).data[0].body,"ok");
 assert.equal(requests,40);
}


// Feed automatic pagination is an optional foreground enhancement, not a
// permanent observer or a background retry loop. Manual clicks are independent.
{
 const shared=await readFile("assets/js/post-interactions.js","utf8");
 const begin=shared.indexOf(" function bindPostPager("),end=shared.indexOf(" function createCommentPager(",begin);
 assert.ok(begin>=0&&end>begin);
 const makeTarget=()=>{const events=new Map();return {
  addEventListener(name,fn){events.set(name,fn);},removeEventListener(name,fn){if(events.get(name)===fn)events.delete(name);},
  fire(name,event){events.get(name)?.(event);},events
 };};
 const doc=Object.assign(makeTarget(),{hidden:false,visibilityState:"visible"});
 const win=makeTarget(),connection=Object.assign(makeTarget(),{saveData:false,effectiveType:"4g"});
 const observers=[];
 class IO{constructor(fn,options){this.fn=fn;this.options=options;observers.push(this);}observe(target){this.target=target;}disconnect(){this.stopped=true;}}
 const bind=new Function(shared.slice(begin,end)+"return bindPostPager;")();
 const button={hidden:false,disabled:false,isConnected:true};
 let loads=0,busy=false;
 const pager=bind(button,{document:doc,window:win,connection,Observer:IO,canLoad:()=>!busy,load:()=>loads++});
 const tick=io=>io.fn([{target:button,isIntersecting:true}]);
 pager.sync();pager.sync();assert.equal(observers.length,1);
 tick(observers[0]);assert.equal(loads,1);
 busy=true;tick(observers[0]);assert.equal(loads,1);busy=false;
 doc.hidden=true;doc.visibilityState="hidden";doc.fire("visibilitychange");
 assert.equal(observers[0].stopped,true);tick(observers[0]);assert.equal(loads,1);
 doc.hidden=false;doc.visibilityState="visible";doc.fire("visibilitychange");
 assert.equal(observers.length,2);
 connection.saveData=true;connection.fire("change");assert.equal(observers[1].stopped,true);
 tick(observers[1]);assert.equal(loads,1);
 connection.saveData=false;connection.effectiveType="2g";connection.fire("change");assert.equal(observers.length,2);
 connection.effectiveType="4g";connection.fire("change");assert.equal(observers.length,3);
 pager.fail();tick(observers[2]);assert.equal(loads,1);
 doc.fire("visibilitychange");assert.equal(observers.length,3,"Failure must not retry automatically");
 pager.resume();assert.equal(observers.length,4);tick(observers[3]);assert.equal(loads,2);
 win.fire("pagehide");assert.equal(observers[3].stopped,true);tick(observers[3]);assert.equal(loads,2);
 win.fire("pageshow");assert.equal(observers.length,5);
 button.hidden=true;pager.sync();assert.equal(observers[4].stopped,true);
 button.hidden=false;pager.sync();assert.equal(observers.length,6);
 win.fire("pagehide",{persisted:false});pager.dispose();assert.equal(observers[5].stopped,true);
 assert.equal(doc.events.size+win.events.size+connection.events.size,0);
 tick(observers[5]);assert.equal(loads,2);
}
console.log("VATRA feed pager: foreground lifecycle, data saver, failure pause, explicit resume and cleanup passed.");

{
 const shared=await readFile("assets/js/post-interactions.js","utf8"),profile=await readFile("assets/js/profile.js","utf8");
 assert.ok(shared.includes("},mount,bindPostPager,articleProjection,"));
 for(const source of [feed,profile])assert.ok(source.includes("VATRA_POST_INTERACTIONS?.bindPostPager?.(")&&!source.includes("const postPager=new IntersectionObserver"),"Both surfaces must use the same optional pager");
 assert.ok(profile.includes("profilePostPager?.fail();")&&profile.includes("profilePostPager?.dispose();")&&profile.includes("profilePostPager?.resume();"));
}

{
 const start=feed.indexOf("function rememberFeedMetadata("),end=feed.indexOf(" const avatarURL=",start);
 const {rememberFeedMetadata,checkFeedAvatar}=new Function(feed.slice(start,end)+"return {rememberFeedMetadata,checkFeedAvatar};")();
 const cache=new Map();
 for(let i=0;i<1000;i++)rememberFeedMetadata(cache,String(i),i);
 assert.equal(cache.size,512);assert.ok(!cache.has("0")&&cache.has("999"));
 rememberFeedMetadata(cache,"488","updated");rememberFeedMetadata(cache,"new",1);
 assert.ok(cache.has("488")&&!cache.has("489"));
 let image,serial=0;const timers=new Map();
 class MockImage{constructor(){image=this;this.naturalWidth=20;}}
 const options={ImageClass:MockImage,startTimer(fn,ms){assert.equal(ms,8000);timers.set(++serial,fn);return serial;},stopTimer(id){timers.delete(id);}};
 let pending=checkFeedAvatar("test",options);image.onload();assert.equal(await pending,true);assert.equal(timers.size,0);assert.equal(image.onload,null);
 pending=checkFeedAvatar("test",options);image.onerror();assert.equal(await pending,false);
 pending=checkFeedAvatar("test",options);[...timers.values()][0]();assert.equal(await pending,null);assert.equal(timers.size,0);assert.equal(image.onerror,null);
 assert.ok(feed.includes("if(epoch!==metadataEpoch||metadataInvalidated)return;")&&feed.includes("if(valid===null)return;"));
}
console.log("VATRA feed: bounded metadata mirrors and avatar deadlines passed.");

{
 const start=feed.indexOf(" function withFeedReadSignal("),end=feed.indexOf(" function scheduleFeedMetadata(",start);
 const code=feed.slice(start,end);
 let reads=0,pattern=null;
 const pageSize=12;
 const rows=Array.from({length:pageSize},()=>({id:"same",author_vatra_id:"9",created_at:"2026-12-01",body:""}));
 const client={from(){const q={select:()=>q,in:()=>q,eq:()=>q,is:()=>q,ilike(k,v){pattern=v;return q;},order:()=>q,range(){reads++;return Promise.resolve({data:rows,error:null});}};return q;}};
 const window={COLUMN_CONTRACT:{run:(c,t,fn)=>fn({select:x=>x,column:x=>x})}};
 const read=async(c,k,fn,options={})=>fn(options.signal);
 const api=new Function("client","window","readFeedPage","feedQueryDeadline","PAGE_SIZE","friends","vatraId","hiddenPostAuthors","followedClubs","personFields","clubFields","previewProjection","locale","comparePosts",code+
 "return {reset(term,filter){searchTerm=term;feedFilter=filter;sourceState={person:{kind:'person',offset:0,done:false,queue:[]},group:{kind:'group',offset:0,done:true,queue:[]}};renderedIds=new Set();},takePage,getState:()=>sourceState};var searchTerm,feedFilter,sourceState,renderedIds;")
 (client,window,read,x=>x,pageSize,new Set(["9"]),"9",new Set(),new Map(),"id","id",x=>x,"uk-UA",()=>0);
 api.reset("","all");
 const first=await api.takePage({deferCommit:true});
 assert.equal(first.page.length,1);assert.ok(reads<=6);assert.equal(first.budgetExhausted,true);assert.equal(first.commit(),true);
 const offset=api.getState().person.offset;
 const next=await api.takePage({deferCommit:true});
 assert.equal(next.page.length,0);assert.ok(reads<=12);assert.equal(next.commit(),true);assert.ok(api.getState().person.offset>=offset);
 api.reset("100%_\\","all");const count=reads;
 const empty=await api.takePage({deferCommit:true});assert.equal(empty.page.length,0);assert.equal(reads-count,6);assert.equal(empty.budgetExhausted,true);
 assert.equal(pattern,"%100\\%\\_\\\\%");
}

console.log("VATRA feed: duplicate and sparse source budgets, cursor continuity and literal search wildcard escaping passed.");

{
 const start=feed.indexOf(" function withFeedReadSignal("),end=feed.indexOf(" async function fillSource(",start);
 const {boundedFeedRead,withFeedReadSignal}=new Function("AbortController",feed.slice(start,end)+"return {boundedFeedRead,withFeedReadSignal};")(AbortController);
 const timers=new Map();let seq=0,child,started=0;
 const options={startTimer(fn,ms){assert.equal(ms,15000);timers.set(++seq,fn);return seq;},stopTimer(id){timers.delete(id);}};
 const parent=new AbortController();
 const pending=boundedFeedRead(signal=>{started++;child=signal;return new Promise(()=>{});},{...options,signal:parent.signal});
 await Promise.resolve();parent.abort();await assert.rejects(pending,{code:"VATRA_FEED_CANCELLED"});
 assert.equal(child.aborted,true);assert.equal(timers.size,0);
 await assert.rejects(boundedFeedRead(()=>{started++;},{...options,signal:parent.signal}),{code:"VATRA_FEED_CANCELLED"});
 assert.equal(started,1);
 const hung=boundedFeedRead(signal=>{child=signal;return new Promise(()=>{});},options);
 await Promise.resolve();[...timers.values()][0]();await assert.rejects(hung,{code:"VATRA_FEED_TIMEOUT"});
 assert.equal(child.aborted,true);assert.equal(timers.size,0);
 assert.equal(await boundedFeedRead(()=>42,options),42);assert.equal(timers.size,0);
 const query={abortSignal(signal){assert.equal(signal,child);return 7;}};
 assert.equal(withFeedReadSignal(query,child),7);assert.equal(withFeedReadSignal(5,child),5);
}

console.log("VATRA feed: read cancellation propagates to transport, deadline and listener/timer cleanup passed.");

{
 const start=feed.indexOf(" const FEED_PAGE_TTL_MS=12_000,FEED_PAGE_MAX=16;"),end=feed.indexOf(" const makeSourceState=()=>",start);
 const api=new Function("AbortController",feed.slice(start,end)+"return {readFeedPage,invalidateFeedPages};")(AbortController);
 const {readFeedPage:read,invalidateFeedPages:invalidate}=api;
 const client={};let signal,reads=0,finish;
 const old=read(client,"same",s=>{reads++;signal=s;return new Promise(resolve=>{finish=resolve;});});
 const joined=read(client,"same",()=>{reads++;return {data:[],error:null};});
 assert.equal(reads,1);invalidate(client);
 assert.equal(signal.aborted,true);assert.equal((await old).error.code,"VATRA_FEED_CANCELLED");assert.equal((await joined).error.code,"VATRA_FEED_CANCELLED");
 const fresh=await read(client,"same",()=>{reads++;return {data:[{id:"new"}],error:null};});
 finish({data:[{id:"obsolete"}],error:null});await Promise.resolve();
 assert.equal(fresh.data[0].id,"new");assert.equal((await read(client,"same",()=>{reads++;return {data:[],error:null};})).data[0].id,"new");assert.equal(reads,2);
 const parent=new AbortController();
 const aborted=read(client,"filter",s=>{signal=s;return new Promise(()=>{});},{signal:parent.signal});
 parent.abort();assert.equal(signal.aborted,true);assert.equal((await aborted).error.code,"VATRA_FEED_CANCELLED");
 const retry=await read(client,"filter",()=>({data:[{id:"retry"}],error:null}));
 assert.equal(retry.data[0].id,"retry");
 const already=await read(client,"filter",()=>{throw Error("Must not start");},{signal:parent.signal});
 assert.equal(already.error.code,"VATRA_FEED_CANCELLED");
}

console.log("VATRA feed: cursor invalidation aborts pending reads and stale results cannot overwrite a new cursor.");

{
 const start=feed.indexOf(" async function loadAvatars("),end=feed.indexOf(" async function loadSubscriptions(",start);
 const avatarStates=new Map(),mediaAvatars=new Map([["9","9/avatar/old.webp"]]),publicNames=new Map([["9","Old name"]]);
 let strictMode,failStates=false,failPaths=true,name="New name";
 const window={VATRA_AVATAR:{states:async(c,ids,opts)=>{strictMode=opts.strict;if(failStates)throw Error("State failure");return new Map([["9","blocked"]]);},paths:async()=>failPaths?{error:Error("Path failure")}:{data:[{vatra_id:"9",avatar_path:"9/avatar/private.webp"}]}},VATRA_PUBLIC_NAMES:{get:async()=>({data:[{vatra_id:"9",display_name:name},{vatra_id:"10",display_name:name}],error:null})}};
 const api=new Function("window","avatarStates","mediaAvatars","publicNames","validId","metadataInvalidated","metadataEpoch","client","vatraId","user","q","applyAvatar","rememberFeedMetadata","t","displayName",feed.slice(start,end)+"return {loadAvatars,loadPublicNames};")(window,avatarStates,mediaAvatars,publicNames,id=>/^\d+$/.test(id),false,0,{},"42",{},()=>null,()=>{},(cache,id,value)=>cache.set(id,value),a=>a,"Me");
 await api.loadAvatars(["9"]);assert.equal(strictMode,true);assert.equal(avatarStates.get("9"),"blocked");assert.equal(mediaAvatars.has("9"),false);assert.equal(publicNames.has("9"),false);
 failStates=true;failPaths=false;await api.loadAvatars(["9"]);assert.equal(avatarStates.get("9"),"blocked");assert.equal(mediaAvatars.has("9"),false);
 await api.loadPublicNames(["9","10"]);assert.equal(publicNames.has("9"),false);assert.equal(publicNames.get("10"),"New name");
 name="Changed";await api.loadPublicNames(["10"]);assert.equal(publicNames.get("10"),"Changed");
}

console.log("VATRA feed: strict account state reads, stale avatar removal, blocked names and name refresh passed.");

{
 const begin=feed.indexOf(" function linkedFeedPostId("),end=feed.indexOf(" async function loadPosts(",begin);
 assert.ok(begin>=0&&end>begin);
 const {linkedFeedPostId,restrictLinkedPost,restrictedFeedAuthors}=new Function(feed.slice(begin,end)+"return {linkedFeedPostId,restrictLinkedPost,restrictedFeedAuthors};")();
 assert.equal(linkedFeedPostId("12345678-ABCD-4000-8000-123456789ABC"),"12345678-abcd-4000-8000-123456789abc");
 assert.equal(linkedFeedPostId("-".repeat(36)),null);assert.equal(linkedFeedPostId("not-a-post"),null);
 const predicates=[],query={is(...args){predicates.push(args);return this;}};
 assert.equal(restrictLinkedPost(query),query);assert.deepEqual(predicates,[["archived_at",null]]);
 assert.throws(()=>restrictedFeedAuthors(null),/Invalid feed account state/);
 const now=Date.parse("2026-12-03T00:00:00Z");
 assert.deepEqual([...restrictedFeedAuthors([{vatra_id:1,state:"deleted"},{vatra_id:2,state:"blocked",blocked_until:"invalid"},{vatra_id:3,state:"blocked",blocked_until:"2026-12-02T00:00:00Z"},{vatra_id:4,state:"blocked",blocked_until:"2026-12-04T00:00:00Z"}],now)],["1","2","4"]);
 assert.ok(feed.includes('restrictLinkedPost(client.from("feed_posts")'),"Direct linked post query excludes archived rows");
 console.log("VATRA feed: canonical direct IDs, archived post exclusion and fail-closed malformed account states passed.");
}
