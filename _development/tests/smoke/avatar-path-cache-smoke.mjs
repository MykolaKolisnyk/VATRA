// VATRA: avoid repeated RLS-scoped avatar path reads without crossing sessions.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

const source=await readFile("assets/js/avatar.js","utf8");
const start=source.indexOf("const PATH_TTL_MS=15_000,PATH_MISSING_TTL_MS=5_000,PATH_CACHE_MAX=256;");
const end=source.indexOf("function safeUrl(input){",start);
assert.ok(start>=0&&end>start,"Find the real avatar path cache");
let now=Date.parse("2026-11-14T10:00:00Z");
class FakeDate extends Date{static now(){return now;}}
const env={Map,Set,WeakMap,Promise,String,Date:FakeDate};
env.window={};
runInNewContext(await readFile("assets/js/column-contract.js","utf8"),env);
runInNewContext(source.slice(start,end)+
 "\nglobalThis.pathTest={paths,invalidatePath};",env);
const {paths,invalidatePath}=env.pathTest;

function clientFixture(){
 let queries=0,listeners=[],finishes=[];
 const client={
  auth:{onAuthStateChange(fn){listeners.push(fn);}},
  from(table){
   assert.equal(table,"profile_media");
   return {select(fields){
    assert.equal(fields,"vatra_id,avatar_path");
    return {in(field,ids){
     assert.equal(field,"vatra_id");
     queries++;
     const requested=Array.from(ids);
     return new Promise(resolve=>finishes.push({requested,resolve}));
    }};
   }};
  }
 };
 return {
  client,
  get queries(){return queries;},
  get pending(){return finishes.length;},
  finish(rows=[],error=null){
   const next=finishes.shift();
   assert.ok(next,"Avatar query was not made");
   next.resolve({data:rows,error});
   return next.requested;
  },
  auth(event){for(const listener of listeners)listener(event);}
 };
}
{
 const f=clientFixture();
 const a=paths(f.client,["1","2","3"]);
 const b=paths(f.client,["2","3"]);
 await Promise.resolve();
 assert.equal(f.queries,1,"Overlapping requests must share one SQL query");
 assert.deepEqual(f.finish([
  {vatra_id:1,avatar_path:"1/avatar/first.webp"},
  {vatra_id:2,avatar_path:"2/avatar/second.jpg"}
 ]),["1","2","3"]);
 const [r1,r2]=await Promise.all([a,b]);
 assert.equal(r1.error,null);
 assert.equal(r1.data.length,2);
 assert.equal(r2.data.length,1);
 assert.equal(r2.data[0].avatar_path,"2/avatar/second.jpg");
 assert.equal((await paths(f.client,["1","3"])).data.length,1);
 assert.equal(f.queries,1,"Positive and negative paths should be cached");

 // Missing avatars have a shorter TTL and can appear without a reload.
 now+=5_100;
 const updated=paths(f.client,["1","3"]);
 await Promise.resolve();
 assert.deepEqual(f.finish([{vatra_id:3,avatar_path:"3/avatar/new.webp"}]),["3"]);
 assert.equal((await updated).data.length,2);
 assert.equal(f.queries,2);

 // Deleted or broken Storage assets must be invalidatable immediately.
 invalidatePath(f.client,"1");
 const refreshed=paths(f.client,["1"]);
 await Promise.resolve();
 assert.deepEqual(f.finish([{vatra_id:1,avatar_path:"1/avatar/replaced.webp"}]),["1"]);
 assert.equal((await refreshed).data[0].avatar_path,"1/avatar/replaced.webp");
 now+=15_100;
 const stale=paths(f.client,["1"]);
 await Promise.resolve();
 f.finish([]);
 assert.equal((await stale).data.length,0);
}
{
 const f=clientFixture();
 const old=paths(f.client,["7"]);
 await Promise.resolve();
 assert.equal(f.queries,1);
 f.auth("TOKEN_REFRESHED");
 f.auth("SIGNED_OUT");
 f.finish([{vatra_id:7,avatar_path:"7/avatar/private.webp"}]);
 const stale=await old;
 assert.ok(stale.error,"Results started before an account switch must be rejected");
 f.auth("SIGNED_IN");
 const fresh=paths(f.client,["7"]);
 await Promise.resolve();
 assert.equal(f.queries,2);
 f.finish([{vatra_id:7,avatar_path:"7/avatar/new.webp"}]);
 assert.equal((await fresh).data[0].avatar_path,"7/avatar/new.webp");
}
{
 const f=clientFixture();
 const failed=paths(f.client,["8"]);
 await Promise.resolve();
 f.finish([],Error("temporary PostgREST failure"));
 assert.ok((await failed).error,"Errors must be reported");
 const retried=paths(f.client,["8"]);
 await Promise.resolve();
 assert.equal(f.queries,2,"A database failure must never be cached");
 f.finish([{vatra_id:8,avatar_path:"8/avatar/good.jpg"}]);
 assert.equal((await retried).data.length,1);
 assert.equal((await paths(f.client,["bad","0","-1"])).data.length,0);
 assert.equal(f.queries,2,"Invalid IDs must not hit PostgREST");
}
console.log("VATRA avatar-path cache: overlap, TTL, invalidation, auth isolation and failure retry passed.");

{
 const client={from:()=>({select:()=>({in:async(_,ids)=>({data:ids.map(id=>({vatra_id:id,avatar_path:id+"/avatar/a.webp"})),error:null})})})};
 const results=await Promise.all(Array.from({length:4},(_,i)=>paths(client,Array.from({length:100},(_,j)=>String(i*100+j+1)))));
 assert.ok(results.every(result=>!result.error&&result.data.length===100));
 results[3].data[0].avatar_path="mutated";
 assert.equal((await paths(client,["301"])).data[0].avatar_path,"301/avatar/a.webp");
}
{
 const f=clientFixture(),old=paths(f.client,["1"]);
 await Promise.resolve();
 invalidatePath(f.client,"1");
 const fresh=paths(f.client,["1"]);
 await Promise.resolve();
 assert.equal(f.queries,2,"Invalidation must detach an older pending avatar lookup");
 f.finish([{vatra_id:1,avatar_path:"1/avatar/old.webp"}]);
 assert.equal((await old).data.length,0);
 f.finish([{vatra_id:1,avatar_path:"1/avatar/new.webp"}]);
 assert.equal((await fresh).data[0].avatar_path,"1/avatar/new.webp");
}

{
 const f=clientFixture();
 const a=paths(f.client,[1,2]),b=paths(f.client,[3,4]),c=paths(f.client,[4,5]);
 await Promise.resolve();
 assert.equal(f.queries,1,"Disjoint callers in the same turn must share one query");
 assert.deepEqual(f.finish([1,2,3,4,5].map(id=>({vatra_id:id,avatar_path:id+"/avatar/test.webp"}))),["1","2","3","4","5"]);
 assert.ok((await Promise.all([a,b,c])).every(r=>!r.error&&r.data.length===2));
 const queued=paths(f.client,[6]);f.auth("SIGNED_OUT");
 assert.ok((await queued).error);assert.equal(f.queries,1,"Sign-out prevents queued SQL");
 const old=paths(f.client,[7]);await Promise.resolve();f.auth("SIGNED_OUT");
 assert.ok((await old).error,"Sign-out immediately settles in-flight callers");
 f.finish([{vatra_id:7,avatar_path:"7/avatar/old.webp"}]);
 const fresh=paths(f.client,[7]);await Promise.resolve();
 f.finish([{vatra_id:7,avatar_path:"7/avatar/new.webp"}]);
 assert.equal((await fresh).data[0].avatar_path,"7/avatar/new.webp");
}
console.log("VATRA avatar paths: same-turn batching and immediate session cancellation passed.");

{
 const f=clientFixture(),tick=()=>new Promise(resolve=>setImmediate(resolve));
 const groups=Array.from({length:6},(_,i)=>paths(f.client,Array.from({length:100},(_,j)=>String(i*100+j+1))));
 await tick();assert.equal(f.queries,3,"Avatar paths limit active batches to three");
 for(let i=0;i<6;i++){assert.ok(f.pending<=3);f.finish();await tick();}
 assert.ok((await Promise.all(groups)).every(result=>!result.error));assert.equal(f.queries,6);
 const old=Array.from({length:4},(_,i)=>paths(f.client,Array.from({length:100},(_,j)=>String(1000+i*100+j))));
 await tick();assert.equal(f.queries,9);f.auth("SIGNED_OUT");
 assert.ok((await Promise.all(old)).every(result=>result.error));
 const next=paths(f.client,["9999"]);await tick();assert.equal(f.queries,9,"New generation must respect occupied request slots");
 f.finish();await tick();assert.equal(f.queries,10);
 f.finish();f.finish();f.finish([{vatra_id:9999,avatar_path:"9999/avatar/new.webp"}]);
 assert.equal((await next).data[0].avatar_path,"9999/avatar/new.webp");
 assert.equal(f.queries,10,"Old queued work must never start");
}
console.log("VATRA avatar paths: bounded request slots across session changes passed.");

// Use a deterministic clock and actual column contract to exercise outage backoff.
{
 const timers=new Map(),requests=[],tick=()=>new Promise(resolve=>setImmediate(resolve));
 let serial=0,clock=1000000;
 class Clock extends Date{static now(){return clock;}}
 const window={},scope={window,Date:Clock,AbortController,Map,Set,WeakMap,Promise,Error,JSON,Number,String,
  setTimeout(fn){timers.set(++serial,fn);return serial;},clearTimeout(id){timers.delete(id);}};
 runInNewContext(await readFile("assets/js/column-contract.js","utf8"),scope);
 runInNewContext(source.slice(start,end)+"\nglobalThis.read=paths;",scope); const read=scope.read;
 const client={from:()=>({select:()=>({in:(_key,ids)=>({abortSignal(signal){
  return new Promise(resolve=>requests.push({ids,signal,resolve}));
 }})})})};
 const groups=Array.from({length:4},(_,i)=>read(client,Array.from({length:100},(_,j)=>String(i*100+j+1))));
 await tick();assert.equal(requests.length,3);
 for(const fn of [...timers.values()])fn();
 const failed=await Promise.all(groups);
 assert.ok(failed.every(r=>r.error));assert.equal(requests.length,3,"Timeout must not start queued requests");
 assert.ok(requests.every(r=>r.signal.aborted));assert.equal(timers.size,0);
 assert.ok((await read(client,[999])).error);assert.equal(requests.length,3);
 clock+=15001;
 const fresh=read(client,[999]);await tick();assert.equal(requests.length,4);
 for(const request of requests.slice(0,3))request.resolve({data:[],error:null});
 requests[3].resolve({data:[{vatra_id:999,avatar_path:"999/avatar/new.webp"}],error:null});
 assert.equal((await fresh).data.length,1);assert.equal(timers.size,0);
}
console.log("VATRA avatar: timeout stops queued reads, short backoff and explicit recovery passed.");
