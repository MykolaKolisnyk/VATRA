import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const source=readFileSync("_development/supabase/functions/vatra-restriction-access/index.ts","utf8")
 .replace("data:unknown","data").replace("let rpc:string,body:Record<string,unknown>;","let rpc,body;");
let handle, result={ok:false}, fail=false;
const calls=[];
vm.runInNewContext(source,{
 Deno:{serve(fn){handle=fn},env:{get(k){return k==="SUPABASE_URL"?"https://test.invalid":"synthetic-secret"}}},
 Response,TextDecoder,TextEncoder,AbortSignal,
 fetch:async(url,opts)=>{calls.push({url,opts});if(fail)throw Error("redirect");return new Response(JSON.stringify(result))}
});
const origin="https://mykolakolisnyk.github.io",token="a".repeat(64);
const request=(body,headers={},method="POST")=>handle(new Request("https://test.invalid/gateway",{method,headers:{origin,"content-type":"application/json",...headers},...(method==="POST"?{body}: {})}));
const post=async(body,headers)=>request(JSON.stringify(body),headers);
assert.equal((await request("{}",{origin:"https://other.invalid"})).status,403);
assert.equal((await request("",{},"OPTIONS")).status,204);
assert.equal((await request("",{},"GET")).status,405);
assert.equal((await request("{}",{"content-type":"application/json-invalid"})).status,415);
assert.equal((await request("[]")).status,400);
assert.equal((await request("x".repeat(16385))).status,413);
assert.equal((await request(new Uint8Array([255]))).status,200);
assert.equal((await post({action:"read",token:"invalid"})).status,200);
assert.equal(calls.length,0);
const credentials={action:"prove",email:"blocked@example.test",password:"SyntheticTestPassword!"};
assert.deepEqual(await (await post(credentials)).json(),{ok:false});
result={ok:true,token,notice:{reason:"Test",description:"Explanation",blocked_at:"2026-11-30T00:00:00Z",blocked_until:"2026-12-07T00:00:00Z",secret:"hidden"},access_token:"hidden"};
const proof=await post(credentials,{"content-type":"application/json; charset=utf-8"});
assert.equal(proof.headers.get("Cache-Control"),"no-store");
assert.deepEqual(await proof.json(),{ok:true,token,notice:{reason:"Test",description:"Explanation",blocked_at:"2026-11-30T00:00:00Z",blocked_until:"2026-12-07T00:00:00Z"}});
assert.equal(calls.at(-1).opts.redirect,"error");
assert.equal(calls.at(-1).url,"https://test.invalid/rest/v1/rpc/restriction_password_proof");
assert.deepEqual(JSON.parse(calls.at(-1).opts.body),{p_email:credentials.email,p_password:credentials.password});
const ticket={id:"ticket",status:"pending",statement:"Test appeal statement",response:null,created_at:"2026-12-01T00:00:00Z",reviewed_at:null};
result={ok:true,ticket:{...ticket,user_id:"hidden"},secret:"hidden"};
assert.deepEqual(await (await post({action:"read",token,user_id:"untrusted"})).json(),{ok:true,ticket});
assert.deepEqual(JSON.parse(calls.at(-1).opts.body),{p_token:token,p_statement:null,p_revoke:false});
assert.deepEqual(await (await post({action:"submit",token,statement:"  A sufficiently long statement  "})).json(),{ok:true,ticket});
assert.equal(JSON.parse(calls.at(-1).opts.body).p_statement,"A sufficiently long statement");
assert.deepEqual(await (await post({action:"revoke",token})).json(),{ok:true});
result={ok:true,ticket:{status:"unexpected"}};
assert.equal((await post({action:"read",token})).status,503);
fail=true;
assert.deepEqual(await (await post({action:"read",token})).json(),{ok:false});
console.log("VATRA restriction gateway: mock transport, strict request parsing, redirect denial, scoped response and no real network.");
