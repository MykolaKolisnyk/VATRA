import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {chromium,firefox,webkit} from "playwright";
for(const engine of [chromium,firefox,webkit]){
 const browser=await engine.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:360,height:780}});
  await page.setContent('<html lang="uk"><body><textarea id="body"></textarea><main id="preview"></main></body></html>');
  await page.addScriptTag({path:"assets/js/link-preview.js"});
  await page.addStyleTag({path:"assets/css/link-preview.css"});
  await page.evaluate(()=>{
   window.requests=[];window.changes=[];
   window.mountPreview=VATRA_LINK_PREVIEW.mount(document.querySelector("#preview"),{
    input:document.querySelector("#body"),base:"https://vatra.example/feed",delay:0,
    resolve:async url=>{requests.push(url);return url.includes("fallback")?null:{requestUrl:url,title:"<img src=x onerror=alert(1)>",description:"Example description"};},
    onChange:(value,state)=>changes.push({value,state})
   });
  });
  const input=page.locator("#body"),card=page.locator(".ui-vatra-link-preview");
  assert.equal(await card.isVisible(),false);
  await input.fill("https://example.com/article?utm_source=one");
  await page.waitForFunction(()=>document.querySelector(".ui-vatra-link-preview").dataset.state==="ready");
  assert.equal(await page.locator(".vatra-link-preview-title").textContent(),"<img src=x onerror=alert(1)>");
  assert.equal(await card.locator("img,script").count(),0);
  assert.equal(await page.evaluate(()=>requests.length),1);
  await input.fill("https://example.com/article?utm_source=two");
  await page.waitForFunction(()=>mountPreview.getPreview()?.url.endsWith("two"));
  assert.equal(await page.evaluate(()=>requests.length),1);
  await page.locator(".vatra-link-preview-remove").click();
  assert.equal(await card.isVisible(),false);
  assert.equal(await input.inputValue(),"https://example.com/article?utm_source=two");
  assert.equal(await page.evaluate(()=>mountPreview.getPreview()),null);
  await input.fill("https://example.com/fallback");
  await page.waitForFunction(()=>document.querySelector(".ui-vatra-link-preview").dataset.state==="fallback");
  await page.locator(".vatra-link-preview-retry").click();
  await page.waitForFunction(()=>requests.length===3);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.evaluate(()=>mountPreview.dispose());
  assert.equal(await card.count(),0);
  await input.fill("https://example.com/after-dispose");
  assert.equal(await page.evaluate(()=>requests.length),3);
  await page.evaluate(()=>{
   const root=document.querySelector("#preview"),base="https://vatra.example/feed",body="https://example.com/article?utm_source=two";
   const preview={url:body,title:"<img src=x>",description:"Stored description",image:"https://example.com/pixel"};
   window.VATRA_EXTERNAL_LINKS={inspect:()=>({suspicious:true})};
   if(VATRA_LINK_PREVIEW.mountPublished(root,{preview,body,base}))throw Error("Suspicious preview rendered");
   window.VATRA_EXTERNAL_LINKS={inspect:()=>({suspicious:false})};
   VATRA_LINK_PREVIEW.mountPublished(root,{preview,body,base});
  });
  const published=page.locator("a.vatra-link-preview-published");
  assert.equal(await published.count(),1);
  assert.equal(await published.getAttribute("href"),"https://example.com/article?utm_source=two");
  assert.equal(await published.locator("img,script").count(),0);
  assert.equal(await published.locator(".vatra-link-preview-title").textContent(),"<img src=x>");
  assert.equal(await page.evaluate(()=>requests.length),3,"Published cards never refetch metadata");
  await page.evaluate(()=>{
   const root=document.querySelector("#preview"),input=document.querySelector("#body");
   window.localView=VATRA_LINK_PREVIEW.attachLocal(root,{input,base:"https://vatra.example/feed"});
  });
  await input.fill("https://example.com/news/story?utm_source=vatra");
  const local=page.locator("section.vatra-link-preview-local");
  assert.equal(await local.locator(".vatra-link-preview-title").textContent(),"example.com");
  assert.equal(await local.locator(".vatra-link-preview-description").textContent(),"/news/story");
  assert.equal(await local.locator("a,img").count(),0);
  await page.evaluate(()=>VATRA_LINK_PREVIEW.renderLocal(document.querySelector("#preview"),{body:"https://example.com/news/story?utm_source=vatra",base:"https://vatra.example/feed"}));
  assert.equal(await page.locator("a.vatra-link-preview-local").getAttribute("href"),"https://example.com/news/story?utm_source=vatra");
  await input.fill("https://example.com/reset-password/secret");
  assert.equal(await local.count(),0);
  await page.evaluate(()=>localView.dispose());
  assert.equal(await page.evaluate(()=>requests.length),3,"URL-only cards never fetch the external site");
  await page.evaluate(()=>{
   const root=document.querySelector("#preview"),input=document.querySelector("#body");
   window.VATRA_EXTERNAL_LINKS={inspect:()=>({suspicious:false})};
   window.composerPreview=VATRA_LINK_PREVIEW.mount(root,{input,base:"https://vatra.example/feed",guarded:true,remote:true,delay:0,resolve:async url=>{if(url.endsWith("/other"))await new Promise(resolve=>{window.finishOther=resolve;});return {requestUrl:url,title:url.endsWith("/other")?"Other title":"Real title",description:"Real description"};}});
  });
  await input.fill("https://example.com/story");
  await page.waitForFunction(()=>composerPreview.getSelection()?.title==="Real title");
  await page.locator(".vatra-link-preview-remove").click();
  assert.deepEqual(await page.evaluate(()=>composerPreview.getSelection()),{url:"https://example.com/story",dismissed:true});
  await input.fill("https://example.com/story?utm_source=changed");
  assert.deepEqual(await page.evaluate(()=>composerPreview.getSelection()),{url:"https://example.com/story?utm_source=changed",dismissed:true});
  await page.evaluate(()=>composerPreview.restore({url:document.querySelector("#body").value,title:"Saved title",description:"Saved description"}));
  assert.equal(await page.evaluate(()=>composerPreview.getSelection()?.title),"Saved title");
  await input.fill("https://example.com/other");
  await page.waitForFunction(()=>typeof finishOther==="function");
  assert.equal(await page.evaluate(()=>composerPreview.getSelection()),null);
  await page.evaluate(()=>finishOther());
  await page.waitForFunction(()=>composerPreview.getSelection()?.title==="Other title");
  assert.equal(await page.evaluate(()=>composerPreview.getSelection()?.url),"https://example.com/other");
  await page.evaluate(()=>composerPreview.dispose());
  const images=await page.evaluate(async()=>{
   const canvas=document.createElement("canvas");canvas.width=48;canvas.height=32;
   const ctx=canvas.getContext("2d");ctx.fillStyle="#245fa9";ctx.fillRect(0,0,48,32);ctx.fillStyle="#ffd100";ctx.fillRect(8,8,16,16);
   const result=[];
   for(const type of ["image/jpeg","image/webp"]){
    const uri=canvas.toDataURL(type);
    if(!uri.startsWith("data:"+type+";base64,")){result.push({type,supported:false});continue;}
    const normalized=await VATRA_LINK_PREVIEW.normalizeImage({requestUrl:"https://example.com/photo",title:"Photo",description:"",sourceImage:{type,bytes:uri.split(",")[1],width:48,height:32}},new AbortController().signal);
    const card=VATRA_LINK_PREVIEW.mountPublished(document.querySelector("#preview"),{preview:{url:"https://example.com/photo",title:normalized.title,description:normalized.description,thumbnail:normalized.thumbnail},body:"https://example.com/photo",base:"https://vatra.example/feed"});
    const img=card.querySelector("img");
    if(!img)throw Error("Thumbnail missing: "+type);
    await new Promise((resolve,reject)=>{
     const done=()=>{clearTimeout(timer);img.removeEventListener("load",loaded);img.removeEventListener("error",failed);};
     const loaded=()=>{done();resolve();},failed=()=>{done();reject(Error("Thumbnail failed to load: "+type));};
     const timer=setTimeout(()=>{done();reject(Error("Thumbnail load deadline: "+type));},5000);
     img.addEventListener("load",loaded,{once:true});img.addEventListener("error",failed,{once:true});
     if(img.complete){if(img.naturalWidth)loaded();else failed();}
    });
    result.push({type,supported:true,thumbnail:!!normalized.thumbnail,source:!!normalized.sourceImage,src:img?.getAttribute("src")?.startsWith("data:image/png;base64,"),size:normalized.thumbnail?.length,width:img?.naturalWidth,height:img?.naturalHeight});
   }
   const uri=canvas.toDataURL("image/jpeg"),original=window.createImageBitmap;
   try{
    window.createImageBitmap=async()=>{throw Error("Synthetic native bitmap failure");};
    const fallback=await VATRA_LINK_PREVIEW.normalizeImage({title:"Fallback",description:"",sourceImage:{type:"image/jpeg",bytes:uri.split(",")[1],width:48,height:32}},new AbortController().signal);
    if(!fallback.thumbnail||fallback.sourceImage)throw Error("HTML image decoder fallback failed");
   }finally{window.createImageBitmap=original;}
   return result;
  });
  assert.ok(images.find(x=>x.type==="image/jpeg").supported);
  if(engine===chromium)assert.ok(images.find(x=>x.type==="image/webp").supported);
  for(const image of images.filter(x=>x.supported)){
   assert.equal(image.thumbnail,true,image.type);assert.equal(image.source,false);assert.equal(image.src,true);
   assert.ok(image.size<=10924);assert.equal(image.width,48);assert.equal(image.height,32);
  }
  assert.equal(await page.evaluate(()=>VATRA_LINK_PREVIEW.thumbnail("https://example.com/track.png")),null);
  const previewSource=await readFile("assets/js/link-preview.js","utf8");
  let releaseScript,requested;
  const requestedScript=new Promise(resolve=>{requested=resolve;});
  const scriptGate=new Promise(resolve=>{releaseScript=resolve;});
  await page.route("https://vatra.example/**",async route=>{
   const path=new URL(route.request().url()).pathname;
   if(path.endsWith("/link-preview.js")){requested();await scriptGate;return route.fulfill({contentType:"application/javascript",body:previewSource});}
   if(path.endsWith("/link-preview.css"))return route.fulfill({contentType:"text/css",body:""});
   return route.fulfill({contentType:"text/html",body:'<!doctype html><html><body><dialog id="d"><textarea id="body"></textarea><main id="preview"></main></dialog></body></html>'});
  });
  await page.goto("https://vatra.example/feed");
  await page.evaluate(()=>{window.VATRA_EXTERNAL_LINKS={inspect:()=>({suspicious:false})};});
  await page.addScriptTag({path:"assets/js/feature-loader.js"});
  await page.evaluate(()=>{
   const dialog=document.querySelector("#d"),input=document.querySelector("#body");
   dialog.showModal();input.value="https://example.com/draft";
   window.draftBinding=VATRA_FEATURES.bindLinkComposer(document.querySelector("#preview"),{input,dialog,locale:"uk"});
   draftBinding.restore({url:input.value,title:"Stored title",description:"Stored description"});
   window.firstSelection=draftBinding.settleSelection();
  });
  await Promise.race([requestedScript,new Promise((_,reject)=>setTimeout(()=>reject(Error("Preview script not requested")),5000))]);
  releaseScript();
  const retained=await page.evaluate(async()=>{
   const first=await firstSelection,dialog=document.querySelector("#d"),input=document.querySelector("#body");
   dialog.close();dialog.showModal();draftBinding.refresh();
   const second=await draftBinding.settleSelection();
   input.value="https://example.com/new";input.dispatchEvent(new Event("input"));
   const changed=await draftBinding.settleSelection();draftBinding.dispose();
   return {first,second,changed};
  });
  assert.equal(retained.first?.title,"Stored title");assert.equal(retained.second?.title,"Stored title");assert.equal(retained.changed,null);
 }finally{await browser.close();}
}
console.log("VATRA link preview UI: three engines, sanitized text, cache, dismiss, retry and teardown");
