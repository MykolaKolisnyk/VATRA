// VATRA public-name cache: per-viewer isolation and efficient RLS-scoped reads.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const source=await readFile("assets/js/public-name-cache.js","utf8");
const columnContract=await readFile("assets/js/column-contract.js","utf8");
let now=Date.parse("2026-11-14T09:00:00Z");
class TestDate extends Date {static now(){return now;}}
function build(edgeEnabled=false){
 const window={VATRA_NAME_CACHE_EDGE_ENABLED:edgeEnabled};
 runInNewContext(columnContract,{window});
 runInNewContext(source,{window,Date:TestDate,Number,String,Map,Set,WeakMap,Promise,Error});
 return window.VATRA_PUBLIC_NAMES;
}
function userClient(author){
 let calls=[],handler;
 const client={
  auth:{onAuthStateChange(fn){handler=fn;return {data:{subscription:{unsubscribe(){}}}};}},
  functions:{invoke:async(_name,opts)=>{
   assert.equal(_name,"public-profile-names");
   const ids=opts.body.ids;
   calls.push(ids);
   return {data:{data:ids.filter(id=>id!==9).map(id=>({
    vatra_id:id,display_name:author+" "+id,verified:id%2===0
   }))},error:null};
  }},
  from:()=>{throw Error("Edge cache must avoid unnecessary direct SQL");}
 };
 return {client,calls,event(name){assert.ok(handler);handler(name,{user:null});}};
}
// Two concurrent overlapping batches should fetch each ID at most once.
{
 const names=build(true),a=userClient("A");
 const [one,two]=await Promise.all([
  names.get(a.client,[1,2,3]),names.get(a.client,[2,3,4])
 ]);
 assert.equal(one.error,null);
 assert.equal(two.error,null);
 assert.equal(one.data.length,3);
 assert.equal(one.data[0].verified,false);
 assert.equal(one.data[1].verified,true);
 assert.equal(two.data.length,3);
 assert.equal(a.calls.length,1,"Concurrent overlapping IDs share one Edge request");
 assert.deepEqual(a.calls.flat().slice().sort((x,y)=>x-y),[1,2,3,4]);
 assert.equal((await names.get(a.client,[2,4])).data.length,2);
 assert.equal(a.calls.length,1,"Known names should hit memory without network");
 const b=userClient("B");
 const second=await names.get(b.client,[1,2]);
 assert.equal(b.calls.length,1,"Different Supabase clients must fetch independently");
 assert.equal(second.data[0].display_name,"B 1");
 a.event("INITIAL_SESSION");
 await names.get(a.client,[1]);
 assert.equal(a.calls.length,1,"INITIAL_SESSION should preserve first-page cache");
 a.event("SIGNED_OUT");
 await names.get(a.client,[1]);
 assert.equal(a.calls.length,2,"Sign-out must invalidate old cached names");
 a.event("SIGNED_IN");
 await names.get(a.client,[1]);
 assert.equal(a.calls.length,3,"Sign-in must refresh the new user's names");
}
// In production, until a healthy TLS Redis endpoint is verified, skip the failing Edge hop.
{
 const names=build();
 let edgeCalls=0,directCalls=0;
 const client={
  functions:{invoke:async()=>{edgeCalls++;throw Error("Unavailable Redis must not be attempted");}},
  from:table=>{
   assert.equal(table,"public_profiles");
   return {select:columns=>{
    assert.equal(columns,"vatra_id,display_name");
    return {in:async(_key,ids)=>{
     directCalls++;
     assert.equal(_key,"vatra_id");
     return {data:ids.map(id=>({vatra_id:Number(id),display_name:"Ім'я "+id})),error:null};
    }};
   }};
  }
 };
 const result=await names.get(client,[7,8]);
 assert.equal(result.data.length,2);
 assert.equal(edgeCalls,0,"A disabled shared cache must not perform failed Edge requests");
 assert.equal(directCalls,1,"Batch public profile names into one RLS-scoped query");
 await names.get(client,[7,8]);
 assert.equal(directCalls,1,"Repeat reads must use the per-session in-memory cache");
}
// Missing IDs are negatively cached only briefly (not forever).
{
 const names=build(true),a=userClient("C");
 assert.equal((await names.get(a.client,[9])).data.length,0);
 assert.equal((await names.get(a.client,[9])).data.length,0);
 assert.equal(a.calls.length,1,"Unavailable public IDs should not generate repeated reads");
 now+=16_000;
 assert.equal((await names.get(a.client,[9])).data.length,0);
 assert.equal(a.calls.length,2,"Missing-name entries should expire quickly");
}
// A session change during an unresolved request must not refill the new cache.
{
 const names=build(true);
 let resolveRequest,handler,reads=0;
 const client={
  auth:{onAuthStateChange(fn){handler=fn;return {data:{subscription:{}}};}},
  functions:{invoke:()=>{
   reads++;
   return new Promise(resolve=>{resolveRequest=resolve;});
  }}
 };
 const pending=names.get(client,[10]);
 await Promise.resolve();
 handler("SIGNED_OUT",{user:null});
 resolveRequest({data:{data:[{vatra_id:10,display_name:"Former viewer"}]},error:null});
 const stale=await pending;
 assert.ok(stale.error,"A stale result must not be returned after session change");
 const current=names.get(client,[10]);
 await Promise.resolve();
 assert.equal(reads,2,"Former viewer's in-flight data must not become new session cache");
 resolveRequest({data:{data:[{vatra_id:10,display_name:"Current viewer"}]},error:null});
 assert.equal((await current).data[0].display_name,"Current viewer");
}
// Redis outage uses PostgREST RLS directly, with a cooldown and no failed caches.
{
 const names=build(true);
 let edgeCalls=0,directCalls=0;
 const client={
  functions:{invoke:async()=>{edgeCalls++;return {data:null,error:Error("Redis down")};}},
  from:table=>{
   assert.equal(table,"public_profiles");
   return {select:columns=>{
    assert.equal(columns,"vatra_id,display_name");
    return {in:async(_key,ids)=>{
     directCalls++;
     assert.equal(_key,"vatra_id");
     return {data:ids.map(id=>({vatra_id:Number(id),display_name:"З бази"})),error:null};
    }};
   }};
  }
 };
 assert.equal((await names.get(client,[3])).data[0].display_name,"З бази");
 assert.equal((await names.get(client,[4])).data[0].display_name,"З бази");
 assert.equal(edgeCalls,1,"Redis outage must trigger a five-minute cooldown");
 assert.equal(directCalls,2);
 now+=301_000;
 await names.get(client,[5]);
 assert.equal(edgeCalls,2,"Edge may be retried after cooldown");
}
// Don't cache SQL errors, invalid inputs or unrelated IDs.
{
 const names=build();
 let calls=0;
 const client={from:()=>({select:()=>({in:async()=>{
  calls++;return {data:[],error:Error("database error")};
 }})})};
 const invalid=await names.get(client,[-1,"0","bad",null]);
 assert.equal(invalid.data.length,0);
 assert.equal(invalid.error,null);
 assert.equal(calls,0);
 assert.ok((await names.get(client,[18])).error);
 assert.ok((await names.get(client,[18])).error);
 assert.equal(calls,2,"Failure must not become a cache miss");
}
{
 const {readFileSync}=await import("node:fs");
 const edge=readFileSync("_development/supabase/functions/public-profile-names/index.ts","utf8");
 const verified=readFileSync("assets/js/verified.js","utf8");
 assert.ok(edge.includes('const PREFIX = "vatra:public:profile-name:"')&&
  edge.includes('readIdentity("verified_accounts", "vatra_id", "vatra_id:member_id")')&&
  edge.includes('typeof row.verified === "boolean"'));
 assert.ok(!edge.includes("service_role")&&!edge.includes("SUPABASE_SECRET_KEYS"));
 assert.ok(verified.includes("window.VATRA_PUBLIC_NAMES.get(client,batch)")&&
  verified.includes('client.from("verified_accounts")'));
}
console.log("VATRA public-name cache: overlapping singleflight, viewer isolation, auth races, negative TTL, Redis fallback passed.");

{
 const entries=new Map();
 const storage={getItem:key=>entries.get(key)||null,setItem:(key,value)=>entries.set(key,value),removeItem:key=>entries.delete(key)};
 const reload=()=>{
  const window={VATRA_NAME_CACHE_EDGE_ENABLED:false};
  runInNewContext(columnContract,{window});
 runInNewContext(source,{window,sessionStorage:storage,Date:TestDate,Number,String,Map,Set,WeakMap,Promise,Error,JSON});
  return window.VATRA_PUBLIC_NAMES;
 };
 const viewerA="11111111-1111-4111-8111-111111111111",viewerB="22222222-2222-4222-8222-222222222222";
 let calls=0,handler;
 const client=()=>({auth:{onAuthStateChange(fn){handler=fn;}},from:()=>({select:()=>({in:async(_key,ids)=>{
  calls++;return {data:ids.map(id=>({vatra_id:Number(id),display_name:"Member "+id,verified:true})),error:null};
 }})})});
 let api=reload(),a=client();
 api.bindViewer(a,viewerA);
 await api.get(a,[7,8]);assert.equal(calls,1);
 const saved=JSON.parse(entries.get("vatra:public-names:tab:v1"));
 assert.equal(saved.viewer,viewerA);
 assert.ok(saved.rows.every(entry=>Object.keys(entry.row).sort().join(",")==="display_name,vatra_id"),"Persist only public names and IDs, never verification or private values");
 api=reload();a=client();api.bindViewer(a,viewerA);
 assert.equal((await api.get(a,[7])).data[0].display_name,"Member 7");
 assert.equal(calls,1,"Same verified viewer in a new document reuses the tab cache");
 now+=30001;
 api=reload();a=client();api.bindViewer(a,viewerA);
 await api.get(a,[7]);assert.equal(calls,2,"Expired entries require fresh RLS reads");
 api=reload();a=client();api.bindViewer(a,viewerB);
 await api.get(a,[7]);assert.equal(calls,3,"Different verified viewer must never inherit the previous tab cache");
 handler("SIGNED_OUT",{user:null});
 assert.equal(entries.has("vatra:public-names:tab:v1"),false,"Logout must erase the tab cache");
 api=reload();a=client();await api.get(a,[7]);
 assert.equal(entries.has("vatra:public-names:tab:v1"),false,"An unbound client must not persist names");
}
console.log("VATRA public names: verified viewer tab reuse, original expiry, account isolation and logout verified.");


{
 const entries=new Map(),key="vatra:public-names:tab:v1";
 let writes=0,reads=0;
 const storage={getItem:k=>entries.get(k)||null,setItem(k,v){if(k===key)writes++;entries.set(k,v);},removeItem:k=>entries.delete(k)};
 const window={VATRA_NAME_CACHE_EDGE_ENABLED:false};
 runInNewContext(columnContract,{window});
 runInNewContext(source,{window,sessionStorage:storage,Date:TestDate,Number,String,Map,Set,WeakMap,Promise,Error,JSON});
 const api=window.VATRA_PUBLIC_NAMES;
 const client={from:()=>({select:()=>({in:async(_key,ids)=>{
  reads++;return {data:ids.map(id=>({vatra_id:Number(id),display_name:"Name "+id})),error:null};
 }})})};
 api.bindViewer(client,"11111111-1111-4111-8111-111111111111");
 const ids=Array.from({length:120},(_,i)=>i+1);
 const result=await api.get(client,ids);
 assert.equal(result.data.length,120);assert.equal(reads,3);
 assert.equal(writes,1,"Persist a multi-batch read in one storage write");
 result.data[0].display_name="Mutated";
 assert.equal((await api.get(client,[1])).data[0].display_name,"Name 1");
 assert.equal(writes,1,"Cache hits must not serialize unchanged entries");
 assert.equal(reads,3);
}
console.log("VATRA names: one tab cache write per batch group and mutation-safe cache reads passed.");

{
 const names=build(true),a=userClient("Pressure");
 const requests=Array.from({length:4},(_,i)=>names.get(a.client,Array.from({length:120},(_,j)=>i*120+j+100)));
 const results=await Promise.all(requests);
 assert.ok(results.every(r=>!r.error&&r.data.length===120),"Concurrent lookups must retain results even when other batches evict their cache entries");
 assert.equal(a.calls.flat().length,480);
 assert.equal(a.calls.length,10,"480 distinct IDs share ten batches of 48 rather than twelve separate caller batches");
 assert.ok(a.calls.every(batch=>batch.length<=48));
}
{
 const code=await readFile("assets/js/verified.js","utf8");
 const begin=code.indexOf(" const states="),end=code.indexOf(" let active=",begin);
 const scope={window:{},queueMicrotask,Date,Map,Set,WeakMap,Promise};
 runInNewContext(columnContract,scope);
 runInNewContext(code.slice(begin,end)+"\nglobalThis.lookup=lookup;",scope);
 let auth,reads=0;const complete=[];
 const c={auth:{onAuthStateChange(fn){auth=fn;}},from:()=>({select:()=>({in:(_,ids)=>{
  reads++;return new Promise(resolve=>complete.push(()=>resolve({data:ids.map(id=>({vatra_id:id})),error:null})));
 }})})};
 const first=scope.lookup(c,1);await Promise.resolve();
 const same=scope.lookup(c,1);await Promise.resolve();assert.equal(reads,1);
 complete.shift()();assert.equal(await first,true);assert.equal(await same,true);
 const old=scope.lookup(c,2);await Promise.resolve();auth("SIGNED_OUT");assert.equal(await old,false);
 const fresh=scope.lookup(c,2);await Promise.resolve();complete.shift()();complete.shift()();
 assert.equal(await fresh,true);assert.equal(reads,3);
}
console.log("VATRA identity: concurrent name snapshots, verification single-flight and viewer isolation passed.");

{
 const names=build();let reads=0,auth;
 const client={auth:{onAuthStateChange(fn){auth=fn;}},from:()=>({select:()=>({in:async(_,ids)=>{
  reads++;return {data:ids.map(id=>({vatra_id:Number(id),display_name:"Member "+id})),error:null};
 }})})};
 const discarded=names.get(client,[1,2]);auth("SIGNED_OUT");
 assert.ok((await discarded).error);assert.equal(reads,0,"Queued requests from a signed-out session must not reach the database");
 const results=await Promise.all([names.get(client,[2,3]),names.get(client,[4,5]),names.get(client,[5,6])]);
 assert.equal(reads,1,"Disjoint callers share a single database read");
 assert.equal(results.map(r=>r.data.length).join(","),"2,2,2");
}
{
 const names=build(true);let auth,finish,sql=0;
 const client={auth:{onAuthStateChange(fn){auth=fn;}},functions:{invoke:()=>new Promise(resolve=>{finish=resolve;})},from:()=>{sql++;throw Error("Unexpected stale fallback");}};
 const pending=names.get(client,[7]);await Promise.resolve();auth("SIGNED_OUT");
 assert.ok((await pending).error,"Sign-out resolves the waiting caller even before the network returns");
 finish({data:null,error:Error("Edge down")});
 for(let i=0;i<5;i++)await Promise.resolve();
 assert.equal(sql,0,"Old session must not initiate a fallback query after sign-out");
}
console.log("VATRA names: same-turn batching, queued auth cancellation and stale fallback suppression passed.");

{
 const names=build();let auth,active=0,peak=0,reads=0;
 const requests=[];
 const client={auth:{onAuthStateChange(fn){auth=fn;}},from:()=>({select:()=>({in:(_,ids)=>{
  reads++;active++;peak=Math.max(peak,active);
  return new Promise(resolve=>requests.push(()=>{active--;resolve({data:ids.map(id=>({vatra_id:Number(id),display_name:"Member "+id})),error:null});}));
 }})})};
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 const groups=Array.from({length:4},(_,i)=>names.get(client,Array.from({length:120},(_,j)=>i*120+j+1)));
 await tick();assert.equal(reads,3,"At most three concurrent name batches");
 for(let i=0;i<10;i++){assert.ok(requests.length);requests.shift()();await tick();}
 const complete=await Promise.all(groups);
 assert.equal(reads,10);assert.equal(peak,3);assert.equal(active,0);
 assert.ok(complete.every(result=>!result.error&&result.data.length===120));
 const stale=Array.from({length:2},(_,i)=>names.get(client,Array.from({length:120},(_,j)=>1000+i*120+j)));
 await tick();assert.equal(reads,13);
 auth("SIGNED_OUT");
 assert.ok((await Promise.all(stale)).every(result=>result.error));
 const fresh=names.get(client,[9999]);await tick();assert.equal(reads,13,"Old in-flight requests still occupy slots");
 requests.shift()();await tick();assert.equal(reads,14);
 const finishFresh=requests.pop();finishFresh();
 assert.equal((await fresh).data[0].vatra_id,9999);
 while(requests.length)requests.shift()();
 await tick();assert.equal(reads,14,"Queued old-session batches never start");
}
console.log("VATRA names: bounded batch concurrency, queue cancellation and new-session recovery passed.");

{
 const api=build(true),a=userClient("Session");
 await api.get(a.client,[1]);
 api.bindViewer(a.client,"11111111-1111-4111-8111-111111111111");
 await api.get(a.client,[1]);
 const before=a.calls.length;
 // Use real session events for this fixture instead of the minimal event mock.
 const window={VATRA_NAME_CACHE_EDGE_ENABLED:false};let auth,reads=0;
 runInNewContext(columnContract,{window});
 runInNewContext(source,{window,Date:TestDate,Number,String,Map,Set,WeakMap,Promise,Error});
 const client={auth:{onAuthStateChange(fn){auth=fn;}},from:()=>({select:()=>({in:async(_,ids)=>{
  reads++;return {data:ids.map(id=>({vatra_id:Number(id),display_name:"Member "+id})),error:null};
 }})})};
 const session={user:{id:"11111111-1111-4111-8111-111111111111"}};
 const names=window.VATRA_PUBLIC_NAMES;
 names.bindViewer(client,session.user.id);await names.get(client,[1]);
 auth("INITIAL_SESSION",session);auth("SIGNED_IN",session);auth("TOKEN_REFRESHED",session);
 await names.get(client,[1]);assert.equal(reads,1,"Same-user auth events must preserve name cache");
 auth("TOKEN_REFRESHED",{user:{id:"22222222-2222-4222-8222-222222222222"}});
 await names.get(client,[1]);assert.equal(reads,2,"Changed viewer must refresh names even on token event");
 assert.equal(a.calls.length,before);
}
{
 const avatar=await readFile("assets/js/avatar.js","utf8");
 const begin=avatar.indexOf("const STATE_TTL_MS="),end=avatar.indexOf("const STORY_REFRESH_MS=",begin);
 assert.ok(begin>=0&&end>begin);
 const window={},scope={window,Date,Map,Set,WeakMap,Promise,Error};
 runInNewContext(columnContract,scope);
 runInNewContext(avatar.slice(begin,end)+"\nglobalThis.avatarCache={states,paths};",scope);
 const handlers=[],calls={account_states:0,profile_media:0};
 const client={auth:{onAuthStateChange(fn){handlers.push(fn);}},from(table){return {select(){return {async in(_,ids){
  calls[table]++;return {data:ids.map(id=>table==="account_states"?{vatra_id:id,state:"deleted"}:{vatra_id:id,avatar_path:id+"/avatar/test.webp"}),error:null};
 }};}};}};
 const {states,paths}=scope.avatarCache;
 const session={user:{id:"viewer-a"}};
 await states(client,[1]);await paths(client,[1]);
 for(const event of ["INITIAL_SESSION","SIGNED_IN","TOKEN_REFRESHED"])for(const fn of handlers)fn(event,session);
 await states(client,[1]);await paths(client,[1]);assert.deepEqual(calls,{account_states:1,profile_media:1});
 for(const fn of handlers)fn("TOKEN_REFRESHED",{user:{id:"viewer-b"}});
 await states(client,[1]);await paths(client,[1]);assert.deepEqual(calls,{account_states:2,profile_media:2});
}
{
 const verified=await readFile("assets/js/verified.js","utf8");
 const begin=verified.indexOf(" const states="),end=verified.indexOf(" let active=",begin);
 const attachStart=verified.indexOf(" async function attach("),attachEnd=verified.indexOf(' document.addEventListener("pointerdown"',attachStart);
 assert.ok(begin>=0&&end>begin&&attachEnd>attachStart);
 const scope={window:{},queueMicrotask,Date,Map,Set,WeakMap,Promise};
 runInNewContext(columnContract,scope);
 runInNewContext(verified.slice(begin,end)+"\nlet active={};function close(){};function badge(){return {};};\n"+verified.slice(attachStart,attachEnd)+"\nglobalThis.api={lookup,attach};",scope);
 let auth,active=0,peak=0,reads=0,freshResolve;
 const pending=[];
 const client={auth:{onAuthStateChange(fn){auth=fn;}},from(table){assert.equal(table,"verified_accounts");return {select(){return {
  in(_,ids){reads++;active++;peak=Math.max(peak,active);return new Promise(resolve=>pending.push(()=>{active--;resolve({data:ids.map(id=>({vatra_id:id})),error:null});}));},
  eq(){return {maybeSingle(){return new Promise(resolve=>{freshResolve=resolve;});}};}
 };}};}};
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 const session={user:{id:"viewer-a"}};
 const first=scope.api.lookup(client,1);await tick();auth("INITIAL_SESSION",session);pending.shift()();assert.equal(await first,true);
 auth("SIGNED_IN",session);assert.equal(await scope.api.lookup(client,1),true);assert.equal(reads,1);
 const groups=Array.from({length:3},(_,i)=>Array.from({length:100},(_,j)=>scope.api.lookup(client,100+i*100+j)));
 await tick();assert.equal(active,1);
 const extra=scope.api.lookup(client,999);await tick();assert.equal(active,1);
 while(pending.length){pending.shift()();await tick();}
 assert.ok((await Promise.all(groups.flat())).every(Boolean));assert.equal(await extra,true);assert.equal(peak,1);
 let appended=0;
 const target={textContent:"Name",querySelector(){return null;},matches(){return false;},append(){appended++;}};
 const fresh=scope.api.attach(client,target,1,true);await tick();
 auth("TOKEN_REFRESHED",{user:{id:"viewer-b"}});freshResolve({data:{vatra_id:1},error:null});await fresh;
 assert.equal(appended,0,"Old viewer's fresh verification must not render after account switch");
 const next=scope.api.lookup(client,1);await tick();pending.shift()();assert.equal(await next,true);
}
console.log("VATRA identity caches: same-viewer reuse, changed-viewer refresh, serialized badge batches and stale fresh badge suppression passed.");

// Use a deterministic clock and actual column contract to exercise outage backoff.
{
 const timers=new Map(),requests=[],tick=()=>new Promise(resolve=>setImmediate(resolve));
 let serial=0,clock=1000000;
 class Clock extends Date{static now(){return clock;}}
 const window={},scope={window,Date:Clock,AbortController,Map,Set,WeakMap,Promise,Error,JSON,Number,String,
  setTimeout(fn){timers.set(++serial,fn);return serial;},clearTimeout(id){timers.delete(id);}};
 runInNewContext(await readFile("assets/js/column-contract.js","utf8"),scope);
 runInNewContext(source,scope); const read=scope.window.VATRA_PUBLIC_NAMES.get;
 const client={from:()=>({select:()=>({in:(_key,ids)=>({abortSignal(signal){
  return new Promise(resolve=>requests.push({ids,signal,resolve}));
 }})})})};
 const groups=Array.from({length:4},(_,i)=>read(client,Array.from({length:48},(_,j)=>String(i*48+j+1))));
 await tick();assert.equal(requests.length,3);
 for(const fn of [...timers.values()])fn();
 const failed=await Promise.all(groups);
 assert.ok(failed.every(r=>r.error));assert.equal(requests.length,3,"Timeout must not start queued requests");
 assert.ok(requests.every(r=>r.signal.aborted));assert.equal(timers.size,0);
 assert.ok((await read(client,[999])).error);assert.equal(requests.length,3);
 clock+=15001;
 const fresh=read(client,[999]);await tick();assert.equal(requests.length,4);
 for(const request of requests.slice(0,3))request.resolve({data:[],error:null});
 requests[3].resolve({data:[{vatra_id:999,display_name:"Fresh"}],error:null});
 assert.equal((await fresh).data.length,1);assert.equal(timers.size,0);
}
console.log("VATRA names: timeout stops queued reads, short backoff and explicit recovery passed.");
