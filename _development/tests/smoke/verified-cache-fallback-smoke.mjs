import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
const source=await readFile("assets/js/verified.js","utf8");
const columnContract=await readFile("assets/js/column-contract.js","utf8");
const start=source.indexOf(" const states="),end=source.indexOf(" let active=",start);
assert.ok(start>=0&&end>start);
function fixture(enabled,rows,fail=false){
 const requests=[];let nameReads=0;
 const window={VATRA_NAME_CACHE_EDGE_ENABLED:enabled,VATRA_PUBLIC_NAMES:{get:async()=>{nameReads++;return {data:rows,error:null};}}};
 const scope={window,queueMicrotask,Date,Map,Set,WeakMap,Promise};
 runInNewContext(columnContract,scope);
 runInNewContext(source.slice(start,end)+"\nglobalThis.lookup=lookup;",scope);
 const client={from:table=>{assert.equal(table,"verified_accounts");return {select:columns=>{assert.equal(columns,"vatra_id");return {in:async(_,ids)=>{requests.push(Array.from(ids));return {data:fail?null:[{vatra_id:3}],error:fail?Error("offline"):null};}};}};}};
 return {lookup:id=>scope.lookup(client,id),requests,get nameReads(){return nameReads;}};
}
{
 const f=fixture(true,[{vatra_id:1,verified:true},{vatra_id:2,verified:false},{vatra_id:99,verified:true}]);
 assert.deepEqual(await Promise.all([1,2,3,4].map(f.lookup)),[true,false,true,false]);
 assert.deepEqual(f.requests,[["3","4"]]);
 assert.equal(f.nameReads,1);
 await Promise.all([1,2,3,4].map(f.lookup));
 assert.equal(f.requests.length,1);
}
{
 const f=fixture(false,[]);
 assert.equal(await f.lookup(3),true);
 assert.equal(f.nameReads,0);
 assert.deepEqual(f.requests,[["3"]]);
}
{
 const f=fixture(true,[{vatra_id:1,verified:true},{vatra_id:2,verified:false}],true);
 assert.deepEqual(await Promise.all([1,2,3].map(f.lookup)),[true,false,false]);
 assert.deepEqual(await Promise.all([1,2,3].map(f.lookup)),[true,false,false]);
 assert.deepEqual(f.requests,[["3"],["3"]]);
}
console.log("VATRA verified badges: partial fallback, direct reads, failure retry and cache preservation passed.");
