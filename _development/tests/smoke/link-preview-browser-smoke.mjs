import assert from "node:assert/strict";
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
   window.composerPreview=VATRA_LINK_PREVIEW.mount(root,{input,base:"https://vatra.example/feed",guarded:true,remote:true,delay:0,resolve:async url=>({requestUrl:url,title:"Real title",description:"Real description"})});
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
  assert.equal(await page.evaluate(()=>composerPreview.getSelection()),null);
  await page.evaluate(()=>composerPreview.dispose());
 }finally{await browser.close();}
}
console.log("VATRA link preview UI: three engines, sanitized text, cache, dismiss, retry and teardown");
