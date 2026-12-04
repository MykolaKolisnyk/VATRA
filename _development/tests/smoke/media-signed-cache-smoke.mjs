// VATRA: signed Storage URLs are viewer-bound capabilities, never global assets.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

const source=await readFile("assets/js/post-media.js","utf8");
const interactions=await readFile("assets/js/post-interactions.js","utf8");
const storyMediaMigration=await readFile("_development/supabase/migrations/20261127154857_fix_story_media_uuid_validation.sql","utf8");
const storyPathChecks=[...storyMediaMigration.matchAll(/'\/stories\/([^']+)'/g)].map(match=>new RegExp("^9/stories/"+match[1]));
assert.equal(storyPathChecks.length,2,"Story media migration validates photos and videos separately");
for(const [index,ext] of [[0,"jpg"],[0,"png"],[0,"webp"],[1,"mp4"],[1,"webm"]]){
 const valid="9/stories/00000000-0000-4000-8000-000000000001."+ext;
 assert.ok(storyPathChecks[index].test(valid),"SQL must accept standard UUID "+ext+" paths");
 assert.ok(!storyPathChecks[index].test(valid.replace("9/","8/")),"SQL must reject another owner's path");
 assert.ok(!storyPathChecks[index].test(valid.replace("-8000-","-8000-0000-")),"SQL must reject extra UUID groups");
 assert.ok(!storyPathChecks[1-index].test(valid),"SQL must reject mismatched media types");
}
assert.ok(storyMediaMigration.includes("IS TRUE"),"Incomplete media metadata must fail the database check");

assert.ok(source.includes("collapsibleBody,signed};"),"Expose the shared signed URL helper");
assert.ok(source.includes("if(missing.length>1)await preSignGallery(client,missing,ttl);")&&source.includes("await preSignVisible(client,imageTiles)"),
 "Only multiple uncached visible previews may trigger bulk signing");
assert.ok(interactions.includes("getSigned(client,kind,path,300)")&&
 interactions.includes('client.storage.from(bucket).createSignedUrl(path,300)'),
 "Comment attachments must still use the helper with a safe direct fallback");

const start=source.indexOf(" const signedURLCaches=new WeakMap();");
const end=source.indexOf(" async function renderStory(",start);
assert.ok(start>=0&&end>start,"Find session-scoped Storage URL cache");
const context={Map,WeakMap,Set,Date,URL,Promise,Number,setTimeout,clearTimeout,
 location:{origin:"https://example.test"},
 bucketFor:kind=>kind==="image"?"post-images":"videos"};
runInNewContext(source.slice(start,end)+
 "\nglobalThis.mediaCacheTest={signed,preSignGallery,preSignVisible,forgetFailedSignedURL};",context);
const {signed,preSignGallery,preSignVisible}=context.mediaCacheTest;
const host="https://cxrcycxrlkufozomsxcs.supabase.co";
const path="7/comments/example.png";
function makeClient(owner,allowedBuckets=["post-images"]){
 let calls=0,bulkCalls=0,authHandler=null;
 const client={
  auth:{onAuthStateChange(handler){authHandler=handler;
   return {data:{subscription:{unsubscribe(){}}}};}},
  storage:{from:bucket=>{
   assert.ok(allowedBuckets.includes(bucket),"Unexpected Storage bucket: "+bucket);
   return {
    async createSignedUrl(item,ttl){
     if(allowedBuckets.includes("videos"))assert.equal(bucket,/\.(mp4|webm)$/.test(item)?"videos":"post-images");
     calls++;
     assert.ok([300,301,3600].includes(ttl));
     return {data:{signedUrl:host+"/storage/v1/object/sign/"+
      bucket+"/"+item+"?token="+owner+"-"+calls},error:null};
    },
    async createSignedUrls(items,ttl){
     bulkCalls++;
     assert.equal(ttl,300);
     return {data:items.map(item=>({path:item,signedUrl:host+
      "/storage/v1/object/sign/"+bucket+"/"+item+"?token="+owner+"-bulk-"+bulkCalls})),
      error:null};
    }
   };
  }}
 };
 return {client,get calls(){return calls;},get bulkCalls(){return bulkCalls;},
  event(name){assert.ok(authHandler,"Auth listener must be installed");
   authHandler(name,{user:null});}};
}
// A single viewer gets single-flight deduplication and a short cache hit.
const a=makeClient("A"),b=makeClient("B");
const [first,parallel]=await Promise.all([
 signed(a.client,"image",path,300),signed(a.client,"image",path,300)]);
assert.equal(a.calls,1,"Concurrent matching requests must share a single RPC");
assert.equal(first,parallel);
assert.equal(await signed(a.client,"image",path,300),first);
assert.equal(a.calls,1,"Reopening an attachment should reuse its signed URL");
// Same path, different client: must be signed again with that viewer's RLS.
const other=await signed(b.client,"image",path,300);
assert.equal(b.calls,1,"Each client must sign its own private media");
assert.notEqual(first,other,"Clients must not share private bearer URLs");
// Same client, new login/logout: a different session must never reuse a URL.
a.event("SIGNED_OUT");
const afterSignOut=await signed(a.client,"image",path,300);
assert.equal(a.calls,2);
assert.notEqual(afterSignOut,first);
a.event("SIGNED_IN");
const afterSignIn=await signed(a.client,"image",path,300);
assert.equal(a.calls,3);
assert.notEqual(afterSignIn,afterSignOut);
await signed(a.client,"image",path,301);
assert.equal(a.calls,4,"Different TTL requests must be isolated");
// INITIAL_SESSION is emitted asynchronously when Supabase registers an auth
// listener; it must not cancel a viewer's first legitimate media request.
{
 let resolve,handler;
 const client={
  auth:{onAuthStateChange(fn){handler=fn;return {data:{subscription:{}}};}},
  storage:{from:()=>({createSignedUrl:()=>new Promise(r=>{resolve=r;})})}
 };
 const pending=signed(client,"image","8/comments/initial.png",300);
 await Promise.resolve();
 handler("INITIAL_SESSION",{user:{id:"same"}});
 resolve({data:{signedUrl:host+"/storage/v1/object/sign/post-images/8/comments/initial.png?token=same"},error:null});
 assert.match(await pending,/token=same$/);
}
// A change of user during signing must reject the old in-flight result.
{
 let resolve,handler;
 const client={
  auth:{onAuthStateChange(fn){handler=fn;return {data:{subscription:{}}};}},
  storage:{from:()=>({createSignedUrl:()=>new Promise(r=>{resolve=r;})})}
 };
 const pending=signed(client,"image","8/comments/wait.png",300);
 await Promise.resolve();
 handler("SIGNED_OUT",{user:null});
 resolve({data:{signedUrl:host+"/storage/v1/object/sign/post-images/8/comments/wait.png?token=old"},error:null});
 await assert.rejects(pending,/Session changed/);
}
// Batch signed thumbnails share the same viewer's cache and dedupe paths.
{
 const c=makeClient("C"),item={media_kind:"image",media_path:"9/posts/photo.jpg"};
 await preSignGallery(c.client,[item,item],300);
 assert.equal(c.bulkCalls,1);
 assert.equal(await signed(c.client,"image",item.media_path,300),
  host+"/storage/v1/object/sign/post-images/9/posts/photo.jpg?token=C-bulk-1");
 assert.equal(c.calls,0,"A batch-signed thumbnail should not need its own RPC");
 c.event("SIGNED_OUT");
 await signed(c.client,"image",item.media_path,300);
 assert.equal(c.calls,1,"A previous viewer's gallery signature must be discarded");
}
{
 let handler,resolve;
 const client={
  auth:{onAuthStateChange(fn){handler=fn;return {data:{subscription:{}}};}},
  storage:{from:()=>({createSignedUrls:()=>new Promise(r=>{resolve=r;}),
   createSignedUrl:async()=>({data:{signedUrl:host+"/storage/v1/object/sign/post-images/9/posts/photo.jpg?token=new"},error:null})})}
 };
 const item={media_kind:"image",media_path:"9/posts/photo.jpg"};
 const pending=preSignGallery(client,[item],300);
 await Promise.resolve();
 handler("SIGNED_IN",{user:{id:"new"}});
 resolve({data:[{path:item.media_path,
  signedUrl:host+"/storage/v1/object/sign/post-images/9/posts/photo.jpg?token=old"}],error:null});
 await pending;
 assert.match(await signed(client,"image",item.media_path,300),/token=new$/,
  "An in-flight batch must not refill a new user's URL cache");
}
// Any Storage error or untrusted host must not be cached.
{
 let attempts=0;
 const client={storage:{from:()=>({
  async createSignedUrl(){
   attempts++;
   if(attempts===1)return {data:null,error:Error("Storage failure")};
   return {data:{signedUrl:host+"/storage/v1/object/sign/post-images/8/comments/item.jpg?token=safe"},error:null};
  }
 })}};
 await assert.rejects(signed(client,"image","8/comments/item.jpg",300));
 assert.match(await signed(client,"image","8/comments/item.jpg",300),/^https:\/\//);
 assert.equal(attempts,2,"Failed Storage calls must never be cached");
 const invalid={storage:{from:()=>({createSignedUrl:async()=>({
  data:{signedUrl:"https://untrusted.example.invalid/media.png"},error:null
 })})}};
 await assert.rejects(signed(invalid,"image","9/comments/unsafe.png",300));
}

{
 let complete,batchCalls=0;
 const paths=[{media_kind:"image",media_path:"9/posts/a.jpg"},
  {media_kind:"image",media_path:"9/posts/b.jpg"}];
 const client={storage:{from:()=>({
  createSignedUrls(items){
   batchCalls++;
   return new Promise(resolve=>{complete=()=>resolve({
    data:items.map(path=>({path,signedUrl:host+
     "/storage/v1/object/sign/post-images/"+path+"?token=shared"})),error:null
   });});
  },
  createSignedUrl(){throw Error("Unexpected duplicate individual signature");}
 })}};
 const first=preSignGallery(client,paths,300);
 const concurrent=preSignGallery(client,[...paths].reverse(),300);
 await Promise.resolve();
 assert.equal(batchCalls,1,"Concurrent matching gallery batches must share one Storage request");
 complete();
 await Promise.all([first,concurrent]);
 for(const item of paths)
  assert.match(await signed(client,"image",item.media_path,300),/token=shared$/);
}

console.log("VATRA signed media cache: viewer isolation, auth invalidation, in-flight races, gallery deduplication and fallback passed.");

{
 let active=0,peak=0,calls=0;
 const client={storage:{from:()=>({async createSignedUrl(path){
  active++;calls++;peak=Math.max(peak,active);
  await new Promise(resolve=>setTimeout(resolve,2));active--;
  return {data:{signedUrl:host+"/storage/v1/object/sign/post-images/"+path+"?token=test"},error:null};
 }})}};
 await Promise.all(Array.from({length:12},(_,i)=>signed(client,"image","9/posts/"+i+".jpg",300)));
 assert.equal(calls,12);
 assert.ok(peak<=4,"Signing must not flood Storage with parallel requests");
}
{
 const isolated={Map,WeakMap,Set,Date,URL,Promise,Number,location:{origin:"https://example.test"},
  setTimeout:(fn)=>setTimeout(fn,5),clearTimeout,bucketFor:()=> "post-images"};
 runInNewContext(source.slice(start,end)+"\nglobalThis.test={signed};",isolated);
 let calls=0;
 const client={storage:{from:()=>({createSignedUrl(path){
  if(++calls===1)return new Promise(()=>{});
  return Promise.resolve({data:{signedUrl:host+"/storage/v1/object/sign/post-images/"+path+"?token=retry"},error:null});
 }})}};
 await assert.rejects(isolated.test.signed(client,"image","9/posts/slow.jpg",300),/timed out/);
 assert.match(await isolated.test.signed(client,"image","9/posts/slow.jpg",300),/token=retry$/);
}
console.log("VATRA media: bounded signing concurrency, timeout and retry verified.");

{
 let handler,finish,calls=0;
 const session={user:{id:"same"},access_token:"same-session"};
 const client={auth:{onAuthStateChange(fn){handler=fn;}},storage:{from:()=>({
  createSignedUrl(path){calls++;return new Promise(resolve=>{finish=()=>resolve({data:{signedUrl:host+"/storage/v1/object/sign/post-images/"+path+"?token=same"},error:null});});}
 })}};
 const pending=signed(client,"image","9/posts/repeated.jpg",300);
 await Promise.resolve();
 handler("INITIAL_SESSION",session);handler("SIGNED_IN",session);
 finish();
 const url=await pending;
 assert.equal(await signed(client,"image","9/posts/repeated.jpg",300),url);
 assert.equal(calls,1,"Repeated identical session must not discard valid media URLs");
}
{
 const item=path=>({media_kind:"image",media_path:path});
 const a=item("9/posts/a.jpg"),b=item("9/posts/b.jpg"),c=item("9/posts/c.jpg");
 const batches=[],complete=[];
 const client={storage:{from:()=>({
  createSignedUrls(paths){batches.push([...paths]);return new Promise(resolve=>complete.push(()=>resolve({
   data:paths.map(path=>({path,signedUrl:host+"/storage/v1/object/sign/post-images/"+path+"?token=overlap"})),error:null
  })));},
  createSignedUrl(){throw Error("A pending batch must not trigger an individual duplicate");}
 })}};
 const first=preSignGallery(client,[a,b],300);
 const second=preSignGallery(client,[b,c],300);
 const single=signed(client,"image",b.media_path,300);
 await Promise.resolve();
 assert.equal(batches.length,2);
 assert.equal(batches.flat().filter(path=>path===b.media_path).length,1);
 complete.forEach(fn=>fn());
 await Promise.all([first,second]);
 assert.match(await single,/token=overlap$/);
}
console.log("VATRA media: repeated session and overlapping batch signing deduplication verified.");

{
 const {forgetFailedSignedURL}=context.mediaCacheTest;
 const c=makeClient("retry"),d=makeClient("other");
 const old=await signed(c.client,"image",path,300);
 const other=await signed(d.client,"image",path,300);
 await forgetFailedSignedURL(c.client,"image",path,old,300);
 const fresh=await signed(c.client,"image",path,300);
 assert.notEqual(fresh,old,"An image download failure must discard its failed URL");
 assert.equal(c.calls,2);
 await forgetFailedSignedURL(c.client,"image",path,old,300);
 assert.equal(await signed(c.client,"image",path,300),fresh,"A late error must not discard a replacement URL");
 assert.equal(await signed(d.client,"image",path,300),other,"Other viewer caches must remain independent");
 assert.equal(d.calls,1);
}
console.log("VATRA media: failed image URL invalidation and fresh retry verified.");


// Inline video requests are deferred; a failed media download returns the
// real retry button, discards only its failed URL, and leaves autoplay denial alone.
{
 const a=source.indexOf(" async function mount(client,post,container){");
 const b=source.indexOf(" async function openPostPhoto(",a);
 assert.ok(a>=0&&b>a);
 const el=tag=>({tag,children:[],dataset:{},isConnected:true,parentNode:null,events:{},
  classList:{add(){},remove(){}},setAttribute(){},removeAttribute(){},
  append(...children){for(const c of children){c.parentNode=this;this.children.push(c);}},
  replaceChildren(...children){for(const c of this.children)c.parentNode=null;this.children=[];this.append(...children);},
  addEventListener(k,fn){this.events[k]=fn;},pause(){},load(){},
  play(){return Promise.reject(Error("Autoplay blocked"));}});
 let signedCalls=0,invalidated=[],opened=[];
 const env={document:{createElement:el,createElementNS:(_ns,tag)=>el(tag)},
  tr:(_uk,en)=>en,name:()=>true,
  registerFeedPhotos:(_client,post)=>assert.equal(post.media_kind,"video"),
  signed:async()=>host+"/video?token="+(++signedCalls),
  forgetFailedSignedURL:async(_client,kind,p,url)=>{invalidated.push({kind,p,url});},
  openFullMedia:(url)=>opened.push(url)};
 runInNewContext(source.slice(a,b)+"\nglobalThis.mountVideo=mount;",env);
 const card=el("article");
 await env.mountVideo({}, {author_vatra_id:9,media_kind:"video",media_path:"9/posts/a.mp4"},card);
 const slot=card.children[0],play=slot.children[0];
 assert.equal(signedCalls,0);
 await play.events.click();
 const video=slot.children[0],expand=slot.children[1];
 assert.equal(video.tag,"video");assert.equal(video.controls,true);
 assert.equal(signedCalls,1);
 await Promise.resolve();
 assert.equal(slot.children[0],video,"Autoplay rejection alone is not a download failure");
 video.error={code:2};video.events.error();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(slot.children[0],play);assert.equal(play.disabled,false);
 assert.equal(play.children[1].textContent,"Retry loading video");
 assert.equal(invalidated.length,1);assert.match(invalidated[0].url,/token=1$/);
 await play.events.click();
 assert.equal(signedCalls,2);assert.equal(slot.children[0].tag,"video");
 await slot.children[1].events.click();
 assert.equal(signedCalls,3);assert.match(opened[0],/token=3$/);
}
console.log("VATRA inline video: deferred request, actual download failure, fresh retry and fullscreen renewal passed.");

// Cleanup reports Storage errors without skipping another bucket.
{
 const begin=source.indexOf(" async function removeGallery(");
 const finish=source.indexOf(" async function uploadGallery(",begin);
 assert.ok(begin>=0&&finish>begin);
 const routingStart=source.indexOf(" const validId="),routingEnd=source.indexOf(" const storyPathValid=",routingStart);
 assert.ok(routingStart>=0&&routingEnd>routingStart);
 const env={};runInNewContext(source.slice(routingStart,routingEnd)+source.slice(begin,finish)+"\nglobalThis.cleanup=removeGallery;",env);
 const items=[{media_kind:"image",media_path:"a.jpg",preview_path:"a.webp"},{media_kind:"image",media_path:"a.jpg"},{media_kind:"video",media_path:"b.mp4"}];
 const calls=[];
 const client={storage:{from:bucket=>({async remove(paths){calls.push([bucket,...paths]);return {error:bucket==="videos"?Error("Storage unavailable"):null};}})}};
 assert.equal(await env.cleanup(client,items),false);
 assert.equal(JSON.stringify(calls),JSON.stringify([["post-images","a.jpg","a.webp"],["videos","b.mp4"]]));
 assert.equal(await env.cleanup({storage:{from:()=>({remove:()=>Promise.reject(Error("Network"))})}},items),false);
 assert.equal(await env.cleanup({storage:{from:()=>({remove:async()=>({error:null})})}},items),true);
 assert.equal(await env.cleanup(client,[]),true);
}
console.log("VATRA media cleanup: deduplication, Storage errors, rejected requests and empty selection passed.");

{
 const source=await readFile("assets/js/photo-albums.js","utf8");
 const start=source.indexOf("  const signed=new Map(),pendingSignatures=new Map();"),end=source.indexOf("  function discardSignature(",start);
 assert.ok(start>=0&&end>start);
 let listener,batches=0;
 const viewer="album-viewer",host="https://cxrcycxrlkufozomsxcs.supabase.co";
 const client={auth:{onAuthStateChange(fn){listener=fn;}},storage:{from:()=>({async createSignedUrls(paths){batches++;return {data:paths.map(path=>({path,signedUrl:host+"/storage/v1/object/sign/album-photos/"+path})),error:null};}})}};
 const runtime=new Function("client","BUCKET","userId","location","queueMicrotask","setTimeout","clearTimeout",source.slice(start,end)+"return {signedUrl};")(client,"album-photos",viewer,{origin:host},queueMicrotask,setTimeout,clearTimeout);
 const paths=Array.from({length:8},(_,i)=>"7/albums/photo-"+i+".webp");
 const urls=await Promise.all(paths.map(path=>runtime.signedUrl(path)));
 assert.equal(batches,1,"Eight visible album thumbnails share one signing request");
 assert.equal(urls.length,8);
 listener("SIGNED_IN",{user:{id:viewer}});
 await runtime.signedUrl(paths[0]);assert.equal(batches,1,"Same account focus does not invalidate photo URLs");
 listener("SIGNED_OUT",null);
 await runtime.signedUrl(paths[0]);assert.equal(batches,2,"Sign-out discards the previous signing cache");
 console.log("VATRA album signing: batch, cache reuse and session isolation passed.");
}



// One observer serves all pending photo/gallery targets, including cards
// constructed in a detached fragment. Removed cards never initiate a download.
{
 const begin=source.indexOf(" const pendingMedia=new Map();");
 const finish=source.indexOf(" async function mountGallery(",begin);
 assert.ok(begin>=0&&finish>begin);
 const observers=[],mutations=[],timers=new Map(),microtasks=[],loaded=[];
 let timerId=0;
 class Viewport{
  constructor(callback,options){this.callback=callback;this.options=options;this.targets=new Set();observers.push(this);}
  observe(slot){this.targets.add(slot);}
  unobserve(slot){this.targets.delete(slot);}
  disconnect(){this.targets.clear();}
 }
 class Mounts{
  constructor(callback){this.callback=callback;this.disconnected=false;mutations.push(this);}
  observe(){}
  disconnect(){this.disconnected=true;}
 }
 const env={IntersectionObserver:Viewport,MutationObserver:Mounts,document:{documentElement:{}},
  queueMicrotask:fn=>microtasks.push(fn),setTimeout:fn=>{timers.set(++timerId,fn);return timerId;},
  clearTimeout:id=>timers.delete(id)};
 runInNewContext(source.slice(begin,finish)+"\nglobalThis.watch=watchMediaTarget;",env);
 const watch=(slot,priority)=>env.watch(slot,priority,()=>loaded.push(slot.id));
 const eager={id:"eager",isConnected:true},detached={id:"fragment",isConnected:false};
 const cards=Array.from({length:20},(_,i)=>({id:i,isConnected:true}));
 watch(eager,1);watch(detached,2);cards.forEach(slot=>watch(slot,3));
 assert.equal(microtasks.length,1,"Register a render batch in one microtask");
 microtasks.shift()();
 assert.deepEqual(loaded,["eager"]);
 assert.equal(observers.length,1);
 assert.equal(observers[0].options.rootMargin,"440px 0px");
 assert.equal(observers[0].targets.size,20);
 assert.equal(mutations.length,1);
 assert.equal(timers.size,1);
 detached.isConnected=true;
 mutations[0].callback([{removedNodes:[],addedNodes:[detached]}]);
 assert.deepEqual(loaded,["eager","fragment"]);
 assert.equal(timers.size,0);
 cards[0].isConnected=false;
 mutations[0].callback([{removedNodes:[cards[0]],addedNodes:[]}]);
 assert.equal(observers[0].targets.has(cards[0]),false);
 observers[0].callback([{target:cards[0],isIntersecting:true}]);
 assert.equal(loaded.includes(0),false,"Removed cards cannot start a request");
 observers[0].callback([{target:cards[1],isIntersecting:true},{target:cards[2],isIntersecting:false}]);
 assert.deepEqual(loaded,["eager","fragment",1]);
 assert.equal(observers[0].targets.has(cards[1]),false);
 for(const slot of cards.slice(2))slot.isConnected=false;
 mutations[0].callback([{removedNodes:cards.slice(2),addedNodes:[]}]);
 assert.equal(observers[0].targets.size,0);
 assert.equal(mutations[0].disconnected,true);
 const abandoned={id:"abandoned",isConnected:false};
 watch(abandoned,3);microtasks.shift()();
 const expire=[...timers.values()][0];expire();
 assert.equal(timers.size,0);
 assert.equal(loaded.includes("abandoned"),false);
 assert.equal(mutations[1].disconnected,true);
 env.navigator={connection:{effectiveType:"2g",saveData:false}};
 const slow={id:"slow",isConnected:true},offscreen={id:"offscreen",isConnected:true};
 const previousLoads=loaded.length;
 watch(slow,1);watch(offscreen,3);microtasks.shift()();
 const slowObserver=observers.at(-1);
 assert.equal(slowObserver.options.rootMargin,"0px");
 assert.equal(loaded.length,previousLoads,"Even the first photo waits for viewport on 2G");
 slowObserver.callback([{target:slow,isIntersecting:true},{target:offscreen,isIntersecting:false}]);
 assert.equal(loaded.at(-1),"slow");assert.equal(loaded.includes("offscreen"),false);
 offscreen.isConnected=false;
 mutations.at(-1).callback([{removedNodes:[offscreen]}]);
 env.navigator.connection={effectiveType:"4g",saveData:true};
 const saver={id:"saver",isConnected:true};
 watch(saver,1);microtasks.shift()();
 assert.equal(observers.at(-1).options.rootMargin,"0px");
 assert.equal(loaded.includes("saver"),false,"Save-Data disables eager media");
 saver.isConnected=false;
 mutations.at(-1).callback([{removedNodes:[saver]}]);
 // Non-IntersectionObserver environments retain an eager fallback.
 env.IntersectionObserver=undefined;
 watch({id:"fallback",isConnected:true},3);microtasks.shift()();
 assert.equal(loaded.at(-1),"fallback");
}
console.log("VATRA media: shared viewport observer, batched mounts, removal cleanup and eager fallback passed.");


{
 const c=makeClient("LRU"),pathFor=i=>"9/posts/lru-"+i+".webp";
 for(let i=0;i<256;i++)await signed(c.client,"image",pathFor(i),300);
 const hot=await signed(c.client,"image",pathFor(0),300);
 await signed(c.client,"image",pathFor(256),300);
 assert.equal(await signed(c.client,"image",pathFor(0),300),hot);
 assert.equal(c.calls,257,"Recently accessed URL remains cached after reaching capacity");
 await signed(c.client,"image",pathFor(1),300);
 assert.equal(c.calls,258,"Least recently used URL is evicted first");
 c.event("SIGNED_OUT");
 await signed(c.client,"image",pathFor(0),300);
 assert.equal(c.calls,259,"LRU ordering never bypasses session invalidation");
}
{
 const picker=await readFile("assets/js/comment-picker.js","utf8");
 assert.ok(picker.includes("export const emojiGroups=")&&!picker.includes("stickerFile")&&!picker.includes("export const packs="));
}
console.log("VATRA media: LRU signed URLs and emoji-only picker verified.");

{
 const c=makeClient("burst");
 const tasks=Array.from({length:260},(_,i)=>signed(c.client,"image","9/posts/burst-"+i+".jpg",300));
 await Promise.all([...tasks,signed(c.client,"image","9/posts/burst-0.jpg",300)]);
 assert.equal(c.calls,260,"In-flight signatures survive cache pressure");
 const items=Array.from({length:205},(_,i)=>({media_kind:"image",media_path:"9/posts/batch-"+i+".jpg"}));
 await preSignGallery(c.client,items,300);
 assert.equal(c.bulkCalls,3,"Bulk signatures are limited to groups of 100");
}
{
 let auth,active=0;const resolve=[];
 const c={auth:{onAuthStateChange(fn){auth=fn;}},storage:{from:()=>({createSignedUrl:path=>{
  active++;return new Promise(done=>resolve.push(()=>done({data:{signedUrl:host+"/"+path},error:null})));
 }})}};
 const jobs=Array.from({length:10},(_,i)=>signed(c,"image","9/posts/queued-"+i+".jpg",300));
 const all=Promise.allSettled(jobs);
 await Promise.resolve();assert.equal(active,4);
 auth("SIGNED_OUT",null);
 assert.ok((await Promise.allSettled(jobs.slice(4))).every(x=>x.status==="rejected"));
 resolve.forEach(fn=>fn());
 assert.ok((await all).every(x=>x.status==="rejected"));
 assert.equal(active,4,"Old queued requests must never reach Storage");
}
console.log("VATRA media: bounded bulk requests, cache pressure and queued session cancellation passed.");

// Separate visible cards arriving in one render turn share a single batch.
// Single previews remain single-sign requests, cached items do not rebatch,
// and an auth change before the queued batch dispatch prevents any request.
{
 const c=makeClient("visible"),item=media_path=>({media_kind:"image",media_path});
 const a=item("9/posts/visible-a.jpg"),b=item("9/posts/visible-b.jpg"),d=item("9/posts/visible-c.jpg");
 await Promise.all([preSignVisible(c.client,[a],300),preSignVisible(c.client,[b,a],300),preSignVisible(c.client,[d],300)]);
 assert.equal(c.bulkCalls,1);
 for(const row of [a,b,d])await signed(c.client,"image",row.media_path,300);
 assert.equal(c.calls,0,"Three visible previews must use one Storage request, not three");
 const next=item("9/posts/visible-next.jpg");
 await preSignVisible(c.client,[a,next],300);
 await signed(c.client,"image",next.media_path,300);
 assert.equal(c.bulkCalls,1);assert.equal(c.calls,1,"One uncached preview uses a single signature");
 const queued=preSignVisible(c.client,[item("9/posts/old-a.jpg"),item("9/posts/old-b.jpg")],300);
 c.event("SIGNED_OUT");
 assert.equal(await queued,false);assert.equal(c.bulkCalls,1,"Old viewer's queued previews must not reach Storage");
}
console.log("VATRA visible preview batching: cross-card request reduction, cache hits and session cancellation verified.");

{
 const validation=source.slice(source.indexOf(" const storyPathValid="),source.indexOf(" function linkifyHashtags("));
 const storyEnd=source.indexOf(" function collapsibleBody(",end);
 assert.ok(validation.includes("new RegExp")&&storyEnd>end);
 const env={Map,WeakMap,Set,Date,URL,Promise,Number,setTimeout,clearTimeout,
  location:{origin:"https://example.test"},bucketFor:kind=>kind==="image"?"post-images":"videos",
  validId:id=>/^[1-9][0-9]{0,18}$/.test(String(id||"")),
  tr:uk=>uk,document:{createElement:tag=>({tag,setAttribute(){}})}};
 const networkPolicy=source.slice(source.indexOf(" function mediaConnectionConstrained(){"),source.indexOf(" let mediaIntersection="));
 runInNewContext(validation+networkPolicy+source.slice(start,storyEnd)+"\nglobalThis.test={renderStory,clearStory};",env);
 const {renderStory,clearStory}=env.test;
 const slot=()=>({dataset:{},isConnected:true,children:[],replaceChildren(...items){this.children=items;}});
 const story=n=>({author_vatra_id:"9",media_kind:"image",media_path:"9/stories/00000000-0000-0000-0000-"+String(n).padStart(12,"0")+".jpg"});
 const c=makeClient("story"),one=slot(),two=slot(),three=slot();
 await Promise.all([renderStory(c.client,story(1),one,true),renderStory(c.client,story(2),two,true),renderStory(c.client,story(3),three,true)]);
 assert.equal(c.bulkCalls,1,"Three visible photo stories share one Storage signing request");
 assert.equal(c.calls,0);
 assert.match(one.children[0].src,/story-bulk-1$/);
 assert.match(two.children[0].src,/story-bulk-1$/);
 assert.match(three.children[0].src,/story-bulk-1$/);
 const opened=slot();
 await renderStory(c.client,story(1),opened);
 assert.equal(c.calls,0,"Opening an already signed story reuses its URL");
 assert.equal(opened.children[0].src,one.children[0].src);
 await renderStory(c.client,story(4),slot(),true);
 assert.equal(c.calls,1,"A single missing story uses one individual request");
 const invalid=slot();
 await renderStory(c.client,{...story(5),media_path:"9/posts/invalid.jpg"},invalid,true);
 assert.equal(c.calls,1);assert.equal(invalid.hidden,true);
 const stale=slot(),pending=renderStory(c.client,story(6),stale,true);
 c.event("SIGNED_OUT");await pending;
 assert.equal(c.calls,1,"Signing cancelled before batch dispatch must not reach Storage");
 assert.equal(stale.children.length,0);
 let paused=0,unloaded=0,removed=0;
 const video={pause(){paused++;},removeAttribute(key){assert.equal(key,"src");removed++;},load(){unloaded++;}};
 const closing=slot();closing.children=[video];closing.querySelector=key=>key==="video"?closing.children[0]:null;
 const oldRequest=closing.dataset.storyRequest;
 clearStory(closing);
 assert.notEqual(closing.dataset.storyRequest,oldRequest);
 assert.deepEqual([paused,removed,unloaded],[1,1,1]);
 assert.equal(closing.hidden,true);assert.equal(closing.children.length,0);
 let finish;
 const deferred={storage:{from:()=>({createSignedUrl:()=>new Promise(resolve=>{finish=resolve;})})}};
 const late=slot(),work=renderStory(deferred,story(7),late);
 await Promise.resolve();
 assert.equal(typeof finish,"function");
 clearStory(late);
 finish({data:{signedUrl:host+"/storage/v1/object/sign/post-images/"+story(7).media_path+"?token=late"},error:null});
 await work;
 assert.equal(late.children.length,0,"A closed story must not mount a late signed URL");
 assert.equal(late.hidden,true);
 await renderStory(deferred,story(7),late);
 assert.equal(late.children.length,1,"Reopening works and reuses the signed URL");
 const videoStory={...story(8),media_kind:"video",media_path:story(8).media_path.replace(".jpg",".mp4")};
 const vc=makeClient("video-story",["post-images","videos"]),preview=slot();
 env.navigator={connection:{effectiveType:"2g",saveData:false}};
 await renderStory(vc.client,videoStory,preview,true);
 assert.equal(vc.calls,0,"Constrained video story preview must not request a signed URL");
 assert.equal(preview.hidden,true);
 const explicit=slot();await renderStory(vc.client,videoStory,explicit);
 assert.equal(vc.calls,1,"Opening a story explicitly must still sign its video");
 assert.equal(explicit.children[0]?.tag,"video");
 assert.equal(explicit.children[0]?.controls,false);assert.equal(explicit.children[0]?.autoplay,true);
 env.navigator.connection={effectiveType:"4g",saveData:true};
 await renderStory(vc.client,{...videoStory,media_path:videoStory.media_path.replace("000008","000009")},slot(),true);
 assert.equal(vc.calls,1,"Data saver must prevent speculative video metadata");
 env.navigator.connection.saveData=false;
 const normal=slot();await renderStory(vc.client,videoStory,normal,true);
 assert.equal(normal.children[0].tag,"video","Normal network retains video previews");
 env.navigator.connection.saveData=true;
 const photo=slot();await renderStory(vc.client,story(10),photo,true);
 assert.equal(vc.calls,2,"Constrained networks must still load photo previews");
 assert.equal(photo.children[0]?.tag,"img");
 // The viewer must offer a retry after an actual media error and clean up on close.
 env.document.createElement=tag=>({tag,events:new Map(),setAttribute(){},addEventListener(k,fn){this.events.set(k,fn);},removeEventListener(k,fn){if(this.events.get(k)===fn)this.events.delete(k);}});
 const failed=slot();failed.append=function(item){this.children.push(item);};
 const retryClient=makeClient("story-retry");
 await renderStory(retryClient.client,story(11),failed);
 const broken=failed.children[0];broken.events.get("error")();
 assert.equal(failed.textContent,"Медіафайл історії недоступний.");
 assert.equal(failed.children[0].tag,"button");
 failed.children[0].events.get("click")();
 for(let i=0;i<40;i++)await Promise.resolve();
 assert.equal(retryClient.calls,2,"A failed signed file must obtain a new URL on retry");
 assert.equal(failed.children[0].tag,"img");
 const loaded=failed.children[0];loaded.events.get("load")();clearStory(failed);
 assert.equal(loaded.events.size,0,"Closing removes media listeners and deadline");
 assert.equal(failed.hidden,true);

}
console.log("VATRA story photo previews: shared signing, cache reuse, path validation and session isolation passed.");

{
 const player=await readFile("assets/js/vatra-player.js","utf8");
 assert.doesNotThrow(()=>new Function(player));
 const helper=player.slice(player.indexOf("const clamp="),player.indexOf("function attach("));
 const env={localStorage:{getItem:()=>null}};
 runInNewContext(helper+";globalThis.test={time,volumePreference};",env);
 assert.equal(env.test.time(0),"0:00");assert.equal(env.test.time(65),"1:05");assert.equal(env.test.time(3661),"1:01:01");assert.equal(env.test.time(Infinity),"0:00");
 assert.equal(env.test.volumePreference(),1);
 env.localStorage.getItem=()=>".35";assert.equal(env.test.volumePreference(),.35);
 env.localStorage.getItem=()=>"-3";assert.equal(env.test.volumePreference(),0);
 env.localStorage.getItem=()=>"9";assert.equal(env.test.volumePreference(),1);
 env.localStorage.getItem=()=>"invalid";assert.equal(env.test.volumePreference(),1);
 env.localStorage.getItem=()=>{throw Error("storage blocked");};assert.equal(env.test.volumePreference(),1);
 for(const mode of ["inline","viewer"])assert.ok(source.includes('VATRA_PLAYER?.attach(')&&source.includes('mode:"'+mode+'"'));
 const clip=await readFile("assets/js/clips.js","utf8");assert.ok(clip.includes('VATRA_PLAYER?.attach(video,{mode:"clip"})'));
 assert.ok(player.includes("video.controls=false")&&player.includes("requestPictureInPicture")&&player.includes("requestFullscreen"));
 for(const file of ["feed.html","profile.html","club.html","clips.html"]){const html=await readFile(file,"utf8");assert.ok(html.indexOf("assets/js/vatra-player.js?rev=")<html.indexOf("assets/js/post-media.js?rev="));assert.ok(html.includes("assets/css/vatra-player.css?rev="));}
 console.log("VATRA Player: helpers, route wiring, native fallback and modes checked.");
}

{
 const player=await readFile("assets/js/vatra-player.js","utf8");
 const create=tag=>{
  const classes=new Set(),events={},el={tag,children:[],parentNode:null,dataset:{},attrs:{},isConnected:true,style:{setProperty(){}},
   classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),toggle(k,on){if(on)classes.add(k);else classes.delete(k);}},
   setAttribute(k,v){this.attrs[k]=v;},matches(){return false;},addEventListener(k,fn){(events[k]??=[]).push(fn);},
   emit(k,e={}){for(const fn of events[k]||[])fn(e);},click(){this.emit("click");},
   append(...items){for(const item of items){item.remove();item.parentNode=this;this.children.push(item);}},
   prepend(item){item.remove();item.parentNode=this;this.children.unshift(item);},
   insertBefore(item,before){item.remove();item.parentNode=this;this.children.splice(this.children.indexOf(before),0,item);},
   replaceChildren(...items){for(const item of this.children)item.parentNode=null;this.children=[];this.append(...items);},
   remove(){if(this.parentNode){const p=this.parentNode;p.children.splice(p.children.indexOf(this),1);this.parentNode=null;}}
  };return el;
 };
 const state=new Map([["vatra:player-volume",".4"]]);
 const document={documentElement:{lang:"uk"},createElement:create,createElementNS(ns,tag){const el=create(tag);el.namespaceURI=ns;return el;},pictureInPictureEnabled:false};
 const window={VATRA_HOST_ALLOWED:true,getComputedStyle:()=>({getPropertyValue:()=>"1"})};
 const storage={getItem:k=>state.get(k)??null,setItem:(k,v)=>state.set(k,v)};
 const env={document,window,localStorage:storage,setTimeout:()=>1,clearTimeout(){}};
 runInNewContext(player,env);
 const parent=create("div"),video=create("video");Object.assign(video,{controls:true,paused:true,ended:false,volume:1,muted:false,duration:120,currentTime:0,playbackRate:1,play(){this.paused=false;this.emit("play");return Promise.resolve();},pause(){this.paused=true;this.emit("pause");}});parent.append(video);
 const root=window.VATRA_PLAYER.attach(video,{mode:"viewer"});
 assert.ok(root);assert.equal(parent.children[0],root);assert.equal(root.children[0],video);assert.equal(video.controls,false);assert.equal(video.volume,.4);
 const find=(node,part)=>node.className==="vatra-player-"+part+"-001"?node:node.children.map(child=>find(child,part)).find(Boolean);
 const play=find(root,"play"),seek=find(root,"seek"),volume=find(root,"volume"),speed=find(root,"speed"),mute=find(root,"mute");
 play.click();assert.equal(video.paused,false);assert.equal(play.attrs["aria-label"],"Пауза");
 play.click();assert.equal(video.paused,true);
 seek.value="75";seek.emit("input");assert.equal(video.currentTime,75);
 volume.value=".7";volume.emit("input");assert.equal(video.volume,.7);assert.equal(state.get("vatra:player-volume"),"0.7");
 mute.click();assert.equal(video.muted,true);
 speed.value="1.5";speed.emit("change");assert.equal(video.playbackRate,1.5);
 let consumed=false;root.emit("keydown",{target:root,key:"ArrowLeft",preventDefault(){consumed=true;},stopPropagation(){}});assert.equal(video.currentTime,70);assert.equal(consumed,true);
 assert.equal(find(root,"pip").hidden,true);assert.equal(window.VATRA_PLAYER.attach(video),root,"Duplicate attachment must not wrap the video again");
 const fallback=create("video");fallback.controls=true;parent.append(fallback);window.getComputedStyle=()=>({getPropertyValue:()=>""});
 assert.equal(window.VATRA_PLAYER.attach(fallback),null);assert.equal(fallback.parentNode,parent);assert.equal(fallback.controls,true);
 console.log("VATRA Player: actual control events, keyboard seek, volume persistence and missing stylesheet fallback verified.");
}

{
 let conversions=0,activeWorkers=0,maxWorkers=0;
 const env={Map,WeakMap,WeakSet,Set,Date,URL,Promise,Number,ArrayBuffer,File,AbortController,setTimeout,clearTimeout,
  Worker:class {constructor(){conversions++;activeWorkers++;maxWorkers=Math.max(maxWorkers,activeWorkers);}postMessage(){queueMicrotask(()=>this.onmessage({data:{mode:"transcode",bytes:new ArrayBuffer(42)}}));}terminate(){activeWorkers--; }},
  location:{origin:"https://example.test",href:"https://example.test/VATRA/assets/js/post-media.js"},tr:(uk,en)=>en,
  crypto:{randomUUID:()=>"01234567-89ab-4def-8123-456789abcdef"}};
 const part=(a,b)=>{const x=source.indexOf(a),y=source.indexOf(b,x);assert.ok(x>=0&&y>x);return source.slice(x,y);};
 runInNewContext(part(" const formats="," function linkifyHashtags(")+
  part(" async function removeGallery("," async function uploadGallery(")+
  part(" async function upload(client,"," const signedURLCaches=")+
  part(" const signedURLCaches="," async function renderStory(")+
  "\nglobalThis.clipTest={prepareVideo,isVideoInput,upload,uploadClip,uploadStory,remove,removeGallery,signed,preSignGallery,clipPathValid,storyPathValid,bucketFor,queuedVideoCount:()=>videoQueue.length};",env);
 const api=env.clipTest,events=[];
 const client={storage:{from:bucket=>({
  async upload(path){events.push(["upload",bucket,path]);return {error:null};},
  async remove(paths){events.push(["remove",bucket,...paths]);return {error:null};},
  async createSignedUrl(path){events.push(["sign",bucket,path]);return {data:{signedUrl:host+"/storage/v1/object/sign/"+bucket+"/"+path}};},
  async createSignedUrls(paths){events.push(["bulk",bucket,...paths]);return {data:paths.map(path=>({path,signedUrl:host+"/storage/v1/object/sign/"+bucket+"/"+path}))};}
 })}};
 const file={type:"video/mp4",size:42};
 const prepared=await api.prepareVideo(file);
 assert.equal(prepared.type,"video/mp4");
 const video=await api.upload(client,7,prepared),clip=await api.uploadClip(client,7,prepared);
 assert.equal(conversions,1,"Prepared video must not be encoded twice");
 assert.equal(api.isVideoInput({name:"phone.MOV",type:"",size:42}),true);
 assert.equal(api.isVideoInput({name:"document.txt",type:"text/plain",size:42}),false);
 await Promise.all([api.prepareVideo({name:"clip.avi",type:"video/x-msvideo",size:42}),api.prepareVideo({name:"clip.mkv",type:"application/octet-stream",size:42})]);
 assert.equal(maxWorkers,1,"Only one heavy conversion worker may run concurrently");
 const same={name:"same.mov",type:"video/quicktime",size:42};
 const before=conversions;
 const [one,two]=await Promise.all([api.prepareVideo(same),api.prepareVideo(same)]);
 assert.equal(one,two,"Concurrent consumers of the same file share one result");
 assert.equal(conversions,before+1);
 let releaseWorker;
 const automaticWorker=env.Worker;
 env.Worker=class {constructor(){conversions++;activeWorkers++;maxWorkers=Math.max(maxWorkers,activeWorkers);}postMessage(){releaseWorker=()=>this.onmessage({data:{mode:"transcode",bytes:new ArrayBuffer(42)}});}terminate(){activeWorkers--;}};
 const running=api.prepareVideo({name:"running.mov",type:"video/quicktime",size:42});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(activeWorkers,1);
 const cancel=new AbortController();
 const queued=api.prepareVideo({name:"queued.mov",type:"video/quicktime",size:42},cancel.signal);
 const expected=conversions;
 cancel.abort();
 await assert.rejects(queued,/cancelled/);
 assert.equal(activeWorkers,1,"Cancelling queued work must not stop another conversion");
 assert.equal(api.queuedVideoCount(),0,"Cancelled files must leave the queue immediately");
 const queuedControllers=Array.from({length:12},()=>new AbortController());
 const queuedTasks=queuedControllers.map((c,i)=>api.prepareVideo({name:"queued"+i+".mov",type:"video/quicktime",size:42},c.signal));
 assert.equal(api.queuedVideoCount(),12);
 const settled=Promise.allSettled(queuedTasks);queuedControllers.forEach(c=>c.abort());
 assert.ok((await settled).every(x=>x.status==="rejected"));
 assert.equal(api.queuedVideoCount(),0,"Cancelled batch must release queued file references");
 releaseWorker();await running;
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(conversions,expected,"Cancelled queued work must never start a worker");
 assert.equal(activeWorkers,0);
 // Independent cancellation must not duplicate conversion or cancel another consumer.
 const shared={name:"shared.mov",type:"video/quicktime",size:42},left=new AbortController(),right=new AbortController();
 const sharedBefore=conversions,first=api.prepareVideo(shared,left.signal),second=api.prepareVideo(shared,right.signal),third=api.prepareVideo(shared);
 assert.equal(conversions,sharedBefore+1);assert.equal(api.queuedVideoCount(),0);
 left.abort();await assert.rejects(first,/cancelled/);assert.equal(activeWorkers,1);
 releaseWorker();assert.equal(await second,await third);await new Promise(resolve=>setImmediate(resolve));assert.equal(activeWorkers,0);
 const both={name:"both.mov",type:"video/quicktime",size:42},a=new AbortController(),b=new AbortController();
 const lost1=api.prepareVideo(both,a.signal),lost2=api.prepareVideo(both,b.signal);
 const allCancelled=Promise.allSettled([lost1,lost2]);a.abort();b.abort();
 assert.ok((await allCancelled).every(x=>x.status==="rejected"));
 await new Promise(resolve=>setImmediate(resolve));assert.equal(activeWorkers,0);
 const retryBoth=api.prepareVideo(both);releaseWorker();assert.equal((await retryBoth).type,"video/mp4");
 await new Promise(resolve=>setImmediate(resolve));assert.equal(activeWorkers,0);
 const foreground=api.prepareVideo({name:"foreground.mov",type:"video/quicktime",size:42});
 const sameQueued={name:"same-queued.mov",type:"video/quicktime",size:42},q1=new AbortController(),q2=new AbortController();
 const waiting1=api.prepareVideo(sameQueued,q1.signal),waiting2=api.prepareVideo(sameQueued,q2.signal);
 assert.equal(api.queuedVideoCount(),1);const queuedCancelled=Promise.allSettled([waiting1,waiting2]);q1.abort();q2.abort();await queuedCancelled;assert.equal(api.queuedVideoCount(),0);
 releaseWorker();await foreground;await new Promise(resolve=>setImmediate(resolve));assert.equal(activeWorkers,0);
 const stoppedUpload=new AbortController(),storageBeforeCancellation=events.length;
 const cancelledUpload=api.upload(client,7,{name:"cancel-before-upload.mov",type:"video/quicktime",size:42},{signal:stoppedUpload.signal});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(activeWorkers,1);
 stoppedUpload.abort();await assert.rejects(cancelledUpload,/cancelled/);await new Promise(resolve=>setImmediate(resolve));
 assert.equal(activeWorkers,0);assert.equal(events.length,storageBeforeCancellation,"Cancelling video conversion must prevent later Storage upload");
 env.Worker=class {constructor(){activeWorkers++;}postMessage(){queueMicrotask(()=>this.onmessageerror({}));}terminate(){activeWorkers--;}};
 await assert.rejects(api.prepareVideo({name:"bad-message.mov",type:"video/quicktime",size:42}),/Video processing failed/);
 assert.equal(activeWorkers,0,"Message decoding failure must release the worker immediately");
 env.Worker=automaticWorker;
 const normalFile=env.File;env.File=class {constructor(){throw Error("memory allocation failed");}};
 try{await assert.rejects(api.prepareVideo({name:"allocation.mov",type:"video/quicktime",size:42}),/Video processing failed/);}finally{env.File=normalFile;}
 assert.equal(activeWorkers,0,"Output allocation failure must release the worker");
 const recovered=await api.prepareVideo({name:"recovered.mov",type:"video/quicktime",size:42});
 assert.equal(recovered.type,"video/mp4");assert.equal(activeWorkers,0);

 const beforeInvalid=conversions,storageBefore=events.length;
 for(const upload of [api.upload,api.uploadClip,api.uploadStory])await assert.rejects(upload(client,"invalid",{name:"invalid.mov",type:"video/quicktime",size:42}),/VATRA ID unavailable/);
 assert.equal(conversions,beforeInvalid,"Invalid owner must not start conversion");assert.equal(events.length,storageBefore,"Invalid owner must not write Storage");
 {
  const cancelled=new AbortController();cancelled.abort();const count=events.length;
  for(const upload of [api.upload,api.uploadClip,api.uploadStory])await assert.rejects(upload(client,7,prepared,{signal:cancelled.signal}),/cancelled/);
  assert.equal(events.length,count,"Cancelled input must not reach Storage");
  let finishMain;const writes=[];
  const slow={storage:{from:bucket=>({upload(path){writes.push([bucket,path]);return new Promise(resolve=>finishMain=resolve);}})}};
  const controller=new AbortController();
  env.makeImagePreview=async()=>new File(["preview"],"preview.webp",{type:"image/webp"});
  const late=api.upload(slow,7,{type:"image/webp",size:42},{signal:controller.signal});
  await new Promise(resolve=>setImmediate(resolve));assert.equal(writes.length,1);
  controller.abort();finishMain({error:null});
  const receipt=await late;assert.equal(receipt.media_path,"7/posts/01234567-89ab-4def-8123-456789abcdef.webp");assert.equal(receipt.preview_path,undefined);
  assert.equal(writes.length,1,"Confirmed late upload returns its cleanup receipt and never starts preview upload");
 }
 assert.equal(video.media_path,"7/posts/01234567-89ab-4def-8123-456789abcdef.mp4");
 assert.equal(clip.media_path,"7/clips/01234567-89ab-4def-8123-456789abcdef.mp4");
 assert.equal(api.clipPathValid(video.media_path,7),false);
 assert.equal(api.clipPathValid(clip.media_path,8),false);
 await assert.rejects(api.uploadClip(client,7,{type:"image/png",size:42}));
 assert.deepEqual(events.slice(0,2).map(x=>x.slice(0,2)),[["upload","videos"],["upload","clips"]]);
 await api.preSignGallery(client,[video,clip],300);
 assert.ok(events.some(x=>x[0]==="bulk"&&x[1]==="videos"&&x[2]===video.media_path));
 assert.ok(events.some(x=>x[0]==="bulk"&&x[1]==="clips"&&x[2]===clip.media_path));
 assert.ok((await api.signed(client,"video",clip.media_path,900)).includes("/clips/7/clips/"));
 assert.ok((await api.signed(client,"video",video.media_path,900)).includes("/videos/7/posts/"));
 assert.equal(await api.removeGallery(client,[video,clip]),true);
 assert.ok(events.some(x=>x[0]==="remove"&&x[1]==="clips"&&x[2]===clip.media_path));
 assert.ok(events.some(x=>x[0]==="remove"&&x[1]==="videos"&&x[2]===video.media_path));
 for(const [type,ext,kind] of [["image/webp","webp","image"],["video/mp4","mp4","video"]]){
  const story=await api.uploadStory(client,7,{type,size:42});
  assert.equal(story.media_path,"7/story-media/01234567-89ab-4def-8123-456789abcdef."+ext);
  assert.equal(api.bucketFor(kind,story.media_path),"stories");
  assert.equal(api.storyPathValid(story.media_path,kind,7),true);
  assert.equal(api.storyPathValid(story.media_path,kind,8),false);
  const legacy=story.media_path.replace("/story-media/","/stories/");
  assert.equal(api.storyPathValid(legacy,kind,7),true);
  assert.equal(api.bucketFor(kind,legacy),kind==="image"?"post-images":"videos");
  assert.ok((await api.signed(client,kind,story.media_path,300)).includes("/stories/7/story-media/"));
  await api.remove(client,story);
  assert.ok(events.some(x=>x[0]==="upload"&&x[1]==="stories"&&x[2]===story.media_path));
  assert.ok(events.some(x=>x[0]==="remove"&&x[1]==="stories"&&x[2]===story.media_path));
 }
 console.log("VATRA clips and stories: dedicated storage routing, legacy compatibility, upload, signing and deletion passed.");
}

{
 const runtime=await readFile("assets/js/clips.js","utf8");
 const from=runtime.indexOf("const clipSwipeDirection="),to=runtime.indexOf("async function clips()",from);
 assert.ok(from>=0&&to>from);
 const env={};
 runInNewContext(runtime.slice(from,to)+"\nglobalThis.navigation={clipSwipeDirection,clipPageFilter};",env);
 const {clipSwipeDirection:swipe,clipPageFilter:cursor}=env.navigation;
 const point=(x,y)=>({clientX:x,clientY:y});
 assert.equal(swipe(point(30,200),point(34,80)),1);
 assert.equal(swipe(point(30,80),point(34,200)),-1);
 assert.equal(swipe(point(30,80),point(130,100)),0);
 assert.equal(swipe(point(30,80),point(30,105)),0);
 assert.equal(swipe(null,point(30,105)),0);
 const row={created_at:"2026-11-27T16:06:03.126756+00:00",id:"01234567-89ab-4def-8123-456789abcdef"};
 assert.equal(cursor(row),"created_at.lt."+row.created_at+",and(created_at.eq."+row.created_at+",id.lt."+row.id+")");
 assert.equal(cursor({...row,id:"invalid"}),null);
 assert.equal(cursor({...row,created_at:"invalid"}),null);
 assert.ok(runtime.includes('.order("created_at",{ascending:false}).order("id",{ascending:false}).limit(pageSize)'));
 assert.ok(runtime.includes('if(items.length&&(mode==="all"||mode==="friends"))show(0);else browse();'));
 assert.ok(runtime.includes('if(state.pending)return state.pending;')&&runtime.includes('state!==pageState'));
 assert.ok(runtime.includes('document.addEventListener("visibilitychange"')&&runtime.includes('video?.pause()'));
 console.log("VATRA vertical clips: swipe direction, stable pagination cursor, default viewer and visibility guard passed.");
}

{
 const begin=source.indexOf(" const pendingMedia=new Map();"),end=source.indexOf(" async function mountGallery(",begin);
 assert.ok(begin>=0&&end>begin);
 const observers=[],mutations=[],microtasks=[],timers=new Map(),loaded=[],listeners=new Set();
 let seq=0;
 class IO{
  constructor(cb,options){this.cb=cb;this.options=options;this.targets=new Set();observers.push(this);}
  observe(target){this.targets.add(target);}
  unobserve(target){this.targets.delete(target);}
  disconnect(){this.targets.clear();this.closed=true;}
 }
 class MO{
  constructor(cb){this.cb=cb;mutations.push(this);}
  observe(){}
  disconnect(){this.closed=true;}
 }
 const connection={effectiveType:"4g",saveData:false,
  addEventListener(type,fn){assert.equal(type,"change");listeners.add(fn);},
  removeEventListener(type,fn){assert.equal(type,"change");listeners.delete(fn);}};
 const watch=new Function("IntersectionObserver","MutationObserver","document","navigator","queueMicrotask","setTimeout","clearTimeout",source.slice(begin,end)+"return watchMediaTarget;")(IO,MO,{documentElement:{}},{connection},fn=>microtasks.push(fn),fn=>{timers.set(++seq,fn);return seq;},id=>timers.delete(id));
 const change=()=>[...listeners].forEach(fn=>fn());
 const c={isConnected:true},d={isConnected:true};
 watch(c,3,()=>loaded.push("c"));watch(d,3,()=>loaded.push("d"));microtasks.shift()();
 assert.equal(observers[0].options.rootMargin,"440px 0px");assert.equal(listeners.size,1);
 connection.saveData=true;change();
 assert.equal(observers.length,2);assert.equal(observers[1].options.rootMargin,"0px");assert.ok(observers[0].closed);
 observers[0].cb([{target:c,isIntersecting:true}]);assert.equal(loaded.length,0,"Stale wide observer cannot initiate a download");
 observers[1].cb([{target:c,isIntersecting:true}]);assert.deepEqual(loaded,["c"]);
 connection.saveData=false;change();
 assert.equal(observers[2].options.rootMargin,"440px 0px");
 observers[2].cb([{target:d,isIntersecting:true}]);assert.deepEqual(loaded,["c","d"]);
 assert.equal(listeners.size,0);assert.ok(mutations[0].closed);
 connection.effectiveType="2g";const e={isConnected:true};
 watch(e,1,()=>loaded.push("e"));microtasks.shift()();assert.equal(loaded.length,2);
 connection.effectiveType="4g";change();assert.deepEqual(loaded,["c","d","e"]);
 assert.equal(listeners.size,0,"Connection listener must be released when the pool is empty");
}
console.log("VATRA media: dynamic network policy, stale callback guard and listener cleanup passed.");

{
 const runtime=await readFile("assets/js/clips.js","utf8");
 const start=runtime.indexOf("function createClipPlaybackLifecycle("),end=runtime.indexOf("async function clips()",start);
 assert.ok(start>=0&&end>start);
 const create=new Function(runtime.slice(start,end)+"return createClipPlaybackLifecycle;")();
 let hidden=false,watching=true,disposed=0;
 const makeVideo=paused=>({paused,plays:0,pause(){this.paused=true;},play(){this.paused=false;this.plays++;return Promise.resolve();}});
 let video=makeVideo(false);
 const lifecycle=create({getVideo:()=>video,isWatching:()=>watching,isHidden:()=>hidden,dispose:()=>disposed++});
 hidden=true;lifecycle.visibility();lifecycle.hide(true);
 assert.ok(video.paused);assert.equal(disposed,0);assert.equal(lifecycle.canPlay(),false);
 hidden=false;lifecycle.visibility();assert.equal(video.plays,0,"Do not play before BFCache restoration");
 lifecycle.show();assert.equal(video.plays,1);assert.equal(lifecycle.canPlay(),true);
 video.pause();hidden=true;lifecycle.visibility();lifecycle.hide(true);hidden=false;lifecycle.show();
 assert.equal(video.plays,1,"User-paused video must remain paused");
 video=makeVideo(false);hidden=true;lifecycle.visibility();const old=video;
 video=makeVideo(true);lifecycle.reset();hidden=false;lifecycle.visibility();
 assert.equal(old.plays,0);assert.equal(video.plays,0,"Replaced videos must not resume");
 video=makeVideo(false);hidden=true;lifecycle.visibility();watching=false;hidden=false;lifecycle.visibility();
 assert.equal(video.plays,0,"Do not resume outside the viewer");
 lifecycle.hide(false);assert.equal(disposed,1);assert.equal(lifecycle.canPlay(),false);
 lifecycle.show();lifecycle.hide(false);assert.equal(disposed,1,"Terminal disposal is idempotent");
 assert.ok(runtime.includes('window.addEventListener("pageshow",()=>{playback.show();previewPool?.resume();})'));
 assert.ok(runtime.includes("renderTicket++;revision++;watching=false;clearTimeout(searchTimer);stop();clearPreviews();"));
}
console.log("VATRA clips: BFCache restoration, user pause, replacement, and terminal cleanup passed.");


{
 const code=await readFile("assets/js/photo-albums.js","utf8");
 const begin=code.indexOf("  function createThumbnailQueue("),end=code.indexOf("  const thumbnailQueue=",begin);
 assert.ok(begin>=0&&end>begin);
 const observers=[],mutations=[],listeners=new Map(),connectionListeners=new Set(),calls=[];
 const document={hidden:false,documentElement:{},addEventListener(k,fn){listeners.set(k,fn);},removeEventListener(k,fn){if(listeners.get(k)===fn)listeners.delete(k);}};
 const connection={effectiveType:"4g",saveData:false,addEventListener(k,fn){connectionListeners.add(fn);},removeEventListener(k,fn){connectionListeners.delete(fn);}};
 class IO{
  constructor(cb,options){this.cb=cb;this.options=options;this.targets=new Set();observers.push(this);}
  observe(target){this.targets.add(target);}
  unobserve(target){this.targets.delete(target);}
  disconnect(){this.closed=true;this.targets.clear();}
 }
 class MO{
  constructor(cb){this.cb=cb;mutations.push(this);}
  observe(){}
  disconnect(){this.closed=true;}
 }
 let generation=1;
 const create=new Function("IntersectionObserver","MutationObserver","document","navigator","queueMicrotask","AbortController",code.slice(begin,end)+"return createThumbnailQueue;")(IO,MO,document,{connection},queueMicrotask,AbortController);
 const queue=create((image,path,epoch,signal)=>new Promise(resolve=>{
  const job={image,path,epoch,signal,finish:resolve};calls.push(job);
  signal.addEventListener("abort",resolve,{once:true});
 }), (image,path,epoch)=>image.dataset.path===path&&epoch===generation);
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 const make=id=>({isConnected:true,parentElement:{id},dataset:{path:id}});
 const images=Array.from({length:9},(_,i)=>make("photo-"+i));
 for(const image of images)queue.watch(image,image.dataset.path,generation);
 await tick();assert.equal(observers.length,1);assert.equal(observers[0].targets.size,9);
 assert.equal(observers[0].options.rootMargin,"220px 0px");assert.equal(calls.length,0);
 observers[0].cb(images.map(image=>({target:image.parentElement,isIntersecting:true})));
 await tick();assert.equal(calls.length,4,"Four active thumbnail requests at most");
 images[4].isConnected=false;mutations[0].cb([{removedNodes:[images[4]]}]);
 observers[0].cb([{target:images[5].parentElement,isIntersecting:false}]);
 await tick();calls[0].finish();await tick();
 assert.equal(calls.length,5);assert.equal(calls[4].image,images[6]);
 connection.saveData=true;for(const fn of connectionListeners)fn();
 await tick();assert.ok(observers[0].closed);assert.equal(observers[1].options.rootMargin,"0px");
 observers[0].cb([{target:images[8].parentElement,isIntersecting:true}]);
 observers[1].cb([{target:images[8].parentElement,isIntersecting:true}]);
 await tick();assert.equal(calls.length,5);
 calls[1].finish();calls[2].finish();await tick();assert.equal(calls.length,5);
 calls[3].finish();await tick();assert.equal(calls.length,6);assert.equal(calls[5].image,images[8]);
 document.hidden=true;listeners.get("visibilitychange")();
 observers[1].cb([{target:images[7].parentElement,isIntersecting:true}]);
 calls[4].finish();await tick();assert.equal(calls.length,6,"Hidden tab must not start thumbnails");
 document.hidden=false;listeners.get("visibilitychange")();await tick();assert.equal(calls.length,7);
 assert.equal(calls[6].image,images[7]);
 generation++;queue.cancel();await tick();assert.ok(calls[5].signal.aborted&&calls[6].signal.aborted);
 assert.equal(connectionListeners.size,0);assert.equal(listeners.size,0);assert.ok(mutations[0].closed);
 const fresh=make("new-user");queue.watch(fresh,fresh.dataset.path,generation);
 await tick();observers.at(-1).cb([{target:fresh.parentElement,isIntersecting:true}]);
 await tick();assert.equal(calls.length,8);assert.equal(calls[7].epoch,generation);
 calls[7].finish();await tick();assert.equal(listeners.size,0);
}
console.log("VATRA album thumbnails: shared observer, four/two concurrency, detached and offscreen pruning, network policy, hidden tab and account cancellation passed.");
{
 const code=await readFile("assets/js/photo-albums.js","utf8");
 const start=code.indexOf("  const signed=new Map(),pendingSignatures=new Map();"),end=code.indexOf("  function discardSignature(",start);
 let listener,finish,batches=0;
 const viewer="synthetic-viewer",host="https://cxrcycxrlkufozomsxcs.supabase.co";
 const client={auth:{onAuthStateChange(fn){listener=fn;}},storage:{from:()=>({createSignedUrls(paths){
  batches++;
  return new Promise(resolve=>{finish=()=>resolve({data:paths.map(path=>({path,signedUrl:host+"/storage/v1/object/sign/album-photos/"+path})),error:null});});
 }})}};
 const api=new Function("client","BUCKET","userId","location","queueMicrotask","setTimeout","clearTimeout",code.slice(start,end)+"return {signedUrl};")(client,"album-photos",viewer,{origin:host},queueMicrotask,setTimeout,clearTimeout);
 const pending=Promise.allSettled(Array.from({length:70},(_,i)=>api.signedUrl("7/albums/photo-"+i+".webp")));
 await Promise.resolve();assert.equal(batches,1);
 listener("SIGNED_OUT",null);finish();
 const results=await pending;assert.ok(results.every(result=>result.status==="rejected"));
 assert.equal(batches,1,"Do not send remaining old-session signing batches");
 const next=api.signedUrl("8/albums/fresh.webp");
 await Promise.resolve();assert.equal(batches,2);finish();assert.ok(await next);
}
console.log("VATRA album signing: queued old-session requests are rejected before network dispatch.");

{
 const code=await readFile("assets/js/clips.js","utf8");
 const begin=code.indexOf("function createClipPreviewPool("),end=code.indexOf("async function clips()",begin);
 assert.ok(begin>=0&&end>begin);
 let io,connected=true;
 const listeners=new Set(),document={hidden:false},connection={saveData:false,effectiveType:"4g",addEventListener(k,fn){listeners.add(fn);},removeEventListener(k,fn){listeners.delete(fn);}};
 class IO{constructor(cb,options){this.cb=cb;this.options=options;io=this;}observe(){}unobserve(){}disconnect(){this.closed=true;}}
 const create=new Function("IntersectionObserver","document","navigator",code.slice(begin,end)+"return createClipPreviewPool;")(IO,document,{connection});
 const calls=[],mounted=new Set(),removed=[];
 const pool=create({current:()=>connected,sign:post=>new Promise(resolve=>calls.push({post,resolve})),mount(tile,url){assert.ok(url);mounted.add(tile);return ()=>{mounted.delete(tile);removed.push(tile);};}});
 const tick=()=>new Promise(resolve=>setImmediate(resolve)),tiles=Array.from({length:5},(_,id)=>({id,isConnected:true}));
 tiles.forEach(tile=>pool.watch(tile,tile.id));assert.equal(io.options.rootMargin,"0px");await tick();assert.equal(calls.length,0);
 io.cb(tiles.map(target=>({target,isIntersecting:true})));await tick();assert.deepEqual(calls.map(x=>x.post),[0,1]);
 calls[0].resolve("first");calls[1].resolve("second");await tick();assert.equal(mounted.size,2);
 io.cb([{target:tiles[0],isIntersecting:false}]);await tick();assert.equal(mounted.has(tiles[0]),false);assert.equal(calls[2].post,2);
 connection.saveData=true;for(const fn of listeners)fn();calls[2].resolve("stale");await tick();assert.equal(mounted.size,0);assert.equal(calls.length,3);
 connection.saveData=false;for(const fn of listeners)fn();await tick();assert.equal(calls.length,5);
 calls[3].resolve("second");calls[4].resolve("third");await tick();assert.equal(mounted.size,2);
 document.hidden=true;pool.refresh();assert.equal(mounted.size,0);
 document.hidden=false;pool.refresh();await tick();assert.equal(calls.length,7);
 pool.suspend();calls[5].resolve("late");calls[6].resolve("late");await tick();assert.equal(mounted.size,0);
 pool.resume();await tick();assert.equal(calls.length,9);
 connected=false;pool.dispose();calls[7].resolve("disposed");calls[8].resolve("disposed");await tick();
 assert.equal(mounted.size,0);assert.equal(listeners.size,0);assert.ok(io.closed);
 assert.ok(code.includes('signed(client,"video",item.media_path,900,true)'));
}
console.log("VATRA clips: two visible metadata previews, offscreen release, low-data policy, hidden tab and stale-result suppression passed.");

{
 const timers=new Map(),workers=[],max=12;let timerId=0,active=0;
 const env={Map,WeakMap,WeakSet,Set,Date,URL,Promise,Number,ArrayBuffer,File,AbortController,
  setTimeout(fn,ms){assert.equal(ms,180000);timers.set(++timerId,fn);return timerId;},
  clearTimeout(id){timers.delete(id);},
  Worker:class {constructor(){workers.push(this);active++;}postMessage(){}terminate(){active--;}},
  location:{href:"https://example.test/VATRA/assets/js/post-media.js"},tr:(uk,en)=>en};
 const start=source.indexOf(" const formats="),end=source.indexOf(" const validId=",start);
 assert.ok(start>=0&&end>start);
 runInNewContext(source.slice(start,end)+"\nglobalThis.queueTest={prepareVideo,queued:()=>videoQueue.length};",env);
 const api=env.queueTest,make=i=>({name:"queue-"+i+".mov",type:"video/quicktime",size:42}),flush=()=>new Promise(resolve=>setImmediate(resolve));
 const first=api.prepareVideo(make(-1));assert.equal(active,1);assert.equal(timers.size,1);
 const files=Array.from({length:max},(_,i)=>make(i)),controllers=files.map(()=>new AbortController());
 const pending=files.map((file,i)=>api.prepareVideo(file,controllers[i].signal));
 const results=Promise.allSettled(pending);
 const duplicate=api.prepareVideo(files[0]);const sharedResult=Promise.allSettled([duplicate]);
 assert.equal(api.queued(),max);assert.equal(timers.size,max+1);
 const overflow=make(max);await assert.rejects(api.prepareVideo(overflow),/Video processing failed/);
 assert.equal(api.queued(),max);assert.equal(workers.length,1);
 const [,expire]=[...timers.values()];expire();await flush();
 assert.equal(api.queued(),max-1);assert.equal(timers.size,max);assert.equal(active,1);
 assert.equal((await sharedResult)[0].status,"rejected");
 const retry=api.prepareVideo(overflow);const retryResult=Promise.allSettled([retry]);
 assert.equal(api.queued(),max);
 controllers.slice(1).forEach(c=>c.abort());await flush();assert.equal(api.queued(),1);
 assert.ok((await results).every(x=>x.status==="rejected"));
 workers[0].onmessage({data:{mode:"transcode",bytes:new ArrayBuffer(42)}});await first;await flush();
 assert.equal(workers.length,2);assert.equal(active,1);assert.equal(api.queued(),0);assert.equal(timers.size,1);
 workers[1].onmessage({data:{mode:"transcode",bytes:new ArrayBuffer(42)}});assert.equal((await retryResult)[0].status,"fulfilled");await flush();
 assert.equal(active,0);assert.equal(timers.size,0);
 console.log("VATRA video queue: bounded wait, deduplicated admission, overflow retry, cancellation and worker cleanup passed.");
}

{
 const start=source.indexOf(" async function uploadGallery("),end=source.indexOf(" function bindPicker(",start);
 assert.ok(start>=0&&end>start);
 const calls=[],cleanups=[];
 const env={AbortController,validateGallery:()=>{},upload:(client,id,file,{signal})=>new Promise((resolve,reject)=>calls.push({file,signal,resolve,reject})),removeGallery:async(client,items)=>cleanups.push([...items])};
 runInNewContext(source.slice(start,end)+"\nglobalThis.gallery=uploadGallery;",env);
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const initial=new AbortController();initial.abort();await assert.rejects(env.gallery({},7,["a"],{signal:initial.signal}),/cancelled/);assert.equal(calls.length,0);
 const failed=env.gallery({},7,["a","b","c"]);const outcome=Promise.allSettled([failed]);
 assert.equal(calls.length,2);calls[1].reject(Error("first failure"));await flush();assert.equal(calls[0].signal.aborted,true);
 calls[0].resolve({media_path:"confirmed-a"});assert.equal((await outcome)[0].reason.message,"first failure");
 assert.equal(calls.length,2);assert.equal(cleanups[0][0].media_path,"confirmed-a");
 const controller=new AbortController(),cancelled=env.gallery({},7,["d","e","f"],{signal:controller.signal});const cancelledOutcome=Promise.allSettled([cancelled]);
 controller.abort();assert.equal(calls[2].signal.aborted,true);calls[2].resolve({media_path:"confirmed-d"});calls[3].resolve({media_path:"confirmed-e"});
 assert.equal((await cancelledOutcome)[0].status,"rejected");assert.equal(calls.length,4);assert.deepEqual(cleanups[1].map(x=>x.media_path),["confirmed-d","confirmed-e"]);
 const ok=env.gallery({},7,["g","h","i"]);calls[4].resolve({media_path:"g"});calls[5].resolve({media_path:"h"});await flush();calls[6].resolve({media_path:"i"});
 assert.equal((await ok).length,3);assert.equal(cleanups.length,2);
 console.log("VATRA gallery: sibling cancellation, confirmed receipt cleanup, pre-abort, no extra batch and recovery passed.");
}

{
 const part=(a,b)=>{const x=source.indexOf(a),y=source.indexOf(b,x);assert.ok(x>=0&&y>x);return source.slice(x,y);};
 let serial=0,workers=[],activeWorkers=0,clock=new Map(),timerId=0,previewResolve,previewSignal;
 const env={AbortController,Map,WeakMap,WeakSet,Set,ArrayBuffer,File,Date,URL,Promise,Number,
  location:{href:"https://example.test/VATRA/assets/js/post-media.js"},tr:(uk,en)=>en,
  crypto:{randomUUID:()=>"00000000-0000-4000-8000-"+String(++serial).padStart(12,"0")},
  setTimeout(fn,ms){clock.set(++timerId,{fn,ms});return timerId;},clearTimeout(id){clock.delete(id);},
  Worker:class{constructor(){workers.push(this);activeWorkers++;}postMessage(){}terminate(){activeWorkers--;}},
  makeImagePreview(file,signal){previewSignal=signal;return new Promise(resolve=>{previewResolve=resolve;});}
 };
 runInNewContext(part(" const formats="," function linkifyHashtags(")+part(" const GALLERY_LIMIT="," function bindGalleryPicker(")+part(" async function removeGallery("," function bindPicker(")+part(" async function upload(client,"," const signedURLCaches=")+"\nglobalThis.api={upload,uploadGallery};",env);
 const api=env.api,flush=()=>new Promise(resolve=>setImmediate(resolve)),image={type:"image/webp",size:42},writes=[],removes=[];
 const client={storage:{from:bucket=>({upload(path){writes.push(path);return Promise.resolve({error:null});},remove(paths){removes.push(...paths);return Promise.resolve({error:null});}})}};
 const controller=new AbortController(),pending=api.upload(client,7,image,{signal:controller.signal});await flush();
 assert.equal(writes.length,1);assert.equal(clock.size,1);assert.notEqual(previewSignal,controller.signal);assert.equal(previewSignal.aborted,false);
 controller.abort();assert.equal(previewSignal.aborted,true);const receipt=await pending;assert.equal(receipt.media_path,writes[0]);assert.equal(receipt.preview_path,undefined);assert.equal(clock.size,0);
 previewResolve(new File(["preview"],"preview.webp",{type:"image/webp"}));await flush();assert.equal(writes.length,1);
 const another=api.upload(client,7,image);await flush();assert.equal(clock.size,1);
 const deadline=[...clock.values()][0];assert.equal(deadline.ms,10000);deadline.fn();assert.equal(previewSignal.aborted,true);
 assert.equal((await another).media_path,writes[1]);assert.equal(clock.size,0);
 previewResolve(new File(["preview"],"preview.webp",{type:"image/webp"}));await flush();assert.equal(writes.length,2);
 env.makeImagePreview=async()=>null;let firstDone;
 const batchClient={storage:{from:bucket=>({upload(path){writes.push(path);if(!firstDone)return new Promise(resolve=>{firstDone=()=>resolve({error:null});});return Promise.resolve({error:Error("failed")});},remove(paths){removes.push(...paths);return Promise.resolve({error:null});}})}};
 const batch=api.uploadGallery(batchClient,7,[image,image,image]);const failed=Promise.allSettled([batch]);await flush();assert.equal(writes.length,4);
 firstDone();assert.equal((await failed)[0].status,"rejected");assert.equal(writes.length,4);assert.deepEqual(removes,[writes[2]]);
 if(source.includes("function prepareVideo(")){
  const failImage={storage:{from:bucket=>({upload(path){writes.push(path);return Promise.resolve({error:Error("failed")});},remove(paths){removes.push(...paths);return Promise.resolve({error:null});}})}};
  const video={type:"video/quicktime",name:"phone.mov",size:42};
  await assert.rejects(api.uploadGallery(failImage,7,[video,image]));
  await flush();assert.equal(activeWorkers,0);assert.equal(workers.length,1);assert.equal(writes.length,5,"Cancelled sibling conversion must never dispatch video Storage");
 }
 console.log("VATRA media: real gallery rollback, bounded preview wait, late receipt cleanup and worker cancellation verified.");
}

// Queue timeouts must release undispatched work, not merely hide its late response.
{
 const timers=new Map();let timerId=0,auth,requests=[];
 const isolated={Map,WeakMap,Set,Date,URL,Promise,Number,location:{origin:"https://example.test"},
  setTimeout:fn=>{timers.set(++timerId,fn);return timerId;},clearTimeout:id=>timers.delete(id),
  bucketFor:()=>"post-images"};
 runInNewContext(source.slice(start,end)+"\nglobalThis.test={signed,signedCacheFor};",isolated);
 const {signed:sign,signedCacheFor:cache}=isolated.test;
 const client={auth:{onAuthStateChange(fn){auth=fn;}},storage:{from:()=>({createSignedUrl(path){
  return new Promise(resolve=>requests.push({path,finish:()=>resolve({data:{signedUrl:host+"/"+path+"?token=queue"},error:null})}));
 }})}};
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const active=Array.from({length:4},(_,i)=>sign(client,"image","9/posts/active-"+i+".jpg",300));
 await flush();assert.equal(requests.length,4);
 const path="9/posts/expired-queue.jpg",queued=sign(client,"image",path,300);
 const shared=sign(client,"image",path,300);
 const rejected=Promise.allSettled([queued,shared]);
 assert.equal(cache(client).queue.length,1,"Shared waiters use one queue entry");
 const [expiry]=[...timers.keys()].slice(-1);timers.get(expiry)();
 const results=await rejected;
 assert.ok(results.every(r=>r.status==="rejected"&&/queue timed out/.test(r.reason.message)));
 assert.equal(cache(client).queue.length,0);assert.equal(cache(client).singlePending.has("300:image:"+path),false);
 assert.equal(requests.length,4,"Expired queue entry must not reach Storage");
 const retried=sign(client,"image",path,300);
 const retryTimer=[...timers.keys()].at(-1);
 requests[0].finish();await flush();
 assert.equal(requests.length,5);assert.equal(requests[4].path,path);assert.equal(timers.has(retryTimer),false);
 requests[4].finish();await retried;
 const later="9/posts/cancel-queue.jpg";
 const occupying=sign(client,"image","9/posts/occupying.jpg",300);await flush();
 const blocked=sign(client,"image",later,300),blockedResult=Promise.allSettled([blocked]);
 const cancelTimer=[...timers.keys()].at(-1);assert.equal(cache(client).queue.length,1);
 const oldResults=Promise.allSettled([...active,occupying]);
 auth("SIGNED_OUT",null);assert.equal(cache(client).queue.length,0);assert.equal(timers.has(cancelTimer),false);
 assert.equal((await blockedResult)[0].status,"rejected");
 requests.forEach(r=>r.finish());await oldResults;await flush();
 assert.equal(timers.size,0,"All queue and dispatch timers must be released");
 assert.ok(!requests.some(r=>r.path===later));
}
console.log("VATRA media: queue deadline, deduplicated timeout, retry and session cleanup passed.");

// Backpressure preserves four slots and FIFO order for explicit priority.
{
 const begin=source.indexOf(" const SIGN_LIMIT="),end=source.indexOf(" async function preSignGallery",begin);
 const timers=new Map();let serial=0;
 const schedule=new Function("setTimeout","clearTimeout",source.slice(begin,end)+"return scheduleSigning;")(fn=>{timers.set(++serial,fn);return serial;},id=>timers.delete(id));
 const state={version:0,active:0,activeCancels:new Set(),queue:[]},started=[],resolves=[];
 const make=(label,priority=false)=>schedule(state,0,()=>{started.push(label);return new Promise(r=>resolves.push(r));},priority);
 const jobs=Array.from({length:484},(_,i)=>make(i));
 await assert.rejects(make("overflow"),{code:"VATRA_MEDIA_QUEUE_FULL"});
 const first=make("priority1",true),second=make("priority2",true);
 await Promise.resolve();assert.equal(started.length,4);assert.equal(state.queue.length,482);
 resolves[0]();for(let i=0;i<12;i++)await Promise.resolve();assert.equal(started[4],"priority1");
 resolves[1]();for(let i=0;i<12;i++)await Promise.resolve();assert.equal(started[5],"priority2");
 const all=Promise.allSettled([...jobs,first,second]);state.version++;
 for(const queued of state.queue.splice(0))queued.cancel();resolves.forEach(r=>r());await all;
 for(let i=0;i<12;i++)await Promise.resolve();assert.equal(state.active,0);assert.equal(timers.size,0);
}
console.log("VATRA media: bounded admission and FIFO priority ordering passed.");

{
 const pending=[],timers=new Map();let serial=0,handler,calls=0;
 const isolated={Map,WeakMap,Set,Date,URL,Promise,Number,location:{origin:"https://example.test"},setTimeout:fn=>{timers.set(++serial,fn);return serial},clearTimeout:id=>timers.delete(id),bucketFor:()=> "post-images"};
 runInNewContext(source.slice(start,end)+"\nglobalThis.test={signed};",isolated);
 const client={auth:{onAuthStateChange(fn){handler=fn}},storage:{from:()=>({createSignedUrl(path){calls++;return new Promise(resolve=>pending.push({path,resolve}))}})}};
 const session=(id,token)=>({user:{id},access_token:token});
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 const complete=(request,token)=>request.resolve({data:{signedUrl:host+"/storage/v1/object/sign/post-images/"+request.path+"?token="+token},error:null});
 const old=Array.from({length:5},(_,i)=>isolated.test.signed(client,"image","9/posts/a"+i+".jpg",300));
 const settled=Promise.allSettled(old);
 await tick();assert.equal(calls,4);handler("INITIAL_SESSION",session("old","a"));
 handler("TOKEN_REFRESHED",session("old","a"));
 assert.equal(timers.size,5,"Four dispatch timers and one queued deadline");
 handler("INITIAL_SESSION",session("new","b"));
 assert.equal(timers.size,4,"Session rotation clears the queued deadline");
 const results=await settled;assert.ok(results.every(x=>x.status==="rejected"&&/Session changed/.test(x.reason.message)));
 const next=isolated.test.signed(client,"image","9/posts/a0.jpg",300);
 await tick();assert.equal(calls,4,"Old underlying work keeps occupied slots until it settles or times out");
 complete(pending.shift(),"old");await tick();assert.equal(calls,5);
 const current=pending.pop();complete(current,"new");assert.match(await next,/token=new$/);
 for(const item of pending.splice(0))complete(item,"old");
 await tick();assert.equal(timers.size,0);
 assert.match(await isolated.test.signed(client,"image","9/posts/a0.jpg",300),/token=new$/);assert.equal(calls,5);
 handler("TOKEN_REFRESHED",session("new","b"));
 assert.match(await isolated.test.signed(client,"image","9/posts/a0.jpg",300),/token=new$/);assert.equal(calls,5);
 handler("TOKEN_REFRESHED",session("new","c"));
 const fresh=isolated.test.signed(client,"image","9/posts/a0.jpg",300);await tick();assert.equal(calls,6);
 complete(pending.shift(),"fresh");assert.match(await fresh,/token=fresh$/);
 assert.equal(timers.size,0);
 console.log("VATRA signed media: late initial-session isolation, immediate waiter cancellation, physical slot retention and token rotation passed.");
}

{
 const timers=new Map(),workers=[];let now=1000,seq=0,allocations=0,slowFile=false;
 class CountingFile extends File{constructor(...args){super(...args);allocations++;if(slowFile)now+=180001;}}
 const env={Map,WeakMap,WeakSet,Set,Date:{now:()=>now},URL,Promise,Number,ArrayBuffer,File:CountingFile,AbortController,
  setTimeout(fn,ms){assert.equal(ms,180000);timers.set(++seq,fn);return seq;},clearTimeout(id){timers.delete(id);},
  Worker:class{constructor(){workers.push(this);this.terminations=0;}postMessage(){}terminate(){this.terminations++;}},
  location:{href:"https://example.test/VATRA/assets/js/post-media.js"},tr:(uk,en)=>en};
 const start=source.indexOf(" const formats="),end=source.indexOf(" const validId=",start);
 assert.ok(start>=0&&end>start);
 runInNewContext(source.slice(start,end)+"\nglobalThis.videoTest={prepareVideo,queued:()=>videoQueue.length};",env);
 const api=env.videoTest,make=name=>({name:name+".mov",type:"video/quicktime",size:42}),flush=()=>new Promise(resolve=>setImmediate(resolve));
 const cancelled=new AbortController();const original=api.prepareVideo(make("cancel"),cancelled.signal);
 const oldWorker=workers[0],late=oldWorker.onmessage;cancelled.abort();await assert.rejects(original,/cancelled/);await flush();
 assert.equal(oldWorker.terminations,1);assert.equal(oldWorker.onmessage,null);assert.equal(oldWorker.onerror,null);assert.equal(oldWorker.onmessageerror,null);
 late({data:{mode:"transcode",bytes:new ArrayBuffer(42)}});assert.equal(allocations,0,"A late cancelled reply cannot allocate a File");assert.equal(timers.size,0);
 const active=api.prepareVideo(make("active"));const stale=api.prepareVideo(make("queued"));
 const waiting=Promise.allSettled([active,stale]);assert.equal(api.queued(),1);
 now+=180001; // Simulate a suspended tab; deadline callbacks have not executed.
 const expiredWorker=workers[1],expiredReply=expiredWorker.onmessage;
 expiredReply({data:{mode:"transcode",bytes:new ArrayBuffer(42)}});const outcomes=await waiting;await flush();
 assert.ok(outcomes.every(x=>x.status==="rejected"));assert.equal(workers.length,2,"Expired queue work cannot start after the tab resumes");
 assert.equal(api.queued(),0);assert.equal(timers.size,0);assert.equal(allocations,0);
 const fresh=api.prepareVideo(make("fresh"));const current=workers[2],freshReply=current.onmessage;
 freshReply({data:{mode:"transcode",bytes:new ArrayBuffer(42)}});assert.equal((await fresh).type,"video/mp4");await flush();
 assert.equal(allocations,1);freshReply({data:{mode:"transcode",bytes:new ArrayBuffer(42)}});assert.equal(allocations,1,"A duplicate completed reply cannot allocate another File");
 assert.equal(current.terminations,1);assert.equal(timers.size,0);
 const error=api.prepareVideo(make("cleanup-error"));const recovery=api.prepareVideo(make("recovery"));
 const settled=Promise.allSettled([error,recovery]);const bad=workers[3];bad.terminate=()=>{throw Error("Synthetic cleanup failure");};
 bad.onmessageerror({});await flush();assert.equal(workers.length,5,"Cleanup exception must not deadlock the queue");
 workers[4].onmessage({data:{mode:"transcode",bytes:new ArrayBuffer(42)}});const results=await settled;await flush();
 assert.equal(results[0].status,"rejected");assert.equal(results[1].status,"fulfilled");assert.equal(timers.size,0);assert.equal(api.queued(),0);
 const invalid=api.prepareVideo(make("wrong-mode"));workers[5].onmessage({data:{mode:"unknown",bytes:new ArrayBuffer(42)}});await assert.rejects(invalid,/Video processing failed/);await flush();assert.equal(allocations,2);
 const slow=api.prepareVideo(make("slow-file"));slowFile=true;workers[6].onmessage({data:{mode:"transcode",bytes:new ArrayBuffer(42)}});await assert.rejects(slow,/Video processing failed/);await flush();slowFile=false;assert.equal(timers.size,0);
 const after=api.prepareVideo(make("after-slow"));workers[7].onmessage({data:{mode:"remux",bytes:new ArrayBuffer(42)}});assert.equal((await after).type,"video/mp4");await flush();assert.equal(timers.size,0);
 console.log("VATRA video: absolute deadlines, ignored late replies, detached handlers, and queue recovery passed.");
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

{
 const timers=new Map(),listeners=new Map(),workers=[];let serial=0;
 const window={addEventListener(name,fn){assert.ok(["pagehide","pageshow"].includes(name));assert.equal(listeners.has(name),false);listeners.set(name,fn);},removeEventListener(name,fn){if(listeners.get(name)===fn)listeners.delete(name);}};
 const env={window,Map,WeakMap,WeakSet,Set,Date,URL,Promise,Number,ArrayBuffer,File,AbortController,
  setTimeout(fn,ms){assert.ok([180000,120000].includes(ms));timers.set(++serial,{fn,ms});return serial;},clearTimeout(id){timers.delete(id);},
  Worker:class{constructor(){workers.push(this);this.terminated=0;}postMessage(){}terminate(){this.terminated++;}},location:{href:"https://example.test/VATRA/assets/js/post-media.js"},tr:(uk,en)=>en,crypto:{randomUUID:()=>"01234567-89ab-4def-8123-456789abcdef"}};
 const start=source.indexOf(" const formats="),end=source.indexOf(" const validId=",start);
 const helpersEnd=source.indexOf(" const name=",end),clipStart=source.indexOf(" async function uploadClip("),clipEnd=source.indexOf(" async function uploadStory(",clipStart);
 runInNewContext(source.slice(start,helpersEnd)+source.slice(clipStart,clipEnd)+"\nglobalThis.api={prepareVideo,uploadClip,queued:()=>videoQueue.length};",env);
 const make=n=>({name:n+".mov",type:"video/quicktime",size:42}),file=make("first"),other=make("second"),flush=()=>new Promise(resolve=>setImmediate(resolve));
 const first=env.api.prepareVideo(file),shared=env.api.prepareVideo(file),queued=env.api.prepareVideo(other),settled=Promise.allSettled([first,shared,queued]);
 assert.equal(workers.length,1);assert.equal(env.api.queued(),1);assert.equal(listeners.size,1);
 const late=workers[0].onmessage;listeners.get("pagehide")();
 assert.ok((await settled).every(x=>x.status==="rejected"));await flush();
 assert.equal(workers[0].terminated,1);assert.equal(env.api.queued(),0);assert.equal(workers.length,1);assert.equal(timers.size,0);assert.equal(listeners.size,1);assert.ok(listeners.has("pageshow"));
 late({data:{mode:"transcode",bytes:new ArrayBuffer(42)}});
 await assert.rejects(env.api.prepareVideo(file),/cancelled/);assert.equal(workers.length,1,"Stale caller cannot restart a worker before pageshow");
 listeners.get("pageshow")();assert.equal(listeners.size,0);
 const retry=env.api.prepareVideo(file);assert.equal(workers.length,2);assert.equal(listeners.size,1);
 workers[1].onmessage({data:{mode:"transcode",bytes:new ArrayBuffer(42)}});const prepared=await retry;assert.equal(prepared.type,"video/mp4");await flush();
 assert.equal(timers.size,1);assert.equal(listeners.size,1);assert.equal(await env.api.prepareVideo(file),prepared,"A recent exact File retry must not reconvert");assert.equal(workers.length,2);
 const expired=[...timers.values()][0];assert.equal(expired.ms,120000);expired.fn();assert.equal(timers.size,0);assert.equal(listeners.size,0);
 const afterExpiry=env.api.prepareVideo(file);assert.equal(workers.length,3);workers[2].onmessage({data:{mode:"transcode",bytes:new ArrayBuffer(42)}});await afterExpiry;await flush();
 const newer=env.api.prepareVideo(other);assert.equal(workers.length,4);workers[3].onmessage({data:{mode:"transcode",bytes:new ArrayBuffer(42)}});const recent=await newer;await flush();assert.equal(timers.size,1);
 assert.equal(await env.api.prepareVideo(other),recent);assert.equal(workers.length,4);
 const stopped=new AbortController();stopped.abort();await assert.rejects(env.api.prepareVideo(other,stopped.signal),/cancelled/);assert.equal(workers.length,4);
 const evicted=env.api.prepareVideo(file);assert.equal(workers.length,5,"Only the newest result is retained");workers[4].onmessage({data:{mode:"transcode",bytes:new ArrayBuffer(42)}});await evicted;await flush();assert.equal(timers.size,1);
 listeners.get("pagehide")();assert.equal(timers.size,0);assert.ok(listeners.has("pageshow"));listeners.get("pageshow")();
 const afterHide=env.api.prepareVideo(file);assert.equal(workers.length,6,"Pagehide must discard recent conversion");workers[5].onmessage({data:{mode:"transcode",bytes:new ArrayBuffer(42)}});await afterHide;await flush();
 [...timers.values()][0].fn();assert.equal(timers.size,0);assert.equal(listeners.size,0);
 const sourceFile=make("upload-retry"),uploads=[];let failure=true;
 const client={storage:{from(bucket){assert.equal(bucket,"clips");return {async upload(path,content){uploads.push(content);return {error:failure?Error("Temporary Storage error"):null};}};}}};
 const failedUpload=env.api.uploadClip(client,7,sourceFile);assert.equal(workers.length,7);workers[6].onmessage({data:{mode:"transcode",bytes:new ArrayBuffer(42)}});await assert.rejects(failedUpload,/Could not upload/);
 failure=false;const receipt=await env.api.uploadClip(client,7,sourceFile);assert.equal(receipt.media_kind,"video");assert.equal(workers.length,7,"Actual clip upload retry must reuse the normalized file");assert.equal(uploads[0],uploads[1]);
 [...timers.values()][0].fn();assert.equal(timers.size,0);assert.equal(listeners.size,0);
 const raceFile=make("abort-receipt"),raceController=new AbortController();
 const race=env.api.prepareVideo(raceFile,raceController.signal);assert.equal(workers.length,8);workers[7].onmessage({data:{mode:"transcode",bytes:new ArrayBuffer(42)}});raceController.abort();await assert.rejects(race,/cancelled/);await flush();
 assert.equal(timers.size,0);assert.equal(listeners.size,0,"A result rejected by its only consumer cannot be cached");
 const raceRetry=env.api.prepareVideo(raceFile);assert.equal(workers.length,9);workers[8].onmessage({data:{mode:"transcode",bytes:new ArrayBuffer(42)}});await raceRetry;await flush();[...timers.values()][0].fn();
 console.log("VATRA video: pagehide cleanup, exact-File expiry, actual clip Storage retry and cancellation at receipt handoff passed.");
}

{
 const source=await readFile("assets/js/post-media.js","utf8");
 const start=source.indexOf(" const videoPreviewWords="),end=source.indexOf(" async function removeGallery(",start);
 const elements={},created=[],revoked=[],changes=[],deactivated=[];
 const node=tag=>({tagName:tag.toUpperCase(),children:[],events:{},append(...children){this.children.push(...children);},replaceChildren(...children){this.children=children;},setAttribute(){},pause(){this.paused=true;},removeAttribute(key){assert.equal(key,"src");deactivated.push(this.src);delete this.src;},load(){assert.equal(this.paused,true);assert.equal(this.src,undefined);this.released=true;},addEventListener(name,fn){this.events[name]=fn;}});
 for(const key of ["input","choose","clear","preview"])elements[key]=node(key);
 const env={document:{querySelector:key=>elements[key],createElement:node,createElementNS:(_,tag)=>node(tag)},MEDIA_ACCEPT:"image/webp,video/*",isVideoInput:f=>f.type.startsWith("video/"),formatFor:f=>({kind:f.type.startsWith("video/")?"video":"image"}),tr:(uk,en)=>en,URL:{createObjectURL:file=>{const url="blob:"+created.length;created.push(url);return url;},revokeObjectURL:url=>revoked.push(url)}};
 runInNewContext(source.slice(start,end)+source.slice(source.indexOf(" function bindPicker("),source.indexOf(" function previewPhase("))+"\nglobalThis.bind=bindGalleryPicker;globalThis.single=bindPicker;",env);
 const picker=env.bind({input:"input",choose:"choose",clear:"clear",preview:"preview",onChange:()=>changes.push(1)});
 const files=[{name:"first.mp4",type:"video/mp4",size:42},{name:"second.webp",type:"image/webp",size:42},{name:"third.mp4",type:"video/mp4",size:42}];
 elements.input.files=files;elements.input.events.change();
 const walk=n=>[n,...n.children.flatMap(walk)],buttons=()=>walk(elements.preview).filter(n=>n.tagName==="BUTTON");
 const oldVideos=walk(elements.preview).filter(n=>n.tagName==="VIDEO");
 oldVideos[0].events.error();oldVideos[0].events.error();assert.equal(walk(elements.preview).filter(n=>n.className==="vatra-video-preview-notice").length,1);assert.deepEqual(Array.from(picker.getFiles()),files);
 const staleFirst=buttons()[0],staleSecond=buttons()[1];staleFirst.events.click();oldVideos[0].events.error();assert.equal(walk(elements.preview).filter(n=>n.className==="vatra-video-preview-notice").length,0);assert.ok(oldVideos.every(v=>v.released));
 assert.deepEqual(Array.from(picker.getFiles()),files.slice(1));const count=changes.length,urls=created.length;
 staleFirst.events.click();staleSecond.events.click();
 assert.deepEqual(Array.from(picker.getFiles()),files.slice(1),"Detached gallery tiles must not remove a different file");assert.equal(changes.length,count);assert.equal(created.length,urls);
 const oldButton=buttons()[0];picker.reset();elements.input.files=[files[0]];elements.input.events.change();
 oldButton.events.click();assert.deepEqual(Array.from(picker.getFiles()),[files[0]]);
 picker.reset();assert.deepEqual(revoked.slice().sort(),created.slice().sort(),"All preview object URLs must be revoked exactly once");assert.deepEqual(deactivated.sort(),created.sort(),"Detach every old media source before revoking URLs");
 console.log("VATRA gallery picker: stale tile events cannot remove current media; all preview URLs released on reset.");
 const single=env.single({input:"input",choose:"choose",clear:"clear",preview:"preview"});
 elements.input.files=[files[0]];elements.input.events.change();const video=walk(elements.preview).find(n=>n.tagName==="VIDEO");assert.ok(video);
 video.events.error();assert.equal(walk(elements.preview).filter(n=>n.className==="vatra-video-preview-notice").length,1);assert.equal(single.getFile(),files[0]);
 single.reset();video.events.error();assert.equal(video.released,true);assert.equal(single.getFile(),null);assert.equal(walk(elements.preview).filter(n=>n.className==="vatra-video-preview-notice").length,0);
 assert.deepEqual(revoked.slice().sort(),created.slice().sort());
 console.log("VATRA media picker: single and gallery preview decoders are explicitly released before object URL revocation.");
}
