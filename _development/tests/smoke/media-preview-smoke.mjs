/* Regression checks for VATRA's optional WebP preview generation.
   Offline browser/API stand-ins: no user data, network requests or Storage writes. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source=readFileSync(new URL("../../../assets/js/post-media.js",import.meta.url),"utf8");
function setup({small=false,decodeFails=false,noFallback=false,previewUploadFails=false,stallBitmap=false,encodeFails=false,contextUnavailable=false,stallFallback=false,stallEncode=false,stallUpload=false,originalFails=false}={}){
 const uploads=[],attempts=[],releases=[],canvases=[];
 let count=0,bitmapClosed=0,timerId=0,finishBitmap,finishFallback,finishEncode,finishUpload,now=1000;
 const timers=new Map();
 const document={
  documentElement:{lang:"uk"},
  createElement(tag){
   assert.equal(tag,"canvas");
   const canvas={
    width:0,height:0,
    getContext(type){
     assert.equal(type,"2d");
     return contextUnavailable?null:{drawImage:()=>{}};
    },
    toBlob(resolve,type,quality){
     assert.equal(type,"image/webp");
     attempts.push({width:this.width,height:this.height,quality});
     if(encodeFails)throw Error("Encoder unavailable");
     const bytes=this.width>=900?500000:Math.max(20000,Math.round(this.width*140));
     const result=()=>resolve(new Blob([new Uint8Array(bytes)],{type}));
     if(stallEncode){finishEncode=result;return;}result();
    }
   };
   canvases.push(canvas);return canvas;
  }
 };
 class FallbackImage{
  naturalWidth=1800;naturalHeight=1200;
  decode(){return stallFallback?new Promise(resolve=>{finishFallback=resolve;}):Promise.resolve();}
  removeAttribute(name){assert.equal(name,"src");this.src="";}
 }
 const context={
  window:new EventTarget(),
  document,
  URL:{createObjectURL:()=>{releases.push("created");return "blob:preview";},
       revokeObjectURL:()=>releases.push("revoked")},
  Blob,AbortController,Date:{now:()=>now},
  setTimeout(callback,delay){assert.equal(delay,10000);const id=++timerId;timers.set(id,callback);return id;},
  clearTimeout(id){timers.delete(id);},
  crypto:{randomUUID:()=>`00000000-0000-4000-8000-${String(++count).padStart(12,"0")}`},
  createImageBitmap:stallBitmap?()=>new Promise(resolve=>{finishBitmap=()=>resolve({width:1800,height:1200,close:()=>{bitmapClosed++;}});}):decodeFails?async()=>{throw Error("bitmap unavailable");}:async()=>({
   width:1800,height:1200,close:()=>{bitmapClosed++;}
  }),
  ...(noFallback?{}:{Image:FallbackImage})
 };
 runInNewContext(source,context,{filename:"post-media.js"});
 const client={storage:{from:bucket=>({upload:async(path,file,options)=>{
  uploads.push({bucket,path,size:file.size,contentType:options.contentType});
  if(path.endsWith(".png")){
   if(originalFails)return {error:{message:"original offline"}};
   if(stallUpload)return new Promise(resolve=>{finishUpload=()=>resolve({error:null});});
  }
  return {error:previewUploadFails&&path.endsWith(".webp")?{message:"preview offline"}:null};
 }})}};
 return {
  upload:(file,options)=>context.window.VATRA_POST_MEDIA.upload(client,"1",file,options),
  finishBitmap:()=>finishBitmap(),finishFallback:()=>finishFallback(),finishEncode:()=>finishEncode(),finishUpload:()=>finishUpload(),timers,expireTimers:()=>{for(const callback of [...timers.values()])callback();},
  advance:ms=>{now+=ms;},uploads,attempts,releases,canvases,closed:()=>bitmapClosed
 };
}
{
 const case1=setup();
 const post=await case1.upload({type:"image/png",size:3_000_000});
 assert.equal(post.media_kind,"image");
 assert.match(post.media_path,/\.png$/);
 assert.match(post.preview_path,/\.webp$/);
 assert.equal(case1.uploads.length,2);
 assert.equal(case1.uploads[0].size,3_000_000);
 assert.equal(case1.uploads[1].contentType,"image/webp");
 assert.ok(case1.uploads[1].size<400*1024);
 assert.equal(case1.attempts.length,2,"Retry a smaller dimension when 960px is too big");
 assert.equal(case1.closed(),1,"Close decoded image bitmap");
 assert.equal(case1.timers.size,0,"Clear preview wait timer after success");
 assert.equal(case1.canvases.length,1,"Reuse one canvas for adaptive size retries");
 assert.equal(case1.canvases[0].width,0,"Release canvas backing store after success");
 assert.equal(case1.canvases[0].height,0);
}
{
 const small=setup({small:true});
 const post=await small.upload({type:"image/png",size:65_000});
 assert.equal(post.preview_path,undefined);
 assert.equal(small.uploads.length,1,"Skip redundant small-file previews");
 assert.equal(small.attempts.length,0);
}
{
 const fallback=setup({decodeFails:true});
 const post=await fallback.upload({type:"image/png",size:2_000_000});
 assert.match(post.preview_path,/\.webp$/);
 assert.deepEqual(fallback.releases,["created","revoked"],"Release object URL");
}
{
 const failed=setup({previewUploadFails:true});
 const post=await failed.upload({type:"image/png",size:3_000_000});
 assert.match(post.media_path,/\.png$/);
 assert.equal(post.preview_path,undefined,"Original remains usable if optional preview fails");
 assert.equal(failed.uploads.length,2);
}
{
 const unavailable=setup({decodeFails:true,noFallback:true});
 const post=await unavailable.upload({type:"image/png",size:1_000_000});
 assert.match(post.media_path,/\.png$/);
 assert.equal(post.preview_path,undefined);
 assert.equal(unavailable.uploads.length,1);
}
for(const options of [{encodeFails:true},{contextUnavailable:true}]){
 const failed=setup(options);
 const post=await failed.upload({type:"image/png",size:3_000_000});
 assert.equal(post.preview_path,undefined,"A preview failure must leave the original usable");
 assert.equal(failed.uploads.length,1);
 assert.equal(failed.canvases.length,1);
 assert.equal(failed.canvases[0].width,0);
 assert.equal(failed.canvases[0].height,0);
 assert.equal(failed.closed(),1,"Release the decoded bitmap even when encoding is unavailable");
 assert.equal(failed.attempts.length,options.encodeFails?4:0);
}
for(const cancel of [false,true]){
 const stalled=setup({stallBitmap:true});
 const controller=new AbortController();
 const pending=stalled.upload({type:"image/png",size:3_000_000},{signal:controller.signal});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(stalled.timers.size,1,"Bound the wait even if decoding stalls");
 if(cancel)controller.abort();else stalled.expireTimers();
 const post=await pending;
 assert.match(post.media_path,/\.png$/);
 assert.equal(post.preview_path,undefined);
 assert.equal(stalled.uploads.length,1,"Never upload a late preview");
 assert.equal(stalled.timers.size,0,"Clear timer on timeout or cancellation");
 stalled.finishBitmap();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(stalled.closed(),1,"Release the decoded bitmap after late completion");
 assert.equal(stalled.attempts.length,0,"Cancelled decode must not start encoding");
 assert.equal(stalled.uploads.length,1);
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
{
 const stalled=setup({decodeFails:true,stallFallback:true});
 const pending=stalled.upload({type:"image/png",size:3_000_000});
 await flush();
 assert.deepEqual(stalled.releases,["created"]);
 stalled.expireTimers();const receipt=await pending;await flush();
 assert.equal(receipt.preview_path,undefined);
 assert.deepEqual(stalled.releases,["created","revoked"],"Revoke URL before a stalled fallback completes");
 stalled.finishFallback();await flush();
 assert.equal(stalled.attempts.length,0);
 assert.equal(stalled.timers.size,0);
}
for(const cancel of [false,true]){
 const stalled=setup({stallEncode:true});
 const controller=new AbortController();
 const pending=stalled.upload({type:"image/png",size:3_000_000},{signal:controller.signal});
 await flush();assert.equal(stalled.attempts.length,1);
 if(cancel)controller.abort();else stalled.expireTimers();
 const receipt=await pending;await flush();
 assert.equal(receipt.preview_path,undefined);
 assert.equal(stalled.closed(),1,"Close bitmap before stalled encoder returns");
 assert.equal(stalled.canvases[0].width,0,"Release canvas backing store on interruption");
 assert.equal(stalled.canvases[0].height,0);
 stalled.finishEncode();await flush();assert.equal(stalled.attempts.length,1);
 assert.equal(stalled.uploads.length,1);assert.equal(stalled.timers.size,0);
}
{
 const stalled=setup({stallBitmap:true,originalFails:true});
 await assert.rejects(stalled.upload({type:"image/png",size:3_000_000}));await flush();
 assert.equal(stalled.timers.size,0,"Failed original must stop optional work");
 stalled.finishBitmap();await flush();
 assert.equal(stalled.closed(),1);assert.equal(stalled.attempts.length,0);
}
{
 const stalled=setup({stallBitmap:true,stallUpload:true});
 const pending=stalled.upload({type:"image/png",size:3_000_000});
 await flush();assert.equal(stalled.timers.size,1,"Deadline begins while original upload is pending");
 stalled.expireTimers();await flush();stalled.finishBitmap();await flush();
 assert.equal(stalled.attempts.length,0);assert.equal(stalled.closed(),1);
 assert.equal(stalled.timers.size,0);
 stalled.finishUpload();const receipt=await pending;
 assert.equal(receipt.preview_path,undefined);assert.equal(stalled.uploads.length,1);
}
for(const phase of ["bitmap","encode","fallback"]){
 const stalled=setup(phase==="bitmap"?{stallBitmap:true}:phase==="encode"?{stallEncode:true}:{decodeFails:true,stallFallback:true});
 const pending=stalled.upload({type:"image/png",size:3_000_000});await flush();stalled.advance(10001);
 if(phase==="bitmap")stalled.finishBitmap();else if(phase==="encode")stalled.finishEncode();else stalled.finishFallback();
 const receipt=await pending;await flush();
 assert.equal(receipt.preview_path,undefined,"Expired preview may not become an attachment even with delayed timers");
 assert.equal(stalled.uploads.length,1);assert.equal(stalled.attempts.length,phase==="encode"?1:0);assert.equal(stalled.timers.size,0);
 if(phase!=="fallback")assert.equal(stalled.closed(),1);else assert.deepEqual(stalled.releases,["created","revoked"]);
}
console.log("VATRA adaptive WebP media preview checks: OK");
