import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
const src=await readFile("assets/js/shared/avatar.js","utf8");
const start=src.indexOf("const STORY_REFRESH_MS="),end=src.indexOf("function safeUrl",start);
assert.ok(start>=0&&end>start);
let now=Date.parse("2026-11-29T10:00:00Z"),seq=0;
class Clock extends Date{static now(){return now;}}
const timers=new Map(),requests=[],listeners=[],document={hidden:false,addEventListener(){}},window={addEventListener(){}};
const env={document,window,Date:Clock,Map,Set,WeakMap,Promise,queueMicrotask,setTimeout(fn,ms){timers.set(++seq,{fn,at:now+ms});return seq;},clearTimeout(id){timers.delete(id);}};
runInNewContext(src.slice(start,end)+"\nglobalThis.track=trackStory;",env);
const client={auth:{onAuthStateChange(fn){listeners.push(fn);}},from(table){assert.equal(table,"stories");const q={select(fields){assert.equal(fields,"author_vatra_id,expires_at");return q;},in(field,ids){assert.equal(field,"author_vatra_id");q.ids=Array.from(ids);return q;},gt(){return q;},order(){return q;},limit(n){assert.equal(n,1000);return new Promise(resolve=>requests.push({ids:q.ids,resolve}));}};return q;}};
const node=()=>({dataset:{},isConnected:true,classes:new Set(),classList:null});
function el(){const n=node();n.classList={remove(k){n.classes.delete(k);},toggle(k,on){if(on)n.classes.add(k);else n.classes.delete(k);}};return n;}
const a=el(),b=el(),c=el(),ring="vatra-avatar-story-ring",tick=()=>new Promise(resolve=>setImmediate(resolve));
env.track(client,a,"42");env.track(client,b,"42");env.track(client,c,"43");
await tick();assert.equal(requests.length,0,"No query before authenticated session");
listeners[0]("INITIAL_SESSION",{user:{id:"viewer"}});
await tick();assert.equal(requests.length,1);assert.deepEqual(requests[0].ids,["42","43"]);
requests[0].resolve({data:[{author_vatra_id:42,expires_at:new Date(now+1000).toISOString()},{author_vatra_id:99,expires_at:new Date(now+10000).toISOString()}],error:null});
await tick();assert.ok(a.classes.has(ring)&&b.classes.has(ring));assert.ok(!c.classes.has(ring));
const d=el();env.track(client,d,"42");await tick();assert.equal(requests.length,1);assert.ok(d.classes.has(ring));
b.isConnected=false;
now+=1001;for(const [id,t] of [...timers])if(t.at<=now){timers.delete(id);t.fn();}await tick();assert.ok(!a.classes.has(ring)&&!b.classes.has(ring)&&!d.classes.has(ring));
const e=el();env.track(client,e,"44");await tick();assert.equal(requests.length,2);
listeners[0]("SIGNED_OUT",null);requests[1].resolve({data:[{author_vatra_id:44,expires_at:new Date(now+10000).toISOString()}]});await tick();
assert.ok(!e.classes.has(ring));assert.equal(timers.size,0);
console.log("VATRA shared story rings: batched reads, duplicate authors, cache, expiry and auth invalidation passed");
