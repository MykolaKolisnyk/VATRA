import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const source=readFileSync("_development/supabase/functions/vatra-restriction-access/index.ts","utf8")
 .replace("data:unknown","data").replace("response: Response,signal: AbortSignal,expires: number","response,signal,expires").replace("value: string","value").replace("value: unknown,min: number","value,min").replaceAll("value: unknown","value").replaceAll(/(stampMicros\([^)]*\))!(?!=)/g,"$1").replace("let rpc:string,body:Record<string,unknown>;","let rpc,body;");
let handle, result={ok:false}, fail=false,holdRPC=false,finishRPC,now=1000,overrideResponse=null;
const calls=[],timers=new Map();let timerId=0;
vm.runInNewContext(source,{
 Deno:{serve(fn){handle=fn},env:{get(k){return k==="SUPABASE_URL"?"https://test.invalid":"synthetic-secret"}}},
 Response,TextDecoder,TextEncoder,AbortSignal,Date:{now:()=>now,parse:Date.parse},
 setTimeout(fn,ms){assert.equal(ms,5000);const id=++timerId;timers.set(id,fn);return id;},clearTimeout(id){timers.delete(id);},
 fetch:async(url,opts)=>{calls.push({url,opts});if(fail)throw Error("redirect");if(holdRPC)return new Promise(resolve=>finishRPC=resolve);return overrideResponse||new Response(JSON.stringify(result))}
});
const origin="https://mykolakolisnyk.github.io",token="a".repeat(64);
const request=(body,headers={},method="POST")=>handle(new Request("https://test.invalid/gateway",{method,headers:{origin,"content-type":"application/json",...headers},...(method==="POST"?{body,...(body instanceof ReadableStream?{duplex:"half"}:{})}: {})}));
const post=async(body,headers)=>request(JSON.stringify(body),headers);
assert.equal((await request("{}",{origin:"https://other.invalid"})).status,403);
assert.equal((await request("",{},"OPTIONS")).status,204);
assert.equal((await request("",{},"GET")).status,405);
assert.equal((await request("{}",{"content-type":"application/json-invalid"})).status,415);
assert.equal((await request("[]")).status,400);
assert.equal((await request("x".repeat(16385))).status,413);
assert.equal((await request(new Uint8Array([255]))).status,200);
assert.equal((await post({action:"read",token:"invalid"})).status,200);
assert.equal((await request("{}",{"content-length":"16385"})).status,413);
assert.equal((await request("{}",{"content-length":"invalid"})).status,400);
assert.equal((await request("x".repeat(16385),{"content-length":"2"})).status,413);
let cancelled=false;
const slow=new ReadableStream({cancel(){cancelled=true;}});
const pending=request(slow);
assert.equal(timers.size,1);
[...timers.values()][0]();
assert.equal((await pending).status,408);
assert.equal(cancelled,true,"Timed-out body must be cancelled");
assert.equal(slow.locked,false,"Reader must be released");
assert.equal(timers.size,0,"Request timers must be cleared");
const controller=new AbortController();
let aborted=false;
const stopped=new ReadableStream({cancel(){aborted=true;}});
const aborting=handle(new Request("https://test.invalid/gateway",{method:"POST",headers:{origin,"content-type":"application/json"},body:stopped,duplex:"half",signal:controller.signal}));
controller.abort();
assert.equal((await aborting).status,408);
assert.equal(aborted,true);
assert.equal(stopped.locked,false);
assert.equal(timers.size,0);
assert.equal(calls.length,0);
 let sender;const deferredBody=new ReadableStream({start(c){sender=c;}});
 const expired=request(deferredBody);now+=5001;
 sender.enqueue(new TextEncoder().encode(JSON.stringify({action:"read",token})));sender.close();
 assert.equal((await expired).status,408,"An expired body is rejected even if its timer has not run");
 assert.equal(calls.length,0);assert.equal(deferredBody.locked,false);assert.equal(timers.size,0);
for(const invalid of ["\u0000","\uD800","\uDC00"]){
 for(const body of [
  {action:"submit",token,statement:"A sufficiently long statement"+invalid},
  {action:"prove",email:"blocked@example.test",password:"Synthetic"+invalid},
  {action:"prove",email:"blocked"+invalid+"@example.test",password:"Synthetic"}
 ])assert.deepEqual(await (await post(body)).json(),{ok:false});
}
assert.deepEqual(await (await post({action:"submit",token,statement:" ".repeat(6001)+"A sufficiently long statement"})).json(),{ok:false});
assert.equal(calls.length,0,"Database-incompatible JSON strings must be blocked at the gateway before any RPC");
const credentials={action:"prove",email:"blocked@example.test",password:"SyntheticTestPassword!"};
assert.deepEqual(await (await post(credentials)).json(),{ok:false});
result={ok:true,token,notice:{reason:"Test",description:"Explanation",blocked_at:"2026-11-30T00:00:00Z",blocked_until:"2026-12-07T00:00:00Z",secret:"hidden"},access_token:"hidden"};
const proof=await post(credentials,{"content-type":"application/json; charset=utf-8"});
assert.equal(proof.headers.get("Cache-Control"),"no-store");
assert.deepEqual(await proof.json(),{ok:true,token,notice:{reason:"Test",description:"Explanation",blocked_at:"2026-11-30T00:00:00Z",blocked_until:"2026-12-07T00:00:00Z"}});
assert.equal(calls.at(-1).opts.redirect,"error");
assert.equal(calls.at(-1).url,"https://test.invalid/rest/v1/rpc/restriction_password_proof");
assert.deepEqual(JSON.parse(calls.at(-1).opts.body),{p_email:credentials.email,p_password:credentials.password});
const ticket={id:"00000000-0000-4000-8000-000000000001",status:"pending",statement:"Test appeal statement",response:null,created_at:"2026-12-01T00:00:00Z",reviewed_at:null};
result={ok:true,ticket:{...ticket,user_id:"hidden"},secret:"hidden"};
assert.deepEqual(await (await post({action:"read",token,user_id:"untrusted"})).json(),{ok:true,ticket});
assert.deepEqual(JSON.parse(calls.at(-1).opts.body),{p_token:token,p_statement:null,p_revoke:false});
assert.deepEqual(await (await post({action:"submit",token,statement:"  A sufficiently long statement  "})).json(),{ok:true,ticket});
assert.equal(JSON.parse(calls.at(-1).opts.body).p_statement,"A sufficiently long statement");
const unicode="A sufficiently long statement 🔥";
const encoded=new TextEncoder().encode(JSON.stringify({action:"submit",token,statement:unicode}));
const split=encoded.indexOf(240)+1;assert.ok(split>0);
const chunked=new ReadableStream({start(c){c.enqueue(encoded.slice(0,split));c.enqueue(encoded.slice(split));c.close();}});
assert.deepEqual(await (await request(chunked)).json(),{ok:true,ticket});
assert.equal(JSON.parse(calls.at(-1).opts.body).p_statement,unicode);
assert.equal(chunked.locked,false);
assert.equal(timers.size,0);
assert.deepEqual(await (await post({action:"revoke",token})).json(),{ok:true});
for(const invalid of ["\u0000","\uD800","\uDC00"]){
 result={ok:true,ticket:{...ticket,statement:ticket.statement+invalid}};
 assert.equal((await post({action:"read",token})).status,503);
 result={ok:true,ticket:{...ticket,status:"resolved",response:"Reviewed"+invalid}};
 assert.equal((await post({action:"read",token})).status,503);
}
const review={...ticket,status:"resolved",response:"Reviewed",reviewed_at:"2026-12-04T00:00:00Z"};
for(const malformed of [{...ticket,id:"wrong"},{...ticket,statement:"short"},{...ticket,created_at:"invalid"},{...ticket,response:"unexpected"},{...ticket,reviewed_at:review.reviewed_at},{...review,response:null},{...review,response:" "},{...review,reviewed_at:null},{...review,reviewed_at:"invalid"},{...review,reviewed_at:"2026-11-30T00:00:00Z"}]){
 result={ok:true,ticket:malformed};assert.equal((await post({action:"read",token})).status,503);
}
result={ok:true,ticket:{...review,created_at:"2026-12-04T00:00:00.123457Z",reviewed_at:"2026-12-04T00:00:00.123456Z"}};assert.equal((await post({action:"read",token})).status,503);
result={ok:true,ticket:review};assert.deepEqual(await (await post({action:"read",token})).json(),{ok:true,ticket:review});
result={ok:true,ticket:null};assert.deepEqual(await (await post({action:"read",token})).json(),{ok:true,ticket:null});assert.equal((await post({action:"submit",token,statement:unicode})).status,503);
result={ok:true,token,notice:{reason:"Test",description:"Explanation",blocked_at:"2026-12-07T00:00:00Z",blocked_until:"2026-11-30T00:00:00Z"}};
assert.equal((await post(credentials)).status,503);
console.log("VATRA restriction gateway: proof dates, UUID, appeal text limits and pending/terminal receipt contracts validated.");
result={ok:true,ticket:{status:"unexpected"}};
assert.equal((await post({action:"read",token})).status,503);
result={ok:true,ticket};
 const cancelledRequest=new AbortController();holdRPC=true;
 const pendingRPC=handle(new Request("https://test.invalid/gateway",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify({action:"submit",token,statement:unicode}),signal:cancelledRequest.signal}));
 await new Promise(resolve=>setImmediate(resolve));assert.equal(typeof finishRPC,"function");
 const transportSignal=calls.at(-1).opts.signal;assert.equal(transportSignal.aborted,false);
 cancelledRequest.abort();assert.equal(transportSignal.aborted,true,"Caller cancellation must propagate to RPC transport");
 let disposed=false;finishRPC(new Response(new ReadableStream({cancel(){disposed=true;}})));
 assert.equal((await pendingRPC).status,408);assert.equal(disposed,true,"Late RPC response body must be cancelled");
 const lateRPC=post({action:"read",token});await new Promise(resolve=>setImmediate(resolve));now+=10001;let lateBodyCancelled=false;
 finishRPC(new Response(new ReadableStream({cancel(){lateBodyCancelled=true;}})));
 assert.equal((await lateRPC).status,408,"Expired RPC response must not be parsed when the timer is delayed");assert.equal(lateBodyCancelled,true);
 holdRPC=false;assert.deepEqual(await (await post({action:"read",token})).json(),{ok:true,ticket});
 console.log("VATRA restriction gateway: absolute body deadline, RPC cancellation propagation, late receipt cleanup and recovery passed.");
 const abortReading=new AbortController();let cancelledReading=false;
 const stalledReceipt=new ReadableStream({cancel(){cancelledReading=true;}});
 overrideResponse=new Response(stalledReceipt);
 const inFlight=handle(new Request("https://test.invalid/gateway",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify({action:"read",token}),signal:abortReading.signal}));
 await new Promise(resolve=>setImmediate(resolve));assert.equal(stalledReceipt.locked,true);
 abortReading.abort();assert.equal((await inFlight).status,408);assert.equal(cancelledReading,true);assert.equal(stalledReceipt.locked,false);
 overrideResponse=null;
 let denied=false;
 overrideResponse=new Response(new ReadableStream({cancel(){denied=true;}}),{headers:{"content-length":"65537"}});
 assert.equal((await post({action:"read",token})).status,503);assert.equal(denied,true);
 let overflow=false;
 overrideResponse=new Response(new ReadableStream({start(c){c.enqueue(new Uint8Array(65537));},cancel(){overflow=true;}}),{headers:{"content-length":"2"}});
 assert.equal((await post({action:"read",token})).status,503);assert.equal(overflow,true);assert.equal(overrideResponse.body.locked,false);
 overrideResponse=new Response(new Uint8Array([255]));assert.equal((await post({action:"read",token})).status,503);
 const validResult={ok:true,ticket:{...ticket,statement:"🔥".repeat(3000),status:"resolved",response:"😀".repeat(3000),reviewed_at:"2026-12-04T00:00:00Z"}};
 const bytes=new TextEncoder().encode(JSON.stringify(validResult));const splitAt=bytes.indexOf(240)+1;
 overrideResponse=new Response(new ReadableStream({start(c){c.enqueue(bytes.slice(0,splitAt));c.enqueue(bytes.slice(splitAt));c.close();}}));
 assert.deepEqual(await (await post({action:"read",token})).json(),validResult);
 overrideResponse=null;
 for(const malformed of [null,[],{}, {ok:"false"}]){result=malformed;assert.equal((await post({action:"read",token})).status,503);}
 console.log("VATRA restriction gateway: oversized and malformed RPC receipts rejected, valid maximum Unicode ticket streamed safely.");

fail=true;
assert.equal((await post({action:"read",token})).status,503);
console.log("VATRA restriction gateway: mock transport, strict request parsing, redirect denial, scoped response and no real network.");
