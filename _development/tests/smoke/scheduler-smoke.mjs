import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
const source=await readFile("assets/js/shared/scheduler.js","utf8");
function fixture(allowed=true){
 const timers=new Map();let seq=0,time=0;
 const window={VATRA_HOST_ALLOWED:allowed,setTimeout(fn){timers.set(++seq,fn);return seq;},clearTimeout(id){timers.delete(id);},performance:{now:()=>time}};
 runInNewContext(source,{window,Date,DOMException,Promise,Set});
 return {api:window.VATRA_SCHEDULER,timers,advance(ms){time+=ms;},step(){const [id,fn]=timers.entries().next().value;timers.delete(id);fn();}};
}
assert.equal(fixture(false).api,undefined,"Do not initialize on prohibited hosts");
{
 const f=fixture(),order=[],jobs=[];
 for(let i=0;i<8;i++)jobs.push(f.api.postTask(()=>order.push("high"),{priority:"user-blocking"}));
 for(let i=0;i<3;i++)jobs.push(f.api.postTask(()=>order.push("normal")));
 jobs.push(f.api.postTask(()=>order.push("background"),{priority:"background"}));
 assert.equal(f.timers.size,1);assert.equal(order.length,0);
 f.step();await Promise.all(jobs);
 assert.deepEqual(order.slice(0,7),["high","high","high","high","normal","normal","background"]);
 assert.equal(f.timers.size,0);
}
{
 const f=fixture();let count=0;
 const jobs=Array.from({length:40},()=>f.api.postTask(()=>++count));
 f.step();assert.equal(count,32);assert.equal(f.timers.size,1);
 f.step();await Promise.all(jobs);assert.equal(count,40);
 const slow=Array.from({length:4},()=>f.api.postTask(()=>{f.advance(4);++count;}));
 f.step();assert.equal(count,42);assert.equal(f.timers.size,1);
 f.step();await Promise.all(slow);assert.equal(count,44);
}
{
 const f=fixture(),controller=new AbortController();
 const pending=f.api.postTask(()=>assert.fail("Cancelled task ran"),{signal:controller.signal});
 const rejected=assert.rejects(pending,{name:"AbortError"});
 controller.abort();await rejected;assert.equal(f.timers.size,0);
 await assert.rejects(f.api.postTask(()=>assert.fail("Aborted task ran"),{signal:controller.signal}),{name:"AbortError"});
 await assert.rejects(f.api.postTask(()=>{}, {priority:"unknown"}),{name:"TypeError"});
 await assert.rejects(f.api.postTask(null),{name:"TypeError"});
 const bad=assert.rejects(f.api.postTask(()=>{throw Error("test");}),/test/);
 const good=f.api.postTask(()=>Promise.resolve(7));
 const asyncBad=assert.rejects(f.api.postTask(()=>Promise.reject(Error("async"))),/async/);
 f.step();await bad;await asyncBad;assert.equal(await good,7);assert.equal(f.timers.size,0);
}
{
 const f=fixture();let finish,ran=false;
 const slow=f.api.postTask(()=>new Promise(resolve=>{finish=resolve;}));
 const quick=f.api.postTask(()=>{ran=true;});
 f.step();await quick;assert.ok(ran,"Async tasks must not block dispatch of other work");finish("done");assert.equal(await slow,"done");
}
console.log("VATRA scheduler: priority fairness, time/task budgets, cancellation, failure isolation and async dispatch passed.");
