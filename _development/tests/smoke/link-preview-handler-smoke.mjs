import assert from "node:assert/strict";
import {test} from "node:test";
import {createHandler} from "../../supabase/functions/link-preview/handler.mjs";
const origin="https://mykolakolisnyk.github.io",url="https://example.com/news/story";
const req=(body={url},headers={})=>new Request("https://vatra.example/functions/v1/link-preview",{method:"POST",headers:{origin,authorization:"Bearer synthetic","content-type":"application/json",...headers},body:JSON.stringify(body)});
test("disabled, unapproved and unauthorized requests cannot trigger outbound traffic",async()=>{
 let calls=0;
 const options={enabled:false,allowedHosts:new Set(["example.com"]),authorize:async()=>null,store:async()=>{throw Error("No auth");},resolve:async()=>{calls++;}};
 assert.equal((await createHandler(options)(req())).status,503);
 const handle=createHandler({...options,enabled:true});
 assert.equal((await handle(req({url:"https://other.com/news"}))).status,200);
 assert.equal((await handle(req({url:"https://example.com/?token=x"}))).status,200);
 assert.equal((await handle(req({url}, {origin:"https://other.com"}))).status,403);
 assert.equal((await handle(req())).status,401);
 assert.equal((await handle(req({url:"x".repeat(9000)}))).status,400);
 assert.equal(calls,0);
});
test("durable budget precedes cache and resolver; cache and lock avoid duplicate work",async()=>{
 let budget=true,fetches=0,reads=0,held=false;const entries=new Map();
 const store={reserve:async()=>budget,read:async key=>{reads++;return entries.get(key)??null;},lock:async()=>{if(held)return false;held=true;return true;},write:async(key,value)=>entries.set(key,value),unlock:async()=>{held=false;}};
 const handle=createHandler({enabled:true,allowedHosts:new Set(["example.com"]),authorize:async()=>"synthetic-user",store:async()=>store,resolve:async requestUrl=>{fetches++;return {requestUrl,title:"Actual",description:"Description",image:"https://example.com/pixel"};}});
 budget=false;assert.equal((await handle(req())).status,429);assert.equal(reads,0);
 budget=true;held=true;assert.deepEqual(await (await handle(req())).json(),{preview:null});assert.equal(fetches,0);
 held=false;assert.deepEqual(await (await handle(req())).json(),{preview:{requestUrl:url,title:"Actual",description:"Description"}});
 assert.deepEqual(await (await handle(req())).json(),{preview:{requestUrl:url,title:"Actual",description:"Description"}});
 assert.equal(fetches,1);assert.equal(held,false);
 assert.equal((await createHandler({enabled:true,allowedHosts:new Set(["example.com"]),authorize:async()=>"user",store:async()=>null})(req())).status,503);
});

test("image-enabled text fallback is cached briefly without discarding the title",async()=>{
 const writes=[],entries=new Map();
 const store={reserve:async()=>true,read:async key=>entries.get(key)??null,lock:async()=>true,write:async(key,value,ttl)=>{writes.push(ttl);entries.set(key,value);},unlock:async()=>{}};
 const handle=createHandler({enabled:true,images:true,allowedHosts:new Set(["example.com"]),authorize:async()=>"synthetic",store:async()=>store,resolve:async requestUrl=>({requestUrl,title:"Actual",description:"Description"})});
 assert.deepEqual(await (await handle(req())).json(),{preview:{requestUrl:url,title:"Actual",description:"Description"}});
 assert.deepEqual(writes,[60]);
 assert.equal((await (await handle(req())).json()).preview.title,"Actual");
 assert.deepEqual(writes,[60]);
});

test("cancelled requests stop after budget or cache read and release any acquired lock",async()=>{
 for(const phase of ["reserve","read","lock","late-read"]){
  const abort=new AbortController();let reads=0,fetches=0,unlocks=0,locks=0;
  const stop=where=>{if(phase===where)abort.abort();};
  const store={
   reserve:async()=>{stop("reserve");return true;},
   read:async()=>{reads++;stop(reads===1?"read":"late-read");return reads===1&&phase==="read"?{title:"Cached",description:""}:null;},
   lock:async()=>{locks++;stop("lock");return true;},
   write:async()=>{assert.fail("Cancelled request must not write");},
   unlock:async()=>{unlocks++;}
  };
  const handle=createHandler({enabled:true,allowedHosts:new Set(["example.com"]),authorize:async()=>"synthetic",store:async()=>store,resolve:async()=>{fetches++;}});
  const response=await handle(new Request(req(),{signal:abort.signal}));
  assert.equal(response.status,503,phase);
  assert.equal(fetches,0,phase);
  assert.equal(locks,phase==="lock"||phase==="late-read"?1:0,phase);
  assert.equal(unlocks,locks,phase);
  if(phase==="reserve")assert.equal(reads,0);
  if(phase==="lock")assert.equal(reads,1);
 }
});

test("image envelopes enforce exact decoded byte bounds, including cached results",async()=>{
 for(const cached of [false,true]){
  const oversized="A".repeat(Math.ceil(8192/3)*4),limit=oversized.slice(0,-1)+"=";
  for(const [thumbnail,expected] of [[oversized,false],[limit,true]]){
   const data={title:"Actual",description:"",thumbnail};
   const store={reserve:async()=>true,read:async()=>cached?data:null,lock:async()=>true,write:async()=>{},unlock:async()=>{}};
   const handle=createHandler({enabled:true,images:true,allowedHosts:new Set(["example.com"]),authorize:async()=>"synthetic",store:async()=>store,resolve:async requestUrl=>({requestUrl,...data})});
   const result=(await (await handle(req())).json()).preview;
   assert.equal(result.title,"Actual");
   assert.equal(Object.hasOwn(result,"thumbnail"),expected);
  }
 }
});
