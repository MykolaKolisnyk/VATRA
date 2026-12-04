import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const auth=await readFile("assets/js/auth-core.js","utf8");
const start=auth.indexOf("async function authFetch("),end=auth.indexOf("async function sessionCheckWithTimeout(",start);
assert.ok(start>=0&&end>start);
const fakeFetch=(input,init)=>new Promise((resolve,reject)=>{
 if(init.signal.aborted){reject(new Error("aborted"));return;}
 init.signal.addEventListener("abort",()=>reject(new Error("aborted")),{once:true});
 if(input==="fast")resolve("ok");
});
const authFetch=new Function("fetch",auth.slice(start,end)+"return authFetch;")(fakeFetch);
assert.equal(await authFetch("fast",{},100),"ok");
await assert.rejects(authFetch("slow",{},5),/aborted/);
const cancel=new AbortController();const pending=authFetch("slow",{signal:cancel.signal},1000);cancel.abort();await assert.rejects(pending,/aborted/);
assert.ok(auth.includes("global:{fetch:authFetch}"));
const profile=await readFile("assets/js/profile.js","utf8");
assert.ok(profile.includes("const pendingDeleteFlush=Promise.resolve().then(")&&profile.includes("pendingDeleteFlush.then(()=>loadPosts("));
assert.ok(profile.indexOf("const pendingDeleteFlush=Promise.resolve().then(")<profile.indexOf("const prepared=profileDeadline(window.VATRA_PROFILE_DETAILS.prepare"));
const community=await readFile("assets/js/community-core.js","utf8");
assert.ok(community.indexOf("const initialAuth=Promise.resolve().then(")<community.indexOf("await window.VATRA_LANGUAGE?.ready;"));
assert.ok(community.includes("const startup=await initialAuth;"));
const core=await readFile("assets/js/core.js","utf8");
const begin=core.indexOf("function sectionDeadline("),finish=core.indexOf("async function boot(init)",begin);
assert.ok(begin>=0&&finish>begin);
const sectionDeadline=new Function(core.slice(begin,finish)+"return sectionDeadline;")();
assert.equal(await sectionDeadline(Promise.resolve("ok"),100),"ok");
await assert.rejects(sectionDeadline(new Promise(()=>{}),5),{code:"VATRA_FEED_TIMEOUT"});
assert.ok(core.includes("sectionDeadline(client.auth.getUser())"));
console.log("VATRA startup: bounded Auth requests, cancellation, parallel profile setup and community initialization passed.");

assert.ok(core.indexOf("bindViewer?.(client,user.id)")>core.indexOf("ownId=String(accountResult.data.vatra_id)"),"Verified viewer must bind the existing tab cache before section initialization");

for(const [file,accountAnchor,binding] of [
 ["friends",'ownId=String(account.data.vatra_id);','bindViewer?.(client,user.id)'],
 ["gifts",'const id=String(account.data.vatra_id);','bindViewer?.(client,user.id)'],
 ["notifications",'const id=String(account.vatra_id);','bindViewer?.(clientRef,user.id)'],
 ["community-core",'const ownId=account?.vatra_id==null?null:String(account.vatra_id);','bindViewer?.(client,user.id)']
]){
 const source=await readFile("assets/js/"+file+".js","utf8");
 assert.ok(source.includes(accountAnchor)&&source.indexOf(binding)>source.indexOf(accountAnchor),file+" must bind cache after account lookup");
}

{
 const source=await readFile("assets/js/friends.js","utf8");
 const helperStart=source.indexOf("async function restrictedNames(client,ids){"),helperEnd=source.indexOf("function stateFor(",helperStart);
 const start=source.indexOf("async function data(){"),end=source.indexOf("function online(id)",start);
 assert.ok(helperStart>=0&&helperEnd>helperStart);
 assert.ok(start>=0&&end>start);
 const calls=[],pending=[],presenceBatches=[];
 const client={from(table){
  const chain={select(){return chain;},or(){return chain;},eq(){return chain;},order(){return chain;},limit(){
   calls.push(table);return new Promise(resolve=>pending.push(resolve));
  },in(_key,ids){calls.push(table);if(table==="profile_presence")presenceBatches.push([...ids]);return new Promise(resolve=>pending.push(()=>resolve({data:ids.map(vatra_id=>({vatra_id})),error:null})));}};
  return chain;
 }};
 const factory=new Function("client","window","document",`
 let me=false,ownId="1",targetId="2",rows=[],ownRelations,names,photos,accountStates,blockedNames=new Map(),presence,presenceBusy=false,presenceAvailable=false,presenceStopped=false,presenceSuspended=false,presenceController=null,presenceSignature=null;
 const language=()=>"en";
 const counterpart=item=>String(item.recipient_id);
 const validId=id=>/^\\d+$/.test(id);
 const stateFor=item=>item.status;
 `+source.slice(helperStart,helperEnd)+source.slice(start,end)+`
 return {data,refreshPresence,setRows(value){rows=value;},getPresence(){return presence;},getRelations(){return ownRelations;}};
 `);
 const testWindow={};
 const contract=await readFile("assets/js/column-contract.js","utf8");
 new Function("window",contract)(testWindow);
 assert.equal(typeof testWindow.COLUMN_CONTRACT?.run,"function");
 const api=factory(client,testWindow,{hidden:false});
 const work=api.data();
 await Promise.resolve();
 assert.deepEqual(calls,["friendships","friendships"],"Independent friend relationship queries must start together");
 pending.shift()({data:[],error:null});
 pending.shift()({data:[{requester_id:1,recipient_id:3,status:"accepted"}],error:null});
 await work;assert.equal(api.getRelations().get("3"),"accepted");
 calls.length=0;api.setRows(Array.from({length:201},(_,i)=>({recipient_id:i+3,status:"accepted"})));
 const status=api.refreshPresence();
 await Promise.resolve();
 assert.deepEqual(calls,["profile_presence"],"Only one presence batch may start before it completes");
 for(let i=0;i<3;i++){
  assert.equal(pending.length,1,"Presence batches must remain sequential");
  pending.shift()();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.length,Math.min(i+2,3));
 }
 await status;assert.equal(api.getPresence().size,201);
 assert.deepEqual(presenceBatches.map(ids=>ids.length),[100,100,1]);
 assert.equal(new Set(presenceBatches.flat()).size,201);
 console.log("VATRA friends: bounded sequential presence batches and complete snapshot passed.");
}

{
 const source=await readFile("assets/js/post-interactions.js","utf8");
 const start=source.indexOf(" const deletionQueuePrefix="),end=source.indexOf(" function deferPostDelete(",start);
 assert.ok(start>=0&&end>start);
 const keys=new Map(),prefix="vatra.post-delete.pending.v1.7.";
 const ids=Array.from({length:8},(_,i)=>"00000000-0000-4000-8000-"+String(i+1).padStart(12,"0"));
 ids.forEach(id=>keys.set(prefix+id,"1"));
 keys.set("vatra.post-delete.pending.v1.8."+ids[0],"1");
 keys.set(prefix+"invalid","1");
 const storage={get length(){return keys.size;},key:i=>[...keys.keys()][i],removeItem:k=>keys.delete(k)};
 const pending=[],removed=[];let active=0,max=0,calls=0;
 const client={from(table){assert.equal(table,"feed_posts");let id,owner;const chain={delete(){return chain;},eq(key,value){if(key==="id")id=value;else {assert.equal(key,"author_vatra_id");owner=value;}return chain;},select(){return chain;},maybeSingle(){assert.equal(owner,"7");calls++;active++;max=Math.max(max,active);return new Promise(resolve=>pending.push(()=>{active--;if(id===ids[1])resolve({error:new Error("temporary")});else resolve({data:{id,media_items:[{media_kind:"image",media_path:"7/posts/"+id+".webp"},{media_kind:"image",media_path:"8/posts/"+id+".webp"}]},error:null});}));}};return chain;}};
 const deleteWindow={VATRA_POST_MEDIA:{async removeGallery(c,items){removed.push(...items);}}};
 new Function("window",await readFile("assets/js/column-contract.js","utf8"))(deleteWindow);
 const flush=new Function("localStorage","window","validId","validUUID","tr",source.slice(start,end)+"return flushPendingPostDeletes;")(storage,deleteWindow,x=>/^\d+$/.test(x),x=>/^[0-9a-f-]{36}$/.test(x),(uk,en)=>en);
 const a=flush(client,"7"),b=flush(client,7);assert.equal(a,b,"Concurrent startup consumers share one deletion flush");
 await Promise.resolve();assert.equal(calls,3,"Only three initial deletions may start");
 while(pending.length){pending.splice(0).forEach(f=>f());await new Promise(resolve=>setImmediate(resolve));}
 await a;
 assert.equal(max,3);assert.equal(calls,8);assert.equal(removed.length,7);
 assert.ok(removed.every(x=>x.media_path.startsWith("7/posts/")));
 assert.equal(keys.size,3,"Retryable failures, invalid keys and other-account keys stay untouched");
 assert.ok(keys.has(prefix+ids[1]));
}
console.log("VATRA startup: bounded three-way delete recovery, single-flight and owner-scoped media cleanup passed.");

{
 const source=await readFile("assets/js/feed.js","utf8");
 const hooks=source.slice(source.indexOf(" let feedPager=null,feedAuthSubscription=null;"),source.indexOf(" let pendingDeleteFlush="));
 const helpers=source.slice(source.indexOf(" function withFeedReadSignal("),source.indexOf(" async function fillSource("));
 const initStart=source.indexOf(" async function init(){"),initEnd=source.indexOf("   pendingDeleteFlush=Promise.resolve().then(",initStart);
 const catchStart=source.indexOf("  }catch(error){\n   if(startupSignal.aborted||metadataInvalidated)return;",initEnd);
 const catchEnd=source.indexOf("\n init();",catchStart);
 assert.ok(hooks.includes("stopFeedStartup()")&&initStart>=0&&initEnd>initStart&&catchStart>initEnd&&catchEnd>catchStart);
 const factory=new Function("window","document","setTimeout","clearTimeout",`
 let client,user,vatraId,displayName,metadataInvalidated=false,feedRequestVersion=0,refreshQueued=false;
 let feedMetadataController=new AbortController(),storyPreviewObserver=null,storyOpenTicket=0,globalSearchTicket=0,globalSearchController=null;
 let storySequence=[],visibleFeed=[],renderedIds=new Set(),sourceState=null,storyRingTimer=null;
 const PROJECT_URL="https://example.invalid",PUBLIC_KEY="test",location={href:"https://example.invalid/feed"};
 const t=(uk,en)=>en,validId=id=>/^\\d+$/.test(id),q=()=>({replaceChildren(){},close(){}});
 const posts=q(),localizeSocial=()=>window.localized++,showErrorAtGate=()=>window.errors++;
 const cancelSubscriptions=()=>{},clearFeedMetadata=()=>{metadataInvalidated=true;},cancelStoryRead=()=>{},refreshFeedStoryRings=()=>{};
 `+hooks+helpers+source.slice(initStart,initEnd)+"return vatraId;\n"+source.slice(catchStart,catchEnd)+`
 return {init,getId:()=>vatraId};
 `);
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 const authResult={data:{user:{id:"auth-1",email_confirmed_at:"yes",user_metadata:{}}},error:null};
 function fixture({synchronousSignout=false}={}){
  const listeners=new Map(),timers=new Map();let n=0,authResolve,accountResolve,accountSignal,accountCalls=0,unsubscribed=0,authCallback;
  const auth={getUser:()=>new Promise(resolve=>{authResolve=resolve}),onAuthStateChange(fn){authCallback=fn;if(synchronousSignout)fn("SIGNED_OUT",null);return {data:{subscription:{unsubscribe(){unsubscribed++}}}}}};
  const client={auth,from(table){assert.equal(table,"accounts");accountCalls++;const chain={select:()=>chain,eq:()=>chain,maybeSingle:()=>chain,abortSignal(signal){accountSignal=signal;return new Promise(resolve=>{accountResolve=resolve})}};return chain}};
  const window={localized:0,errors:0,VATRA_LANGUAGE:{ready:Promise.resolve()},supabase:{createClient:()=>client},COLUMN_CONTRACT:{run:(_client,_table,fn,{signal})=>{assert.equal(signal.aborted,false);return fn({select:value=>value})}},addEventListener(event,fn){const array=listeners.get(event)||[];array.push(fn);listeners.set(event,array)}};
  const api=factory(window,{body:{dataset:{}},addEventListener(){}},fn=>{timers.set(++n,fn);return n},id=>timers.delete(id));
  return {api,window,timers,resolveAuth:()=>authResolve(authResult),resolveAccount:()=>accountResolve({data:{vatra_id:7},error:null}),hide:persisted=>(listeners.get("pagehide")||[]).forEach(fn=>fn({persisted})),signout:()=>authCallback("SIGNED_OUT",null),get accountSignal(){return accountSignal},get calls(){return accountCalls},get unsubscribed(){return unsubscribed}};
 }
 {
  const f=fixture(),pending=f.api.init();await tick();f.hide(false);await pending;
  f.resolveAuth();await tick();assert.equal(f.calls,0);assert.equal(f.window.localized,0);assert.equal(f.window.errors,0);assert.equal(f.timers.size,0);
 }
 {
  const f=fixture(),pending=f.api.init();await tick();f.resolveAuth();await tick();assert.equal(f.calls,1);
  f.hide(true);assert.equal(f.accountSignal.aborted,false,"BFCache preserves startup");f.hide(false);await pending;
  assert.equal(f.accountSignal.aborted,true);assert.equal(f.unsubscribed,1);assert.equal(f.timers.size,0);
  f.resolveAccount();await tick();assert.equal(f.api.getId(),undefined);assert.equal(f.window.errors,0);
 }
 {
  const f=fixture({synchronousSignout:true}),pending=f.api.init();await tick();f.resolveAuth();await pending;
  assert.equal(f.calls,0);assert.equal(f.unsubscribed,1);assert.equal(f.timers.size,0);
 }
 {
  const f=fixture(),pending=f.api.init();await tick();f.resolveAuth();await tick();f.signout();await pending;
  assert.equal(f.accountSignal.aborted,true);assert.equal(f.unsubscribed,1);f.resolveAccount();await tick();assert.equal(f.api.getId(),null);assert.equal(f.window.errors,0);
 }
 {
  const f=fixture(),pending=f.api.init();await tick();f.resolveAuth();await tick();f.resolveAccount();assert.equal(await pending,"7");assert.equal(f.timers.size,0);
  f.hide(false);assert.equal(f.unsubscribed,1);
 }
 {
  const f=fixture(),pending=f.api.init();await tick();assert.equal(f.timers.size,1);[...f.timers.values()][0]();await pending;
  assert.equal(f.window.errors,1);assert.equal(f.calls,0);assert.equal(f.timers.size,0);
  f.resolveAuth();await tick();assert.equal(f.calls,0);assert.equal(f.window.localized,0);
 }
 {
  const f=fixture(),pending=f.api.init();await tick();f.resolveAuth();await tick();assert.equal(f.timers.size,1);[...f.timers.values()][0]();await pending;
  assert.equal(f.accountSignal.aborted,true);assert.equal(f.window.errors,1);assert.equal(f.unsubscribed,1);assert.equal(f.timers.size,0);
  f.resolveAccount();await tick();assert.equal(f.api.getId(),undefined);f.hide(false);assert.equal(f.unsubscribed,1);
 }
 console.log("VATRA feed startup: pagehide, BFCache, synchronous sign-out, account cancellation, deadlines and late replies passed.");
}
