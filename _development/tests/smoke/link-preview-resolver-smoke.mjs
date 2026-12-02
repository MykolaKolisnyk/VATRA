import assert from "node:assert/strict";
import {test} from "node:test";
import {validateRequest,publicIPv4,pinnedOptions,extractMetadata,resolveMetadata} from "../../supabase/functions/link-preview/resolver.mjs";
const url="https://example.com/news/story";
const html='<html><head><!-- <meta property="og:title" content="Fake"> --><script>var x="<meta property=og:title content=Fake>";</script><meta content="A &amp; B" property="og:title"><meta name="description" content="Actual description"><title>Fallback</title></head><body><meta property="og:title" content="Other"></body></html>';
test("untrusted URLs and non-public destinations are rejected",()=>{
 for(const bad of ["http://example.com/","https://127.0.0.1/","https://[::1]/","https://a.internal/","https://example.com:8443/","https://a:b@example.com/","https://example.com/?token=x","https://example.com/%69nvite/secret","https://example.com/%2569nvite/secret","https://example.com/a%2fprivate","https://example.com/#fragment"])assert.equal(validateRequest(bad),null,bad);
 for(const ip of ["127.0.0.1","10.0.0.1","172.16.0.1","192.168.0.1","169.254.169.254","100.64.0.1","192.0.2.1","198.18.0.1","198.51.100.1","203.0.113.1","224.0.0.1","240.0.0.1","::1","::ffff:8.8.8.8"])assert.equal(publicIPv4(ip),false,ip);
 assert.equal(publicIPv4("8.8.8.8"),true);
 const opts=pinnedOptions(validateRequest(url),"8.8.8.8");
 assert.equal(opts.hostname,"8.8.8.8");assert.equal(opts.servername,"example.com");assert.equal(opts.headers.Host,"example.com");assert.equal(opts.agent,false);assert.equal(opts.rejectUnauthorized,true);assert.equal(opts.headers.Authorization,undefined);assert.equal(opts.headers.Cookie,undefined);
 assert.throws(()=>pinnedOptions(validateRequest(url),"10.0.0.1"));
});
test("bounded metadata only; no raw HTML or remote image",()=>{
 assert.deepEqual(extractMetadata(html),{title:"A & B",description:"Actual description"});
 assert.deepEqual(extractMetadata('<head><title>Fallback &#x1f600;</title></head>'),{title:"Fallback 😀",description:""});
 assert.equal(extractMetadata('<body><meta property="og:title" content="Fake"></body>'),null);
 assert.equal(extractMetadata("x".repeat(262145)),null);
 assert.equal(extractMetadata('<head><meta property="og:title" content="'+ "a".repeat(1000)+'"></head>').title.length,200);
});
test("pin the validated IP, reject mixed DNS, suppress stale results",async()=>{
 let calls=0;
 const transport=async(target,ip)=>{calls++;assert.equal(target.href,url);assert.equal(ip,"8.8.8.8");return html;};
 assert.equal(await resolveMetadata(url,{lookup:async()=>["8.8.8.8","10.0.0.1"],transport}),null);
 assert.equal(calls,0);
 assert.deepEqual(await resolveMetadata(url,{lookup:async()=>["8.8.8.8"],transport}),{requestUrl:url,title:"A & B",description:"Actual description"});
 const c=new AbortController();let release;
 const pending=resolveMetadata(url,{lookup:()=>new Promise(r=>release=r),transport,signal:c.signal});
 c.abort();assert.equal(await pending,null);release(["8.8.8.8"]);await new Promise(r=>setImmediate(r));assert.equal(calls,1);
});

test("slow optional images cannot erase usable page metadata; caller abort remains final",async()=>{
 const lookup=async()=>["8.8.8.8"],transport=async()=>html;
 let imageSignal;
 const slow=({signal})=>new Promise(resolve=>{
  imageSignal=signal;
  const hold=setTimeout(()=>resolve(null),500);
  signal.addEventListener("abort",()=>{clearTimeout(hold);resolve(null);},{once:true});
 });
 // AbortSignal.timeout uses an unreferenced timer; the mock transport holds
 // a real timer until cancellation, as a network request would.
 const result=await resolveMetadata(url,{lookup,transport,timeoutMs:70,resolveImage:slow});
 assert.deepEqual(result,{requestUrl:url,title:"A & B",description:"Actual description"});
 assert.equal(imageSignal.aborted,true);
 const c=new AbortController();
 const cancelled=await resolveMetadata(url,{lookup,transport,signal:c.signal,resolveImage:async()=>{c.abort();return {thumbnail:"ignored"};}});
 assert.equal(cancelled,null);
 const failed=await resolveMetadata(url,{lookup,transport,resolveImage:async()=>{throw Error("Image failed");}});
 assert.equal(failed.title,"A & B");
});
