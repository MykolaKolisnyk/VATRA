// The real directory, DB constraint and public cache must agree.
import assert from "node:assert/strict";
import { readFile,readdir } from "node:fs/promises";
import {runInNewContext} from "node:vm";
const src=await readFile("assets/js/communities.js","utf8");
const edge=await readFile("_development/supabase/functions/public-community-directory/index.ts","utf8");
const sql=await readFile("_development/supabase/migrations/20261118181717_add_community_categories.sql","utf8");
const html=await readFile("communities.html","utf8");
const categories=JSON.parse(src.match(/const categories=(\[\[.*?\]\]);/)[1]);
const keys=categories.map(row=>row[0]);
assert.equal(keys.length,40);assert.equal(new Set(keys).size,40);
assert.ok(categories.every(row=>row.length===3&&row.every(Boolean)));
assert.deepEqual(JSON.parse(edge.match(/const CATEGORY_IDS = new Set\((\[.*?\])\);/)[1]),keys);
assert.deepEqual([...sql.match(/check \(category in \((.*?)\)\)/)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]),keys);
assert.ok(html.includes('id="community-category" name="category"')&&html.includes('class="ui-community-category-input-001" required'));
assert.ok(src.includes('if(!categoryNames.has(category))')&&src.includes('.insert({name,description,category})'));
assert.ok(src.includes('request.eq("category",selectedCategory)')&&src.includes('club.category===selectedCategory'));
assert.ok(edge.includes('CATEGORY_IDS.has(c.category)')&&edge.includes('vatra:public:communities:v2:latest100'));
assert.ok(src.includes('for(const [id] of categories)')&&src.includes('topicGrid.append(tile)')&&src.includes('topicGrid.classList.toggle("is-expanded",topicsExpanded)'));
assert.ok(src.includes('topicGrid.addEventListener("wheel"')&&src.includes('{passive:false}')&&src.includes('if(Math.abs(target-topicGrid.scrollLeft)<=1)return;')&&src.includes('topicGrid.scrollBy')&&src.includes('previousTopic.disabled')&&src.includes('nextTopic.disabled'));
assert.ok(!src.includes('community-topic-filter')&&!src.includes('ui-community-topic-select-001'));
const covers=JSON.parse(src.match(/const topicCovers=(\{[^\n]+\});/)[1]);
assert.deepEqual(Object.keys(covers).sort(),keys.slice().sort(),"Every topic must have a dedicated cover");
assert.equal(new Set(Object.values(covers)).size,Object.keys(covers).length);
const folder="assets/illustrations/";
const files=Object.values(covers).map(name=>name+".webp").sort();
const available=new Set(await readdir(folder));
assert.ok(files.every(name=>available.has(name))&&available.has("communities.webp"),"All 40 mapped covers and the community banner must exist in shared illustrations");
for(const name of [...files,"communities.webp"]){
 const bytes=await readFile(folder+name);
 assert.ok(bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP",name+" must be actual WebP");
}
assert.ok(src.includes('node("span","ui-community-topic-photo-001")')&&src.includes('new IntersectionObserver')&&src.includes('coverObserver.unobserve')&&src.includes('assets/illustrations/')&&src.includes('["contextmenu","dragstart"]'));
assert.ok(!src.includes('node("img","ui-community-topic-photo-001")')&&!src.includes("assets/other/"));
assert.ok(html.includes('<span class="ui-community-banner-art-001" aria-hidden="true"></span>'));
const css=await readFile("assets/css/communities.css","utf8");
assert.ok(css.includes('../illustrations/communities.webp')&&css.includes('background-size:cover;background-position:center')&&css.includes('pointer-events:none'));
assert.ok(css.includes('flex-wrap:nowrap')&&css.includes('flex:0 0 var(--topic-width)')&&css.includes('aspect-ratio:1.65')&&css.includes('overflow-x:auto')&&css.includes('touch-action:pan-x pan-y pinch-zoom')&&css.includes('.ui-community-topic-grid-001.is-expanded'));
console.log("VATRA community categories: forty unique IDs, bilingual labels, required form, exact filters, DB constraints and cache schema agree.");

assert.ok(!html.includes('id="community-business-enabled"')&&!src.includes("business_enabled")&&html.includes('<dialog id="community-create-panel"')&&src.includes("panel.showModal()"),"Community creation has no retired business opt-in");

assert.ok(src.indexOf("const membershipTask=Promise.allSettled(")<src.indexOf("if(!term&&PUBLIC_DIRECTORY_CACHE_ENABLED")&&src.includes("const results=await membershipTask;"),"Independent directory and membership reads start in parallel");

{
 const env={window:{}};
 runInNewContext(await readFile("assets/js/column-contract.js","utf8"),env);
 const read=src.match(/boundedDirectoryRead\(signal=>ownId\?([^\n]+):\{data:\[\]\},bootstrapOptions\),/)?.[1];
 const change=src.match(/const result=await (window\.COLUMN_CONTRACT\.run\(client,"community_follows"[^\n]+?\));if\(result\.error\)/)?.[1];
 assert.ok(read&&change,"Directory must use the same column contract for list, subscribe and unsubscribe");
 env.withDirectorySignal=(query,signal)=>typeof query.abortSignal==="function"?query.abortSignal(signal):query;
 runInNewContext("globalThis.read=(client,ownId,signal)=>"+read+";globalThis.change=(client,number,ownId,wasFollowing)=>"+change+";",env);
 let canonical=false,calls=[];
 const client={from(table){assert.equal(table,"community_follows");const filters={};let method="GET";return {
  select(){return this;},delete(){method="DELETE";return this;},eq(key,value){filters[key]=value;return this;},
  insert(data){method="POST";return result(data);},
  then(resolve,reject){return Promise.resolve(result(filters)).then(resolve,reject);}
 };function result(data){calls.push({method,data});const key=canonical?"member_id":"member_vatra_id";return Object.hasOwn(data,key)?{data:[{club_id:"12"}],error:null}:{data:null,error:{code:"42703",message:"column "+(canonical?"member_vatra_id":"member_id")+" does not exist"}};}}};
 await env.read(client,"5");assert.equal(calls.length,1);assert.equal(calls[0].data.member_vatra_id,"5");
 canonical=true;assert.equal((await env.read(client,"5")).error,null);assert.equal(calls.length,3);assert.equal(calls[2].data.member_id,"5");
 await env.change(client,"12","5",false);assert.equal(calls.at(-1).method,"POST");assert.equal(calls.at(-1).data.member_id,"5");assert.equal(calls.at(-1).data.club_id,"12");
 await env.change(client,"12","5",true);assert.equal(calls.at(-1).method,"DELETE");assert.equal(calls.at(-1).data.member_id,"5");assert.equal(calls.at(-1).data.club_id,"12");
 assert.equal(calls.length,5,"After migration only the first read may retry");
}
console.log("VATRA directory: membership reads and both mutations preserve member scope across column migration.");

// Directory read cache is scoped, bounded, and never stores a failure.
{
 const start=src.indexOf("function createDirectoryReader("),end=src.indexOf("window.VATRA_COMMUNITY_CORE?.start(",start);
 const make=new Function(src.slice(start,end)+"return createDirectoryReader;")();
 const timers=new Map(),requests=[];let now=1000,serial=0;
 const reader=make({now:()=>now,startTimer(fn,ms){assert.equal(ms,12000);timers.set(++serial,fn);return serial;},stopTimer(id){timers.delete(id);}});
 const factory=()=>{let field=null,pattern=null;const q={ilike(k,v){field=k;pattern=v;return q;},order(){return q;},limit(n){assert.equal(n,100);return q;},abortSignal(signal){return new Promise(resolve=>requests.push({field,pattern,signal,resolve}));}};return q;};
 const ok=data=>({data,error:null});
 const row={club_id:"10",name:"Original",created_at:"2026-01-01"};
 const first=reader.read("all",factory,""),shared=reader.read("all",factory,"");
 assert.equal(requests.length,1);requests[0].resolve(ok([row]));
 const [a,b]=await Promise.all([first,shared]);a.data[0].name="changed";
 assert.equal(b.data[0].name,"Original");assert.equal((await reader.read("all",factory,"")).data[0].name,"Original");
 assert.equal(requests.length,1);assert.equal(timers.size,0);
 const stale=reader.read("old",factory,"old");assert.equal(requests.length,3);
 const fresh=reader.read("new",factory,"100%_");assert.equal(requests.length,5);
 await assert.rejects(stale,/cancelled/);assert.ok(requests.slice(1,3).every(r=>r.signal.aborted));
 for(const request of requests.slice(1,3))request.resolve(ok([row]));
 assert.deepEqual(requests.slice(3).map(r=>r.pattern),["%100\\%\\_%","%100\\%\\_%"]);
 requests[3].resolve(ok([row]));requests[4].resolve(ok([row,{...row,club_id:"11"}]));
 assert.deepEqual((await fresh).data.map(r=>r.club_id),["11","10"]);
 now+=20001;const timeout=reader.read("all",factory,"");assert.equal(requests.length,6);
 [...timers.values()][0]();await assert.rejects(timeout,/timed out/);
 assert.equal(requests[5].signal.aborted,true);assert.equal(timers.size,0);
 await assert.rejects(reader.read("other",factory,""),/temporarily paused/);assert.equal(requests.length,6);
 requests[5].resolve(ok([row]));now+=15001;
 const recovery=reader.read("all",factory,"");requests[6].resolve(ok([]));assert.deepEqual((await recovery).data,[]);
 assert.equal(requests.length,7);reader.clear();
 const afterWrite=reader.read("all",factory,"");requests[7].resolve(ok([row]));await afterWrite;
 assert.equal(requests.length,8);assert.equal(timers.size,0);
}
console.log("VATRA directory: cached filters, cancellation, literal wildcards, deduplication, timeout and invalidation passed.");

// Initial membership, optional edge and preview reads share bounded cleanup.
{
 const start=src.indexOf("async function boundedDirectoryRead("),end=src.indexOf("window.VATRA_COMMUNITY_CORE?.start(",start);
 const {boundedDirectoryRead,withDirectorySignal}=new Function(src.slice(start,end)+"return {boundedDirectoryRead,withDirectorySignal};")();
 const timers=new Map();let serial=0,signal;
 const options={startTimer(fn,ms){assert.equal(ms,12000);timers.set(++serial,fn);return serial;},stopTimer(id){timers.delete(id);}};
 const hung=boundedDirectoryRead(s=>{signal=s;return new Promise(()=>{});},options);
 await Promise.resolve();[...timers.values()][0]();
 await assert.rejects(hung,{code:"VATRA_DIRECTORY_TIMEOUT"});
 assert.ok(signal.aborted);assert.equal(timers.size,0);
 assert.equal(await boundedDirectoryRead(()=>42,options),42);
 await assert.rejects(boundedDirectoryRead(()=>{throw Error("read failed");},options),/read failed/);
 assert.equal(timers.size,0);
 const query={abortSignal(s){assert.equal(s,signal);return 42;}};
 assert.equal(withDirectorySignal(query,signal),42);
 assert.equal(withDirectorySignal(42,signal),42);
 assert.ok(src.includes('boundedDirectoryRead(signal=>ownId?window.COLUMN_CONTRACT.run')&&src.includes('boundedDirectoryRead(signal=>client.functions.invoke')&&src.includes('boundedDirectoryRead(signal=>withDirectorySignal(client.from("communities")'));
}
console.log("VATRA directory: bootstrap timeouts and timer cleanup passed.");

 // Page invalidation cancels pending reads even when the transport ignores abort.
 {
 const start=src.indexOf("async function boundedDirectoryRead("),end=src.indexOf("window.VATRA_COMMUNITY_CORE?.start(",start);
 const read=new Function(src.slice(start,end)+"return boundedDirectoryRead;")();
 const parent=new AbortController(),timers=new Map();let serial=0,child,started=0;
 const options={signal:parent.signal,startTimer(fn){timers.set(++serial,fn);return serial;},stopTimer(id){timers.delete(id);}};
 const pending=read(signal=>{child=signal;started++;return new Promise(()=>{});},options);
 await Promise.resolve();parent.abort();
 await assert.rejects(pending,{code:"VATRA_DIRECTORY_CANCELLED"});
 assert.ok(child.aborted);assert.equal(timers.size,0);
 await assert.rejects(read(()=>{started++;},options),{code:"VATRA_DIRECTORY_CANCELLED"});
 assert.equal(started,1);
 const second=new AbortController();
 const early=read(()=>{started++;},{...options,signal:second.signal});second.abort();
 await assert.rejects(early,{code:"VATRA_DIRECTORY_CANCELLED"});
 assert.equal(started,1);assert.equal(timers.size,0);
 assert.ok(src.indexOf('const bootstrap=new AbortController()')<src.indexOf('const membershipTask=Promise.allSettled('));
 assert.ok(src.includes('bootstrap.abort();directoryReader.clear()')&&src.includes('if(bootstrap.signal.aborted)return;'));
 }
 console.log("VATRA directory: bootstrap cancellation and preflight guards passed.");

// Bounded recent rows with membership preview retention.
{
 const start=src.indexOf("function rememberDirectoryClubs("),end=src.indexOf("window.VATRA_COMMUNITY_CORE?.start(",start);
 const remember=new Function(src.slice(start,end)+"return rememberDirectoryClubs;")();
 const cache=new Map();
 remember(cache,Array.from({length:1000},(_,i)=>({club_id:String(i+1)})),["1","2","3","4","5","6"]);
 assert.equal(cache.size,256);assert.ok(cache.has("1")&&cache.has("6")&&cache.has("1000")&&!cache.has("7"));
 remember(cache,[{club_id:"1",name:"updated"},{club_id:"invalid"}],["1"]);
 assert.equal(cache.get("1").name,"updated");assert.ok(!cache.has("invalid"));
 assert.ok(src.includes("pendingMemberships.has(number)")&&src.includes("pendingMemberships.add(number)")&&src.includes("pendingMemberships.delete(number)"));
}
console.log("VATRA directory: bounded row retention and membership write guard passed.");
