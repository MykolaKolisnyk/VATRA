import assert from 'node:assert/strict';
import {chromium} from "playwright";
const browser=await chromium.launch({headless:true});
try {
 {
  const page=await browser.newPage();
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/*",r=>r.request().url()==="http://127.0.0.1:49152/"?r.fulfill({contentType:"text/html",body:"<!doctype html><html><body></body></html>"}):r.abort());
  await page.goto("http://127.0.0.1:49152/");
  await page.addScriptTag({path:"assets/js/post-media.js"});
  const result=await page.evaluate(async()=>{
   const canvas=document.createElement("canvas");canvas.width=1200;canvas.height=800;
   const ctx=canvas.getContext("2d"),pixels=ctx.createImageData(1200,800);
   let seed=43;
   for(let i=0;i<pixels.data.length;i+=4){seed=(seed*1664525+1013904223)|0;pixels.data[i]=seed>>>24;pixels.data[i+1]=seed>>>16;pixels.data[i+2]=seed>>>8;pixels.data[i+3]=255;}
   ctx.putImageData(pixels,0,0);
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
   const file=new File([blob],"synthetic.png",{type:"image/png"});canvas.width=canvas.height=0;
   const uploads=[];const client={storage:{from:()=>({async upload(path,body){uploads.push({path,body});return {error:null};}})}};
   const api=window.VATRA_POST_MEDIA;
   const until=async check=>{const end=performance.now()+8000;while(!check()){if(performance.now()>end)throw Error("Native image operation stalled");await new Promise(r=>setTimeout(r,8));}};
   const original=window.createImageBitmap.bind(window);
   let closed=0;const originalClose=ImageBitmap.prototype.close;
   ImageBitmap.prototype.close=function(){closed++;return originalClose.call(this);};
   const receipt=await api.upload(client,7,file);
   const preview=uploads[1]?.body;
   const dimensions=preview?await original(preview):null;
   const success={size:file.size,previewBytes:preview?.size,previewType:preview?.type,width:dimensions?.width,height:dimensions?.height,hasPreview:!!receipt.preview_path,closed};
   dimensions?.close();
   uploads.length=0;closed=0;
   let release,lateBitmap;
   window.createImageBitmap=async f=>{lateBitmap=await original(f);return new Promise(resolve=>{release=()=>resolve(lateBitmap);});};
   const controller=new AbortController(),waiting=api.upload(client,7,file,{signal:controller.signal});
   await until(()=>release);
   controller.abort();const aborted=await waiting;
   release();await until(()=>lateBitmap.width===0);
   const canceled={uploads:uploads.length,hasPreview:!!aborted.preview_path,closed,widthAfterClose:lateBitmap.width};
   window.createImageBitmap=original;
   uploads.length=0;closed=0;
   const origToBlob=HTMLCanvasElement.prototype.toBlob;
   let releaseEncode,heldCanvas,encodeCalls=0;
   HTMLCanvasElement.prototype.toBlob=function(cb,...args){encodeCalls++;heldCanvas=this;origToBlob.call(this,b=>{releaseEncode=()=>cb(b);},...args);};
   const cancelEncode=new AbortController(),pending=api.upload(client,7,file,{signal:cancelEncode.signal});
   await until(()=>releaseEncode);
   cancelEncode.abort();const encoded=await pending;
   const canvasReleased={width:heldCanvas.width,height:heldCanvas.height};
   releaseEncode();await new Promise(r=>setTimeout(r,20));
   return {success,canceled,encoder:{hasPreview:!!encoded.preview_path,uploads:uploads.length,encodeCalls,closed,canvasReleased}};
  });
  assert.ok(result.success.size>256*1024);assert.equal(result.success.previewType,"image/webp");assert.ok(result.success.hasPreview&&result.success.previewBytes<=400*1024&&result.success.width<=960);assert.equal(result.success.closed,1);
  assert.deepEqual(result.canceled,{uploads:1,hasPreview:false,closed:1,widthAfterClose:0});
  assert.deepEqual(result.encoder,{hasPreview:false,uploads:1,encodeCalls:1,closed:1,canvasReleased:{width:0,height:0}});
  assert.deepEqual(errors,[]);console.log("VATRA native preview: WebP, late bitmap disposal and canvas interruption verified",JSON.stringify(result));await page.close();
 }
}finally{await browser.close();}
