// VATRA regression: engagement RPC should not repeat within short same-client windows.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
const full=await readFile("assets/js/post-interactions.js","utf8");
const start=full.indexOf(" const engagementQueryCache=new WeakMap(),engagementAuthBound=new WeakSet();");
const end=full.indexOf("function appendAudience(",start);
assert.ok(start>=0&&end>start,"Find the exact engagement implementation");
const watcher=full.slice(full.indexOf(" function watchViewerCache("),full.indexOf(" const commentPageCaches="));
const isolated=watcher+full.slice(start,end)+"\nglobalThis.cacheTest={prefetchEngagement,invalidateEngagement};";
// Card fallbacks for likes and comment/share counts must share the same
// viewer-scoped snapshot rather than issue three/four independent reads.
const hydrateStart=full.indexOf("  const hydrateLike=(retry=false)=>{");
const hydrateEnd=full.indexOf("  if(!snapshot&&!initialEngagement)deferredEngagement.push(hydrateLike);",hydrateStart);
const socialStart=full.indexOf("  async function refreshSocial(){");
const socialEnd=full.indexOf("  if(snapshot){",socialStart);
assert.ok(hydrateStart>=0&&hydrateEnd>hydrateStart&&socialStart>=0&&socialEnd>socialStart,
 "Find both fallback consumers");
const likeFallback=full.slice(hydrateStart,hydrateEnd);
const socialFallback=full.slice(socialStart,socialEnd);
for(const consumer of [likeFallback,socialFallback])
 assert.ok(consumer.includes('prefetchEngagement(client,[{kind,id:post.id}])'),
  "Like and social count fallbacks must share one engagement snapshot");
assert.ok(likeFallback.includes("if(!current&&initialEngagement&&!retry)")&&
 full.includes('if(!current){commentsCount.textContent="";sharesCount.textContent="";return;}')&&
 !likeFallback.includes('from("post_likes")'),
 "Like fallback must not make duplicate per-post reads");
assert.ok(!socialFallback.includes('from("post_comments")')&&
 !socialFallback.includes('from("feed_posts")'),
 "Comment and share counts must not make duplicate per-post reads");
const uuid="94fe25a7-77d5-4abf-b077-cdd932161a52";
const request=[{id:uuid,kind:"person"}];
function instance(){
 const ctx={validUUID:value=>typeof value==="string"&&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)};
 runInNewContext(isolated,ctx);
 return ctx.cacheTest;
}
{
 const c=instance();
 let requests=0;
 const client={rpc:async(name,args)=>{
  assert.equal(name,"post_engagement-page");
  assert.equal(args.p_posts.length,1);
  requests++;
  return {data:[{post_kind:"person",post_id:uuid,like_count:2,
   comment_count:1,share_count:0,viewer_liked:false,viewer_saved:false}],error:null};
 }};
 const [first,parallel]=await Promise.all([
  c.prefetchEngagement(client,request),c.prefetchEngagement(client,request)]);
 assert.equal(first.size,1);
 assert.equal(parallel.size,1);
 assert.equal(requests,1,"Simultaneous requests must share the same RPC");
 const cached=await c.prefetchEngagement(client,[...request]);
 assert.equal(cached.size,1);
 assert.equal(requests,1,"Short in-memory cache should avoid a second RPC");
 c.invalidateEngagement(client);
 await c.prefetchEngagement(client,request);
 assert.equal(requests,2,"A successful write must invalidate the cache");
}
{
 const c=instance();
 let resolveRequest,requests=0;
 const client={rpc:()=>{
  requests++;
  return new Promise(resolve=>{resolveRequest=resolve;});
 }};
 const pending=c.prefetchEngagement(client,request);
 c.invalidateEngagement(client);
 resolveRequest({data:[{post_kind:"person",post_id:uuid,like_count:1}],error:null});
 await pending;
 const second=c.prefetchEngagement(client,request);
 assert.equal(requests,2,"In-flight stale responses must not refill an invalidated cache");
 resolveRequest({data:[],error:null});
 await second;
}
{
 const c=instance();
 let calls=0;
 const client={rpc:async()=>{calls++;return {error:Error("unavailable"),data:null};}};
 assert.equal((await c.prefetchEngagement(client,request)).size,0);
 assert.equal((await c.prefetchEngagement(client,request)).size,0);
 assert.equal(calls,2,"Failed RPC must never be cached");
}
{
 const c=instance();
 let listener,complete,calls=0;
 const client={
  auth:{onAuthStateChange(fn){listener=fn;}},
  rpc:()=>{
   calls++;
   return new Promise(resolve=>{complete=resolve;});
  }
 };
 const old=c.prefetchEngagement(client,request);
 assert.equal(calls,1);
 const session={user:{id:"viewer-a"},access_token:"test-token-a"};
 listener("INITIAL_SESSION",session);listener("TOKEN_REFRESHED",session);listener("SIGNED_IN",session);
 // Identical session events preserve the in-flight request.
 const shared=c.prefetchEngagement(client,request);
 assert.equal(calls,1);
 listener("SIGNED_OUT");
 complete({data:[{post_kind:"person",post_id:uuid,viewer_liked:true}],error:null});
 assert.equal((await old).size,0,"Pre-logout engagement must not render afterward");
 assert.equal((await shared).size,0,"Other waiters must also reject stale responses");
 const next=c.prefetchEngagement(client,request);
 assert.equal(calls,2,"A fresh session must read its own reaction snapshot");
 complete({data:[{post_kind:"person",post_id:uuid,viewer_liked:false}],error:null});
 assert.equal((await next).get("person:"+uuid).viewer_liked,false);
}
{
 const c=instance(),requests=[];
 let auth;
 const session={user:{id:"viewer-a"},access_token:"test-token-a"};
 const client={auth:{onAuthStateChange(fn){auth=fn;}},rpc:()=>new Promise(resolve=>requests.push(resolve))};
 const old=c.prefetchEngagement(client,request);
 auth("INITIAL_SESSION",session);auth("SIGNED_IN",session);
 const shared=c.prefetchEngagement(client,request);
 assert.equal(requests.length,1);
 auth("TOKEN_REFRESHED",{...session,access_token:"test-token-b"});
 const fresh=c.prefetchEngagement(client,request);
 assert.equal(requests.length,2);
 requests[0]({data:[{post_kind:"person",post_id:uuid,viewer_liked:true}],error:null});
 requests[1]({data:[{post_kind:"person",post_id:uuid,viewer_liked:false}],error:null});
 assert.equal((await old).size,0);assert.equal((await shared).size,0);
 assert.equal((await fresh).get("person:"+uuid).viewer_liked,false);
 auth("INITIAL_SESSION",{user:{id:"viewer-b"},access_token:"test-token-c"});
 const switched=c.prefetchEngagement(client,request);
 assert.equal(requests.length,3);requests[2]({data:[],error:null});await switched;
}
console.log("VATRA engagement cache: single-flight, short hit, invalidation failure fallback and auth transitions passed.");

const feed=await readFile("assets/js/feed.js","utf8");
const profile=await readFile("assets/js/profile.js","utf8");
assert.ok(feed.includes("const engagement=feedDeadline(Promise.resolve().then(()=>window.VATRA_POST_INTERACTIONS?.prefetchEngagement(client,page)")&&
 !feed.includes("await engagement;")&&
 feed.includes("engagementPromise:engagement")&&profile.includes("ownId,userId,engagementPromise:engagement"),
 "Feed and profile must pass a shared pending page snapshot instead of waiting before rendering cards");
assert.ok(full.includes("const initialSnapshot=initialEngagement?Promise.resolve(initialEngagement)")&&
 full.includes("let current=likeNeedsRefresh?null:await initialSnapshot;")&&full.includes("const current=saveNeedsRefresh?null:await initialSnapshot;")&&
 full.includes("if(!shell.isConnected||ticket!==socialTicket)return;"),
 "Like, save and social counts must reuse the page snapshot and ignore stale social refreshes");

{
 const c=instance(),other="94fe25a7-77d5-4abf-b077-cdd932161a53";
 const pending=[];let auth;
 const client={auth:{onAuthStateChange(fn){auth=fn;}},rpc:(_,args)=>new Promise(resolve=>pending.push({args,resolve}))};
 const get=id=>c.prefetchEngagement(client,[{kind:"person",id}]);
 const old=get(uuid),shared=get(uuid),independent=get(other);
 c.invalidateEngagement(client,"person",uuid);
 const fresh=get(uuid);
 assert.equal(pending.length,3);
 for(const [i,item] of pending.entries())item.resolve({data:[{post_kind:"person",post_id:item.args.p_posts[0].id,like_count:i},{post_kind:"group",post_id:other,like_count:999}],error:null});
 const [a,b,d,e]=await Promise.all([old,shared,independent,fresh]);
 assert.equal(a.size,0);assert.equal(b.size,0);
 assert.equal(d.size,1,"Unrequested rows must be ignored");
 assert.equal(e.get("person:"+uuid).like_count,2);
 d.get("person:"+other).like_count=999;
 assert.equal((await get(other)).get("person:"+other).like_count,1);
 assert.equal(pending.length,3,"Mutating another post must preserve independent cache");
 auth("SIGNED_OUT");
 const next=get(other);assert.equal(pending.length,4);
 pending[3].resolve({data:[],error:null});await next;
}
console.log("VATRA engagement: targeted invalidation, response scope and copy isolation passed.");

{
 const source=full.slice(full.indexOf(" const engagementTargets=new Map();"),full.indexOf(" function createCommentPager("));
 const observers=[],removals=[],calls=[];
 class IO{
  constructor(cb,opts){this.cb=cb;this.opts=opts;this.targets=new Set();observers.push(this);}
  observe(target){this.targets.add(target);}
  unobserve(target){this.targets.delete(target);}
  disconnect(){this.targets.clear();this.stopped=true;}
 }
 class MO{
  constructor(cb){this.cb=cb;removals.push(this);}
  observe(target,opts){this.opts=opts;}
  disconnect(){this.stopped=true;}
 }
 const timers=new Map();let seq=0;
 const make=(I,M)=>new Function("IntersectionObserver","MutationObserver","document","setTimeout","clearTimeout",source+"return observeEngagementOnce;")(I,M,{documentElement:{}},(fn,ms)=>{assert.equal(ms,15000);timers.set(++seq,fn);return seq;},id=>timers.delete(id));
 const expire=()=>{const [id,fn]=timers.entries().next().value;timers.delete(id);fn();};
 const watch=make(IO,MO);
 const cards=Array.from({length:100},()=>({isConnected:true}));
 watch(cards[0],[]);assert.equal(observers.length,0);
 cards.forEach((card,i)=>watch(card,[()=>calls.push(i)]));
 watch(cards[0],[()=>calls.push("duplicate")]);
 assert.equal(observers.length,1);assert.equal(removals.length,1);
 const io=observers[0],mo=removals[0];
 assert.equal(io.targets.size,100);assert.equal(io.opts.rootMargin,"220px");
 io.cb([{target:cards[0],isIntersecting:true},{target:cards[1],isIntersecting:false}]);
 io.cb([{target:cards[0],isIntersecting:true}]);
 assert.deepEqual(calls,[0]);assert.equal(io.targets.size,99);
 cards[1].isConnected=false;
 mo.cb([{removedNodes:[{contains:node=>node===cards[1]}]}]);
 assert.equal(io.targets.size,98);
 const detached={isConnected:false};
 watch(detached,[()=>calls.push("late")]);
 mo.cb([{removedNodes:[]}]);assert.ok(io.targets.has(detached));assert.equal(timers.size,1);
 const abandoned={isConnected:false};
 watch(abandoned,[()=>assert.fail("Abandoned card must not hydrate")]);assert.equal(timers.size,2);
 detached.isConnected=true;mo.cb([{removedNodes:[]}]);assert.equal(timers.size,1);
 expire();assert.equal(io.targets.has(abandoned),false);
 assert.equal(timers.size,0);
 io.cb([{target:detached,isIntersecting:true}]);assert.deepEqual(calls,[0,"late"]);
 cards.forEach(card=>{card.isConnected=false;});
 mo.cb([{removedNodes:cards}]);
 assert.ok(io.stopped&&mo.stopped);assert.equal(io.targets.size,0);
 const fresh={isConnected:true};
 watch(fresh,[()=>calls.push("fresh")]);
 assert.equal(observers.length,2);assert.equal(removals.length,2);
 io.cb([{target:fresh,isIntersecting:true}]);assert.deepEqual(calls,[0,"late"]);
 observers[1].cb([{target:fresh,isIntersecting:true}]);
 assert.deepEqual(calls,[0,"late","fresh"]);assert.ok(observers[1].stopped&&removals[1].stopped);
 make(undefined,undefined)(fresh,[()=>calls.push("fallback")]);
 assert.deepEqual(calls,[0,"late","fresh","fallback"]);
 const neverMounted={isConnected:false};
 watch(neverMounted,[()=>assert.fail("Never-mounted card must not hydrate")]);
 assert.equal(timers.size,1);expire();
 assert.ok(observers[2].stopped&&removals[2].stopped,"Last abandoned target releases both observers");
 assert.equal(timers.size,0);
 const noMutation=make(IO,undefined),connectedLate={isConnected:false};
 noMutation(connectedLate,[()=>calls.push("late without mutation observer")]);
 connectedLate.isConnected=true;expire();
 assert.ok(observers[3].targets.has(connectedLate),"Connected targets survive deadline even without mutation observer");
 observers[3].cb([{target:connectedLate,isIntersecting:true}]);
 assert.equal(calls.at(-1),"late without mutation observer");
 assert.ok(observers[3].stopped);
}
console.log("VATRA engagement: 100-card visibility pool, removal cleanup, late mount and fallback passed.");

{
 const begin=full.indexOf(" async function togglePostLike("),end=full.indexOf(" function mount(client,post,container,settings={})",begin);
 assert.ok(begin>=0&&end>begin);
 const toggle=new Function(full.slice(begin,end)+"return togglePostLike;")();
 const states=[],paint=state=>states.push({...state});
 let finish,writes=0;
 const pending=toggle({liked:false,count:3,userId:"7",paint,persist:wasLiked=>{assert.equal(wasLiked,false);writes++;return new Promise(resolve=>{finish=resolve;});}});
 assert.deepEqual(states,[{liked:true,count:4}],"Optimistic paint precedes server response");
 finish({error:null});assert.deepEqual(await pending,{liked:true,count:4});assert.equal(writes,1);assert.equal(states.length,1);
 const unlike=toggle({liked:true,count:4,userId:"7",paint,persist:wasLiked=>{assert.ok(wasLiked);return new Promise(resolve=>{finish=resolve;});}});
 const failed=assert.rejects(unlike,/Post like was not removed/);
 assert.deepEqual(states.at(-1),{liked:false,count:3});
 finish({error:null,data:null});await failed;assert.deepEqual(states.at(-1),{liked:true,count:4});
 await assert.rejects(toggle({liked:true,count:4,userId:"7",paint,persist:async()=>({error:null,data:{liker_id:"8"}})}),/Post like was not removed/);
 assert.deepEqual(states.at(-1),{liked:true,count:4});
 await assert.rejects(toggle({liked:false,count:3,userId:"7",paint,persist:async()=>({error:Error("denied")})}),/denied/);
 assert.deepEqual(states.at(-1),{liked:false,count:3});
 await assert.rejects(toggle({liked:false,count:0,userId:"7",paint,persist:()=>Promise.reject(Error("offline"))}),/offline/);
 assert.deepEqual(states.at(-1),{liked:false,count:0});
 await toggle({liked:true,count:0,userId:"7",paint,persist:async()=>({error:null,data:{liker_id:"7"}})});
 assert.deepEqual(states.at(-1),{liked:false,count:0});
 assert.ok(full.includes("if(like.disabled)return;")&&full.includes("likeReady=false;likeNeedsRefresh=true;")&&full.includes("finally{invalidateEngagement(client,kind,post.id);}"));
}
console.log("VATRA optimistic post likes: immediate paint, verified delete, exact rollback, and retry guards passed.");

{
 const begin=full.indexOf(" async function togglePostLike("),end=full.indexOf(" function mount(client,post,container,settings={})",begin);
 assert.ok(begin>=0&&end>begin);
 const toggle=new Function(full.slice(begin,end)+"return togglePostSave;")();
 let state=false,finish,paints=0;
 const paint=value=>{state=value;paints++;};
 const pending=toggle({stored:false,postId:uuid,paint,persist:wasStored=>{assert.equal(wasStored,false);return new Promise(resolve=>{finish=resolve;});}});
 assert.equal(state,true,"Saved state must paint before server response");assert.equal(paints,1);
 finish({error:null});assert.equal(await pending,true);assert.equal(paints,1);
 const remove=toggle({stored:true,postId:uuid,paint,persist:wasStored=>{assert.equal(wasStored,true);return new Promise(resolve=>{finish=resolve;});}});
 const failed=assert.rejects(remove,/Saved post was not removed/);
 assert.equal(state,false);finish({error:null,data:null});await failed;assert.equal(state,true);
 await assert.rejects(toggle({stored:true,postId:uuid,paint,persist:async()=>({error:null,data:{post_id:"wrong"}})}),/Saved post was not removed/);
 assert.equal(state,true);
 await toggle({stored:true,postId:uuid,paint,persist:async()=>({error:null,data:{post_id:uuid}})});
 assert.equal(state,false);
 await assert.rejects(toggle({stored:false,postId:uuid,paint,persist:()=>Promise.reject(Error("offline"))}),/offline/);
 assert.equal(state,false);
 assert.ok(full.includes("if(saved.disabled)return;")&&full.includes("saveReady=false;saveNeedsRefresh=true;")&&full.includes("const current=saveNeedsRefresh?null:await initialSnapshot;"));
}
console.log("VATRA optimistic saved posts: immediate state, affected-row checks and exact rollback passed.");

{
 const begin=full.indexOf(" async function commitOptimisticEngagement("),end=full.indexOf(" function mount(client,post,container,settings={})",begin);
 assert.ok(begin>=0&&end>begin);
 const {toggleCommentLike,readCommentLikeState}=new Function(full.slice(begin,end)+"return {toggleCommentLike,readCommentLikeState};")();
 let state,finish;
 const paint=value=>{state=value;};
 const pending=toggleCommentLike({ownLiked:false,count:2,commentId:uuid,paint,persist:wasLiked=>{assert.equal(wasLiked,false);return new Promise(resolve=>{finish=resolve;});}});
 assert.deepEqual(state,{liked:true,count:3});
 finish({error:null});await pending;
 await assert.rejects(toggleCommentLike({ownLiked:true,count:3,commentId:uuid,paint,persist:async()=>({data:null,error:null})}),/Comment like was not removed/);
 assert.deepEqual(state,{liked:true,count:3});
 await assert.rejects(toggleCommentLike({ownLiked:true,count:3,commentId:uuid,paint,persist:async()=>({data:{comment_id:"wrong"},error:null})}),/Comment like was not removed/);
 assert.deepEqual(state,{liked:true,count:3});
 await assert.rejects(toggleCommentLike({ownLiked:false,count:2,commentId:uuid,paint,persist:()=>Promise.reject(Error("offline"))}),/offline/);
 assert.deepEqual(state,{liked:false,count:2});
 await toggleCommentLike({ownLiked:true,count:0,commentId:uuid,paint,persist:async()=>({data:{comment_id:uuid},error:null})});
 assert.deepEqual(state,{liked:false,count:0});
 let total=4,mine={comment_id:uuid},failure=null;
 const calls=[];
 const client={from(table){
  assert.equal(table,"post_comment-likes");
  const q={select(column,options){calls.push([column,options]);return q;},eq(key,value){calls.push([key,value]);return q;},
   maybeSingle:async()=>({data:mine,error:failure}),
   then(resolve,reject){return Promise.resolve({count:total,error:null}).then(resolve,reject);}};
  return q;
 }};
 assert.deepEqual(await readCommentLikeState(client,uuid,"viewer"),{liked:true,count:4});
 assert.ok(calls.some(([key,value])=>key==="liker_id"&&value==="viewer"));
 assert.ok(calls.some(([key,value])=>key==="comment_id"&&value?.head===true&&value?.count==="exact"));
 total=null;await assert.rejects(readCommentLikeState(client,uuid,"viewer"),/Comment like state unavailable/);
 total=4;failure=Error("denied");await assert.rejects(readCommentLikeState(client,uuid,"viewer"),/denied/);
 assert.ok(full.includes("if(likeComment.disabled||viewer.generation!==generation)return;")&&full.includes("if(viewer.generation!==generation||!card.isConnected)return;"));
}
console.log("VATRA optimistic comment likes: immediate paint, verified delete, rollback, scoped reconciliation and session guards passed.");

 // Unused post cards must not allocate share dialogs or append them to the body.
 {
  const start=full.indexOf(" function createLazyShareOpener("),end=full.indexOf(" function mount(client,post,container,settings={})",start);
  const create=new Function(full.slice(start,end)+"return createLazyShareOpener;")();
  let builds=0,opens=0;
  const first=create(()=>{builds++;return ()=>opens++;}),second=create(()=>{builds++;return ()=>opens++;});
  assert.equal(builds,0);first();first();assert.equal(builds,1);assert.equal(opens,2);
  second();assert.equal(builds,2);assert.equal(opens,3);
  assert.ok(full.includes('share.addEventListener("click",createLazyShareOpener('));
  assert.ok(full.includes('share.setAttribute("aria-expanded","false");shareMenu.remove();'));
  assert.ok(full.includes('if(ticket!==shareOpenTicket||!shareMenu.open)return;'));
 }
 console.log("VATRA post share: lazy construction, independent instances and detached dialog cleanup guards passed.");

// Normal cards defer comment editors; direct links, media and article comments
// use the same per-card lazy instance without constructing unused controls.
{
 const start=full.indexOf(" function createLazyPostSection("),end=full.indexOf(" function createLazyShareOpener(",start);
 const create=new Function(full.slice(start,end)+"return createLazyPostSection;")();
 let builds=0;
 const a=create(()=>{builds++;return {};});
 const b=create(()=>{builds++;return {};});
 assert.equal(builds,0);assert.equal(a(),a());assert.equal(builds,1);assert.equal(b(),b());assert.equal(builds,2);
 assert.ok(full.includes('const ensureComments=createLazyPostSection(()=>{'));
 assert.ok(full.includes('return ensureComments().mountMedia(side,description);'));
 assert.ok(full.includes('const runtime=ensureComments();runtime.openComments();return runtime.createDispose();'));
 assert.ok(full.includes('queueMicrotask(()=>{if(shell.isConnected)ensureComments().openComments();});'));
 assert.ok(full.includes('doc.removeEventListener("pointerdown",outsideMenu);')&&full.includes('commentMenuLifecycle?.close(form);'));
}
console.log("VATRA comments: lazy per-post construction and explicit activation paths passed.");

{
 const start=full.indexOf(" async function renderSharedPreview("),end=full.indexOf(" window.VATRA_POST_INTERACTIONS=",start);
 let reads=0,authorReads=0,callbacks=[],resultId="post-id";
 const make=(tag,cls,text)=>({tag,cls,text,children:[],isConnected:false,append(...children){this.children.push(...children);for(const child of children)child.isConnected=this.isConnected;}});
 const root=make("article","");root.isConnected=true;
 const client={from(){return {select(){return this;},eq(){return this;},maybeSingle(){reads++;return Promise.resolve({data:{id:resultId,author_vatra_id:"9",body:"original"},error:null});}};}};
 const fields={select:s=>s,column:s=>s};
 const window={COLUMN_CONTRACT:{run:async()=>{authorReads++;return {data:{display_name:"Author"},error:null};}}};
 const render=new Function("make","tr","validUUID","validId","articleRead","articleProjection","window","relativeRoot","IntersectionObserver","observeEngagementOnce","appendArticlePreview",full.slice(start,end)+"return renderSharedPreview;")(make,(a,b)=>b,()=>true,id=>id==="9",(c,table,query)=>query(fields,true),(fields,s)=>s,window,()=>new URL("https://example.test/"),function(){},(target,tasks)=>callbacks.push({target,tasks}),()=>true);
 await render(client,{shared_post_kind:"person",shared_post_id:"post-id"},root,{defer:true});
 assert.equal(reads,0);assert.equal(callbacks.length,1);
 await callbacks[0].tasks[0]();await callbacks[0].tasks[0]();
 assert.equal(reads,1);assert.equal(authorReads,1);
 await render(client,{shared_post_kind:"person",shared_post_id:"post-id"},root,{defer:true});
 callbacks[1].target.isConnected=false;await callbacks[1].tasks[0]();
 assert.equal(reads,1);
 resultId="other-id";
 await render(client,{shared_post_kind:"person",shared_post_id:"post-id"},root,{defer:true});
 await callbacks[2].tasks[0]();assert.equal(reads,2);assert.equal(authorReads,1);
 assert.equal(callbacks[2].target.children.at(-1).text,"This post is unavailable.");
}

console.log("VATRA shared previews: deferred reads, once-only load, removed targets and original identity guard passed.");

{
 const source=full.slice(full.indexOf(" const engagementTargets=new Map();"),full.indexOf(" function bindPostPager("));
 const listeners=()=>{const events=new Map();return {events,addEventListener(n,f){events.set(n,f);},removeEventListener(n,f){if(events.get(n)===f)events.delete(n);},fire(n,e){events.get(n)?.(e);}};};
 const doc=Object.assign(listeners(),{hidden:false,documentElement:{}}),win=listeners(),observers=[],removals=[];
 class IO{constructor(cb){this.cb=cb;this.targets=new Set();observers.push(this);}observe(t){this.targets.add(t);}unobserve(t){this.targets.delete(t);}disconnect(){this.targets.clear();this.stopped=true;}}
 class MO{constructor(cb){this.cb=cb;removals.push(this);}observe(){}disconnect(){this.stopped=true;}}
 const watch=new Function("IntersectionObserver","MutationObserver","document","window",source+"return observeEngagementOnce;")(IO,MO,doc,win);
 let calls=0;const a={isConnected:true},b={isConnected:true},c={isConnected:true};
 watch(a,[()=>calls++]);doc.hidden=true;doc.fire("visibilitychange");assert.equal(observers[0].stopped,true);
 watch(b,[()=>calls++]);assert.equal(observers.length,1);observers[0].cb([{target:a,isIntersecting:true}]);assert.equal(calls,0);
 doc.hidden=false;doc.fire("visibilitychange");assert.equal(observers.length,2);assert.equal(observers[1].targets.size,2);
 win.fire("pagehide",{persisted:true});assert.equal(observers[1].stopped,true);
 win.fire("pageshow",{persisted:true});assert.equal(observers.length,3);
 observers[2].cb([{target:a,isIntersecting:true}]);assert.equal(calls,1);
 watch(c,[()=>calls++]);b.isConnected=false;removals[0].cb([{removedNodes:[b]}]);assert.equal(observers[2].targets.has(b),false);
 win.fire("pagehide",{persisted:false});assert.equal(doc.events.size+win.events.size,0);assert.equal(removals[0].stopped,true);
 observers[2].cb([{target:c,isIntersecting:true}]);assert.equal(calls,1);
}

console.log("VATRA engagement: hidden page suspension, BFCache restoration and lifecycle cleanup passed.");

{
 const start=full.indexOf(" function createCommentMenuLifecycle("),end=full.indexOf(" let commentMenuLifecycle=null;",start);
 const build=new Function(full.slice(start,end)+"return createCommentMenuLifecycle;")();
 const target=()=>{const events=new Map();return {events,addEventListener(n,f){events.set(n,f);},removeEventListener(n,f){if(events.get(n)===f)events.delete(n);},fire(n,e){events.get(n)?.(e);}};};
 const doc=Object.assign(target(),{hidden:false,documentElement:{}}),win=Object.assign(target(),{visualViewport:target()});
 let serial=0;const frames=new Map(),observers=[];
 win.requestAnimationFrame=fn=>{frames.set(++serial,fn);return serial;};win.cancelAnimationFrame=id=>frames.delete(id);
 class MO{constructor(fn){this.fn=fn;observers.push(this);}observe(){}disconnect(){this.stopped=true;}}
 const lifecycle=build(doc,win,MO);let closes=0,positions=0;
 const make=()=>({form:{isConnected:true},element:{isConnected:true},contains:t=>t==="inside",close(){closes++;lifecycle.close(this.form);},position(){positions++;}});
 const a=make(),b=make();
 lifecycle.open(a);doc.fire("pointerdown",{target:"inside"});assert.equal(closes,0);
 win.fire("resize");doc.fire("scroll");win.visualViewport.fire("scroll");assert.equal(frames.size,1);
 const [id,fn]=frames.entries().next().value;frames.delete(id);fn();assert.equal(positions,1);
 lifecycle.open(b);assert.equal(closes,1);assert.equal(observers[0].stopped,true);
 observers[0].fn();assert.equal(closes,1);
 win.fire("resize");assert.equal(frames.size,1);b.form.isConnected=false;observers[1].fn();assert.equal(closes,2);assert.equal(frames.size,0);
 assert.equal(doc.events.size+win.events.size+win.visualViewport.events.size,0);
 lifecycle.open(a);doc.hidden=true;doc.fire("visibilitychange");assert.equal(closes,3);
 doc.hidden=false;lifecycle.open(a);win.fire("pagehide");assert.equal(closes,4);
 lifecycle.open(a);doc.fire("pointerdown",{target:"outside"});assert.equal(closes,5);
 assert.equal(doc.events.size+win.events.size+win.visualViewport.events.size,0);
}

console.log("VATRA comment menus: shared active lifecycle, frame coalescing and detach/hidden cleanup passed.");
