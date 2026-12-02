// VATRA metadata queue bounds and cancellation with the real column contract.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const contract=await readFile("assets/js/column-contract.js","utf8");

async function exercise(kind,source,limit,batch){
 let listener,serial=0;const timers=new Map(),requests=[];
 const window={};const client={auth:{onAuthStateChange(fn){listener=fn;}},from(){return {select(){return {in(key,ids){return {abortSignal(signal){return new Promise(resolve=>requests.push({ids,signal,resolve}));}};}};}};}};
 const env={window,AbortController,setTimeout(fn){timers.set(++serial,fn);return serial;},clearTimeout(id){timers.delete(id);}};
 new Function(...Object.keys(env),contract)(...Object.values(env));
 const read=kind==="paths"?new Function(...Object.keys(env),source.slice(source.indexOf("const PATH_TTL_MS"),source.indexOf("const STORY_REFRESH_MS"))+"return paths;")(...Object.values(env)):(new Function(...Object.keys(env),source)(...Object.values(env)),window.VATRA_PUBLIC_NAMES.get);
 const pending=[];for(let i=0;i<Math.floor(limit/batch);i++)pending.push(read(client,Array.from({length:batch},(_,j)=>String(i*batch+j+1))));
 for(let i=0;i<20;i++)await Promise.resolve();
 assert.equal(requests.length,3);
 const overflow=await read(client,Array.from({length:batch},(_,j)=>String(90000+j)));
 assert.equal(overflow.error?.code,"VATRA_METADATA_BUSY");
 const duplicate=read(client,["1"]);
 listener("SIGNED_OUT");
 assert.ok((await Promise.all([...pending,duplicate])).every(r=>r.error));
 for(let i=0;i<20;i++)await Promise.resolve();
 assert.ok(requests.every(r=>r.signal.aborted));assert.equal(timers.size,0);
 const fresh=read(client,["99999"]);for(let i=0;i<20;i++)await Promise.resolve();
 assert.equal(requests.length,4);requests[3].resolve({data:[],error:null});assert.equal((await fresh).error,null);
}

await exercise("paths",await readFile("assets/js/avatar.js","utf8"),1024,100);
await exercise("names",await readFile("assets/js/public-name-cache.js","utf8"),768,120);
console.log("VATRA metadata queues: bounds, coalescing, cancellation and recovery passed.");
