/* Browser regression checks for VATRA: run with playwright installed (CI only). */
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile,mkdir} from "node:fs/promises";
import {resolve,sep} from "node:path";
import {chromium,firefox,webkit} from "playwright";

const basePath="/VATRA/";
const root=process.cwd();
const swSource=await readFile(resolve(root,"sw.js"),"utf8");
const currentCache=swSource.match(/const CACHE="([^"]+)"/)?.[1];
assert.ok(currentCache,"Service Worker cache version missing");
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".mjs":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json; charset=utf-8",".svg":"image/svg+xml",".png":"image/png",".webp":"image/webp",".ttf":"font/ttf",".xml":"application/xml"};
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,"http://localhost");
  if(!url.pathname.startsWith(basePath)){res.writeHead(404).end();return;}
  let name=decodeURIComponent(url.pathname.slice(basePath.length))||"index.html";
  if(name.endsWith("/"))name+="index.html";
  // Match GitHub Pages' extensionless HTML paths in local browser tests.
  if(!name.split("/").at(-1).includes("."))name+=".html";
  const file=resolve(root,name);
  if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403).end();return;}
  const body=await readFile(file);
  const extension=name.slice(name.lastIndexOf("."));
  res.writeHead(200,{"Content-Type":mime[extension]||"application/octet-stream"});
  res.end(body);
 }catch(error){
  const missingPath=new URL(req.url,"http://localhost").pathname;
  if(error?.code==="ENOENT"&&missingPath.startsWith(basePath)&&!missingPath.startsWith(basePath+"assets/")&&(/^\/VATRA\/(?:id|club)[1-9][0-9]{0,18}$/.test(missingPath)||req.headers.accept?.includes("text/html"))){
   res.writeHead(404,{"Content-Type":mime[".html"]});
   res.end(await readFile(resolve(root,"404.html")));
  }else res.writeHead(404).end("Not found");
 }
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const base="http://127.0.0.1:"+server.address().port+basePath;
let browser;
try{
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({locale:"uk-UA",serviceWorkers:"block"});
 // Browser gallery fixtures must never request the live Supabase Storage API.
 // In this context, respond to the fictional signed image with an in-memory PNG;
 // fail closed for any other unexpected requests to the production project.
 await context.route("https://cxrcycxrlkufozomsxcs.supabase.co/**",route=>{
  const pathname=new URL(route.request().url()).pathname;
  if(pathname==="/storage/v1/object/sign/example")
   return route.fulfill({status:200,contentType:"image/png",
    body:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXNcAAAAASUVORK5CYII=","base64")});
  return route.abort("blockedbyclient");
 });
 await context.route(url=>url.pathname.endsWith("/assets/js/host.js"),route=>route.fulfill({status:200,contentType:"text/javascript",body:"window.VATRA_HOST_ALLOWED=true;"}));
 // Do not contact Supabase during purely visual tests or create real accounts.
 await context.route("**/cdn.jsdelivr.net/**",route=>route.fulfill({status:200,contentType:"text/javascript",body:"window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:null},error:null})}})};"}));
 const waitReady=page=>page.waitForFunction(()=>document.body?.dataset.authReady==="true",null,{timeout:12000});

 // Compare the actual CSS of photo viewer menus and ordinary post menus.
 const photoMenuProbe=await context.newPage();
 try{
  await photoMenuProbe.setContent('<body class="feed-page profile-page"><div class="ui-vatra-post-media-footer-001"><details open class="vatra-post-owner-menu"><summary>More</summary><div id="post-photo-menu" class="vatra-post-owner-panel"><button class="vatra-post-owner-action">Photo editor</button><button class="vatra-post-owner-action">Open original</button></div></details></div><div class="ui-profile-photo-footer-actions-001"><div id="profile-photo-menu" class="ui-profile-photo-footer-menu-001 is-open"><button>Photo editor</button></div></div><details open class="ui-vatra-album-photo-menu-001"><summary class="vatra-album-photo-menu-trigger-001">More</summary><div id="album-photo-menu" class="ui-vatra-album-photo-menu-items-001"><button class="vatra-album-photo-menu-item-001">Photo editor</button><button class="vatra-album-photo-menu-item-001">Open original</button></div></details><details open class="vatra-post-owner-menu"><summary>More</summary><div id="normal-post-menu" class="vatra-post-owner-panel"><button class="vatra-post-owner-action">Edit post</button></div></details></body>');
  for(const path of ["assets/css/base.css","assets/css/feed.css","assets/css/profile.css","assets/css/photo-albums.css"])await photoMenuProbe.addStyleTag({path});
  const palette=await photoMenuProbe.evaluate(()=>{
   const colors=id=>{const el=document.getElementById(id),style=getComputedStyle(el);return {background:style.backgroundColor,border:style.borderTopColor,color:getComputedStyle(el.querySelector("button")).color};};
   return {post:colors("post-photo-menu"),profile:colors("profile-photo-menu"),album:colors("album-photo-menu"),ordinary:colors("normal-post-menu")};
  });
  assert.deepEqual(palette.post,palette.profile,"Post and profile photo viewer menus must use the same dark palette");
  assert.deepEqual(palette.album,palette.profile,"Album photo viewer uses the same dark palette");
  assert.equal(palette.post.background,"rgb(49, 51, 56)");
  assert.equal(palette.post.color,"rgb(245, 245, 245)");
  assert.equal(palette.ordinary.background,"rgb(255, 255, 255)","Ordinary post menus stay light");
  assert.equal(palette.ordinary.color,"rgb(67, 88, 117)");
 }finally{await photoMenuProbe.close();}

 const headerProbe=await context.newPage();
 try{
  const pages=["feed","profile","friends","communities","club","clips","marketplace","gifts","notifications","settings","vatra-id"];
  let canonicalMarkup=null;
  for(const width of [1440,768,390]){
   await headerProbe.setViewportSize({width,height:900});
   let baseline=null;
   for(const name of pages){
    const source=await readFile(name+".html","utf8");
    const body=source.match(/<body[^>]*>/)?.[0],header=source.match(/<header class="feed-header[^"]*"[^>]*>[\s\S]*?<\/header>/)?.[0];
    assert.ok(body&&header,name+" has the real shared header");
    const normalized=header.replace(/ social-top-(active|pending)\b/g,"").replace(/ aria-current="page"/g,"").replace(/>\s+</g,"><").trim();
    if(canonicalMarkup===null)canonicalMarkup=normalized;else assert.equal(normalized,canonicalMarkup,name+" must have exactly the shared header markup");
    const links=Array.from(source.matchAll(/href="(assets\/css\/[^"?]+\.css)(?:\?[^"]*)?"/g),m=>'<link rel="stylesheet" href="'+base+m[1]+'">').join("");
    await headerProbe.setContent('<!doctype html><html lang="uk"><head>'+links+'<style>html{scrollbar-gutter:auto!important;overflow-y:scroll!important}.feed-header,.feed-header *,.feed-header *::before,.feed-header *::after{transition:none!important;animation:none!important}</style></head>'+body+'<div class="feed-app">'+header+'<main style="min-height:1500px;background:#e2e8f0"></main></div></body></html>',{waitUntil:"load"});
    await headerProbe.evaluate(async()=>{await document.fonts.ready;for(const node of document.querySelectorAll(".social-top-link")){node.classList.remove("social-top-active");node.classList.toggle("social-top-pending",node.hasAttribute("data-vatra-coming-soon"));node.removeAttribute("aria-current");}});
    const value=await headerProbe.evaluate(()=>{
     const h=document.querySelector(".feed-header"),s=getComputedStyle(h),r=h.getBoundingClientRect(),inner=h.querySelector(".feed-header-inner").getBoundingClientRect();
     const app=document.querySelector(".feed-app").getBoundingClientRect(),body=document.body.getBoundingClientRect();
     const components=[...h.querySelectorAll(".feed-header-brand,.feed-search-form,.feed-search-input,.social-top-link,.feed-header-controls,.feed-header-icon-button,.feed-account-toggle,.feed-header-avatar")].map(el=>{const c=getComputedStyle(el),b=el.getBoundingClientRect();return {x:Math.round(b.x),y:Math.round(b.y),width:Math.round(b.width),height:Math.round(b.height),display:c.display,color:c.color,background:c.backgroundColor,shadow:c.boxShadow,border:c.border,radius:c.borderRadius,font:c.font};});
     return {height:r.height,width:r.width,innerHeight:inner.height,components,background:s.backgroundColor,shadow:s.boxShadow,border:s.borderBottom,position:s.position,filter:s.backdropFilter,radius:s.borderRadius,fullWidth:Math.abs(r.left-app.left)<1&&Math.abs(r.right-app.right)<1&&Math.abs(app.left-body.left)<1&&Math.abs(app.right-body.right)<1};
    });
    assert.equal(value.background,"rgb(255, 255, 255)");assert.equal(value.filter,"none");
    assert.equal(value.fullWidth,true,name+" header must fill its page width at "+width+"px");
    if(!baseline)baseline=value;else assert.deepEqual(value,baseline,"Shared header differs on "+name+" at "+width+"px");
   }
  }
  console.log("VATRA shared header: eleven sections, identical responsive height, opaque background, border and shadow verified.");
 }finally{await headerProbe.close();}


 // Simulate a constrained mobile network using the real media runtime and mock Storage only.
 const weakMediaPage=await context.newPage();
 try{
  await weakMediaPage.setViewportSize({width:390,height:700});
  await weakMediaPage.setContent('<!doctype html><html lang="uk"><body style="margin:0">'+
   '<main style="padding-top:2200px"><article id="weak-first" style="height:250px"></article>'+
   '<div style="height:2400px"></div><article id="weak-second" style="height:250px"></article></main></body></html>');
  await weakMediaPage.addScriptTag({url:base+"assets/js/post-media.js"});
  const cdp=await context.newCDPSession(weakMediaPage);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions",{offline:false,latency:400,downloadThroughput:50000,uploadThroughput:25000,connectionType:"cellular3g"});
  await weakMediaPage.evaluate(async()=>{
   Object.defineProperty(navigator,"connection",{configurable:true,value:{effectiveType:"3g",saveData:true}});
   window.__weakMediaSigned=[];
   const client={storage:{from:()=>({async createSignedUrl(path){
    window.__weakMediaSigned.push(path);
    return {data:{signedUrl:"https://cxrcycxrlkufozomsxcs.supabase.co/storage/v1/object/sign/example"},error:null};
   }})}};
   for(const [id,index] of [["weak-first",1],["weak-second",2]]){
    const host=document.getElementById(id);
    await window.VATRA_POST_MEDIA.mount(client,{author_vatra_id:"12",media_kind:"image",
     media_path:"12/posts/00000000-0000-4000-8000-00000000000"+index+".jpg"},host);
    host.querySelector(".feed-post-media").style.height="200px";
   }
  });
  await weakMediaPage.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))));
  assert.deepEqual(await weakMediaPage.evaluate(()=>window.__weakMediaSigned),[],"Constrained connection must not sign offscreen photos");
  await weakMediaPage.locator("#weak-first").scrollIntoViewIfNeeded();
  await weakMediaPage.waitForFunction(()=>document.querySelector("#weak-first .feed-post-media")?.classList.contains("is-ready-media"),null,{timeout:15000});
  assert.deepEqual(await weakMediaPage.evaluate(()=>window.__weakMediaSigned),["12/posts/00000000-0000-4000-8000-000000000001.jpg"],"Only visible first photo may request a signed URL");
  await weakMediaPage.locator("#weak-second").scrollIntoViewIfNeeded();
  await weakMediaPage.waitForFunction(()=>document.querySelector("#weak-second .feed-post-media")?.classList.contains("is-ready-media"),null,{timeout:15000});
  assert.deepEqual(await weakMediaPage.evaluate(()=>window.__weakMediaSigned),["12/posts/00000000-0000-4000-8000-000000000001.jpg","12/posts/00000000-0000-4000-8000-000000000002.jpg"]);
  await cdp.detach();
  console.log("VATRA weak network browser: 400 ms latency, 400 kbit/s download, no offscreen signing and visible photo recovery passed.");
 }finally{await weakMediaPage.close();}

 // Real settings runtime with an isolated account fixture; no production writes.
 const accountDesign=await context.newPage();
 try{
  await accountDesign.setViewportSize({width:1440,height:900});
  await accountDesign.route("**/VATRA/design-probe",route=>route.fulfill({contentType:"text/html",body:
   '<!doctype html><html lang="uk"><head>'+
   ["base","feed","core","form-select","settings"].map(name=>'<link rel="stylesheet" href="'+base+'assets/css/'+name+'.css">').join("")+
   '</head><body class="vatra-section-page" data-page="vatra-id"><main class="ui-vatra-section-main-001"><h1 id="design-title"></h1><p id="design-subtitle"></p><div id="design-content"></div></main></body></html>'}));
  await accountDesign.goto(base+"design-probe#personal");
  await accountDesign.evaluate(()=>{
   window.__designWrites=[];window.__designMessage="";window.__fixtureBlocks=[];window.__fixtureSessions=[{current_session:true,session_count:1,session_id:"00000000-0000-4000-8000-000000000001",browser_agent:"Chrome Windows"}];window.__fixtureRevokeAllowed=false;window.__fixtureRevokeCalls=[];
   const make=(tag,cls,text)=>{const element=document.createElement(tag);element.className=cls;if(text!==undefined)element.textContent=text;return element;};
   const btn=(label,cls,fn)=>{const b=make("button",cls,label);b.type="button";b.onclick=fn;return b;};
   const card=cls=>make("section","ui-vatra-section-card-001 "+cls);
   const field=(form,key,label,type,max,required)=>{
    const wrap=make("div","ui-vatra-section-field-"+key),caption=make("label","vatra-section-label-"+key,label),input=make("input","ui-vatra-section-input-"+key);
    input.type=type;input.id="vatra-section-"+key;input.maxLength=max;input.required=required;caption.htmlFor=input.id;wrap.append(caption,input);form.append(wrap);return input;
   };
   const sectionIcon=()=>{const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.setAttribute("viewBox","0 0 24 24");return svg;};
   const link=(label,href,cls)=>{const a=make("a",cls,label);a.href=href;return a;};
   const user={id:"fixture",email:"fixture@example.test",user_metadata:{first_name:"Тест",last_name:"VATRA",birthdate:"2000-05-12",gender:"male"}};
   const client={from(table){
    let change,selection=[],deleting=false,filters={};
    const read=()=>({data:table==="member_blocks"?window.__fixtureBlocks.slice():table==="friendships"?[{requester_id:"12",recipient_id:"1"}]:table==="public_profiles"?[{vatra_id:"1",display_name:"Друг VATRA"},{vatra_id:"23",display_name:"Інший користувач"}].filter(row=>selection.includes(row.vatra_id)):[],error:null});
    return {select(){return this;},eq(k,v){filters[k]=String(v);return this;},or(){return this;},order(){return this;},range(){return this;},limit(){return this;},in(k,v){selection=v.map(String);return this;},update(value){change=value;window.__designWrites.push(table);return this;},
     insert:async value=>{if(table==="member_blocks")window.__fixtureBlocks.push({...value,created_at:new Date().toISOString()});return {error:null};},
     delete(){deleting=true;return this;},maybeSingle:async()=>{if(deleting&&table==="member_blocks"){const id=filters.blocked_vatra_id;window.__fixtureBlocks=window.__fixtureBlocks.filter(row=>String(row.blocked_vatra_id)!==id);return {data:{blocked_vatra_id:id},error:null};}return {data:change||{},error:null};},
     then(resolve,reject){return Promise.resolve(read()).then(resolve,reject);}};
   },
    rpc:async(name,args)=>{if(name==="my_sessions")return {data:window.__fixtureSessions.slice(),error:null};if(name==="revoke_browser-sessions"){window.__fixtureRevokeCalls.push(args.target_session);if(!window.__fixtureRevokeAllowed)return {data:false,error:null};window.__fixtureSessions=window.__fixtureSessions.filter(row=>row.session_id!==args.target_session);return {data:true,error:null};}return {data:null,error:{code:"PGRST202"}};},
    auth:{updateUser:async value=>{window.__designWrites.push(value.data);return {data:{user:{...user,user_metadata:value.data}},error:null};}}};
   window.VATRA_LANGUAGE={locale:"uk"};
   window.VATRA_SECTION_CORE={start:fn=>fn({root:new URL("./",location.href),locale:"uk",t:uk=>uk,$:s=>document.querySelector(s),make,btn,card,field,link,sectionIcon,
    client,user,ownId:"12",nameOf:async id=>String(id)==="23"?"Інший користувач":"Друг VATRA",valid:id=>/^[1-9][0-9]{0,18}$/.test(String(id)),empty:label=>make("p","vatra-section-empty-001",label),confirmRemove:async()=>true,
    dialog:heading=>{const d=make("dialog","ui-vatra-section-dialog-001"),form=make("form","ui-vatra-section-dialog-form-001");d.append(make("h2","vatra-section-dialog-title-001",heading),form);document.body.append(d);return {d,form};},title:document.querySelector("#design-title"),subtitle:document.querySelector("#design-subtitle"),content:document.querySelector("#design-content"),
    message:value=>{window.__designMessage=value;},tabs:(items,go)=>{const bar=make("div","ui-vatra-section-tabs-001");for(const [id,label] of items){const b=btn(label,"vatra-section-tab-"+id,()=>go(id));b.dataset.tab=id;bar.append(b);}return bar;},
    submit:(form,label,fn)=>{const b=btn(label,"vatra-section-submit-001",()=>void fn());form.append(b);}})};
  });
  await accountDesign.addScriptTag({url:base+"assets/js/form-select.js"});
  await accountDesign.addScriptTag({url:base+"assets/js/column-contract.js"});
  await accountDesign.addScriptTag({url:base+"assets/js/settings.js"});
  await accountDesign.addScriptTag({url:base+"assets/js/toast.js"});
  await accountDesign.evaluate(()=>{window.__copiedId=null;Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async value=>{window.__copiedId=value;}}});});
  await accountDesign.locator(".vatra-id-copy-001").click();
  await accountDesign.locator(".vatra-toast-item--success").filter({hasText:"ID скопійовано."}).waitFor({state:"visible"});
  assert.equal(await accountDesign.evaluate(()=>window.__copiedId),"12");
  await accountDesign.evaluate(()=>{Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async()=>{throw Error("Denied");}}});});
  await accountDesign.locator(".vatra-id-copy-001").click();
  await accountDesign.locator(".vatra-toast-item--error").filter({hasText:"Не вдалося скопіювати ID."}).waitFor({state:"visible"});
  const birthday=accountDesign.locator(".ui-vatra-id-birth-field-001");
  await birthday.waitFor({state:"visible"});
  assert.equal(await birthday.locator(".vatra-select-trigger").count(),3);
  assert.equal(await accountDesign.locator("#id-birth-day").inputValue(),"12");
  assert.equal(await accountDesign.locator("#id-birth-month").inputValue(),"05");
  assert.equal(await accountDesign.locator("#id-birth-year").inputValue(),"2000");
  assert.equal(await accountDesign.locator("input[type=date]").count(),0);
  const dateStyle=await birthday.locator(".vatra-select-trigger").first().evaluate(el=>{const s=getComputedStyle(el);return {height:s.height,radius:s.borderRadius,font:s.fontSize,family:s.fontFamily};});
  assert.equal(dateStyle.height,"51px");assert.equal(dateStyle.radius,"13px");assert.equal(dateStyle.font,"15px");assert.ok(dateStyle.family.includes("Onest"));
  await accountDesign.locator(".vatra-select-trigger-id-birth-day").click();
  await accountDesign.locator(".ui-select-options-id-birth-day [data-value='15']").click();
  assert.equal(await accountDesign.locator("#id-birth-day").inputValue(),"15");
  assert.equal(await accountDesign.locator(".vatra-select-trigger-id-birth-day").getAttribute("aria-expanded"),"false");
  await accountDesign.locator(".vatra-select-trigger-id-birth-month").click();
  await accountDesign.keyboard.press("Escape");
  assert.equal(await accountDesign.locator(".vatra-select-trigger-id-birth-month").getAttribute("aria-expanded"),"false");
  await accountDesign.locator(".ui-vatra-id-personal-form-001 .vatra-section-submit-001").click();
  await accountDesign.waitForFunction(()=>window.__designWrites.length===2);
  assert.equal(await accountDesign.evaluate(()=>window.__designWrites[1].birthdate),"2000-05-15");
  await accountDesign.setViewportSize({width:390,height:844});
  assert.ok(await accountDesign.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),"Birthday controls must fit a narrow phone");
  await accountDesign.locator('[data-tab="security"]').click();
  const deviceList=accountDesign.locator(".ui-vatra-id-device-list-001");
  await deviceList.locator(".vatra-id-device-current-001").waitFor({state:"visible"});
  assert.equal(await accountDesign.locator('[data-security-state="device"]').count(),0,"Current session alone must not show a device warning");
  assert.equal(await deviceList.locator(".vatra-id-device-single-revoke-001").count(),0,"Current session must not be revocable");
  assert.ok((await accountDesign.locator(".ui-vatra-id-protection-001 img").getAttribute("src")).endsWith("/vatryk_security.webp"));
  await accountDesign.getByRole("button",{name:"Підозрюєте сторонній доступ?",exact:true}).click();
  const danger=accountDesign.locator('dialog[open] [data-security-state="danger"]');
  await danger.waitFor({state:"visible"});
  for(const cls of ["ui-vatra-id-security-danger-copy-001","vatra-id-security-danger-heading-001","vatra-id-security-danger-description-001","ui-vatra-id-security-mascot-danger-001"])assert.equal(await danger.locator("."+cls).count(),1,"Danger guidance has its own "+cls);
  assert.ok((await danger.locator("img").getAttribute("src")).endsWith("/vatryk_security-danger.webp"));
  await accountDesign.keyboard.press("Escape");
  await danger.waitFor({state:"detached"});
  const otherSession="00000000-0000-4000-8000-000000000002";
  await accountDesign.evaluate(id=>{window.__fixtureSessions.push({current_session:false,session_count:1,session_id:id,browser_agent:"Firefox Linux"});},otherSession);
  await accountDesign.locator(".vatra-id-device-refresh-001").click();
  const otherNotice=accountDesign.locator('[data-security-state="device"]');
  await otherNotice.waitFor({state:"visible"});
  assert.equal(await otherNotice.locator(".vatra-id-security-device-review-001").count(),1);
  for(const index of [1,2]){
   const prefix="vatra-id-device-item-"+index;
   const row=deviceList.locator(".ui-"+prefix+"-row");
   assert.equal(await row.count(),1,"Each rendered session has an individual class");
   for(const part of ["symbol","icon","path","details"])assert.equal(await row.locator(".ui-"+prefix+"-"+part).count(),1);
   for(const part of ["name","time","activity"])assert.equal(await row.locator("."+prefix+"-"+part).count(),1);
   assert.equal(await row.locator("."+prefix+(index===1?"-current":"-revoke")).count(),1);
  }
  assert.equal(await deviceList.locator('[class*="'+otherSession+'"]').count(),0,"DOM hooks must not contain session IDs");
  assert.ok((await otherNotice.locator("img").getAttribute("src")).endsWith("/vatryk_security-device.webp"));
  await otherNotice.getByRole("button",{name:"Не впізнаєте сеанс?",exact:true}).click();
  const warning=accountDesign.locator('dialog[open] [data-security-state="warning"]');
  await warning.waitFor({state:"visible"});
  for(const cls of ["ui-vatra-id-security-warning-copy-001","vatra-id-security-warning-heading-001","vatra-id-security-warning-description-001","ui-vatra-id-security-mascot-warning-001"])assert.equal(await warning.locator("."+cls).count(),1,"Warning guidance has its own "+cls);
  assert.ok((await warning.locator("img").getAttribute("src")).endsWith("/vatryk_security-warning.webp"));
  await accountDesign.keyboard.press("Escape");
  await warning.waitFor({state:"detached"});
  const revoke=deviceList.locator(".vatra-id-device-single-revoke-001");
  assert.equal(await revoke.count(),1);
  await revoke.click();
  await accountDesign.waitForFunction(()=>window.__designMessage==="Не вдалося завершити сеанс.");
  assert.equal(await accountDesign.locator('[data-security-state="success"]').count(),0,"Rejected revocation must not show success");
  assert.deepEqual(await accountDesign.evaluate(()=>window.__fixtureRevokeCalls),[otherSession]);
  await accountDesign.evaluate(()=>{window.__fixtureRevokeAllowed=true;});
  await revoke.click();
  const securitySuccess=accountDesign.locator('[data-security-state="success"]');
  await securitySuccess.waitFor({state:"visible"});
  assert.equal(await securitySuccess.locator(".ui-vatra-id-security-mascot-success-sessions-001").count(),1);
  assert.ok((await securitySuccess.locator("img").getAttribute("src")).endsWith("/vatryk_security-success.webp"));
  assert.deepEqual(await accountDesign.evaluate(()=>window.__fixtureRevokeCalls),[otherSession,otherSession]);
  assert.equal(await deviceList.locator(".vatra-id-device-current-001").count(),1);
  assert.equal(await otherNotice.count(),0,"Revoked session must disappear from device guidance");
  assert.ok(await accountDesign.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),"Security guidance must fit a narrow phone");
  console.log("VATRA account security: current session, user-initiated concerns, rejected and confirmed revocation, artwork and phone layout passed.");
  await accountDesign.evaluate(()=>{history.replaceState(null,"",location.pathname+"?view=settings#general");document.querySelector("#design-content").replaceChildren();document.body.dataset.page="settings";});
  await accountDesign.addScriptTag({url:base+"assets/js/settings.js"});
  await accountDesign.locator(".ui-vatra-preferences-nav-001").waitFor({state:"visible"});
  for(const tab of ["general","privacy","notifications","blocked"]){for(const cls of ["vatra-preferences-nav-"+tab+"-001","vatra-preferences-nav-"+tab+"-label-001","ui-vatra-preferences-nav-"+tab+"-icon-001","ui-vatra-preferences-nav-"+tab+"-path-001"])assert.equal(await accountDesign.locator("."+cls).count(),1,"Individual preferences navigation hook "+cls);}
  for(const key of ["language","viewer-video-autoplay"]){for(const part of ["row","copy","control"])assert.equal(await accountDesign.locator(".ui-vatra-preferences-"+key+"-"+part+"-001").count(),1);for(const part of ["label","description"])assert.equal(await accountDesign.locator(".vatra-preferences-"+key+"-"+part+"-001").count(),1);}
  assert.equal(await accountDesign.locator(".ui-vatra-preferences-nav-001 .ui-vatra-section-tabs-001 button svg").count(),4);
  assert.deepEqual(await accountDesign.locator(".ui-vatra-preferences-nav-001 .ui-vatra-section-tabs-001 button svg").evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).width)),["20px","20px","20px","20px"]);
  assert.equal(await accountDesign.locator(".vatra-preferences-id-badge-label-001").count(),1);
  await accountDesign.locator('[data-tab="privacy"]').click();
  await accountDesign.locator(".ui-vatra-preferences-visibility-control-001").waitFor({state:"visible"});
  for(const [key,values] of [["visibility",["public","friends"]],["presence",["public","friends","private"]]])for(const value of values){const option=accountDesign.locator(".vatra-preferences-"+key+"-"+value+"-option-001");assert.equal(await option.count(),1,"Individual native option hook: "+key+" "+value);}
  await accountDesign.locator('[data-tab="blocked"]').click();
  await accountDesign.locator(".ui-vatra-preferences-block-empty-001").waitFor({state:"visible"});
  await accountDesign.locator(".ui-vatra-block-header-001 button").click();
  const picker=accountDesign.locator(".ui-vatra-block-picker-001");
  await picker.locator(".vatra-preferences-block-name-001").filter({hasText:"Друг VATRA"}).waitFor({state:"visible"});
  assert.equal(await picker.locator(".vatra-preferences-block-name-001").count(),1,"Only accepted friends are offered initially");
  await picker.locator("#vatra-section-block-profile").fill("https://example.invalid/id23");
  await picker.locator('button[type="submit"]').click();
  await picker.getByText("Користувача не знайдено",{exact:true}).waitFor({state:"visible"});
  await picker.locator("#vatra-section-block-profile").fill("https://mykolakolisnyk.github.io/VATRA/id23");
  await picker.locator('button[type="submit"]').click();
  await picker.getByText("Інший користувач",{exact:true}).waitFor({state:"visible"});
  await picker.getByRole("button",{name:"Заблокувати",exact:true}).click();
  await accountDesign.locator(".ui-vatra-preferences-block-list-001").getByText("Інший користувач",{exact:true}).waitFor({state:"visible"});
  assert.deepEqual(await accountDesign.evaluate(()=>window.__fixtureBlocks.map(row=>String(row.blocked_vatra_id))),["23"]);
  await accountDesign.getByRole("button",{name:"Розблокувати",exact:true}).click();
  await accountDesign.locator(".ui-vatra-preferences-block-empty-001").waitFor({state:"visible"});
  assert.equal(await accountDesign.evaluate(()=>window.__fixtureBlocks.length),0);
  console.log("VATRA account design: settings and friend/profile link block and unblock flow passed.");
 }finally{await accountDesign.close();}

 // Collapsible posts must place the toggle after the final text/hashtag,
 // never as a separate block. Feed and Profile must calculate the same font.
 const bodyTextProbe=await context.newPage();
 try{
  await bodyTextProbe.setContent('<!doctype html><html lang="uk"><head>'+
   '<link rel="stylesheet" href="'+base+'assets/css/feed.css">'+
   '<link rel="stylesheet" href="'+base+'assets/css/profile.css"></head>'+
   '<body class="feed-page"><section class="profile-posts-section">'+
   '<article class="feed-post-card"><p id="body-text-probe" class="feed-post-body"></p>'+
   '</article></section></body></html>',{waitUntil:"load"});
  await bodyTextProbe.addScriptTag({url:base+"assets/js/post-media.js"});
  const result=await bodyTextProbe.evaluate(()=>{
   const paragraph=document.querySelector("#body-text-probe");
   const original="Синя галочка у VATRA — більше, ніж просто значок.\n\n"+
    "Це символ довіри та справжності. ".repeat(18)+"\n\n#VATRA";
   paragraph.textContent=original;
   window.VATRA_POST_MEDIA.linkifyHashtags(paragraph);
   window.VATRA_POST_MEDIA.collapsibleBody(paragraph);
   const button=paragraph.querySelector(".vatra-feed-post-read-more-001");
   const collapsedChecks={
    exists:!!button,
    nested:button?.parentElement===paragraph,
    last:paragraph.lastElementChild===button,
    suffix:paragraph.textContent.endsWith("… Показати більше"),
    aria:button?.getAttribute("aria-expanded")==="false",
    inline:["inline","inline-block"].includes(button?getComputedStyle(button).display:"")
   };
   const collapsed=Object.values(collapsedChecks).every(Boolean);
   const measure=()=>{
    const style=getComputedStyle(paragraph);
    return ["fontFamily","fontSize","fontWeight","lineHeight","letterSpacing","color","marginTop"]
     .map(key=>style[key]);
   };
   const feedStyle=measure();
   document.body.classList.add("profile-page");
   const profileStyle=measure();
   document.body.classList.remove("profile-page");document.body.classList.add("community-page");
   const communityStyle=measure();
   document.body.classList.remove("community-page");
   const caption=window.VATRA_POST_MEDIA.mediaDescription({kind:"test-font",limit:2000,onSave:async value=>value});
   caption.paint(original,false);document.body.append(caption.root);
   const viewerStyle=["fontFamily","fontSize","fontWeight","lineHeight","letterSpacing","color"].map(key=>getComputedStyle(caption.root.querySelector(".vatra-media-description-copy-001"))[key]);
   caption.root.remove();
   button.click();
   const expanded=paragraph.textContent===original+" Показати менше"&&
    !!paragraph.querySelector("a.vatra-feed-post-hashtag-001")&&button.getAttribute("aria-expanded")==="true"&&!!button.querySelector("svg");
   button.click();const recollapsed=paragraph.textContent.endsWith("… Показати більше")&&button.getAttribute("aria-expanded")==="false";
   return {collapsed,collapsedChecks,expanded,recollapsed,feedStyle,profileStyle,communityStyle,viewerStyle};
  });
  assert.ok(result.collapsed&&result.expanded&&result.recollapsed,
   "Read-more must appear inline, expand, collapse and preserve hashtags: "+JSON.stringify(result));
  assert.deepEqual(result.feedStyle,result.profileStyle,
   "Feed and Profile post body typography must match: "+JSON.stringify(result));
  assert.deepEqual(result.feedStyle,result.communityStyle,"Community typography must match Feed");
  assert.deepEqual(result.feedStyle.slice(0,6),result.viewerStyle,"Photo caption typography must match Feed");
  assert.equal(result.feedStyle[1],"14.5px","Canonical post font size");
  console.log("VATRA post text: identical Feed, Profile, Community and photo caption typography passed.");
 }finally{await bodyTextProbe.close();}

 // All three production viewer types must share exact sidebar measurements.
 const viewerGeometryPage=await context.newPage();
 try{
  await viewerGeometryPage.setViewportSize({width:1390,height:900});
  const variants=[
   {id:"avatar",side:"profile-avatar-engagement",head:"profile-photo-info",
    avatar:"ui-profile-photo-owner-avatar-001",actions:"profile-photo-actions",
    comments:"profile-photo-comments is-empty",form:"profile-photo-comment-form",
    compose:"ui-profile-photo-composer-row-001 vatra-media-composer-row-unified-001",
    composerAvatar:"ui-profile-photo-composer-avatar-001",input:"ui-profile-photo-comment-text-001",
    send:"vatra-media-send-unified-001"},
   {id:"post",side:"ui-vatra-post-media-side-001",head:"ui-vatra-post-media-author-001",
    avatar:"feed-post-avatar",actions:"vatra-post-action-row",
    comments:"vatra-post-comment-list",form:"vatra-post-comment-form",
    compose:"vatra-media-composer-row-unified-001",
    composerAvatar:"vatra-post-comment-composer-avatar",input:"ui-vatra-post-comment-input-001",
    send:"vatra-post-comment-send-001"},
   {id:"album",side:"ui-vatra-album-photo-side-001",head:"ui-vatra-album-photo-author-001",
    avatar:"vatra-album-photo-author-avatar-001",actions:"ui-vatra-album-photo-actions-001",
    comments:"ui-vatra-album-comments-list-001",form:"ui-vatra-album-comments-form-001",
    compose:"vatra-media-composer-row-unified-001",
    composerAvatar:"vatra-album-comment-composer-avatar-001",input:"ui-vatra-album-comments-input-001",
    send:"vatra-media-send-unified-001"}
  ];
  const panels=variants.map(v=>'<aside data-kind="'+v.id+'" class="'+v.side+
   ' vatra-media-side-unified-001" style="width:380px;height:720px;flex:0 0 380px">'+
   '<header class="'+v.head+' vatra-media-author-unified-001">'+
   '<a class="'+v.avatar+'"></a><div><strong>Микола Колісник</strong><time>1 день тому</time></div></header>'+
   '<div class="'+v.actions+' vatra-media-actions-unified-001"><button>♡ 0</button><button>↗</button></div>'+
   '<div class="'+v.comments+' vatra-media-comments-unified-001">'+
   '<div class="vatra-media-empty-unified-001"><svg class="vatra-media-empty-icon-unified-001" viewBox="0 0 48 48"></svg>'+
   '<p>Коментарів поки немає. Будьте першими!</p></div></div>'+
   '<form class="'+v.form+' vatra-media-form-unified-001"><div class="'+v.compose+'">'+
   '<span class="'+v.composerAvatar+'"></span><textarea class="'+v.input+'" rows="1"></textarea>'+
   '<button type="button">☺</button><button class="'+v.send+'" disabled>➜</button></div></form></aside>').join("");
  await viewerGeometryPage.setContent('<!doctype html><html lang="uk"><head>'+
   '<link rel="stylesheet" href="'+base+'assets/css/feed.css">'+
   '<link rel="stylesheet" href="'+base+'assets/css/profile.css">'+
   '<link rel="stylesheet" href="'+base+'assets/css/photo-albums.css"></head>'+
   '<body class="feed-page profile-page"><main style="display:flex;gap:18px">'+panels+
   '</main></body></html>',{waitUntil:"load"});
  const geometry=await viewerGeometryPage.evaluate(()=>{
   const size=el=>Math.round(el.getBoundingClientRect().height*10)/10;
   return [...document.querySelectorAll("[data-kind]")].map(side=>{
    const head=side.querySelector(".vatra-media-author-unified-001");
    const actions=side.querySelector(".vatra-media-actions-unified-001");
    const comments=side.querySelector(".vatra-media-comments-unified-001");
    const form=side.querySelector(".vatra-media-form-unified-001");
    const portrait=head.querySelector("a");
    const empty=comments.querySelector(".vatra-media-empty-unified-001");
    const text=form.querySelector("textarea");
    return {kind:side.dataset.kind,header:size(head),actions:size(actions),
     composer:size(form),portrait:size(portrait),input:size(text),
     emptyOffset:Math.round((empty.getBoundingClientRect().top+
      empty.getBoundingClientRect().bottom-comments.getBoundingClientRect().top-
      comments.getBoundingClientRect().bottom)/2)};
   });
  });
  const metrics=["header","actions","composer","portrait","input"];
  for(const key of metrics){
   assert.ok(geometry.every(g=>Math.abs(g[key]-geometry[0][key])<=1),
    "Viewer "+key+" must match across avatar, post and album: "+JSON.stringify(geometry));
  }
  assert.ok(geometry.every(g=>Math.abs(g.emptyOffset)<=5),
   "Empty photo comments must be vertically centered in every viewer: "+JSON.stringify(geometry));
  console.log("VATRA three viewer sidebars: common author/actions/empty/composer geometry passed.");
  const navFixtures=[
   ["post","ui-vatra-post-media-viewer-content-001","vatra-post-gallery-nav-prev","vatra-post-gallery-nav-next"],
   ["avatar","ui-profile-photo-content-001","vatra-profile-avatar-prev-001","vatra-profile-avatar-next-001"],
   ["album","ui-vatra-post-media-viewer-content-001 ui-vatra-album-viewer-media-001","vatra-post-gallery-nav-prev","vatra-post-gallery-nav-next"]
  ].map(([id,stage,left,right])=>'<section id="arrow-'+id+'" class="'+stage+
   '" style="position:relative;width:300px;height:200px;flex:none">'+
   '<button class="'+left+'" aria-label="Previous"><svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6" fill="none" stroke="currentColor"/></svg></button>'+
   '<button class="'+right+'" aria-label="Next"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" fill="none" stroke="currentColor"/></svg></button></section>').join("");
  await viewerGeometryPage.setContent('<!doctype html><html><head>'+
   '<link rel="stylesheet" href="'+base+'assets/css/feed.css">'+
   '<link rel="stylesheet" href="'+base+'assets/css/profile.css">'+
   '<link rel="stylesheet" href="'+base+'assets/css/photo-albums.css"></head>'+
   '<body class="feed-page profile-page"><main style="display:flex;gap:18px;padding:24px">'+navFixtures+
   '</main></body></html>',{waitUntil:"load"});
  for(const id of ["post","avatar","album"]){
   const stage=viewerGeometryPage.locator("#arrow-"+id);
   const left=stage.getByRole("button",{name:"Previous"}),right=stage.getByRole("button",{name:"Next"});
   for(const [matte,color,hover,outline] of [
    ["black","rgb(255, 255, 255)","rgba(21, 27, 39, 0.91)","rgb(16, 20, 28)"]
   ]){
    await viewerGeometryPage.mouse.move(1380,890);
    assert.equal(await stage.evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(17, 20, 25)");
    await stage.hover();
    await viewerGeometryPage.waitForFunction(({id,color})=>[...document.querySelectorAll("#arrow-"+id+" button")].every(el=>getComputedStyle(el).color===color),{id,color});
    for(const button of [left,right]){
     await stage.hover();
     const actual=await button.evaluate(el=>({color:getComputedStyle(el).color,filter:getComputedStyle(el.querySelector("svg")).filter,background:getComputedStyle(el).backgroundColor}));
     assert.equal(actual.color,color,id+" "+matte+" navigation color");
     assert.ok(actual.filter.includes(outline),id+" "+matte+" navigation must have a contrasting outline");
     assert.equal(actual.background,"rgba(0, 0, 0, 0)");
     await button.hover();
     await viewerGeometryPage.waitForFunction(({id,label,hover})=>{
      const button=document.querySelector("#arrow-"+id+' button[aria-label="'+label+'"]');
      const bg=getComputedStyle(button).backgroundColor;
      const rgba=bg.match(/[\d.]+/g)?.map(Number),expected=hover.match(/[\d.]+/g).map(Number);
      return rgba?.length===4&&rgba.slice(0,3).every((n,i)=>n===expected[i])&&Math.abs(rgba[3]-expected[3])<.02;
     },{id,label:await button.getAttribute("aria-label"),hover});
     await viewerGeometryPage.mouse.move(1380,890);
     await viewerGeometryPage.waitForFunction(({id,label})=>getComputedStyle(document.querySelector("#arrow-"+id+' button[aria-label="'+label+'"]')).backgroundColor==="rgba(0, 0, 0, 0)",{id,label:await button.getAttribute("aria-label")});
    }
   }
   await left.evaluate(el=>{el.disabled=true;});
   await right.focus();
   assert.equal(await left.evaluate(el=>getComputedStyle(el).pointerEvents),"none");
  }
  console.log("VATRA photo navigation: uniform dark graphite matte, contrast outlines, hover backgrounds and disabled controls verified across three viewer types.");
 }finally{await viewerGeometryPage.close();}

 // Simulate previously cached stylesheet/JS content after a deployment.
 // This isolated context enables the actual Service Worker (other tests block it).
 const swContext=await browser.newContext({serviceWorkers:"allow"});
 try{
  const swProbe=await swContext.newPage();
  await swProbe.goto(base+"offline.html",{waitUntil:"load"});
  await swProbe.evaluate(async()=>{
   await navigator.serviceWorker.register(new URL("sw.js",location.href),{
    scope:"/VATRA/",updateViaCache:"none"
   });
   await navigator.serviceWorker.ready;
   if(!navigator.serviceWorker.controller){
    await new Promise((resolve,reject)=>{
     const timeout=setTimeout(()=>reject(Error("SW did not claim page")),10000);
     navigator.serviceWorker.addEventListener("controllerchange",()=>{
      clearTimeout(timeout);resolve();
     },{once:true});
    });
   }
  });
  const paths=["assets/css/base.css","assets/css/profile.css","assets/js/avatar.js"];
  const fresh=await swProbe.evaluate(async ({paths,currentCache})=>{
   const cache=await caches.open(currentCache);
   for(const path of paths)await cache.put(new URL(path,location.origin+"/VATRA/"),
    new Response("/* stale-vatra-build */",{headers:{"Content-Type":"text/plain"}}));
   const texts=await Promise.all(paths.map(async path=>
    (await fetch(new URL(path,location.origin+"/VATRA/"))).text()));
   const cached=await Promise.all(paths.map(async path=>
    (await cache.match(new URL(path,location.origin+"/VATRA/"))).text()));
   return {texts,cached};
  },{paths,currentCache});
  assert.ok(fresh.texts.every(s=>!s.includes("stale-vatra-build"))&&
   fresh.texts[0].includes("--vatra-default-avatar")&&
   fresh.texts[1].includes(".social-profile-tab-active")&&
   fresh.texts[2].includes("VATRA_AVATAR")&&
   fresh.cached.every((s,i)=>s===fresh.texts[i]),
   "Live CSS/JS must supersede stale Cache Storage assets");
  await swContext.setOffline(true);
  const offlineStyle=await swProbe.evaluate(async()=>
   (await fetch("/VATRA/assets/css/base.css")).text());
  assert.ok(offlineStyle.includes("--vatra-default-avatar"),
   "After revalidation, CSS must remain available while offline");
  const cachedMascot=await swProbe.evaluate(async()=>{const response=await fetch("/VATRA/assets/vatryk/vatryk_offline.webp");return {ok:response.ok,bytes:(await response.arrayBuffer()).byteLength};});
  assert.ok(cachedMascot.ok&&cachedMascot.bytes>0,"Vatryk must be served from the offline cache with the connection disabled");
  await swProbe.goto(base+"offline.html",{waitUntil:"load"});
  await swProbe.locator(".ui-offline-vatryk-001").evaluate(img=>img.decode());
  assert.ok(await swProbe.locator(".ui-offline-vatryk-001").evaluate(img=>img.naturalWidth>0),"Cached offline page must display Vatryk with no network");
  await swProbe.close();
  await swContext.setOffline(false);
  console.log("VATRA Service Worker: current UI assets plus offline fallback verified");
 }finally{await swContext.close();}
 // Verify actual image pixels: a neutral cover must be visually separated from
 // the nearly-white page background, not simply rely on a distinct SVG filename.
 const coverContrastPage=await context.newPage();
 await coverContrastPage.goto(base+"terms",{waitUntil:"domcontentloaded"});
 await coverContrastPage.addStyleTag({url:base+"assets/css/profile.css"});
 const coverContrast=await coverContrastPage.evaluate(async()=>{
  const css=getComputedStyle(document.documentElement).getPropertyValue("--vatra-default-cover");
  const match=css.match(/data:image\/svg\+xml,[^"'()]+/);
  if(!match)throw Error("Expected a CSS-embedded SVG cover");
  const img=new Image();img.src=match[0];await img.decode();
  const canvas=document.createElement("canvas");
  canvas.width=600;canvas.height=180;
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  ctx.drawImage(img,0,0,canvas.width,canvas.height);
  const allStates=["deleted","blocked","not-found"].every(state=>
   getComputedStyle(document.documentElement).getPropertyValue("--vatra-"+state+"-cover").trim()===css.trim());
  if(!allStates)throw Error("All system cover states must share the same neutral SVG");
  return [.08,.5,.92].map(position=>{
   const data=ctx.getImageData(300,Math.round(canvas.height*position),1,1).data;
   const rgb=[data[0],data[1],data[2]];
   const distance=rgb.reduce((sum,channel,index)=>
    sum+Math.abs(channel-[244,246,251][index]),0)/3;
   return {rgb,distance};
  });
 });
 await coverContrastPage.close();
 assert.ok(coverContrast.every(({rgb})=>rgb.every(c=>c>=210)&&rgb[2]>=rgb[0]&&Math.max(...rgb)-Math.min(...rgb)<=30)&&
  coverContrast[2].distance>=12&&coverContrast[2].distance>coverContrast[0].distance+8,
  "Default profile cover must remain a soft neutral blue-gray gradient: "+
   JSON.stringify(coverContrast));
 assert.ok(new Set(coverContrast.map(sample=>sample.rgb.join(","))).size===3,"Default cover must render a real gradient, not a flat color");
 console.log("VATRA default cover: branded gradient and contrast OK");


 // Verify the rendered spacing, not only a CSS string: empty list wrappers
 // previously doubled the gap while a populated list used only one gap.
 const spacingProbe=await context.newPage();
 const sharedStyles='<link rel="stylesheet" href="'+base+'assets/css/feed.css">'+
  '<link rel="stylesheet" href="'+base+'assets/css/profile.css">';
 const nearly=(a,b)=>Math.abs(a-b)<=1;
 // Missing/deleted/blocked profiles must reuse the *rendered* size, cover
 // overlap, name baseline and left inset of a normal member's header.
 // Exercise the actual CSS cascade, including mobile media rules.
 for(const width of [1366,768,420]){
  await spacingProbe.setViewportSize({width,height:900});
  await spacingProbe.setContent('<!doctype html><html><head>'+sharedStyles+'</head>'+
   '<body class="profile-page feed-page"><section class="profile-hero">'+
   '<div class="profile-cover"></div><div class="profile-summary">'+
   '<div class="profile-avatar-wrap"><button class="profile-avatar-trigger" type="button">'+
   '<span class="profile-avatar"></span></button></div>'+
   '<div class="profile-identity"><h1 class="profile-name">Profile heading</h1></div>'+
   '</div></section></body></html>',{waitUntil:"load"});
  const geometry=await spacingProbe.evaluate(()=>{
   const measure=()=>{
    const cover=document.querySelector(".profile-cover").getBoundingClientRect();
    const avatar=document.querySelector(".profile-avatar-wrap").getBoundingClientRect();
    const name=document.querySelector(".profile-name").getBoundingClientRect();
    const summary=document.querySelector(".profile-summary").getBoundingClientRect();
    return {portrait:avatar.width,avatarX:avatar.left,overlap:cover.bottom-avatar.top,
     avatarCenter:(avatar.top+avatar.bottom)/2,nameCenter:(name.top+name.bottom)/2,
     nameLeft:name.left,summaryHeight:summary.height};
   };
   const ordinary=measure(),unavailable={};
   for(const state of ["not-found","deleted","blocked"]){
    document.body.dataset.vatraProfileUnavailable=state;
    unavailable[state]=measure();
   }
   delete document.body.dataset.vatraProfileUnavailable;
   return {ordinary,unavailable};
  });
  for(const [state,value] of Object.entries(geometry.unavailable)){
   assert.ok(["portrait","avatarX","overlap","nameLeft","summaryHeight"].every(key=>
    nearly(value[key],geometry.ordinary[key]))&&
    Math.abs(value.avatarCenter-value.nameCenter)<14,
    "System portrait size, overlap and single-line title alignment differ at "+
     width+"px for "+state+": "+JSON.stringify(geometry));
  }
 }
 console.log("VATRA missing/deleted/blocked profile geometry equals regular profile across widths: OK");
 for(const width of [1366,768,420,320]){
  await spacingProbe.setViewportSize({width,height:900});
  await spacingProbe.setContent('<!doctype html><html><head>'+sharedStyles+'</head>'+
   '<body class="profile-page feed-page"><div class="profile-left-stack" style="width:min(100%,336px)">'+
   '<aside class="profile-mini-card"><h2>Друзі</h2><div id="profile-friends-preview-list" class="profile-friends-preview-grid"></div></aside>'+
   '<aside class="profile-mini-card"><h2>Подарунки</h2><div id="profile-gifts-preview-list" class="profile-gifts-preview-grid"></div></aside>'+
   '</div></body></html>',{waitUntil:"load"});
  const geometry=await spacingProbe.evaluate(()=>{
   const friends=document.querySelector("#profile-friends-preview-list"),gifts=document.querySelector("#profile-gifts-preview-list");
   const tile=(gift,i)=>{
    const el=document.createElement(gift?"button":"a");el.className=gift?"profile-gift-tile":"profile-friend-tile";
    const art=document.createElement("span");art.className=gift?"profile-gift-art":"profile-friend-portrait";
    const text=document.createElement("span");text.className=gift?"vatra-profile-gift-name-001":"vatra-profile-friend-name-"+i;
    text.textContent=gift?"Перший вогник":"Ім’я "+i;el.append(art,text);return el;
   };
   const measure=list=>Array.from(list.children,el=>{const r=el.getBoundingClientRect(),a=el.firstElementChild.getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,center:a.left+a.width/2,bottom:r.bottom,avatarW:a.width,avatarH:a.height};});
   const cases=[];
   for(const count of [1,2,3,4,6]){
    friends.replaceChildren(...Array.from({length:count},(_,i)=>tile(false,i)));
    gifts.replaceChildren(...Array.from({length:3},(_,i)=>tile(true,i)));
    cases.push({count,friends:measure(friends),gifts:measure(gifts),width:friends.getBoundingClientRect().width});
   }
   return cases;
  });
  // Current layout intentionally shows four friends per row and three gifts.
  // Neither grid should shift when fewer cards are present.
  const fourFriendTracks=geometry.find(c=>c.count===4).friends;
  for(const c of geometry){
   const row=c.friends.slice(0,4);
   assert.ok(row.every((p,i)=>
    nearly(p.x,fourFriendTracks[i].x)&&
    nearly(p.w,fourFriendTracks[i].w)&&
    nearly(p.y,row[0].y)&&nearly(p.avatarW,p.avatarH))&&
    c.gifts.length===3&&
    c.gifts.every((p,i)=>nearly(p.y,c.gifts[0].y)&&
     nearly(p.w,c.gifts[0].w)&&nearly(p.avatarW,p.avatarH)&&
     (i===0||p.x>c.gifts[i-1].x))&&
    (c.count!==6||(nearly(c.friends[4].x,row[0].x)&&
     c.friends[4].y>=row[0].bottom)),
    "Friend (4 tracks) and gift (3 tracks) previews must stay stable at "+width+"px: "+JSON.stringify(c));
  }
 }
 console.log("VATRA profile friend and gift preview grids stay aligned with one to six friends: OK");

 for(const width of [1366,420]){
  await spacingProbe.setViewportSize({width,height:900});
  const expected=width>770?16:12;
  await spacingProbe.setContent('<!doctype html><html><head><link rel="stylesheet" href="'+base+'assets/css/base.css">'+sharedStyles+'</head>'+
   '<body class="profile-page feed-page">'+
   '<main class="profile-posts-section">'+
   '<div class="profile-left-stack"><aside id="profile-friends-preview" class="profile-mini-card">'+
   '<h2>Друзі</h2><div id="profile-friends-preview-list" class="profile-friends-preview-grid"> \n </div>'+
   '<p id="profile-friends-preview-empty" class="vatra-profile-friends-preview-empty-001">Друзів поки немає</p></aside></div>'+
   '<div class="profile-posts-main"><header class="profile-posts-overview">Публікації</header>'+
   '<div id="profile-quick-compose" class="profile-quick-compose">Додати публікацію</div>'+
   '<div id="profile-posts" class="feed-posts"> \n </div>'+
   '<p id="profile-posts-empty" class="profile-posts-empty">Публікацій поки немає</p>'+
   '</div></main><section class="profile-content-panel" data-profile-panel="saved">'+
   '<h2>Збережене</h2><div id="profile-saved-list" class="profile-extra-list"> \n </div>'+
   '<p id="profile-saved-empty">Збережених публікацій поки немає</p></section>'+
   '</body></html>',{waitUntil:"load"});
  const profileEmpty=await spacingProbe.evaluate(()=>{
   const get=id=>document.querySelector(id),rect=id=>get(id).getBoundingClientRect();
   return {
    mainGap:parseFloat(getComputedStyle(get(".profile-posts-main")).rowGap),
    postDisplay:getComputedStyle(get("#profile-posts")).display,
    postGap:rect("#profile-posts-empty").top-rect("#profile-quick-compose").bottom,
    friendsDisplay:getComputedStyle(get("#profile-friends-preview-list")).display,
    friendsGap:rect("#profile-friends-preview-empty").top-rect("#profile-friends-preview h2").bottom,
    friendsExpected:parseFloat(getComputedStyle(get("#profile-friends-preview")).rowGap),
    savedDisplay:getComputedStyle(get("#profile-saved-list")).display,
    savedGap:rect("#profile-saved-empty").top-rect(".profile-content-panel h2").bottom,
    savedExpected:parseFloat(getComputedStyle(get(".profile-content-panel")).rowGap)
   };
  });
  assert.ok(profileEmpty.postDisplay==="none"&&profileEmpty.friendsDisplay==="none"&&
   profileEmpty.savedDisplay==="none"&&nearly(profileEmpty.mainGap,expected)&&
   nearly(profileEmpty.postGap,expected)&&
   nearly(profileEmpty.friendsGap,profileEmpty.friendsExpected)&&
   nearly(profileEmpty.savedGap,profileEmpty.savedExpected),
   "Empty profile lists must collapse without extra gaps at "+width+"px: "+
    JSON.stringify(profileEmpty));
  const profileLoaded=await spacingProbe.evaluate(()=>{
   const list=document.querySelector("#profile-posts"),note=document.querySelector("#profile-posts-empty");
   const card=document.createElement("article");card.className="feed-post-card";card.textContent="A published post";
   list.append(card);note.hidden=true;
   const gap=list.getBoundingClientRect().top-
    document.querySelector("#profile-quick-compose").getBoundingClientRect().bottom;
   return {display:getComputedStyle(list).display,gap};
  });
  assert.ok(profileLoaded.display!=="none"&&nearly(profileLoaded.gap,expected),
   "Populated profile posts must use the same spacing as empty posts at "+width+"px: "+
    JSON.stringify(profileLoaded));
  await spacingProbe.setContent('<!doctype html><html><head><link rel="stylesheet" href="'+base+'assets/css/base.css">'+sharedStyles+'</head>'+
   '<body class="feed-page"><section class="feed-posts-section">'+
   '<div id="feed-posts" class="feed-posts"> \n </div>'+
   '<div id="feed-empty" class="feed-empty">Поки немає публікацій</div>'+
   '</section></body></html>',{waitUntil:"load"});
  const feedEmpty=await spacingProbe.evaluate(()=>{
   const section=document.querySelector(".feed-posts-section");
   const list=document.querySelector("#feed-posts"),note=document.querySelector("#feed-empty");
   return {listDisplay:getComputedStyle(list).display,
    gap:parseFloat(getComputedStyle(section).rowGap),
    emptyTop:note.getBoundingClientRect().top-section.getBoundingClientRect().top};
  });
  assert.ok(feedEmpty.listDisplay==="none"&&nearly(feedEmpty.gap,expected)&&
   nearly(feedEmpty.emptyTop,0),
   "The Feed empty card must begin at the same spot as a first post: "+
    JSON.stringify({width,...feedEmpty}));
  const feedLoaded=await spacingProbe.evaluate(()=>{
   const list=document.querySelector("#feed-posts"),note=document.querySelector("#feed-empty");
   const card=document.createElement("article");card.className="feed-post-card";list.append(card);
   note.hidden=true;
   return {listDisplay:getComputedStyle(list).display,
    top:list.getBoundingClientRect().top-
     document.querySelector(".feed-posts-section").getBoundingClientRect().top};
  });
  assert.ok(feedLoaded.listDisplay!=="none"&&nearly(feedLoaded.top,0),
   "Populated Feed posts cannot jump relative to the empty state: "+
    JSON.stringify({width,...feedLoaded}));
  await spacingProbe.setContent('<!doctype html><html><head><link rel="stylesheet" href="'+base+'assets/css/base.css">'+sharedStyles+'</head>'+
   '<body class="feed-page community-page"><section class="club-posts-section">'+
   '<h2 class="vatra-club-posts-title-001">Публікації</h2>'+
   '<div id="club-posts" class="club-posts"> \n </div>'+
   '<p id="club-posts-empty" class="vatra-club-posts-empty-001">Поки немає дописів</p>'+
   '</section></body></html>',{waitUntil:"load"});
  const clubEmpty=await spacingProbe.evaluate(()=>{
   const section=document.querySelector(".club-posts-section");
   return {display:getComputedStyle(document.querySelector("#club-posts")).display,
    gap:parseFloat(getComputedStyle(section).rowGap),
    actual:document.querySelector("#club-posts-empty").getBoundingClientRect().top-
     document.querySelector(".vatra-club-posts-title-001").getBoundingClientRect().bottom};
  });
  assert.ok(clubEmpty.display==="none"&&nearly(clubEmpty.gap,expected)&&
   nearly(clubEmpty.actual,expected),
   "Empty and populated community posts must keep one compact gap: "+
    JSON.stringify({width,...clubEmpty}));
 }
 for(const width of [1440,1024,768,390]){
  await spacingProbe.setViewportSize({width,height:900});
  await spacingProbe.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="'+base+'assets/css/base.css">'+sharedStyles+'</head><body class="feed-page"><div class="feed-app"><header class="feed-header"><div class="feed-header-inner"></div></header><main class="vatra-discovery-workspace"><aside class="vatra-discovery-sidebar"><h1 class="vatra-discovery-title">VATRA</h1><input class="vatra-discovery-search"><nav class="vatra-discovery-tabs"><button class="is-active">Огляд</button><button>Мої</button></nav><div style="height:1200px"></div></aside><section class="vatra-discovery-content"><div style="height:1500px"></div></section></main></div></body></html>',{waitUntil:"load"});
  const measure=()=>spacingProbe.evaluate(()=>{
   const sidebar=document.querySelector(".vatra-discovery-sidebar"),content=document.querySelector(".vatra-discovery-content");
   const s=sidebar.getBoundingClientRect(),c=content.getBoundingClientRect(),header=document.querySelector(".feed-header").getBoundingClientRect();
   return {left:s.left,right:s.right,sideTop:s.top,sideBottom:s.bottom,contentLeft:c.left,contentTop:c.top,headerBottom:header.bottom,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+1,position:getComputedStyle(sidebar).position,scrollable:sidebar.scrollHeight>sidebar.clientHeight};
  });
  const before=await measure();
  assert.equal(before.overflow,false,"Discovery workspace must not overflow at "+width+"px");
  if(width>950){
   assert.ok(before.position==="sticky"&&before.scrollable&&before.left<=1&&before.right<=before.contentLeft+1,"Discovery sidebar must stay outside content at "+width+"px: "+JSON.stringify(before));
   await spacingProbe.evaluate(()=>window.scrollTo({top:500,behavior:"instant"}));
   const after=await measure();
   assert.ok(Math.abs(after.sideTop-after.headerBottom)<=2,"Discovery sidebar should remain aligned with sticky header: "+JSON.stringify(after));
  }else{
   assert.ok(before.position==="static"&&before.sideBottom<=before.contentTop+1,"Mobile discovery must stack navigation before content: "+JSON.stringify(before));
  }
 }
 await spacingProbe.close();
 console.log("VATRA layout: matching empty/filled profile, Feed, community and sidebar gaps OK");


 // The shared loader reflects real work, with 160ms grace but no forced hold.
 const bootContext=await browser.newContext({locale:"uk-UA",serviceWorkers:"block"});
 await bootContext.route(url=>url.pathname.endsWith("/assets/js/host.js"),route=>route.fulfill({
  status:200,contentType:"text/javascript",body:"window.VATRA_HOST_ALLOWED=true;"
 }));
 await bootContext.route("**/cdn.jsdelivr.net/**",route=>route.fulfill({
  status:200,contentType:"text/javascript",
  body:`window.__bootQueryFinished=false;
   window.supabase={createClient:()=>({auth:{getUser:async()=>{
    await new Promise(resolve=>setTimeout(resolve,850));
    window.__bootQueryFinished=true;
    return {data:{user:null},error:null};
   }}})};`
 }));
 const slowBoot=await bootContext.newPage();
 await slowBoot.addInitScript(()=>localStorage.setItem("vatra-language","uk"));
 await slowBoot.goto(base,{waitUntil:"domcontentloaded"});
 await slowBoot.waitForFunction(()=>getComputedStyle(
  document.querySelector("#vatra-auth-loading")).opacity==="1",null,{timeout:2000});
 const pendingState=await slowBoot.evaluate(()=>({
  complete:window.__bootQueryFinished,ready:document.body.dataset.authReady==="true",
  loader:document.querySelector("#vatra-auth-loading").getBoundingClientRect().width>0,
  track:getComputedStyle(document.querySelector(".vatra-auth-loading-track")).width
 }));
 assert.equal(pendingState.ready,false,"The loader must not dismiss during a real pending auth request");
 assert.equal(pendingState.complete,false,"Auth is still pending when the delayed loader is visible");
 assert.equal(pendingState.loader,true);
 assert.equal(pendingState.track,"80px","All dynamic pages use the same 80px progress indicator");
 await slowBoot.waitForFunction(()=>window.__bootQueryFinished&&document.body.dataset.authReady==="true",
  null,{timeout:7000});
 assert.equal(await slowBoot.locator("#vatra-auth-loading").isVisible(),false,
  "The loader must disappear as soon as auth finishes, without a minimum display duration");
 await slowBoot.close();
 await bootContext.close();

 const quickContext=await browser.newContext({locale:"uk-UA",serviceWorkers:"block"});
 await quickContext.route(url=>url.pathname.endsWith("/assets/js/host.js"),route=>route.fulfill({
  status:200,contentType:"text/javascript",body:"window.VATRA_HOST_ALLOWED=true;"
 }));
 await quickContext.route("**/cdn.jsdelivr.net/**",route=>route.fulfill({
  status:200,contentType:"text/javascript",
  body:"window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:null},error:null})}})};"
 }));
 const quickBoot=await quickContext.newPage();
 await quickBoot.addInitScript(()=>localStorage.setItem("vatra-language","uk"));
 await quickBoot.goto(base,{waitUntil:"domcontentloaded"});
 await quickBoot.waitForFunction(()=>document.body.dataset.authReady==="true",null,{timeout:7000});
 assert.equal(await quickBoot.locator("#vatra-auth-loading").isVisible(),false,
  "Fast completed initialization should expose content immediately");
 for(const staticPage of ["terms","privacy","cookies","404"]){
  await quickBoot.goto(base+staticPage,{waitUntil:"domcontentloaded"});
  assert.equal(await quickBoot.locator(".vatra-auth-loading:visible").count(),0,
   "Static pages should not display a route loader: "+staticPage);
 }
 await quickContext.close();
 console.log("VATRA loading: fast requests, genuine wait, uniform indicator, no static-page splash OK");

 // A static legal page has no auth work; it may display the same loader only
 // if a real English translation request is still pending after the grace period.
 const localeBootContext=await browser.newContext({locale:"en-US",serviceWorkers:"block"});
 await localeBootContext.route(url=>url.pathname.endsWith("/assets/js/host.js"),route=>route.fulfill({
  status:200,contentType:"text/javascript",body:"window.VATRA_HOST_ALLOWED=true;"
 }));
 await localeBootContext.route("**/assets/i18n/en.json",async route=>{
  await new Promise(resolve=>setTimeout(resolve,850));
  await route.continue();
 });
 const localeBoot=await localeBootContext.newPage();
 await localeBoot.addInitScript(()=>localStorage.setItem("vatra-language","en"));
 await localeBoot.goto(base+"terms",{waitUntil:"domcontentloaded"});
 await localeBoot.waitForFunction(()=>document.querySelector("#vatra-auth-loading")&&
  getComputedStyle(document.querySelector("#vatra-auth-loading")).opacity==="1",null,{timeout:2500});
 assert.equal(await localeBoot.evaluate(()=>document.documentElement.classList.contains("i18n-pending")),true,
  "Legal page loader must correspond to a genuinely unfinished language request");
 await localeBoot.waitForFunction(()=>!document.documentElement.classList.contains("i18n-pending"),
  null,{timeout:7000});
 assert.equal(await localeBoot.locator("#vatra-auth-loading").count(),0,
  "The language loader must disappear as soon as translation is ready");
 assert.equal(await localeBoot.locator("h1").count()>0,true);
 await localeBootContext.close();
 console.log("VATRA conditional English locale loading on legal pages: OK");


 const localeTitles={
  uk:JSON.parse(await readFile("assets/i18n/uk.json","utf8")).__pages,
  en:JSON.parse(await readFile("assets/i18n/en.json","utf8")).__pages
 };

 // Locale entrance-animation audit: delayed English translations used to
 // consume the entire 300ms reveal while the body was invisible. Measure real
 // animation-end events in BOTH languages, not just CSS animation-name.
 const localeAnimationPages=[
  {path:"",selectors:[".form-box"]},
  {path:"create-account.html",selectors:[".signup-form-panel .narrow-form"]},
  {path:"forgot.html",selectors:[".forgot-panel-content"]},
  {path:"reset.html",selectors:[".forgot-panel-content"]},
  {path:"404.html",selectors:[".ui-404-vatryk-001"]},
  {path:"terms.html",selectors:[".policy-header",".policy-toc-title",".policy-section h2"]},
  {path:"privacy.html",selectors:[".policy-header",".policy-toc-title",".policy-section h2"]},
  {path:"cookies.html",selectors:[".policy-header",".policy-toc-title",".policy-section h2"]},
 ];
 const runLocaleAnimationAudit=async(engine,engineBrowser,entries,viewports)=>{
  for(const language of ["uk","en"]){
   const audit=await engineBrowser.newContext({locale:language==="en"?"en-US":"uk-UA",
    reducedMotion:"no-preference",serviceWorkers:"block"});
   await audit.route(url=>url.pathname.endsWith("/assets/js/host.js"),route=>route.fulfill({
    status:200,contentType:"text/javascript",body:"window.VATRA_HOST_ALLOWED=true;"
   }));
   await audit.route("**/cdn.jsdelivr.net/**",route=>route.fulfill({
    status:200,contentType:"text/javascript",
    body:'window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:null},error:null})}})};'
   }));
   try{
    for(const viewport of viewports){
     for(const entry of entries){
      const view=await audit.newPage();
      let releaseTranslation=()=>{};
      try{
       await view.setViewportSize(viewport);
       await view.addInitScript(({language,selectors})=>{
        localStorage.setItem("vatra-language",language);
        // Account-page mock stores remembered credentials; keep subsequent login
        // probes on their normal visible login form instead of hiding it.
        localStorage.removeItem("vatra-remembered-account");
        window.__vatraLocaleAnimationEnds=[];
        document.addEventListener("animationend",event=>{
         if(event.animationName!=="vatraAuthReveal"||!(event.target instanceof Element))return;
         const matches=selectors.filter(selector=>event.target.matches(selector));
         if(!matches.length)return;
         window.__vatraLocaleAnimationEnds.push({
          matched:matches,hidden:document.documentElement.classList.contains("i18n-pending")||
           getComputedStyle(document.body).visibility==="hidden",
          authReady:document.body.dataset.authReady==="true",
          loader:!!document.querySelector("#vatra-auth-loading"),
          motion:getComputedStyle(event.target).animationName
         });
        },true);
       },{language,selectors:entry.selectors});
       if(entry.signedIn){
        await view.route("**/cdn.jsdelivr.net/**",route=>route.fulfill({
         status:200,contentType:"text/javascript",
         body:'window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:"locale-audit-user",email:"audit@example.test",email_confirmed_at:"2026-11-01T00:00:00Z",user_metadata:{first_name:"Audit"}}},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{vatra_id:25},error:null})})})})})};'
        }));
       }
       if(language==="en"){
        // Hold the response until the pending-state assertion has sampled it.
        const translationGate=new Promise(resolve=>{releaseTranslation=resolve;});
        await view.route(url=>url.pathname.endsWith("/assets/i18n/en.json"),async route=>{
         await translationGate;
         await route.continue();
        });
       }
       await view.goto(base+entry.path,{waitUntil:"domcontentloaded",timeout:20000});
       const pageName=entry.path===""?"index":entry.path.slice(0,-5);
       const expectedTitle="VATRA";
       assert.equal(await view.title(),expectedTitle,
        engine+" "+entry.path+" "+language+" tab title must remain VATRA synchronously, before the language fetch completes");
       if(language==="en"){
        await view.waitForTimeout(210);
        assert.equal(await view.title(),expectedTitle,
         "English tab title must not flash Ukrainian while en.json is pending: "+entry.path);
       }
       const visibleAnimationSelectors=await view.evaluate(selectors=>selectors.filter(selector=>{
        const el=document.querySelector(selector);
        return el&&el.getClientRects().length>0&&
         getComputedStyle(el).animationName.includes("vatraAuthReveal");
       }),entry.selectors);
       assert.ok(visibleAnimationSelectors.includes(entry.selectors[0]),
        engine+" "+entry.path+" must have a visible primary entrance target");
       await view.waitForFunction(()=>document.documentElement.lang===
        (window.localStorage.getItem("vatra-language")||"uk"),null,{timeout:7000});
       if(language==="en"){
        // The response remains held while the pending state is sampled.
        await view.waitForFunction(()=>document.documentElement.classList.contains("i18n-pending"));
        const pending=await view.locator(entry.selectors[0]).evaluate(node=>({
         playState:getComputedStyle(node).animationPlayState,
         animation:getComputedStyle(node).animationName,
         pageHidden:getComputedStyle(document.body).visibility,
         ended:(window.__vatraLocaleAnimationEnds||[]).length,
         splashPlayState:document.querySelector("#vatra-auth-loading .vatra-auth-loading-symbol")
          ?getComputedStyle(document.querySelector("#vatra-auth-loading .vatra-auth-loading-symbol")).animationPlayState:null
        }));
        assert.ok(pending.animation==="vatraAuthReveal"&&pending.playState==="paused"&&
         pending.pageHidden==="hidden"&&pending.ended===0&&
         (pending.splashPlayState===null||pending.splashPlayState==="running"),
         engine+" "+entry.path+" English must not finish an entrance behind translations: "+JSON.stringify(pending));
        releaseTranslation();
       }
       await view.waitForFunction(()=>{
        const loading=document.querySelector("#vatra-auth-loading");
        return !document.documentElement.classList.contains("i18n-pending")&&
         (!loading||document.body.dataset.authReady==="true");
       },null,{timeout:12000});
       await view.waitForFunction(expected=>
        window.__vatraLocaleAnimationEnds?.length>=expected,
        visibleAnimationSelectors.length,{timeout:12000});
       assert.equal(await view.title(),expectedTitle,
        "Tab title must remain stable after asynchronous translation: "+entry.path+" "+language);
       const completed=await view.evaluate(()=>window.__vatraLocaleAnimationEnds);
       assert.ok(visibleAnimationSelectors.every(selector=>
        completed.some(record=>record.matched.includes(selector)&&!record.hidden&&
         (!record.loader||record.authReady)))&&
        completed.every(record=>record.motion==="vatraAuthReveal"),
        engine+" "+language+" "+viewport.width+" "+entry.path+
        " entrance must complete visibly after translated/auth-ready content: "+JSON.stringify(completed));
      }finally{releaseTranslation();await view.close();}
     }
    }
   }finally{await audit.close();}
   console.log("VATRA "+engine+" "+language+" entrance motion: "+
    entries.length+" pages x "+viewports.length+" viewport(s), translation delay checked");
  }
 };
 await runLocaleAnimationAudit("chromium",browser,localeAnimationPages,
  [{width:390,height:844},{width:1440,height:900}]);

 for(const [width,height] of [[360,780],[390,844],[768,1024],[1280,800],[1440,900],[1536,740],[1920,1080]]){
  const page=await context.newPage();
  await page.setViewportSize({width,height});
  await page.goto(base,{waitUntil:"domcontentloaded",timeout:20000});
  await waitReady(page);
  const heroLayer=page.locator(".vatra-login-hero-image-001 .vatra-login-hero-layer-001.is-active");
  await heroLayer.waitFor({state:"visible"});
  await heroLayer.evaluate(async image=>{await image.decode();});
  const sizes=await page.evaluate(()=>{
   const r=selector=>{const b=document.querySelector(selector)?.getBoundingClientRect();return b?{x:b.x,y:b.y,w:b.width,h:b.height}:null};
   const offenders=[...document.querySelectorAll("body *")].map(node=>({node,b:node.getBoundingClientRect()}))
    .filter(({node,b})=>b.width>0&&b.right>innerWidth+3&&getComputedStyle(node).display!=="none")
    .sort((a,b)=>b.b.right-a.b.right).slice(0,8).map(({node,b})=>({tag:node.tagName,cls:String(node.className).slice(0,110),left:Math.round(b.left),right:Math.round(b.right),width:Math.round(b.width)}));
   return {vw:innerWidth,overflow:document.documentElement.scrollWidth-innerWidth,intro:r(".intro-side"),form:r(".form-side"),copy:r(".intro-copy"),split:r(".split"),offenders};
  });
  assert.ok(sizes.intro&&sizes.form&&sizes.copy&&sizes.split,"Landing panels missing at "+width);
  const design=await page.evaluate(()=>{
   const brand=document.querySelector(".intro-side");
   const form=document.querySelector(".form-side");
   const main=document.querySelector(".split");
   const rect=main.getBoundingClientRect();
   const footerTop=document.querySelector("footer").getBoundingClientRect().top;
   const footerContent=document.querySelector(".auth-footer-content").getBoundingClientRect();
   return {headerAbsent:!document.querySelector(".login-header"),
     brandKickerAbsent:!document.querySelector(".login-brand-kicker"),
     hasKickerDot:getComputedStyle(document.querySelector(".login-form-kicker"),"::before").content!=="none",
     footerAligned:Math.abs(footerContent.left-rect.left)<=2&&Math.abs(footerContent.right-rect.right)<=2,
     authAnimation:getComputedStyle(document.querySelector(".form-box")).animationName,
     fieldGap:getComputedStyle(document.querySelector(".form-box .field-stack")).gap,
     heroReady:(()=>{const hero=document.querySelector(".vatra-login-hero-image-001");const image=hero?.querySelector(".vatra-login-hero-layer-001.is-active");return !!hero&&hero.tagName==="DIV"&&!!image?.naturalWidth&&/login_hero-0[123]\.webp$/.test(new URL(image.currentSrc||image.src,location.href).pathname);})(),
     obsoleteOrbits:document.querySelectorAll(".orbit-icon,.intro-symbol,.intro-circle,.intro-art").length,
     heroWidth:document.querySelector(".vatra-login-hero-image-001").getBoundingClientRect().width,
     heroBefore:getComputedStyle(brand,"::before").content,
     brandStartRadius:getComputedStyle(brand)[innerWidth>=1200?"borderTopLeftRadius":"borderBottomLeftRadius"],
     formStartRadius:getComputedStyle(form)[innerWidth>=1200?"borderTopRightRadius":"borderTopLeftRadius"],
     formBackground:getComputedStyle(form).backgroundColor,
     mainLeft:rect.left,mainRight:rect.right,
     verticallyFits:rect.bottom<=footerTop+1&&footerTop<=innerHeight+1,
     centerDelta:Math.abs((rect.top+rect.bottom)/2-footerTop/2),bottomGap:footerTop-rect.bottom};
  });
  assert.ok(design.headerAbsent&&design.brandKickerAbsent&&!design.hasKickerDot,
   "Login must not show redundant labels or dot at "+width);
  assert.ok(design.footerAligned,"Login footer must align with card edges at "+width);
  assert.equal(design.authAnimation,"vatraAuthReveal","Login must match signup reveal animation");
  assert.equal(design.fieldGap,"19px","Login form must have spacious field gaps");
  if(width>=1200&&design.verticallyFits)
   assert.ok(design.centerDelta<=2,"Login card must be vertically centered at "+width+": "+JSON.stringify(design));
  assert.ok(design.heroReady&&design.obsoleteOrbits===0,
   "VATRA login must show the loaded original hero without old orbit icons");
  const desktopHero=width>=1200;
  const minHeroWidth=sizes.intro.w*(desktopHero?.77:.91);
  assert.ok(design.heroWidth>=minHeroWidth-2,"Hero must remain readable regardless of viewport height at "+width+": "+JSON.stringify(design));
  if(desktopHero)assert.ok(design.heroWidth<=sizes.intro.w*.85+2,"Hero must not dominate the login form at "+width+": "+JSON.stringify(design));
  const artwork=await page.locator(".vatra-login-hero-image-001").evaluate(async img=>{
   const asset=img.querySelector(".vatra-login-hero-layer-001.is-active");await asset.decode();
   const canvas=document.createElement("canvas");canvas.width=canvas.height=256;
   const ctx=canvas.getContext("2d",{willReadFrequently:true});ctx.drawImage(asset,0,0,256,256);
   const pixels=ctx.getImageData(0,0,256,256).data;
   let left=256,right=-1,top=256,bottom=-1;
   for(let y=0;y<256;y++)for(let x=0;x<256;x++)if(pixels[(y*256+x)*4+3]>=128){
    left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
   }
   const box=img.getBoundingClientRect(),panel=img.closest(".intro-side").getBoundingClientRect();
   const copy=document.querySelector(".intro-copy").getBoundingClientRect();
   return {width:Math.max(0,right-left+1)/256*box.width,panelWidth:panel.width,
    top:box.top+top/256*box.height,bottom:box.top+(bottom+1)/256*box.height,panelTop:panel.top,copyTop:copy.top};
  });
  assert.ok(artwork.width>=artwork.panelWidth*(desktopHero?.55:.65),"Visible artwork must stay comfortably readable: "+JSON.stringify(artwork));
  if(desktopHero)assert.ok(artwork.width<=artwork.panelWidth*.75,"Visible artwork must leave generous space around the illustration: "+JSON.stringify(artwork));
  assert.ok(artwork.top>=artwork.panelTop-1&&artwork.bottom<=artwork.copyTop+1,"Visible artwork must not be clipped or overlap the description: "+JSON.stringify(artwork));
  assert.equal(design.heroBefore,"none","Retired decorative pseudo-element must not be rendered");
  assert.ok(design.mainLeft>=-1&&design.mainRight<=width+1,"Login card leaves viewport at "+width);
  assert.ok(parseFloat(design.brandStartRadius)>=20&&parseFloat(design.formStartRadius)>=20,
   "Login card must preserve rounded corners at "+width);
  assert.equal(design.formBackground,"rgb(255, 255, 255)","Login form must use a clean white background");
  if(sizes.overflow>3)console.log("Overflow diagnostic "+width+": "+JSON.stringify(sizes.offenders));
  assert.ok(sizes.overflow<=3,"Horizontal overflow at "+width+": "+sizes.overflow+"px");
  assert.ok(sizes.copy.w>200,"Description clipped at "+width);
  const copyLayout=await page.locator(".intro-copy").evaluate(el=>{
   const box=el.getBoundingClientRect(),panel=el.closest(".intro-side").getBoundingClientRect(),heading=el.querySelector("strong"),description=el.querySelector(".vatra-home-description-001");
   return {width:box.width,centerDelta:Math.abs((box.left+box.right-panel.left-panel.right)/2),inside:box.left>=panel.left&&box.right<=panel.right&&box.bottom<=panel.bottom+1,overflow:el.scrollWidth-el.clientWidth,titleSize:parseFloat(getComputedStyle(heading).fontSize),bodySize:parseFloat(getComputedStyle(description).fontSize)};
  });
  assert.ok(copyLayout.inside&&copyLayout.centerDelta<=2&&copyLayout.overflow<=2&&copyLayout.width<=560&&copyLayout.titleSize>copyLayout.bodySize,"Login copy must be centered, compact and readable at "+width+": "+JSON.stringify(copyLayout));
  if(width>=1200){
   assert.ok(Math.abs(sizes.intro.w-sizes.form.w)<=2,"Columns unequal at "+width);
   assert.ok(Math.abs(sizes.intro.y-sizes.form.y)<=2,"Columns misaligned vertically at "+width);
   assert.ok(Math.abs(sizes.intro.h-sizes.form.h)<=2,"Column heights differ at "+width);
  }else{
   assert.ok(sizes.form.y<sizes.intro.y,"Mobile must show sign-in before artwork at "+width);
  }
  if(width===360||width===1440){
   const hero=await page.locator(".vatra-login-hero-image-001").evaluate(async img=>{
    const box=img.getBoundingClientRect(),computed=getComputedStyle(img);
    const asset=img.querySelector(".vatra-login-hero-layer-001.is-active");await asset.decode();
    return {loaded:asset.complete&&asset.naturalWidth>0,
     src:new URL(asset.src,location.href).pathname,nonInteractive:img.tagName==="DIV"&&computed.pointerEvents==="none"&&!img.closest("a")&&getComputedStyle(asset).pointerEvents==="none"&&asset.alt===""&&!asset.draggable,
     box:{left:box.left,right:box.right,top:box.top,bottom:box.bottom},
     fit:getComputedStyle(asset).objectFit,ratio:asset.naturalWidth/asset.naturalHeight,renderedRatio:box.width/box.height};
   });
   assert.ok(hero.loaded&&hero.nonInteractive&&/\/assets\/illustrations\/login_hero-0[123]\.webp$/.test(hero.src)&&hero.fit==="contain"&&Number.isFinite(hero.ratio)&&hero.ratio>0&&Math.abs(hero.renderedRatio/hero.ratio-1)<0.01,
    "Login must render the supplied hero without cropping: "+JSON.stringify(hero));
   assert.ok(hero.box.right<=width+2&&hero.box.left>=-2,
    "Login hero must remain within viewport horizontally: "+JSON.stringify(hero));
  }
  console.log("VATRA layout "+width+"x"+height+": OK");
  await page.close();
 }
 const page=await context.newPage();
 await page.goto(base,{waitUntil:"domcontentloaded"});
 await waitReady(page);
 await page.locator("[data-language-trigger]").click();
 const dialog=page.locator(".language-dialog");
 await dialog.waitFor({state:"visible"});
 // Eight choices fit on ordinary desktops. The rail should disappear if
 // there is no overflow, yet remain usable in genuinely compact dialogs.
 await page.locator(".language-scroll-shell").evaluate(shell=>{
  shell.style.flex="0 0 150px";shell.style.height="150px";
  shell.style.maxHeight="150px";
 });
 await page.waitForFunction(()=>{
  const list=document.querySelector(".language-grid"),rail=document.querySelector(".language-scroll-track");
  return list&&rail&&list.scrollHeight>list.clientHeight+2&&!rail.hidden;
 });
 const scrollbarStyle=await page.locator(".language-scroll-track").evaluate(track=>({
  track:getComputedStyle(track).backgroundColor,
  thumb:getComputedStyle(track.querySelector(".language-scroll-thumb")).backgroundColor,
  initial:getComputedStyle(track).opacity
 }));
 assert.equal(scrollbarStyle.track,"rgba(0, 0, 0, 0)",
  "Language scrollbar must have no visible background track or hover surface");
 assert.equal(scrollbarStyle.thumb,"rgb(69, 75, 84)",
  "Language scrollbar thumb must use the agreed graphite color");
 await page.locator(".language-grid").evaluate(el=>{el.scrollTop=120;});
 await page.waitForFunction(()=>document.querySelector(".language-scroll-track")?.classList.contains("is-visible"));
 const hoveredBox=await page.locator(".language-scroll-track").boundingBox();
 if(hoveredBox)await page.mouse.move(hoveredBox.x+hoveredBox.width/2,hoveredBox.y+30);
 assert.equal(await page.locator(".language-scroll-track").evaluate(el=>getComputedStyle(el).backgroundColor),
  "rgba(0, 0, 0, 0)","Hover must not create a scrollbar track background");
 // No idle timer while the mouse stays in the language form.
 await page.waitForTimeout(1150);
 assert.equal(await page.locator(".language-scroll-track").evaluate(el=>
  el.classList.contains("is-visible")),true,
  "Language thumb must stay visible while mouse is inside the form");
 await page.mouse.move(2,2);
 await page.waitForFunction(()=>{
  const track=document.querySelector(".language-scroll-track");
  return track&&!track.classList.contains("is-visible")&&parseFloat(getComputedStyle(track).opacity)<.08;
 },null,{timeout:3500});
 const modalAnimations=await dialog.evaluate(node=>({
  dialog:getComputedStyle(node).animationName,
  content:getComputedStyle([...node.children].find(el=>!el.hidden)).animationName,
  backdrop:getComputedStyle(node.parentElement).animationName
 }));
 assert.ok(modalAnimations.dialog==="none"&&
  modalAnimations.content.includes("vatraAuthReveal")&&
  modalAnimations.backdrop==="vatra-modal-backdrop-enter",
  "Language dialog shell must stay still and only its content may rise");
 assert.deepEqual(await page.locator(".language-option").evaluateAll(nodes=>
  nodes.map(node=>node.className.match(/vatra-language-choice-([a-z]+)/)?.[1])),
  ["uk","en","pl","de","fr","it","ka","bg"],
  "VATRA must show exactly eight selected languages and no removed placeholders");
 assert.equal(await page.locator(".language-option:disabled").count(),0,
  "All eight translated VATRA languages must be selectable");
 assert.equal(await page.locator("#vatra-language-search").count(),0);
 await page.locator(".language-option:not([disabled])").filter({hasText:"English"}).first().click();
 await page.waitForFunction(()=>document.documentElement.lang==="en");
 assert.equal(await page.evaluate(()=>localStorage.getItem("vatra-language")),"en","Language storage");
 assert.ok((await context.cookies()).some(x=>x.name==="vatra-language"&&x.value==="en"),"Persistent language cookie missing");
 const localizedSignup=await context.newPage();
 await localizedSignup.goto(base+"create-account.html",{waitUntil:"domcontentloaded"});
 await waitReady(localizedSignup);
 await localizedSignup.waitForFunction(()=>document.documentElement.lang==="en");
 // Opera/Chromium birthday dropdowns should never show the tiny native
 // up/down scrollbar arrows, and the graphite thumb follows pointer presence.
 await localizedSignup.locator(".vatra-select-trigger-birth-day").click();
 const dateList=localizedSignup.locator(".ui-select-options-birth-day");
 await dateList.waitFor({state:"visible"});
 const dateScroller=dateList.locator(".vatra-select-scroll-area");
 await dateScroller.hover();
 await localizedSignup.waitForFunction(()=>document.querySelector(
  ".ui-select-scroll-birth-day")?.classList.contains("vatra-form-scroll-active"));
 const dateRail=dateList.locator(".vatra-select-scroll-rail");
 await localizedSignup.waitForFunction(()=>document.querySelector(
  ".ui-select-rail-birth-day")?.classList.contains("is-visible"));
 const dateStyle=await dateScroller.evaluate(el=>{
  const rail=el.parentElement.querySelector(".vatra-select-scroll-rail");
  const thumb=rail.querySelector(".vatra-select-scroll-thumb");
  const css=getComputedStyle(el),vendor=getComputedStyle(el,"::-webkit-scrollbar");
  return {
   nativeHidden:css.scrollbarWidth==="none"||vendor.display==="none",
   active:el.classList.contains("vatra-form-scroll-active"),
   scrollable:el.scrollHeight>el.clientHeight,
   railShown:rail.classList.contains("is-visible")&&!rail.hidden,
   railColor:getComputedStyle(thumb).backgroundColor,
   rightInset:el.parentElement.getBoundingClientRect().right-rail.getBoundingClientRect().right
  };
 });
 assert.equal(dateStyle.scrollable,true,"Date dropdown should remain scrollable");
 assert.equal(dateStyle.nativeHidden,true,"Opera must never draw its native arrows in birthday lists");
 assert.equal(dateStyle.active,true,"Date scrollbar must show while mouse is inside");
 assert.equal(dateStyle.railShown,true,"Custom VATRA scrollbar must be visible while hovered");
 assert.equal(dateStyle.railColor,"rgb(69, 75, 84)","Custom thumb must be graphite gray");
 assert.ok(dateStyle.rightInset>=3,"Custom rail must stay inside the rounded popup");
 await localizedSignup.waitForTimeout(1150);
 assert.equal(await dateRail.evaluate(el=>el.classList.contains("is-visible")),
  true,"Custom scrollbar must stay visible while pointer is inside the date list");
 const thumbBox=await dateRail.locator(".vatra-select-scroll-thumb").boundingBox();
 assert.ok(thumbBox&&thumbBox.height>=25,"Scrollable list must have a draggable thumb");
 await localizedSignup.mouse.move(thumbBox.x+thumbBox.width/2,thumbBox.y+thumbBox.height/2);
 await localizedSignup.mouse.down();
 await localizedSignup.mouse.move(thumbBox.x+thumbBox.width/2,thumbBox.y+thumbBox.height/2+65,{steps:4});
 await localizedSignup.mouse.up();
 assert.ok(await dateScroller.evaluate(el=>el.scrollTop)>0,
  "Dragging the custom thumb must scroll the date choices");
 await localizedSignup.mouse.move(2,2);
 await localizedSignup.waitForFunction(()=>{
  const rail=document.querySelector(".ui-select-rail-birth-day");
  return rail&&!rail.classList.contains("is-visible")&&
   parseFloat(getComputedStyle(rail).opacity)<.1;
 },null,{timeout:3500});
 await localizedSignup.keyboard.press("Escape");
 assert.deepEqual(await localizedSignup.locator(".signup-brand-highlight").allTextContents(),["#communication","#communities","#photos","#videos","#music","#marketplace","#clips"],
  "The registration hashtags must be translated into English");
 await localizedSignup.close();
 await page.close();
 const reopened=await context.newPage();
 await reopened.goto(base,{waitUntil:"domcontentloaded"});
 await waitReady(reopened);
 assert.equal(await reopened.locator("html").getAttribute("lang"),"en","Language lost after closing tab");
 assert.equal(await reopened.locator(".login-form-kicker").textContent(),"WELCOME BACK TO VATRA",
   "English login overline must be translated");
 assert.equal(await reopened.locator(".login-form-kicker").textContent(),"WELCOME BACK TO VATRA",
   "English login heading must remain translated");
 console.log("VATRA language picker, search, cookies and tab reopen: OK");
 await reopened.evaluate(()=>{console.warn("VATRA-browser-smoke-warning");console.error("VATRA-browser-smoke-error");});
 assert.equal(await reopened.locator(".vatra-error-toast").count(),0,
  "Console diagnostics must not surface as in-app notifications");
 console.log("VATRA console stays in DevTools: OK");
 await reopened.goto(base+"create-account.html",{waitUntil:"domcontentloaded"});
 await waitReady(reopened);
 const helps=reopened.locator(".create-account-help");
 assert.equal(await helps.count(),2,"Gender and email help bubbles missing");
 await helps.nth(0).locator("summary").hover();
 await reopened.waitForFunction(()=>document.querySelectorAll(".create-account-help[open]").length===1);
 assert.equal(await helps.nth(1).isVisible(),false,"Email help must only show on the second registration step");
 await reopened.locator("#first-name").focus();
 const raised=await reopened.locator("#first-name").evaluate(el=>({
  label:el.closest(".field").querySelector("span:first-child")?.textContent.trim(),
  float:el.closest(".vatra-input-shell").classList.contains("is-floating")||
   el.closest(".vatra-input-shell").matches(":focus-within"),
  hint:el.closest(".vatra-input-shell").querySelectorAll(".vatra-floating-hint").length,
  text:el.closest(".vatra-input-shell").querySelector(".vatra-floating-hint")?.textContent.trim(),
  placeholder:el.placeholder
 }));
 assert.ok(raised.label&&raised.float&&raised.hint===1&&raised.text&&raised.placeholder===" ",
  "Registration must show one floated hint and a separate permanent caption: "+JSON.stringify(raised));
 await reopened.locator("#first-name").fill("VATRA");
 await reopened.locator("#last-name").focus();
 assert.equal(await reopened.locator("#first-name").evaluate(el=>el.closest(".vatra-input-shell").classList.contains("is-floating")),true,
  "Filled hint must remain floated after leaving the field");
 const inputStyle=await reopened.locator("#first-name").evaluate(node=>getComputedStyle(node).fontFamily);
 assert.ok(inputStyle.includes("Onest"),"Registration fields must use Onest");
 console.log("VATRA registration help and restored floating hints: OK");

 // Signup wizard: block incomplete step one, retain values on Back, and check
 // mobile display without contacting Supabase or creating real accounts.
 const wizard=await context.newPage();
 await wizard.setViewportSize({width:390,height:844});
 await wizard.goto(base+"create-account.html",{waitUntil:"domcontentloaded"});
 await waitReady(wizard);
 const progressColors=()=>wizard.locator(".signup-progress-segment").evaluateAll(nodes=>nodes.map(node=>({color:getComputedStyle(node).backgroundColor,image:getComputedStyle(node).backgroundImage})));
 assert.deepEqual(await progressColors(),[{color:"rgb(22, 72, 240)",image:"none"},{color:"rgb(230, 235, 246)",image:"none"}],"Signup step one uses VATRA blue and a neutral inactive segment");
 assert.ok(await wizard.locator(".signup-brand").evaluate(node=>["::before","::after"].every(pseudo=>["none","normal"].includes(getComputedStyle(node,pseudo).content))),"Remove corner ornaments from registration while retaining the central logo");
 assert.equal(await wizard.locator('.signup-step[data-create-account-step="2"]').isVisible(),false,"Second step must start hidden");
 await wizard.locator("#create-account-next").click();
 assert.equal(await wizard.locator('.signup-step[data-create-account-step="1"]').isVisible(),true,"Empty identity step must not advance");
 await wizard.locator("#first-name").fill("Тест");
 await wizard.locator("#last-name").fill("Користувач");
 await wizard.evaluate(()=>{
  for(const [id,value] of [["birth-day","12"],["birth-month","05"],["birth-year","2000"]]){
   const node=document.getElementById(id);
   node.value=value;
   node.dispatchEvent(new Event("change",{bubbles:true}));
  }
 });
 await wizard.locator("#create-account-next").click();
 await wizard.locator('.signup-step[data-create-account-step="2"]').waitFor({state:"visible"});
 assert.equal(await wizard.locator(".signup-progress").getAttribute("aria-valuenow"),"2","Progress should announce step two");
 await wizard.waitForFunction(()=>[...document.querySelectorAll(".signup-progress-segment")].every((node,index)=>getComputedStyle(node).backgroundColor===["rgb(22, 72, 240)","rgb(250, 71, 125)"][index]&&getComputedStyle(node).backgroundImage==="none"));
 assert.deepEqual(await progressColors(),[{color:"rgb(22, 72, 240)",image:"none"},{color:"rgb(250, 71, 125)",image:"none"}],"Completed signup segments use the blue and coral-pink VATRA logo colors");
 assert.equal(await wizard.locator('.signup-step[data-create-account-step="1"]').isVisible(),false,"Identity step should be hidden");
 await wizard.locator(".create-account-help-email summary").hover();
 await wizard.waitForFunction(()=>document.querySelector(".create-account-help-email")?.open===true);
 await wizard.locator("#email").fill("test@example.com");
 await wizard.locator("#create-account-back").click();
 assert.equal(await wizard.locator("#first-name").inputValue(),"Тест","First name must survive back navigation");
 assert.equal(await wizard.locator("#last-name").inputValue(),"Користувач","Last name must survive back navigation");
 assert.equal(await wizard.locator("#birth-year").inputValue(),"2000","Date of birth must survive back navigation");
 await wizard.locator("#create-account-next").click();
 assert.equal(await wizard.locator("#email").inputValue(),"test@example.com","Email must survive step navigation");
 assert.ok((await wizard.evaluate(()=>document.documentElement.scrollWidth-innerWidth))<=3,"Mobile signup overflows horizontally");
 await wizard.close();
 console.log("VATRA two-step signup validation, progress, mobile layout and preserved inputs: OK");

 // The footer Sign in CTA mirrors the login page footer Create account link.
 // The registration form and original top text link must stay unchanged.
 for(const [width,height] of [[390,844],[1440,900]]){
  const probe=await context.newPage();
  await probe.setViewportSize({width,height});
  await probe.goto(base+"create-account.html",{waitUntil:"domcontentloaded"});
  await waitReady(probe);
  const entry=probe.locator(".ui-create-account-footer-001 .vatra-create-account-footer-signin");
  assert.equal(await entry.count(),1);
  assert.equal(await entry.isVisible(),true,"Footer sign-in link must be visible at "+width);
  assert.equal(new URL(await entry.getAttribute("href"),base).href,base);
  assert.equal(await probe.locator(".signup-login-switch").count(),0,
   "Do not insert a secondary button inside the registration form");
  const styles=await entry.evaluate(el=>({font:getComputedStyle(el).fontFamily,
   border:getComputedStyle(el).borderTopWidth,rounded:getComputedStyle(el).borderRadius}));
  assert.ok(styles.font.includes("Onest")&&styles.border==="0px",
   "Footer sign-in must look like the other plain text footer links");
  const top=await probe.locator(".create-account-back-nav .back").evaluate(el=>({
   border:getComputedStyle(el).borderTopWidth,background:getComputedStyle(el).backgroundColor
  }));
  assert.equal(top.border,"0px","Keep the original plain upper Back link");
  await probe.locator("#first-name").fill("Тест");
  await probe.locator("#last-name").fill("Користувач");
  await probe.evaluate(()=>{
   for(const [id,value] of [["birth-day","12"],["birth-month","05"],["birth-year","2000"]]){
    const node=document.getElementById(id);
    node.value=value;
    node.dispatchEvent(new Event("change",{bubbles:true}));
   }
  });
  await probe.locator("#create-account-next").click();
  assert.equal(await entry.isVisible(),true,"Footer sign-in remains on step two");
  assert.equal(await probe.locator(".signup-form-panel .create-account-back-nav").count(),1,
   "Signup back navigation must be a child of the form card, not a header above it");
  assert.equal(await probe.locator(".signup-layout > .create-account-back-nav").count(),0);
  await probe.close();
 }
 // Both auth pages must share language-modal geometry and footer spacing.
 for(const [width,height] of [[390,844],[1024,900],[1440,900],[1920,1080]]){
  const samples=[];
  const footerSamples=[];
  for(const route of ["","create-account.html"]){
   const probe=await context.newPage();
   await probe.setViewportSize({width,height});
   await probe.goto(base+route,{waitUntil:"domcontentloaded"});
   await waitReady(probe);
   const shell=await probe.evaluate(()=>{
    const card=document.querySelector(".split,.create-account-main").getBoundingClientRect();
    const footer=document.querySelector(".footer").getBoundingClientRect();
    const container=document.querySelector(".auth-layout").getBoundingClientRect();
    const footerStyle=getComputedStyle(document.querySelector(".footer"));
    const footerNav=document.querySelector(".footer nav");
    const action=footerNav.querySelector("a:last-of-type");
    const range=document.createRange();range.selectNodeContents(action);
    const naturalActionWidth=range.getBoundingClientRect().width;
    const actionWidth=action.getBoundingClientRect().width;
    return {footerBorder:footerStyle.borderTopColor,footerBorderWidth:footerStyle.borderTopWidth,
      footerBackground:footerStyle.backgroundColor,footerHeight:footer.height,
      footerNavGap:getComputedStyle(footerNav).columnGap,footerActionExtra:actionWidth-naturalActionWidth,
      gap:footer.top-card.bottom,top:card.top-container.top,
      sideLeft:card.left,sideRight:innerWidth-card.right,
      centerDelta:Math.abs((card.top+card.bottom)/2-(container.top+container.bottom)/2),
      back:!!document.querySelector(".create-account-back-nav .back"),
      overflow:document.documentElement.scrollWidth-innerWidth};
   });
   assert.ok(shell.overflow<=3&&shell.footerActionExtra<=3,
    "Footer auth link must have natural width and no horizontal overflow at "+width+" "+route+": "+JSON.stringify(shell));
   if(footerSamples.length){
    const previous=footerSamples[0];
    assert.ok(shell.footerBorder===previous.footerBorder&&shell.footerBorderWidth===previous.footerBorderWidth&&
     shell.footerBackground===previous.footerBackground&&Math.abs(shell.footerHeight-previous.footerHeight)<=1&&
     shell.footerNavGap===previous.footerNavGap&&shell.footerActionExtra<=3&&previous.footerActionExtra<=3,
     "Sign-in and signup footer geometry must be identical at "+width+": "+JSON.stringify([previous,shell]));
   }
   assert.ok(Math.abs(shell.sideLeft-shell.sideRight)<=2&&Math.abs(shell.top-shell.gap)<=2,
    "Auth card must have symmetric side and vertical gutters at "+width+" "+route+": "+JSON.stringify(shell));
   assert.ok(shell.gap>=(width<1200?31:39),"Card must keep balanced breathing room above the footer: "+width+" "+route+" "+JSON.stringify(shell));
   footerSamples.push(shell);
   if(width>=1200)assert.ok(shell.centerDelta<=2,
    "Auth card must be centered in the available viewport: "+width+" "+route+" "+JSON.stringify(shell));
   else assert.ok(shell.top>=23&&Math.abs(shell.top-shell.gap)<=2,
    "Stacked auth card must have equal top/bottom clearance, also when it fits the viewport: "+width+" "+route+" "+JSON.stringify(shell));
   if(!route)assert.ok(!shell.back,"Login must not have a redundant Back link");
   else assert.ok(shell.back,"Signup must retain the Back link");
   await probe.locator("[data-language-trigger]").click();
   await probe.locator(".language-dialog").waitFor({state:"visible"});
   const picker=await probe.evaluate(()=>({dialog:document.querySelector(".language-dialog").getBoundingClientRect().width,grid:document.querySelector(".language-grid").getBoundingClientRect().width,count:document.querySelectorAll(".language-option").length,search:!!document.querySelector("#vatra-language-search")}));
   assert.ok(picker.count===8&&!picker.search&&picker.grid<=picker.dialog,"All eight languages without search: "+JSON.stringify(picker));
   samples.push(picker);
   await probe.close();
  }
  assert.ok(Math.abs(samples[0].grid-samples[1].grid)<=2,"Language picker width matches across auth pages");
  console.log("VATRA auth shell and language picker match "+width+"x"+height+": OK");
 }


 // Offline fallback: original V symbol, top-left placement and readable responsive type.
 for(const [width,height] of [[360,780],[390,844],[768,1024],[1440,900],[1920,1080]]){
  const page=await context.newPage();
  await page.setViewportSize({width,height});
  await page.goto(base+"offline.html",{waitUntil:"domcontentloaded"});
  await page.evaluate(()=>document.fonts.ready);
  await page.locator(".ui-offline-vatryk-001").evaluate(img=>img.decode());
  const metrics=await page.evaluate(()=>{
   const rect=sel=>document.querySelector(sel).getBoundingClientRect();
   const card=rect("main"),icon=rect(".ui-offline-vatryk-001");
   const actions=[...document.querySelectorAll(".offline-actions>*")].map(x=>x.getBoundingClientRect().height);
   return {overflow:document.documentElement.scrollWidth-innerWidth,
    cardCenter:Math.abs((card.left+card.right)/2-innerWidth/2),
    iconTop:icon.top-card.top,
    mascotLoaded:document.querySelector(".ui-offline-vatryk-001").naturalWidth>0,
    mascotInside:icon.left>=card.left&&icon.right<=card.right,
    titleSize:parseFloat(getComputedStyle(document.querySelector("h1")).fontSize),
    font:getComputedStyle(document.querySelector("h1")).fontFamily,
    hasStandaloneV:!!document.querySelector(".offline-brand img"),
    actionHeights:actions,buttonCount:actions.length};
  });
  assert.ok(metrics.overflow<=3&&metrics.cardCenter<=2,
   "Offline fallback must fit and center horizontally at "+width+": "+JSON.stringify(metrics));
  assert.ok(!metrics.hasStandaloneV&&metrics.iconTop>=15,
   "Offline mascot must appear without a standalone V at "+width+": "+JSON.stringify(metrics));
  assert.ok(metrics.mascotLoaded&&metrics.mascotInside,"Offline mascot must load and fit at "+width);
  assert.ok(metrics.font.includes("Onest")&&metrics.titleSize>=27&&
   metrics.buttonCount===2&&metrics.actionHeights.every(h=>h>=48),
   "Offline typography and touch targets must remain legible at "+width+": "+JSON.stringify(metrics));
  await page.close();
 }
 console.log("VATRA offline page responsive mascot and typography: OK");

 // Both back links use the same copy and the same leftward hover animation.
 for(const [route,lang] of [["create-account.html","uk"],["forgot.html","uk"],["reset.html","uk"],["create-account.html","en"],["forgot.html","en"],["reset.html","en"]]){
  await context.addCookies([{name:"vatra-language",value:lang,url:base}]);
  const page=await context.newPage();
  await page.addInitScript(value=>localStorage.setItem("vatra-language",value),lang);
  await page.setViewportSize({width:1440,height:900});
  await page.goto(base+route,{waitUntil:"domcontentloaded"});
  await waitReady(page);
  await page.waitForFunction(value=>document.documentElement.lang===value,lang);
  const link=page.locator(".back").first();
  const expected=lang==="uk"?"Повернутися до входу":"Back to sign-in";
  assert.equal((await link.textContent()).trim(),expected,route+" return label in "+lang);
  const appearance=await link.evaluate(el=>{const css=getComputedStyle(el);return {transition:css.transitionProperty,animation:css.animationName}});
  assert.ok(appearance.transition.includes("transform"),"Return links need the same hover motion: "+route);
  await link.hover();
  await page.waitForTimeout(220);
  const matrix=await link.evaluate(el=>getComputedStyle(el).transform);
  assert.ok(matrix.startsWith("matrix(")&&parseFloat(matrix.split(",")[4])<=-1.8,
   "Return link must move 2px to the left on hover: "+route+" "+matrix);
  if(route==="create-account.html"){
    assert.equal(await page.locator(".create-account-back-nav").evaluate(el=>getComputedStyle(el).animationName),"none");
    assert.equal(await page.locator(".signup-form-panel .narrow-form").evaluate(el=>getComputedStyle(el).animationName),"vatraAuthReveal");
   }
  else{
   assert.equal(await page.locator(".forgot-panel").evaluate(el=>getComputedStyle(el).animationName),"none");
   assert.equal(await page.locator(".forgot-panel-content").evaluate(el=>getComputedStyle(el).animationName),"vatraAuthReveal");
  }
  await page.close();
 }
 await context.addCookies([{name:"vatra-language",value:"uk",url:base}]);
 console.log("VATRA shared return label and inner-content reveal: OK");

 // A separate responsive sweep for the redesigned registration page.
 for(const [width,height] of [[360,780],[390,844],[768,1024],[1024,768],[1440,900],[1920,1080]]){
  const signup=await context.newPage();
  await signup.setViewportSize({width,height});
  await signup.goto(base+"create-account.html",{waitUntil:"domcontentloaded"});
  await waitReady(signup);
  const layout=await signup.evaluate(()=>{
   const brand=document.querySelector(".signup-brand").getBoundingClientRect();
   const form=document.querySelector(".signup-form-panel").getBoundingClientRect();
   const main=document.querySelector(".create-account-main").getBoundingClientRect();
   const nav=document.querySelector(".create-account-back-nav").getBoundingClientRect();
   const back=document.querySelector(".create-account-back-nav .back").getBoundingClientRect();
   const footerTop=document.querySelector("footer").getBoundingClientRect().top;
   const footerContent=document.querySelector(".auth-footer-content").getBoundingClientRect();
   return {overflow:document.documentElement.scrollWidth-innerWidth,
    headerAbsent:!document.querySelector(".create-account-header"),
    brandKickerAbsent:!document.querySelector(".signup-brand-eyebrow"),
    footerAligned:Math.abs(footerContent.left-brand.left)<=2&&Math.abs(footerContent.right-form.right)<=2,
    authAnimation:getComputedStyle(document.querySelector(".signup-form-panel .narrow-form")).animationName,
     stageAnimation:getComputedStyle(document.querySelector('.signup-step[data-create-account-step="1"]')).animationName,
    backText:document.querySelector(".create-account-back-nav .back").textContent.trim(),
    backAligned:Math.abs(back.right-document.querySelector(".signup-form-panel .narrow-form").getBoundingClientRect().right)<=2,
    backInside:(()=>{
     const row=document.querySelector(".signup-form-overline").getBoundingClientRect();
     const labels=document.querySelector(".signup-overline-labels").getBoundingClientRect();
     const kicker=document.querySelector(".signup-form-kicker").getBoundingClientRect();
     return nav.top>=row.top-2&&nav.bottom<=row.bottom+2&&nav.right<=form.right+1&&
      labels.left<kicker.right&&(nav.top>=labels.bottom-2||labels.right<=nav.left+2)&&nav.top>=form.top;
    })(),
    fits:main.bottom<=footerTop+1&&footerTop<=innerHeight+1,
    centerDelta:Math.abs((main.top+main.bottom)/2-footerTop/2),bottomGap:footerTop-main.bottom,
    brand:{x:brand.x,y:brand.y,w:brand.width,h:brand.height,bottom:brand.bottom},
    form:{x:form.x,y:form.y,w:form.width,h:form.height}};
  });
  assert.ok(layout.overflow<=3,"Signup overflow at "+width+": "+JSON.stringify(layout));
  assert.ok(layout.brandKickerAbsent&&layout.footerAligned,"Registration footer or brand label is misaligned at "+width+": "+JSON.stringify(layout));
  assert.equal(layout.authAnimation,"vatraAuthReveal","Whole registration form must animate like sign-in");
  assert.equal(await signup.locator("[data-step-label]").count(),0,
   "Signup must not duplicate the progress bar with visible step labels");
  assert.equal(layout.stageAnimation,"none","Only the full registration form should animate at entry");
  assert.ok(layout.headerAbsent&&layout.backAligned&&layout.backInside,
   "Signup return link must be inside the right registration card at "+width+": "+JSON.stringify(layout));
  assert.ok(layout.backText.length>0,"Signup return link is missing at "+width);
  if(width>=1200&&layout.fits)
   assert.ok(Math.abs((layout.brand.y+layout.brand.h/2)-(layout.form.y+layout.form.h/2))<=2&&layout.centerDelta<=2,
    "Signup split card must be vertically centered at "+width+": "+JSON.stringify(layout));
  if(width>=1200){
   assert.ok(layout.brand.x<layout.form.x&&Math.abs(layout.brand.y-layout.form.y)<=2,
    "Signup columns must align side-by-side at "+width);
  }else{
   assert.ok(layout.brand.bottom<=layout.form.y+2,
    "Signup brand panel must precede the form at "+width);
  }
  assert.equal(await signup.locator("#create-account-next").isVisible(),true,"Step one CTA not visible at "+width);
  console.log("VATRA signup responsive "+width+"x"+height+": OK");
  await signup.close();
 }




 // Compare auth card widths, column sizes, and whole right-form animation across breakpoints.
 for(const [width,height] of [[360,780],[390,844],[768,1024],[1024,768],[1199,900],[1200,800],[1280,800],[1440,900],[1600,796],[1600,900],[1743,723],[1920,796],[1920,1080]]){
  const snapshots=[];
  for(const route of ["","create-account.html"]){
   const probe=await context.newPage();
   await probe.setViewportSize({width,height});
   await probe.goto(base+route,{waitUntil:"domcontentloaded"});
   await waitReady(probe);
   const layout=await probe.evaluate(()=>{
    const box=s=>document.querySelector(s).getBoundingClientRect();
    const card=box(".split,.create-account-main"),brand=box(".intro-side,.signup-brand");
    const panel=box(".form-side,.signup-form-panel"),footer=box(".auth-footer-content");
    const form=document.querySelector(".form-box,.signup-form-panel .narrow-form");
    return {width:card.width,height:card.height,x:card.x,cardY:card.y,
     brandWidth:brand.width,brandHeight:brand.height,brandY:brand.y,
     panelWidth:panel.width,panelHeight:panel.height,panelY:panel.y,
     panelRight:panel.right,cardRight:card.right,footerWidth:footer.width,
     footerBottom:box(".footer").bottom,viewportHeight:innerHeight,pageScrollHeight:document.documentElement.scrollHeight,
     animation:getComputedStyle(form).animationName,
     duration:getComputedStyle(form).animationDuration,
     stageAnimation:getComputedStyle(document.querySelector(".signup-step")||form).animationName,
     overflow:document.documentElement.scrollWidth-innerWidth};
   });
   assert.ok(layout.overflow<=3,"Auth horizontal overflow "+width+" "+route);
   assert.equal(layout.animation,"vatraAuthReveal","Full form reveal missing "+width+" "+route);
   assert.equal(layout.duration,"0.3s","Form reveal timing differs "+width+" "+route);
   assert.ok(Math.abs(layout.panelRight-layout.cardRight)<=2,"Form panel misaligned "+width+" "+route);
   snapshots.push(layout);
   await probe.close();
  }
  const [login,signup]=snapshots;
  assert.ok(Math.abs(login.width-signup.width)<=2&&Math.abs(login.x-signup.x)<=2,
   "Sign-in and signup card widths/centering differ at "+width+": "+JSON.stringify(snapshots));
  assert.ok(Math.abs(login.footerWidth-signup.footerWidth)<=2,
   "Sign-in and signup footer widths differ at "+width);
  assert.equal(signup.stageAnimation,"none","Signup fields must not animate separately from header");
  if(width>=1400&&height>=780&&height<=850){
   assert.ok([login,signup].every(v=>v.footerBottom<=v.viewportHeight+2||v.pageScrollHeight>v.viewportHeight+2),
    "Short desktop pages must scroll normally if their content does not fit the viewport: "+JSON.stringify(snapshots));
  }
  if(width>=1200){
   assert.ok(Math.abs(login.cardY-signup.cardY)<=2,
    "Login and signup cards should share the same vertical center at "+width+": "+JSON.stringify(snapshots));
   assert.ok(Math.abs(login.height-signup.height)<=Math.max(56,height*.075),
    "Distinct login hero and signup artwork must retain comparable card heights at "+width+": "+JSON.stringify(snapshots));
   assert.ok(Math.abs(login.brandWidth-signup.brandWidth)<=2&&
    Math.abs(login.panelWidth-signup.panelWidth)<=2,
    "Auth columns differ at "+width+": "+JSON.stringify(snapshots));
   assert.ok(Math.abs(signup.brandHeight-signup.panelHeight)<=2,
    "Signup panel heights differ at "+width);
  }else if(width<1200){
   assert.ok(login.panelY<login.brandY,"Sign-in should stack form first "+width);
   assert.ok(signup.brandY<signup.panelY,"Signup should stack branding first "+width);
  }
  console.log("VATRA auth card size & whole-form reveal "+width+"x"+height+": OK");
 }
 const stepTwo=await context.newPage();
 await stepTwo.setViewportSize({width:1440,height:900});
 await stepTwo.goto(base+"create-account.html",{waitUntil:"domcontentloaded"});
 await waitReady(stepTwo);
 await stepTwo.locator("#first-name").fill("Тест");
 await stepTwo.locator("#last-name").fill("Користувач");
 await stepTwo.evaluate(()=>{
  for(const [id,value] of [["birth-day","12"],["birth-month","05"],["birth-year","2000"]]){
   const control=document.getElementById(id);control.value=value;
   control.dispatchEvent(new Event("change",{bubbles:true}));
  }
 });
 await stepTwo.evaluate(()=>{
  window.__vatraSignupRevealCount=0;
  const content=document.querySelector(".signup-form-panel .narrow-form");
  content.addEventListener("animationstart",e=>{
   if(e.target===content&&e.animationName==="vatraAuthReveal")window.__vatraSignupRevealCount++;
  });
 });
 await stepTwo.locator("#create-account-next").click();
 await stepTwo.locator('.signup-step[data-create-account-step="2"]').waitFor({state:"visible"});
 await stepTwo.waitForFunction(()=>window.__vatraSignupRevealCount>=1);
 const secondStageMotion=await stepTwo.evaluate(()=>{
  const content=document.querySelector(".signup-form-panel .narrow-form");
  return {content:getComputedStyle(content).animationName,
   shell:getComputedStyle(document.querySelector(".signup-form-panel")).animationName,
   heading:getComputedStyle(document.querySelector('[data-step-heading="2"]')).animationName,
   fields:getComputedStyle(document.querySelector('.signup-step[data-create-account-step="2"]')).animationName,
   logoPanel:getComputedStyle(document.querySelector(".signup-brand")).animationName,
   includesTitle:content.contains(document.querySelector('[data-step-heading="2"]')),
   includesProgress:content.contains(document.querySelector(".signup-progress")),
   includesFields:content.contains(document.querySelector('.signup-step[data-create-account-step="2"]'))};
 });
 assert.ok(secondStageMotion.content==="vatraAuthReveal"&&
  ["shell","heading","fields","logoPanel"].every(key=>secondStageMotion[key]==="none")&&
  secondStageMotion.includesTitle&&secondStageMotion.includesProgress&&secondStageMotion.includesFields,
  "On signup step two, headline, progress and fields must rise together: "+JSON.stringify(secondStageMotion));
 await stepTwo.locator("#create-account-back").click();
 await stepTwo.waitForFunction(()=>window.__vatraSignupRevealCount>=2);
 assert.equal(await stepTwo.locator('.signup-step[data-create-account-step="1"]').isVisible(),true);
 await stepTwo.locator("#create-account-next").click();
 await stepTwo.waitForFunction(()=>window.__vatraSignupRevealCount>=3);
 const stepTwoGeometry=await stepTwo.evaluate(()=>{
  const r=s=>document.querySelector(s).getBoundingClientRect();
  const card=r(".create-account-main"),panel=r(".signup-form-panel"),active=r('.signup-step[data-create-account-step="2"]');
  return {overflow:document.documentElement.scrollWidth-innerWidth,
   activeWidth:active.width,panelWidth:panel.width,panelBottom:panel.bottom,cardBottom:card.bottom};
 });
 assert.ok(stepTwoGeometry.overflow<=3&&stepTwoGeometry.activeWidth<=stepTwoGeometry.panelWidth&&
  stepTwoGeometry.panelBottom<=stepTwoGeometry.cardBottom+2,
  "Desktop second registration step must fit inside the resized card: "+JSON.stringify(stepTwoGeometry));
 await stepTwo.close();
 console.log("VATRA resized signup step 2 desktop: OK");




 // Floating hints must animate on focus/value, stay clear of errors, and
 // validation messages still expire independently of the field contents.
 for(const [route,fieldId,action] of [["","#email","#login-form button[type='submit']"],
  ["create-account.html","#first-name","#create-account-next"],
  ["forgot.html","#email","#forgot-form button[type='submit']"]]){
  const probe=await context.newPage();
  await probe.setViewportSize({width:1440,height:900});
  await probe.goto(base+route,{waitUntil:"domcontentloaded"});
  await waitReady(probe);
  const field=probe.locator(fieldId);
  const metrics=()=>field.evaluate(el=>{
   const shell=el.closest(".vatra-input-shell");
   const hint=shell?.querySelector(".vatra-floating-hint");
   const ir=el.getBoundingClientRect(),hr=hint?.getBoundingClientRect();
   return {placeholder:el.placeholder,
    floating:shell?.classList.contains("is-floating")||shell?.matches(":focus-within"),
    hintCount:shell?.querySelectorAll(".vatra-floating-hint").length,
    hintText:hint?.textContent.trim(),hintTop:hr?.top,hintBottom:hr?.bottom,
    inputTop:ir.top,inputBottom:ir.bottom,inputMid:(ir.top+ir.bottom)/2,
    oldInlineErrors:el.closest(".field").querySelectorAll(".field-error").length,
    invalid:el.getAttribute("aria-invalid")};
  });
  const empty=await metrics();
  assert.ok(empty.hintText&&empty.hintCount===1&&!empty.floating&&empty.placeholder===" "&&
    Math.abs((empty.hintTop+empty.hintBottom)/2-empty.inputMid)<=3,
    "Unfocused empty hint must be centered: "+route+" "+JSON.stringify(empty));
  await field.focus();
  await probe.waitForTimeout(260); // Wait until the 180ms floating-hint transition finishes.
  const focused=await metrics();
  assert.ok(focused.floating&&focused.hintBottom<=focused.inputTop+24,
    "On focus the hint must rise above the text cursor: "+route+" "+JSON.stringify(focused));
  await probe.locator(action).click();
  await probe.waitForTimeout(240);
  const error=await metrics();
  assert.equal(await probe.locator("input[aria-invalid=true],select[aria-invalid=true]").count(),1,"Only the field named in the validation toast is marked");
  assert.ok(error.invalid==="true"&&error.oldInlineErrors===0&&
   error.hintCount===1&&error.placeholder===" "&&
   (error.floating?error.hintBottom<=error.inputTop+24:
    Math.abs((error.hintTop+error.hintBottom)/2-error.inputMid)<=3),
   "Validation must not create legacy inline error nodes: "+route+" "+JSON.stringify(error));
  await probe.locator(".vatra-toast-item--error.is-visible").first().waitFor({state:"visible"});
  await probe.waitForTimeout(5800);
  assert.equal(await field.getAttribute("aria-invalid"),null,
   "Validation error must expire without typing: "+route);
  assert.equal(await probe.locator(".field-error").count()>0,false,
   "All errors in that empty form must expire: "+route);
  await probe.locator(action).click();
  assert.equal(await field.getAttribute("aria-invalid"),"true",
   "An unchanged empty field must still fail on next submit: "+route);
  await field.fill("edited");
  assert.equal(await field.getAttribute("aria-invalid"),null,
   "Editing must clear field errors immediately: "+route);
  await field.blur();
  assert.equal(await field.evaluate(el=>el.closest(".vatra-input-shell").classList.contains("is-floating")),true,
   "The floating hint must remain up when a field has a value: "+route);
  await field.fill("");
  await field.blur();
  await probe.waitForTimeout(240);
  const cleared=await metrics();
  assert.ok(!cleared.floating&&Math.abs((cleared.hintTop+cleared.hintBottom)/2-cleared.inputMid)<=3,
   "Cleared field must return its empty hint to the center after blur: "+route+" "+JSON.stringify(cleared));
  await probe.close();
 }
 // Consent error must appear in a separate grid row aligned with the label,
 // not as a fragment within the policy links.
 for(const [width,language] of [[1280,"en"],[390,"uk"]]){
  await context.addCookies([{name:"vatra-language",value:language,url:base}]);
  const consentProbe=await context.newPage();
  await consentProbe.setViewportSize({width,height:900});
  await consentProbe.goto(base+"create-account.html",{waitUntil:"domcontentloaded"});
  await waitReady(consentProbe);
  await consentProbe.waitForFunction(lang=>document.documentElement.lang===lang,language);
  await consentProbe.locator("#first-name").fill("Тест");
  await consentProbe.locator("#last-name").fill("Користувач");
  await consentProbe.evaluate(()=>{
   for(const [id,value] of [["birth-day","01"],["birth-month","01"],["birth-year","2000"]]){
    const node=document.getElementById(id);node.value=value;
    node.dispatchEvent(new Event("change",{bubbles:true}));
   }
  });
  await consentProbe.locator("#create-account-next").click();
  await consentProbe.locator("#email").fill("demo@example.test");
  await consentProbe.locator("#password").fill("VeryStrong@12345");
  await consentProbe.locator("#password-confirm").fill("VeryStrong@12345");
  await consentProbe.locator('#signup-form button[type="submit"]').click();
  const consentFeedback=await consentProbe.locator(".check-terms").evaluate(label=>({
   oldInlineErrors:label.querySelectorAll(".field-error").length,
   invalid:label.querySelector("input")?.getAttribute("aria-invalid")
  }));
  assert.ok(consentFeedback.oldInlineErrors===0&&consentFeedback.invalid==="true",
   "Consent validation must create no old inline error nodes");
  await consentProbe.locator(".vatra-toast-item--error.is-visible").last().waitFor({state:"visible"});
  await consentProbe.close();
 }
 await context.addCookies([{name:"vatra-language",value:"en",url:base}]);
 console.log("VATRA floating hints, error spacing, and temporary validation: OK");
 // Each page uses the same language modal with a centered SVG X.
 for(const route of ["","create-account.html"]){
  const probe=await context.newPage();
  await probe.setViewportSize({width:390,height:844});
  await probe.goto(base+route,{waitUntil:"domcontentloaded"});
  await waitReady(probe);
  await probe.locator("[data-language-trigger]").click();
  assert.equal(await probe.locator("#vatra-language-search").count(),0);
  assert.equal(await probe.locator(".language-option").count(),8);
  await probe.locator(".language-close").click();
  assert.equal(await probe.locator(".language-dialog").isVisible(),false);
  await probe.close();
 }
 console.log("VATRA cross alignment and clearing across auth/legal pages: OK");
 // account.html redirects unauthenticated visitors to sign-in; its footer
 // structure is covered by the static checks instead of the guest browser run.
 // Legal navigation must keep the original VATRA entry page through hub-reader cycles.
 {
  const legalNav=await context.newPage();
  await legalNav.goto(base,{waitUntil:"load"});
  await legalNav.evaluate(()=>{
   const anchor=document.createElement("a");anchor.href="terms.html";anchor.className="vatra-test-legal-entry-001";
   document.body.append(anchor);anchor.click();
  });
  await legalNav.waitForURL(/\/terms(?:\.html)?$/);
  assert.equal(await legalNav.locator(".vatra-document-origin-001").isVisible(),true,
   "Opening Terms from VATRA must show the original return link");
  assert.equal(new URL(await legalNav.locator(".vatra-document-origin-001").getAttribute("href"),base).pathname,
   "/VATRA/","Terms must return to the original VATRA page");
  await legalNav.locator(".vatra-document-back-001").click();
  await legalNav.waitForURL(/\/documents(?:\.html)?$/);
  assert.equal(await legalNav.locator(".vatra-documents-origin-001").isVisible(),true,
   "Hub must preserve the entry page rather than return to Terms");
  assert.equal(new URL(await legalNav.locator(".vatra-documents-origin-001").getAttribute("href"),base).pathname,
   "/VATRA/","Hub must remember VATRA as the original entry page");
  assert.equal(await legalNav.locator(".vatra-documents-home-link-001").isVisible(),false);
  await legalNav.locator(".vatra-documents-card-001").first().click();
  await legalNav.waitForURL(/\/terms(?:\.html)?$/);
  assert.equal(await legalNav.locator(".vatra-document-origin-001").isVisible(),true,
   "Opening Terms again must not erase the original return link");
  assert.equal(new URL(await legalNav.locator(".vatra-document-origin-001").getAttribute("href"),base).pathname,
   "/VATRA/","Terms after hub must return to original VATRA page");
  assert.equal(await legalNav.locator(".vatra-document-back-001").isVisible(),true);
  await legalNav.locator(".vatra-document-origin-001").click();
  await legalNav.waitForURL(url=>url.pathname==="/VATRA/"||url.pathname==="/VATRA/index.html");
  await legalNav.close();
  const direct=await context.newPage();
  await direct.goto(base+"documents.html",{waitUntil:"load"});
  assert.equal(await direct.locator(".vatra-documents-origin-001").isVisible(),false,
   "Direct document-hub visit must not reuse another tab's origin");
  assert.equal(await direct.locator(".vatra-documents-home-link-001").isVisible(),true);
  await direct.locator(".vatra-documents-card-001").first().click();
  await direct.waitForURL(/\/terms(?:\.html)?$/);
  assert.equal(await direct.locator(".vatra-document-origin-001").isVisible(),false,
   "Direct document visit must not invent an external return target");
  assert.equal(await direct.locator(".vatra-document-back-001").isVisible(),true);
  await direct.close();
 }
 for(const route of ["forgot.html","reset.html"]){
  const probe=await context.newPage();
  await probe.setViewportSize({width:390,height:844});
  await probe.goto(base+route,{waitUntil:"load"});
  await probe.locator(".footer nav>a").first().waitFor({state:"attached",timeout:10000});
  const links=await probe.locator(".footer nav>a").evaluateAll(nodes=>nodes.map(n=>({
   href:new URL(n.href,document.baseURI).pathname,text:n.textContent.trim()
  })));
  assert.equal(links.filter(x=>x.href==="/VATRA/create-account").length,1,
   "Create account CTA missing from "+route+": "+JSON.stringify(links));
  assert.equal(links.filter(x=>x.href==="/VATRA/").length,1,
   "Sign-in CTA missing from "+route+": "+JSON.stringify(links));
  for(const target of ["/VATRA/terms","/VATRA/privacy","/VATRA/cookies"])
   assert.equal(links.filter(x=>x.href===target).length,1,
    "Keep original document footer links "+route+": "+target);
  await probe.close();
 }
 // Footers must render navigation links uniformly — no boxed sign-in button.
 for(const route of ["","create-account.html","forgot.html","reset.html"]){
  const page=await context.newPage();
  await page.goto(base+route,{waitUntil:"domcontentloaded"});
  await waitReady(page);
  const looks=await page.locator(".footer nav>a").evaluateAll(nodes=>nodes.map(node=>{
   const css=getComputedStyle(node);
   return {href:new URL(node.href).pathname,border:css.borderTopWidth,
    background:css.backgroundColor,font:css.fontFamily,size:css.fontSize};
  }));
  assert.ok(looks.every(x=>x.font.includes("Onest")&&x.border==="0px"),
   "Footer links need consistent unboxed typography: "+route+" "+JSON.stringify(looks));
  await page.close();
 }
 // The 404 title must be consistent in the HTML fallback and both languages,
 // including an unknown URL served as the root 404 document.
 const titleContext=await browser.newContext({locale:"uk-UA",serviceWorkers:"block"});
 await titleContext.route(url=>url.pathname.endsWith("/assets/js/host.js"),route=>route.fulfill({
  status:200,contentType:"text/javascript",body:"window.VATRA_HOST_ALLOWED=true;"
 }));
 for(const [language,expected] of [["uk","VATRA"],
  ["en","VATRA"]]){
  // VATRA's language cookie is authoritative over localStorage.
  await titleContext.addCookies([{name:"vatra-language",value:language,url:base}]);
  const tab=await titleContext.newPage();
  await tab.addInitScript(lang=>localStorage.setItem("vatra-language",lang),language);
  await tab.goto(base+"404.html",{waitUntil:"load"});
  await tab.waitForFunction(lang=>document.documentElement.lang===lang,language);
  assert.equal(await tab.title(),expected,
   "Missing-page tab title must display only VATRA: "+language);
  const verifyMissingPage=async()=>{
   await tab.waitForFunction(()=>!document.documentElement.classList.contains("i18n-pending"));
   const mascot=await tab.evaluate(async()=>{
    const image=document.querySelector(".ui-404-vatryk-001");
    const heading=document.querySelector("#error-heading");
    const home=document.querySelector(".error-home-link");
    const box=image?.getBoundingClientRect(),title=heading?.getBoundingClientRect(),button=home?.getBoundingClientRect();
    const background=image&&getComputedStyle(image).backgroundImage;
    const art=new Image();art.src="/VATRA/assets/vatryk/vatryk_detective.webp";
    let decoded=false;try{await art.decode();decoded=art.naturalWidth>0;}catch(_){}
    return {loaded:decoded&&image?.tagName==="SPAN"&&background.includes("vatryk_detective.webp"),
     centered:!!box&&Math.abs((box.left+box.right)/2-innerWidth/2)<24,
     responsive:!!box&&box.width<=innerWidth-20&&box.height<=innerHeight,
     order:!!box&&!!title&&!!button&&box.bottom<=title.top+1&&title.bottom<=button.top+1,
     visibleHeading:!!title&&title.width>0&&title.height>0&&getComputedStyle(heading).visibility==="visible",
     message:heading?.textContent.trim(),button:[...home.querySelectorAll("span:not([hidden])")].map(el=>el.textContent.trim()).join(" "),target:home?.href,
     noErrorCard:!document.querySelector(".error-card,.error-code,.error-description,header,footer"),
     neutralBackground:getComputedStyle(document.body).backgroundColor==="rgb(245, 245, 245)"&&getComputedStyle(document.body).backgroundImage==="none",
     verticallyCentered:!!box&&!!button&&Math.abs((box.top+button.bottom)/2-innerHeight/2)<28};
   });
   assert.ok(mascot.loaded&&mascot.centered&&mascot.responsive&&mascot.order&&mascot.visibleHeading&&mascot.noErrorCard&&mascot.neutralBackground&&mascot.verticallyCentered,
    "404 must display the centered detective, visible heading and return button: "+JSON.stringify(mascot));
   assert.equal(mascot.message,language==="en"?"This page doesn't exist":"Такої сторінки немає");
   assert.equal(mascot.button,language==="en"?"Back to home":"На головну");
   assert.equal(mascot.target,new URL("/VATRA/",base).href,"Direct or unknown referrers must resolve to the VATRA home page");
  };
  await verifyMissingPage();
  const missing=await tab.goto(base+"missing/nested-example",{waitUntil:"load"});
  assert.equal(missing.status(),404,"An unknown URL must keep its HTTP 404 status");
  await verifyMissingPage();
  assert.equal(await tab.locator(".ui-404-vatryk-001").evaluate(el=>{
   const event=new MouseEvent("contextmenu",{bubbles:true,cancelable:true});
   return el.dispatchEvent(event);
  }),false,"Decorative 404 Vatryk must not open the image context menu");
  await tab.goto(base+"terms",{waitUntil:"load"});
  const previous=tab.url();
  await tab.evaluate(url=>location.assign(url),base+"missing/return-example");
  await tab.waitForURL("**/missing/return-example");
  await tab.waitForFunction(()=>!document.documentElement.classList.contains("i18n-pending")&&document.querySelector(".vatra-404-back-label-001")?.hidden===false);
  assert.equal(await tab.locator(".error-home-link").evaluate(el=>el.href),previous,"A missing page must return to the actual internal referring page");
  assert.equal(await tab.locator(".vatra-404-back-label-001").textContent(),language==="en"?"Go back":"Повернутися назад");
  await tab.locator(".error-home-link").click();
  await tab.waitForURL(previous);
  await tab.close();
 }
 await titleContext.close();
 // Page-to-page footer typography: legal links and language controls use
 // one readable Onest scale, while copyright remains visually secondary.
 let baselineFooterAppearance=null;
 for(const route of ["","create-account.html","forgot.html","reset.html"]){
  const probe=await context.newPage();
  await probe.setViewportSize({width:390,height:844});
  await probe.goto(base+route,{waitUntil:"domcontentloaded"});
  if(["","create-account.html","forgot.html","reset.html"].includes(route))
   await waitReady(probe);
  else await probe.evaluate(()=>document.fonts.ready);
  const footerTypography=await probe.evaluate(()=>{
   const copyright=document.querySelector(".auth-footer-content>span");
   const nav=document.querySelector(".footer nav");
   const link=nav.querySelector("a");
   const language=nav.querySelector(".language-trigger");
   const info=e=>({font:getComputedStyle(e).fontFamily,size:parseFloat(getComputedStyle(e).fontSize)});
   const footer=document.querySelector(".footer");
   const fs=getComputedStyle(footer),ns=getComputedStyle(nav),ls=getComputedStyle(link);
   return {copy:info(copyright),nav:info(nav),link:info(link),language:info(language),
    style:{minHeight:fs.minHeight,paddingTop:fs.paddingTop,paddingBottom:fs.paddingBottom,
     borderTop:fs.borderTop,background:fs.backgroundColor,color:fs.color,
     navGap:ns.gap,linkMinHeight:ls.minHeight},
    overflow:document.documentElement.scrollWidth-innerWidth};
  });
  assert.ok(footerTypography.overflow<=3&&
   Object.values(footerTypography).filter(x=>x&&x.font).every(x=>x.font.includes("Onest"))&&
   footerTypography.copy.size===13&&footerTypography.nav.size===13&&
   footerTypography.link.size===13&&footerTypography.language.size===13,
   "Shared footer typography mismatch on "+route+": "+JSON.stringify(footerTypography));
  assert.equal(footerTypography.style.linkMinHeight,"40px",
   "Footer navigation touch area should be uniform across pages: "+route);
  if(!baselineFooterAppearance)baselineFooterAppearance=footerTypography.style;
  else assert.deepEqual(footerTypography.style,baselineFooterAppearance,
   "Footer border, background, spacing, navigation and link height must match across page types: "+route);
  await probe.close();
 }
 console.log("VATRA guest footer links and account creation labels: OK");


 // Compare actual typography, button color and brand logo motion on auth pages.
 for(const [width,height] of [[390,844],[1440,900],[1920,1080]]){
  const settings=[];
  for(const route of ["","create-account.html"]){
   const probe=await context.newPage();
   await probe.setViewportSize({width,height});
   await probe.goto(base+route,{waitUntil:"domcontentloaded"});
   await waitReady(probe);
   if(!route)await probe.locator(".vatra-login-hero-layer-001.is-active").waitFor({state:"visible"});
   const v=await probe.evaluate(()=>{
    const login=!!document.querySelector(".site");
    const style=sel=>{
     const e=document.querySelector(sel),s=getComputedStyle(e),b=e.getBoundingClientRect();
     return {fontSize:s.fontSize,color:s.color,fontWeight:s.fontWeight,lineHeight:s.lineHeight,
       letterSpacing:s.letterSpacing,width:b.width,animation:s.animationName,duration:s.animationDuration};
    };
    return {kicker:style(login?".login-form-kicker":".signup-form-kicker"),
      heading:style(login?".form-box h2":".signup-step-heading h1"),
      desc:style(login?".login-description":".signup-step-heading .subtitle"),
      logo:style(login?".vatra-login-hero-image-001":".signup-brand-symbol"),
      copyAlign:getComputedStyle(document.querySelector(login?".intro-copy":".signup-brand-copy")).textAlign,
      svg:login?new URL(document.querySelector(".vatra-login-hero-layer-001.is-active").currentSrc).pathname.split("/assets/")[1]:document.querySelector(".signup-brand-symbol").getAttribute("src"),
      primary:getComputedStyle(document.querySelector(login?".form-box .action.primary":".signup-form-panel .action.primary")).backgroundImage};
   });
   assert.equal(v.copyAlign,"center","Promo copy must be centered "+route+" "+width);
   settings.push(v);
   await probe.close();
  }
  const [login,signup]=settings;
  for(const key of ["kicker","heading","desc"])
   for(const prop of ["fontSize","color","fontWeight","lineHeight","letterSpacing"])
    assert.equal(login[key][prop],signup[key][prop],
     "Typography mismatch "+width+" "+key+"."+prop+": "+JSON.stringify(settings));
  assert.equal(login.primary,signup.primary,"CTA gradients must match "+width);
  assert.match(login.svg,/^illustrations\/login_hero-0[123]\.webp$/,"Login must use one of the three supplied hero illustrations at "+width);
  assert.equal(signup.svg,"assets/logo/logo_symbol.svg","Signup must retain the brand symbol at "+width);
  assert.equal(login.logo.animation,"none","The login hero must not rotate or pulse at "+width);
  assert.ok(signup.logo.animation.includes("vatraSignupSymbol"),
   "Signup brand symbol animation must remain intact at "+width);
  assert.ok(login.logo.width>0&&(width<1200?signup.logo.width===0:signup.logo.width>0),
   "Login hero stays visible; signup artwork is intentionally hidden on narrow screens at "+width);
  console.log("VATRA matching typography & separate login hero "+width+"x"+height+": OK");
 }
 // Standalone legal readers use one return link, and the hub contains six banners.
 for(const [width,height] of [[360,780],[390,844],[768,1024],[1024,768],[1440,900],[1920,1080]]){
  for(const route of ["documents.html","terms.html","privacy.html","cookies.html","commerce.html","rules.html","verification.html"]){
   const docs=await context.newPage();
   await docs.setViewportSize({width,height});
   await docs.goto(base+route,{waitUntil:"load"});
   const sizes=await docs.evaluate(()=>{
    const hub=document.body.classList.contains("vatra-documents-home-001");
    const rect=selector=>document.querySelector(selector)?.getBoundingClientRect();
    const main=rect(hub?".vatra-documents-main-001":".policy-main");
    const footer=rect(hub?".vatra-documents-footer-001":".vatra-document-footer-001");
    const back=rect(hub?".vatra-documents-home-link-001":".vatra-document-back-001");
    const top=rect(".vatra-document-top-001");
    const header=rect(hub?".vatra-documents-intro-001":".policy-header");
    const links=[...document.querySelectorAll(".vatra-documents-card-001")].map(el=>new URL(el.getAttribute("href"),location.href).pathname);
    return {hub,overflow:document.documentElement.scrollWidth-innerWidth,
     exists:!!(main&&footer&&back&&header&&(hub||top)),
     mainLeft:main?.left,mainRight:main?.right,footLeft:footer?.left,footRight:footer?.right,
     topLeft:top?.left,topRight:top?.right,backLeft:back?.left,backRight:back?.right,
     backHref:new URL(document.querySelector(hub?".vatra-documents-home-link-001":".vatra-document-back-001").getAttribute("href"),location.href).pathname,
     headerHeight:header?.height,tabCount:document.querySelectorAll(".policy-tabs a").length,
     oldNavCount:document.querySelectorAll(".policy-top,.policy-tabs-shell,.policy-top-actions").length,
     documentLinks:links,
     originBackPresent:!!document.querySelector(".vatra-document-origin-001"),
     logoPresent:!!document.querySelector(".vatra-documents-identity-001,.vatra-documents-eyebrow-001"),
     fontFamily:getComputedStyle(document.body).fontFamily,
     hasDecorativeRings:(hub?[...document.querySelectorAll(".vatra-documents-card-001")]:[document.querySelector(".policy-header")]).some(el=>el&&["::before","::after"].some(pseudo=>{const style=getComputedStyle(el,pseudo);return style.content!=="none"&&style.content!=="normal"&&style.display!=="none";}))};
   });
   assert.ok(sizes.originBackPresent&&!sizes.logoPresent,"Legal pages need a contextual back link and no documents logo/overline");
   assert.ok(sizes.fontFamily.includes("Onest")&&!sizes.hasDecorativeRings,
    "Documents must use VATRA Onest typography and no decorative circles: "+route+" "+JSON.stringify(sizes));
   assert.ok(sizes.exists&&sizes.overflow<=3&&sizes.oldNavCount===0&&sizes.tabCount===0,
    "Documents must omit legacy navigation and avoid horizontal overflow: "+width+" "+route+" "+JSON.stringify(sizes));
   assert.ok(Math.abs(sizes.mainLeft-sizes.footLeft)<=2&&Math.abs(sizes.mainRight-sizes.footRight)<=2,
    "Document footer/content alignment at "+width+" "+route+": "+JSON.stringify(sizes));
   assert.ok(sizes.backLeft>=-2&&sizes.backRight<=width+2&&sizes.headerHeight>80,
    "Document back link or hero outside viewport "+width+" "+route+": "+JSON.stringify(sizes));
   if(sizes.hub){
    assert.equal(sizes.backHref,"/VATRA/","Documents hub must return to VATRA");
    assert.deepEqual(sizes.documentLinks,["/VATRA/terms","/VATRA/privacy","/VATRA/cookies","/VATRA/commerce","/VATRA/rules","/VATRA/verification"],"Documents hub needs exactly six banners");
   }else{
    assert.equal(sizes.backHref,"/VATRA/documents","Document back link must target documents hub");
    assert.ok(Math.abs(sizes.mainLeft-sizes.topLeft)<=2&&Math.abs(sizes.mainRight-sizes.topRight)<=2,
     "Document return link container must align with content "+route+": "+JSON.stringify(sizes));
   }
   await docs.close();
  }
  console.log("VATRA documents hub/readers geometry "+width+"x"+height+": OK");
 }
 for(const route of ["forgot.html","reset.html"]){
  const other=await context.newPage();
  await other.setViewportSize({width:390,height:844});
  await other.goto(base+route,{waitUntil:"load"});
  const footer=await other.locator(".auth-footer-content").evaluate(node=>{
   const rect=node.getBoundingClientRect();
   return {left:rect.left,right:rect.right,scrollWidth:document.documentElement.scrollWidth,viewport:innerWidth};
  });
  assert.ok(footer.left>=0&&footer.right<=footer.viewport+1&&footer.scrollWidth<=footer.viewport+3,
   "Supporting page footer not constrained to viewport: "+route);
  await other.close();
 }

 // Recovery design and typography across language, viewport and OTP step.
 for(const [width,height,language] of [[390,844,"uk"],[1440,900,"en"]]){
  await context.addCookies([{name:"vatra-language",value:language,url:base}]);
  const recoveryPage=await context.newPage();
  await recoveryPage.setViewportSize({width,height});
  await recoveryPage.goto(base+"forgot.html",{waitUntil:"domcontentloaded"});
  await waitReady(recoveryPage);
  await recoveryPage.waitForFunction(lang=>document.documentElement.lang===lang,language);
  // Compare final positions, not the brief translated Y coordinates of the
  // entry animation. Keep the reveal itself tested separately below.
  await recoveryPage.locator(".forgot-panel").evaluate(panel=>
   Promise.all(panel.getAnimations().map(animation=>animation.finished.catch(()=>null))));
  const metrics=await recoveryPage.evaluate(()=>{
   const panel=document.querySelector(".forgot-panel").getBoundingClientRect();
   const headline=document.querySelector("#forgot-title").getBoundingClientRect();
   const form=document.querySelector("#forgot-form").getBoundingClientRect();
   const style=getComputedStyle(document.querySelector("#forgot-title"));
   const font=getComputedStyle(document.querySelector("#email"));
   const header=document.querySelector(".forgot-panel-header").getBoundingClientRect();
   const intro=document.querySelector(".forgot-intro").getBoundingClientRect();
   const panelCenter=panel.left+panel.width/2;
   const main=document.querySelector(".center-main").getBoundingClientRect();
   return {panelX:panel.x,panelRight:panel.right,panelWidth:panel.width,
    topGap:panel.top-main.top,bottomGap:main.bottom-panel.bottom,
    sideLeft:panel.left,sideRight:innerWidth-panel.right,
    headlineX:headline.x,formX:form.x,overflow:document.documentElement.scrollWidth-innerWidth,
    formWidth:form.width,headerWidth:header.width,introWidth:intro.width,
    centered:Math.abs(form.left+form.width/2-panelCenter),
    fontFamily:style.fontFamily,fontSize:parseFloat(style.fontSize),inputFont:font.fontFamily};
  });
  assert.ok(metrics.panelX>=0&&metrics.panelRight<=width+1&&metrics.overflow<=2&&
   Math.abs(metrics.sideLeft-metrics.sideRight)<=2&&Math.abs(metrics.topGap-metrics.bottomGap)<=6&&
   Math.abs(metrics.headlineX-metrics.formX)<2&&
   metrics.fontFamily.includes("Onest")&&metrics.inputFont.includes("Onest")&&
   metrics.fontSize>=29&&metrics.fontSize<=41,
   "Recovery panel must be centered, readable and aligned at "+width+" "+language+": "+JSON.stringify(metrics));
  assert.ok(metrics.formWidth<=520.5&&Math.abs(metrics.centered)<=1.5&&
   Math.abs(metrics.formWidth-metrics.headerWidth)<=1.5&&
   Math.abs(metrics.formWidth-metrics.introWidth)<=1.5&&
   (width<768||Math.abs(metrics.formWidth-520)<=1),
   "Recovery form must use the same centered 520px content column as login and registration: "+JSON.stringify(metrics));
  const forgotCaption=await recoveryPage.locator('#forgot-form .vatra-forgot-inline-01');
  // CSS-clipped captions remain accessible; Playwright's visibility heuristic
  // may still count their tiny layout rectangle as visible.
  const hiddenCaption=await forgotCaption.evaluate(el=>({
   style:getComputedStyle(el).clipPath,
   label:el.textContent.trim(),
   font:getComputedStyle(el).fontFamily
  }));
  assert.equal(hiddenCaption.style,"inset(50%)");
  assert.ok(hiddenCaption.label.length>0,"Accessible email label must remain in the DOM");
  // One reveal belongs to the full card, including the top back control,
  // V mark, heading, fields and explanatory note — not to separate fragments.
  const motion=await recoveryPage.evaluate(()=>{
   const panel=document.querySelector(".forgot-panel"),intro=document.querySelector(".forgot-intro"),
    header=document.querySelector(".forgot-panel-header"),form=document.querySelector("#forgot-form"),
    note=document.querySelector("#recovery-note"),back=document.querySelector(".forgot-panel-header .back"),
    brand=document.querySelector(".forgot-panel-brand");
   const style=node=>getComputedStyle(node);
   return {card:style(panel).animationName,content:style(document.querySelector(".forgot-panel-content")).animationName,intro:style(intro).animationName,
    form:style(form).animationName,note:style(note).animationName,
    header:style(header).animationName,
    back:style(back).fontFamily,backSize:parseFloat(style(back).fontSize),
    brandBorder:style(brand).borderStyle,
    cardFont:style(panel).fontFamily};
  });
  assert.ok(motion.card==="none"&&motion.content.includes("vatraAuthReveal")&&
   ["intro","form","note","header"].every(part=>motion[part]==="none")&&
   motion.back.includes("Onest")&&motion.backSize===13&&motion.brandBorder==="none",
   "Recovery must animate the entire card once, including visible navigation: "+JSON.stringify(motion));
  const registrationBack=await (async()=>{
   const probe=await context.newPage();
   await probe.goto(base+"create-account.html",{waitUntil:"domcontentloaded"});
   await waitReady(probe);
   const result=await probe.locator(".create-account-back-nav .back").evaluate(node=>{
    const s=getComputedStyle(node);
    return {font:s.fontFamily,size:s.fontSize,weight:s.fontWeight,
     background:s.backgroundColor,border:s.borderTopWidth,color:s.color};
   });
   await probe.close();
   return result;
  })();
  const recoveryBack=await recoveryPage.locator(".forgot-panel-header .back").evaluate(node=>{
   const s=getComputedStyle(node);
   return {font:s.fontFamily,size:s.fontSize,weight:s.fontWeight,
    background:s.backgroundColor,border:s.borderTopWidth,color:s.color};
  });
  assert.deepEqual(recoveryBack,registrationBack,
   "Return-to-login must look identical in registration and password recovery");
  const alignment=await recoveryPage.evaluate(()=>{
   const header=document.querySelector(".forgot-panel-header").getBoundingClientRect();
   const back=document.querySelector(".forgot-panel-header .back").getBoundingClientRect();
   const mark=document.querySelector(".forgot-panel-brand").getBoundingClientRect();
   const visibleLogos=[...document.querySelectorAll(".ui-forgot-main-001 img")];
   return {backRight:back.right,brandLeft:mark.left,brandRight:mark.right,
    rowMid:(header.top+header.bottom)/2,backMid:(back.top+back.bottom)/2,
    brandMid:(mark.top+mark.bottom)/2,logos:visibleLogos.length,
    symbol:visibleLogos[0]?.getAttribute("src")};
  });
  assert.ok(alignment.logos===1&&alignment.symbol==="assets/logo/logo_symbol.svg"&&
   alignment.brandRight<alignment.backRight&&alignment.brandRight<=width+1&&
   Math.abs(alignment.backMid-alignment.brandMid)<=2,
   "Small V logo must be inside the recovery card, opposite the back link: "+JSON.stringify(alignment));
  assert.equal(await recoveryPage.locator(".vatra-forgot-floating-hint-01").textContent(),
   language==="uk"?"Електронна пошта":"Email address");
  assert.equal(await recoveryPage.locator(".forgot-kicker").count(),0,
   "The extra recovery eyebrow must be absent in both languages");
  const branding=await recoveryPage.locator(".forgot-panel-brand img").evaluate(el=>{
   const img=el.getBoundingClientRect();
   return {width:img.width,height:img.height,font:getComputedStyle(document.querySelector("#forgot-title")).fontFamily};
  });
  assert.ok(branding.width>=38&&branding.font.includes("Onest"),
   "Brand V should be more prominent while the heading keeps Onest: "+JSON.stringify(branding));
  await recoveryPage.evaluate(()=>{
   document.querySelector("#forgot-form").hidden=true;
   document.querySelector("#recovery-note").hidden=true;
   document.querySelector("#recovery-step").hidden=false;
  });
  assert.equal(await recoveryPage.locator(".forgot-intro").isVisible(),false,
   "Entering the OTP stage must replace the intro instead of stacking both headings");
  const stageMotion=await recoveryPage.locator(".forgot-panel-content").evaluate(el=>getComputedStyle(el).animationName);
  const otpFragment=await recoveryPage.locator("#recovery-step > :not([hidden])").first().evaluate(el=>getComputedStyle(el).animationName);
  assert.equal(stageMotion,"vatraAuthReveal","Entire OTP content, including logo, must share the reveal animation");
  assert.equal(otpFragment,"none","OTP heading and fields must not animate independently");
  const codeField=recoveryPage.locator("#recovery-token");
  const codeHint=recoveryPage.locator(".vatra-forgot-floating-hint-02");
  assert.equal(await codeField.getAttribute("placeholder")," ");
  assert.equal(await codeHint.textContent(),language==="uk"?"Введіть код":"Enter code");
  await codeField.focus();
  await recoveryPage.waitForTimeout(240);
  const codeStyles=await codeField.evaluate(el=>{
   const shell=el.closest(".vatra-input-shell");
   const hint=shell.querySelector(".vatra-floating-hint");
   const input=el.getBoundingClientRect(),tip=hint.getBoundingClientRect();
   const style=getComputedStyle(el),hintStyle=getComputedStyle(hint);
   return {floating:shell.classList.contains("is-floating")||shell.matches(":focus-within"),font:style.fontFamily,
    inputSize:parseFloat(style.fontSize),hintFont:hintStyle.fontFamily,
    hintSize:parseFloat(hintStyle.fontSize),hintBottom:tip.bottom,inputTop:input.top};
  });
  assert.ok(codeStyles.floating&&codeStyles.font.includes("Onest")&&
   codeStyles.hintFont.includes("Onest")&&codeStyles.inputSize===15&&
   codeStyles.hintSize===11&&codeStyles.hintBottom<=codeStyles.inputTop+24,
   "Forgot OTP field must use the same Onest animated hint: "+JSON.stringify(codeStyles));
  await codeField.fill("123456");
  await codeField.blur();
  assert.equal(await codeField.evaluate(el=>el.closest(".vatra-input-shell").classList.contains("is-floating")),true,
   "OTP hint must remain raised while the field contains a code");
  await codeField.fill("");
  await codeField.blur();
  await recoveryPage.waitForTimeout(240);
  const resetCode=await codeField.evaluate(el=>{
   const shell=el.closest(".vatra-input-shell"),hint=shell.querySelector(".vatra-floating-hint");
   const ir=el.getBoundingClientRect(),hr=hint.getBoundingClientRect();
   return {floating:shell.classList.contains("is-floating")||shell.matches(":focus-within"),
    offset:Math.abs((hr.top+hr.bottom)/2-(ir.top+ir.bottom)/2)};
  });
  assert.ok(!resetCode.floating&&resetCode.offset<=3,
   "Cleared OTP must restore its hint in the center: "+JSON.stringify(resetCode));
  const codeStep=await recoveryPage.locator("#recovery-step").boundingBox();
  assert.ok(codeStep&&codeStep.x>=0&&codeStep.x+codeStep.width<=width+1,
   "OTP stage must remain within the same card at "+width);
  assert.ok(Math.abs(codeStep.width-metrics.formWidth)<=1.5,
   "OTP stage must match the 520px form column at "+width+": "+JSON.stringify(codeStep));
  // The final password stage is part of the very same card.
  await recoveryPage.evaluate(()=>{
   document.querySelector("#recovery-code-form").hidden=true;
   document.querySelector("#recovery-tools").hidden=true;
   document.querySelector("#reset-form").hidden=false;
  });
  const passwordStep=await recoveryPage.locator("#reset-form").boundingBox();
  assert.ok(passwordStep&&Math.abs(passwordStep.width-metrics.formWidth)<=1.5,
   "The password stage must retain the same centered 520px column at "+width);
  const passwordMotion=await recoveryPage.locator(".forgot-panel-content").evaluate(el=>getComputedStyle(el).animationName);
  const passwordFragment=await recoveryPage.locator("#reset-form").evaluate(el=>getComputedStyle(el).animationName);
  assert.equal(passwordMotion,"vatraAuthReveal","Full recovery screen, including logo, must reveal on password stage");
  assert.equal(passwordFragment,"none","Password form must not animate separately from recovery branding");
  await recoveryPage.close();
 }
 await context.addCookies([{name:"vatra-language",value:"en",url:base}]);

 // Supabase intentionally returns success for unknown emails. Verify that
 // the browser sends the request, remains non-enumerating, and does not claim delivery.
 await context.addCookies([{name:"vatra-language",value:"uk",url:base}]);
 const recoverySend=await context.newPage();
 await recoverySend.addInitScript(()=>{
  window.turnstile={
   render(node,options){window.__recoveryCaptcha={node,options};return "mock-recovery-challenge";},
   execute(){window.__recoveryCaptcha.options.callback("mock-recovery-token");},
   remove(){window.__recoveryCaptcha=null;}
  };
 });
 await recoverySend.route("**/cdn.jsdelivr.net/**",route=>route.fulfill({
  status:200,contentType:"text/javascript",
  body:'window.supabase={createClient:()=>({auth:{resetPasswordForEmail:async (email,opts)=>{window.__recoveryRequest={email,opts};return {data:{},error:null};}}})};'
 }));
 await recoverySend.goto(base+"forgot.html",{waitUntil:"domcontentloaded"});
 await waitReady(recoverySend);
 await recoverySend.waitForFunction(()=>document.documentElement.lang==="uk");
 await recoverySend.locator("#email").fill("notregistered@example.test");
 await recoverySend.locator("#forgot-form button[type='submit']").click();
 await recoverySend.locator("#recovery-step").waitFor({state:"visible",timeout:10000});
 const sent=await recoverySend.evaluate(()=>window.__recoveryRequest);
 assert.equal(sent.email,"notregistered@example.test");
 assert.equal(sent.opts.captchaToken,"mock-recovery-token");
 assert.ok(sent.opts.redirectTo.endsWith("/VATRA/reset"));
 const caption=await recoverySend.locator(".recovery-step-caption").textContent();
 assert.ok(caption.includes("Якщо ця адреса належить акаунту VATRA"),
  "Success response must not claim that an email was delivered: "+caption);
 await recoverySend.close();

 // Full mock lifecycle of an *existing* account: email -> OTP -> password -> success.
 // No Supabase project, SMTP server or live account is contacted.
 const fullRecovery=await context.newPage();
 await fullRecovery.addInitScript(()=>{
  window.turnstile={
   render(element,options){window.__fullCaptcha={element,options};return "mock-widget";},
   execute(){window.__fullCaptcha.options.callback("mock-secure-token");},
   remove(){window.__fullCaptcha=null;}
  };
 });
 await fullRecovery.route("**/cdn.jsdelivr.net/**",route=>route.fulfill({
  status:200,contentType:"text/javascript",
  body:'window.supabase={createClient:(u,k,opts)=>(window.__recoveryAuthOptions=opts.auth,{auth:{resetPasswordForEmail:async()=>({data:{},error:null}),verifyOtp:async params=>{window.__verifiedRecovery=params;return {data:{session:{access_token:"fake-session",user:{id:"verified-mock"}}},error:null}},getUser:async()=>({data:{user:{id:"verified-mock",email:"registered@example.test",email_confirmed_at:"2026-11-01T00:00:00Z"}},error:null}),updateUser:async data=>{if(data.password==="OldPassword@12345")return {data:{},error:{code:"same_password",message:"New password should be different from the old password"}};window.__updatedPassword=data.password;return {data:{},error:null}}}})};'
 }));
 await fullRecovery.goto(base+"forgot.html",{waitUntil:"domcontentloaded"});
 await waitReady(fullRecovery);
 assert.ok(await fullRecovery.evaluate(()=>{
  const cfg=window.__recoveryAuthOptions;
  return cfg?.persistSession===false&&cfg.autoRefreshToken===false&&cfg.detectSessionInUrl===false;
 }),"Forgot-password requests must not create a persistent VATRA login session");
 await fullRecovery.evaluate(()=>{
  window.__vatraRecoveryReveals=0;
  const content=document.querySelector(".forgot-panel-content");
  content.addEventListener("animationstart",event=>{
   if(event.target===content&&event.animationName==="vatraAuthReveal")window.__vatraRecoveryReveals++;
  });
 });
 await fullRecovery.locator("#email").fill("registered@example.test");
 await fullRecovery.locator("#forgot-form button[type='submit']").click();
 await fullRecovery.locator("#recovery-code-form").waitFor({state:"visible",timeout:10000});
 await fullRecovery.waitForFunction(()=>window.__vatraRecoveryReveals>=1);
 const otpWholeContent=await fullRecovery.evaluate(()=>{
  const wrapper=document.querySelector(".forgot-panel-content");
  return {card:getComputedStyle(document.querySelector(".forgot-panel")).animationName,
   wrapper:getComputedStyle(wrapper).animationName,
   header:getComputedStyle(document.querySelector(".forgot-panel-header")).animationName,
   stage:getComputedStyle(document.querySelector("#recovery-step")).animationName,
   logoInside:wrapper.contains(document.querySelector(".forgot-panel-brand img")),
   codeInside:wrapper.contains(document.querySelector("#recovery-code-form"))};
 });
 assert.ok(otpWholeContent.card==="none"&&otpWholeContent.wrapper==="vatraAuthReveal"&&
  otpWholeContent.header==="none"&&otpWholeContent.stage==="none"&&
  otpWholeContent.logoInside&&otpWholeContent.codeInside,
  "OTP entry must raise the brand and all content together while shell stays static: "+JSON.stringify(otpWholeContent));
 assert.equal(await fullRecovery.locator(".forgot-intro").isVisible(),false);
 await fullRecovery.locator("#recovery-token").fill("123456");
 await fullRecovery.locator("#recovery-code-form button[type='submit']").click();
 await fullRecovery.locator("#reset-form").waitFor({state:"visible",timeout:10000});
 await fullRecovery.waitForFunction(()=>window.__vatraRecoveryReveals>=2);
 const passwordWholeContent=await fullRecovery.evaluate(()=>{
  const container=document.querySelector(".forgot-panel-content");
  return {content:getComputedStyle(container).animationName,
   brandInside:container.contains(document.querySelector(".forgot-panel-brand")),
   titleInside:container.contains(document.querySelector("#recovery-step-heading")),
   formInside:container.contains(document.querySelector("#reset-form")),
   headingMotion:getComputedStyle(document.querySelector("#recovery-step-heading")).animationName,
   formMotion:getComputedStyle(document.querySelector("#reset-form")).animationName};
 });
 assert.ok(passwordWholeContent.content==="vatraAuthReveal"&&
  passwordWholeContent.brandInside&&passwordWholeContent.titleInside&&passwordWholeContent.formInside&&
  passwordWholeContent.headingMotion==="none"&&passwordWholeContent.formMotion==="none",
  "Password entry must animate the entire recovery content in one synchronized motion: "+JSON.stringify(passwordWholeContent));
 const verifiedMock=await fullRecovery.evaluate(()=>window.__verifiedRecovery);
 assert.equal(verifiedMock.email,"registered@example.test");
 assert.equal(verifiedMock.token,"123456");
 assert.equal(verifiedMock.type,"recovery");
 assert.equal(await fullRecovery.locator("#recovery-code-form").isVisible(),false);
 assert.equal(await fullRecovery.locator("#recovery-tools").isVisible(),false);
 assert.equal(await fullRecovery.locator("#recovery-step-heading").textContent(),"Встановіть новий пароль");
 assert.equal(await fullRecovery.evaluate(()=>document.activeElement?.id),"recovery-step-heading",
  "Successful OTP must focus the step heading, not an empty password field");
 // Reproduce password-manager implicit focus (e.g. Opera GX): the empty
 // password caption must remain centered until a genuine user interaction.
 const autoFocusPassword=fullRecovery.locator("#password");
 await autoFocusPassword.evaluate(el=>el.focus());
 await fullRecovery.waitForTimeout(240);
 const measurePasswordHint=()=>autoFocusPassword.evaluate(el=>{
  const shell=el.closest(".vatra-input-shell"),hint=shell.querySelector(".vatra-floating-hint");
  const ir=el.getBoundingClientRect(),hr=hint.getBoundingClientRect();
  return {pristine:shell.classList.contains("is-awaiting-user-input"),
   centered:Math.abs((hr.top+hr.bottom)/2-(ir.top+ir.bottom)/2)<=3,
   raised:hr.bottom<=ir.top+24};
 });
 const autoFocused=await measurePasswordHint();
 assert.ok(autoFocused.pristine&&autoFocused.centered,
  "Empty password-manager autofocus must not strand its hint at the top: "+JSON.stringify(autoFocused));
 await autoFocusPassword.click();
 await fullRecovery.waitForTimeout(240);
 const clickedPassword=await measurePasswordHint();
 assert.ok(!clickedPassword.pristine&&clickedPassword.raised,
  "A real click must lift the password caption: "+JSON.stringify(clickedPassword));
 await autoFocusPassword.blur();
 await fullRecovery.waitForTimeout(240);
 assert.ok((await measurePasswordHint()).centered,"Empty password hint must return after blur");
 // A stale class must also be harmless if the browser shows an empty, blurred field.
 await autoFocusPassword.evaluate(el=>el.closest(".vatra-input-shell").classList.add("is-floating"));
 await fullRecovery.waitForTimeout(240);
 assert.ok((await measurePasswordHint()).centered,
  "Stale floating class must not keep an empty recovery caption raised");
 await autoFocusPassword.evaluate(el=>el.closest(".vatra-input-shell").classList.remove("is-floating"));
 for(const id of ["password","password-confirm"]){
  const control=fullRecovery.locator("#"+id);
  assert.equal(await control.evaluate(el=>el.closest(".vatra-input-shell").matches(":focus-within")||
   el.closest(".vatra-input-shell").classList.contains("is-floating")),false,
   "Password and confirmation hints must initially be centered after OTP: "+id);
  await control.fill("NewPassword@12345");
  await control.blur();
  assert.equal(await control.evaluate(el=>el.closest(".vatra-input-shell").classList.contains("is-floating")),true,
   "A nonempty password hint must stay raised after blur: "+id);
  await control.fill("");
  await control.blur();
  await fullRecovery.waitForTimeout(240);
  const hintReset=await control.evaluate(el=>{
   const shell=el.closest(".vatra-input-shell"),h=shell.querySelector(".vatra-floating-hint");
   const ir=el.getBoundingClientRect(),hr=h.getBoundingClientRect();
   return {floating:shell.classList.contains("is-floating")||shell.matches(":focus-within"),
    centered:Math.abs((hr.top+hr.bottom)/2-(ir.top+ir.bottom)/2)<=3};
  });
  assert.ok(!hintReset.floating&&hintReset.centered,
   "Empty password hint must return to its original position: "+id+" "+JSON.stringify(hintReset));
 }
 // Client-side policy errors must explain the missing rule, not reject an
 // otherwise matching pair with a generic "passwords do not match" message.
 const policyTip=fullRecovery.locator("#forgot-password-policy");
 assert.ok((await policyTip.textContent()).includes("12–128"));
 assert.ok((await policyTip.evaluate(el=>getComputedStyle(el).fontFamily)).includes("Onest"));
 assert.equal(await policyTip.evaluate(el=>getComputedStyle(el).fontSize),"13px");
 await fullRecovery.locator("#password").fill("lowercaseonly123!");
 await fullRecovery.locator("#password-confirm").fill("lowercaseonly123!");
 await fullRecovery.locator("#reset-form button[type='submit']").click();
 await fullRecovery.waitForFunction(()=>[...document.querySelectorAll(".vatra-toast-item-001.is-visible")].some(el=>el.textContent.includes("велику латинську літеру")));
 assert.ok((await fullRecovery.locator(".vatra-toast-item--error.is-visible").first().textContent()).includes("велику латинську літеру"),
  "Recovery must identify missing uppercase Latin letters");
 assert.equal(await fullRecovery.evaluate(()=>window.__updatedPassword),undefined);
 assert.equal(await fullRecovery.locator("#response").count(),0,
  "The legacy inline password feedback element must be deleted");

 await fullRecovery.locator("#password").fill("StrongPassword@12345");
 await fullRecovery.locator("#password-confirm").fill("StrongPassword@12346");
 await fullRecovery.locator("#reset-form button[type='submit']").click();
 assert.ok((await fullRecovery.locator(".vatra-toast-item--error.is-visible").first().textContent()).includes("Паролі не збігаються"),
  "Mismatch must be separate from password complexity validation");

 await fullRecovery.locator("#password").fill("OldPassword@12345");
 await fullRecovery.locator("#password-confirm").fill("OldPassword@12345");
 await fullRecovery.locator("#reset-form button[type='submit']").click();
 await fullRecovery.waitForFunction(()=>
  [...document.querySelectorAll(".vatra-toast-item--error.is-visible")].some(el=>el.textContent.includes("відрізняється від попереднього")));
 assert.equal(await fullRecovery.evaluate(()=>window.__updatedPassword),undefined,
  "Server rejection of the previous password must not update the account");

 await fullRecovery.locator("#password").fill("StrongPassword@12345");
 await fullRecovery.locator("#password-confirm").fill("StrongPassword@12345");
 await fullRecovery.locator("#reset-form button[type='submit']").click();
 await fullRecovery.locator("#account-link").waitFor({state:"visible",timeout:10000});
 await fullRecovery.waitForFunction(()=>window.__vatraRecoveryReveals>=3);
 assert.equal(await fullRecovery.locator("#reset-form").isVisible(),false);
 assert.equal(new URL(await fullRecovery.locator("#account-link").getAttribute("href"),base).pathname,
  new URL(base).pathname,"After changing a password, sign in explicitly; never open account with recovery credentials");
 const successAppearance=await fullRecovery.locator("#account-link").evaluate(node=>{
  const btn=node.getBoundingClientRect(),row=node.closest("#recovery-success-link");
  const parent=node.closest(".forgot-panel-content"),style=getComputedStyle(node);
  return {height:btn.height,width:btn.width,contentWidth:row.getBoundingClientRect().width,
   bg:style.backgroundImage,color:style.color,radius:style.borderRadius,
   legacyResponse:parent.querySelector("#response")!==null,
   text:node.textContent.trim()};
 });
 assert.ok(successAppearance.height>=55&&successAppearance.width>=successAppearance.contentWidth-2&&
  successAppearance.bg.includes("linear-gradient")&&successAppearance.color==="rgb(255, 255, 255)"&&
  parseFloat(successAppearance.radius)>=25&&!successAppearance.legacyResponse&&successAppearance.text.length>0,
  "Successful password reset should reveal a prominent full-width VATRA action with status message: "+JSON.stringify(successAppearance));
 assert.equal(await fullRecovery.evaluate(()=>window.__updatedPassword),"StrongPassword@12345");
 assert.equal(await fullRecovery.evaluate(()=>sessionStorage.getItem("vatra-recovery-pending")),null);
 await fullRecovery.close();
 // A saved sign-in session is not permission to reset a password.
 await context.addCookies([{name:"vatra-language",value:"uk",url:base}]);
 const recoveryLink=await context.newPage();
 await recoveryLink.route("**/cdn.jsdelivr.net/**",route=>route.fulfill({
  status:200,contentType:"text/javascript",
  body:'window.supabase={createClient:(u,k,opts)=>(window.__resetAuthOptions=opts.auth,{auth:{onAuthStateChange:fn=>{window.__resetRecoveryHandler=fn;return {data:{subscription:{unsubscribe(){}}}}},getUser:async()=>({data:{user:{id:window.__resetRecoveryUserId||"unrelated-user"}},error:null}),updateUser:async data=>{window.__resetPasswordChanged=data.password;return {data:{},error:null}}}})};'
 }));
 await recoveryLink.goto(base+"reset.html?type=recovery",{waitUntil:"domcontentloaded"});
 await waitReady(recoveryLink);
 assert.ok(await recoveryLink.evaluate(()=>{
  const cfg=window.__resetAuthOptions;
  return cfg?.persistSession===false&&cfg.autoRefreshToken===false&&cfg.detectSessionInUrl===true;
 }),"Reset callback must use an ephemeral recovery session, never a persistent login");
 assert.equal(await recoveryLink.locator("#reset-form").isVisible(),false);
 await recoveryLink.evaluate(()=>window.__resetRecoveryHandler("SIGNED_IN",{user:{id:"unrelated-user"}}));
 assert.equal(await recoveryLink.locator("#reset-form").isVisible(),false,
  "A SIGNED_IN event is not proof of recovery");
 await recoveryLink.evaluate(()=>window.__resetRecoveryHandler("PASSWORD_RECOVERY",{user:{id:"recovery-user"}}));
 await recoveryLink.locator("#reset-form").waitFor({state:"visible"});
 await recoveryLink.locator("#password").fill("NewPassword@12345");
 await recoveryLink.locator("#password-confirm").fill("NewPassword@12345");
 await recoveryLink.locator("#reset-form button[type='submit']").click();
 assert.ok((await recoveryLink.locator(".vatra-toast-item--error.is-visible").first().textContent()).includes("Підтвердження закінчилося"),
  "Changing accounts mid-recovery must be rejected");
 assert.equal(await recoveryLink.evaluate(()=>window.__resetPasswordChanged),undefined);
 await recoveryLink.evaluate(()=>{window.__resetRecoveryUserId="recovery-user";window.__resetRecoveryHandler("PASSWORD_RECOVERY",{user:{id:"recovery-user"}});});
 await recoveryLink.locator("#reset-form").waitFor({state:"visible"});
 await recoveryLink.locator("#reset-form button[type='submit']").click();
 await recoveryLink.locator("#account-link").waitFor({state:"visible"});
 assert.equal(new URL(await recoveryLink.locator("#account-link").getAttribute("href"),base).pathname,new URL(base).pathname);
 assert.equal(await recoveryLink.locator("#recovery-success-link").isVisible(),true,
  "Direct reset success action must not leave an empty hidden container");
 const directButton=await recoveryLink.locator("#account-link").evaluate(node=>{
  const rect=node.getBoundingClientRect(),css=getComputedStyle(node);
  return {height:rect.height,width:rect.width,color:css.color,bg:css.backgroundImage};
 });
 assert.ok(directButton.height>=55&&directButton.width>200&&
  directButton.bg.includes("linear-gradient")&&directButton.color==="rgb(255, 255, 255)",
  "Direct reset must reuse the same prominent success CTA: "+JSON.stringify(directButton));
 assert.equal(await recoveryLink.evaluate(()=>window.__resetPasswordChanged),"NewPassword@12345");
 await recoveryLink.close();
 // Critical regression: confirming recovery and abandoning the password form
 // must never sign in on the same device or leave a persistent access token.
 const abandonContext=await browser.newContext({locale:"uk-UA",serviceWorkers:"block"});
 await abandonContext.route(url=>url.pathname.endsWith("/assets/js/host.js"),route=>route.fulfill({
  status:200,contentType:"text/javascript",body:"window.VATRA_HOST_ALLOWED=true;"
 }));
 await abandonContext.route("**/cdn.jsdelivr.net/**",route=>route.fulfill({
  status:200,contentType:"text/javascript",
  body:`window.supabase={createClient:(url,key,opts)=>{window.__temporaryAuthOptions=opts.auth;
    return {auth:{
      getUser:async()=>({data:{user:localStorage.getItem("ci-recovery-session")
       ?{id:"ci-user",email:"example@example.test",email_confirmed_at:"2026-01-01"}:null},error:null}),
      verifyOtp:async()=>{if(opts.auth.persistSession)localStorage.setItem("ci-recovery-session","1");
       return {data:{session:{user:{id:"ci-user"}}},error:null};},
      onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})
    }};}};`
 }));
 try{
  const abandon=await abandonContext.newPage();
  await abandon.addInitScript(()=>localStorage.setItem("vatra-language","uk"));
  await abandon.goto(base+"reset.html",{waitUntil:"domcontentloaded"});
  await waitReady(abandon);
  await abandon.locator("#recovery-email").fill("example@example.test");
  await abandon.locator("#recovery-token").fill("123456");
  await abandon.locator("#recovery-code-form button[type=submit]").click();
  await abandon.locator("#reset-form").waitFor({state:"visible"});
  assert.equal(await abandon.evaluate(()=>localStorage.getItem("ci-recovery-session")),null,
   "Recovery OTP must not persist an app login session");
  await abandon.locator(".forgot-panel-header .back").click();
  await abandon.waitForURL(url=>url.pathname.endsWith("/VATRA/"),{timeout:12000});
  await waitReady(abandon);
  assert.equal(await abandon.locator("#login-form").isVisible(),true,
   "Abandoning password reset must show login instead of opening the account");
  assert.ok(await abandon.evaluate(()=>{
   return localStorage.getItem("ci-recovery-session")===null&&
     window.__temporaryAuthOptions?.persistSession===true;
  }),"Normal sign-in remains persistent, but abandoned recovery must not grant access");
  await abandon.close();
 }finally{await abandonContext.close();}
 const expiredLink=await context.newPage();
 await expiredLink.route("**/cdn.jsdelivr.net/**",route=>route.fulfill({
  status:200,contentType:"text/javascript",
  body:'window.supabase={createClient:()=>({auth:{onAuthStateChange:fn=>{window.__expiredListener=fn;return {data:{subscription:{unsubscribe(){}}}}},getUser:async()=>({data:{user:{id:"unrelated-user"}},error:null})}})};'
 }));
 await expiredLink.goto(base+"reset.html?type=recovery&error=access_denied",{waitUntil:"domcontentloaded"});
 await waitReady(expiredLink);
 assert.equal(await expiredLink.locator("#reset-form").isVisible(),false);
 assert.ok((await expiredLink.locator(".vatra-toast-item--error.is-visible").first().textContent()).includes("Посилання недійсне"));
 await expiredLink.close();
 // The UI also displays identical rules and Onest at signup and direct reset.
 for(const [path,selector] of [
  ["create-account.html","#create-account-password-policy"],["reset.html","#reset-password-policy"]
 ]){
  const policyPage=await context.newPage();
  await policyPage.goto(base+path,{waitUntil:"domcontentloaded"});
  await waitReady(policyPage);
  const tip=policyPage.locator(selector);
  assert.ok((await tip.textContent()).includes("12–128"),
   path+" must explain the same minimum requirements");
  assert.ok((await tip.evaluate(el=>getComputedStyle(el).fontFamily)).includes("Onest"),
   path+" must share the typography");
  assert.equal(await tip.evaluate(el=>getComputedStyle(el).fontSize),"13px");
  if(path==="create-account.html"){
   assert.equal(await policyPage.locator(".vatra-create-account-paragraph-02").count(),0);
   assert.equal(await policyPage.locator(".signup-step").first().evaluate(el=>getComputedStyle(el).animationName),"none");
   await policyPage.evaluate(()=>{
    document.body.dataset.createAccountStep="2";
    document.querySelector('.signup-step[data-create-account-step="2"]').hidden=false;
   });
   assert.equal(await policyPage.locator('.signup-step[data-create-account-step="2"]').evaluate(el=>getComputedStyle(el).animationName),"none",
    "Only the shared signup content must animate, not the second-step fields");
   assert.equal(await policyPage.locator(".signup-form-panel .narrow-form").evaluate(el=>getComputedStyle(el).animationName),"vatraAuthReveal");
  }
  await policyPage.close();
 }
 console.log("VATRA complete mock email → OTP → password update → success: OK");
 await context.addCookies([{name:"vatra-language",value:"en",url:base}]);
 // Consistent translated email hint across signup and reset forms.
 for(const language of ["uk","en"]){
  await context.addCookies([{name:"vatra-language",value:language,url:base}]);
  for(const [route,selector] of [
   ["create-account.html",".vatra-create-account-floating-hint-03"],
   ["reset.html",".vatra-reset-floating-hint-01"]
  ]){
   const emailPage=await context.newPage();
   await emailPage.goto(base+route,{waitUntil:"domcontentloaded"});
   await waitReady(emailPage);
   await emailPage.waitForFunction(lang=>document.documentElement.lang===lang,language);
   assert.equal(await emailPage.locator(selector).textContent(),
    language==="uk"?"Електронна пошта":"Email address");
   await emailPage.close();
  }
 }
 await context.addCookies([{name:"vatra-language",value:"uk",url:base}]);
 // Email links open reset.html; its entire flow must match the recovery card.
 for(const [width,language] of [[390,"uk"],[1440,"en"]]){
  await context.addCookies([{name:"vatra-language",value:language,url:base}]);
  const resetVisual=await context.newPage();
  await resetVisual.setViewportSize({width,height:844});
  await resetVisual.goto(base+"reset.html",{waitUntil:"domcontentloaded"});
  await waitReady(resetVisual);
  await resetVisual.waitForFunction(lang=>document.documentElement.lang===lang,language);
  const resetMotion=await resetVisual.evaluate(()=>({
    card:getComputedStyle(document.querySelector(".reset-panel")).animationName,
    content:getComputedStyle(document.querySelector(".reset-panel .forgot-panel-content")).animationName,
    intro:getComputedStyle(document.querySelector(".reset-intro")).animationName,
    form:getComputedStyle(document.querySelector("#recovery-code-form")).animationName,
    logo:getComputedStyle(document.querySelector(".reset-panel-brand")).borderStyle,
    back:getComputedStyle(document.querySelector(".reset-panel-header .back")).fontFamily
  }));
  assert.ok(resetMotion.card==="none"&&resetMotion.content.includes("vatraAuthReveal")&&
   resetMotion.intro==="none"&&resetMotion.form==="none"&&
   resetMotion.logo==="none"&&resetMotion.back.includes("Onest"),
   "Direct reset must animate its whole card, retain back button and brand");
  const panel=resetVisual.locator(".reset-panel");
  const panelBounds=await panel.boundingBox();
  const codeBounds=await resetVisual.locator("#recovery-code-form").boundingBox();
  const topRow=await resetVisual.locator(".reset-panel-header").boundingBox();
  const logo=await resetVisual.locator(".reset-panel-brand img").boundingBox();
  assert.ok(panelBounds&&codeBounds&&topRow&&logo&&
   codeBounds.width<=520.5&&Math.abs(codeBounds.x+codeBounds.width/2-(panelBounds.x+panelBounds.width/2))<=1.5&&
   logo.width>=38,"Direct reset page should match the centered 520px VATRA card");
  await resetVisual.evaluate(()=>{
   document.querySelector("#recovery-code-form").hidden=true;
   document.querySelector("#reset-form").hidden=false;
  });
  const passBounds=await resetVisual.locator("#reset-form").boundingBox();
  assert.ok(passBounds&&Math.abs(passBounds.width-codeBounds.width)<=1.5,
   "Direct reset password form should retain matching width");
  assert.equal(await resetVisual.locator(".forgot-panel-content").evaluate(el=>getComputedStyle(el).animationName),"vatraAuthReveal",
   "Direct reset password stage must share one full-content entrance with logo");
  assert.equal(await resetVisual.locator("#reset-form > :not([hidden])").first().evaluate(el=>getComputedStyle(el).animationName),"none",
   "Direct reset fields must not rise separately");
  await resetVisual.locator("#password").focus();
  await resetVisual.waitForTimeout(230);
  const floatedPassword=await resetVisual.locator("#password").evaluate(el=>{
   const shell=el.closest(".vatra-input-shell");
   const hint=shell.querySelector(".vatra-floating-hint");
   const inputRect=el.getBoundingClientRect(),hintRect=hint.getBoundingClientRect();
   return {raised:shell.classList.contains("is-floating")||shell.matches(":focus-within"),
    inputHeight:inputRect.height,hintTop:hintRect.top-inputRect.top,
    hintLeft:hintRect.left-inputRect.left,hintBottom:hintRect.bottom-inputRect.top,
    paddingTop:getComputedStyle(el).paddingTop,paddingBottom:getComputedStyle(el).paddingBottom,
    labelCount:shell.querySelectorAll(".vatra-floating-hint").length};
  });
  assert.ok(floatedPassword.raised&&floatedPassword.inputHeight>=53.5&&
   floatedPassword.hintTop>=5&&floatedPassword.hintTop<=10&&
   floatedPassword.hintBottom<=27&&Math.abs(floatedPassword.hintLeft-17)<1&&
   floatedPassword.paddingTop==="21px"&&floatedPassword.paddingBottom==="7px"&&
   floatedPassword.labelCount===1,
   "Password field must have a single correctly positioned floating hint and text caret: "+JSON.stringify(floatedPassword));
  await resetVisual.close();
 }
 await context.addCookies([{name:"vatra-language",value:"uk",url:base}]);
 // Direct reset page must use the same code/email floating fields.
 for(const language of ["uk","en"]){
  await context.addCookies([{name:"vatra-language",value:language,url:base}]);
  const resetPage=await context.newPage();
  await resetPage.goto(base+"reset.html",{waitUntil:"domcontentloaded"});
  await waitReady(resetPage);
  await resetPage.waitForFunction(lang=>document.documentElement.lang===lang,language);
  const token=resetPage.locator("#recovery-token");
  assert.equal(await resetPage.locator(".vatra-reset-floating-hint-02").textContent(),
   language==="uk"?"Введіть код":"Enter code");
  await token.focus();
  await resetPage.waitForTimeout(240);
  const tokenStyle=await token.evaluate(el=>{
   const shell=el.closest(".vatra-input-shell");
   const font=getComputedStyle(el);
   const hint=shell.querySelector(".vatra-floating-hint");
   return {floating:shell.classList.contains("is-floating")||shell.matches(":focus-within"),
    font:font.fontFamily,hintFont:getComputedStyle(hint).fontFamily,
    top:hint.getBoundingClientRect().bottom,bottom:el.getBoundingClientRect().top};
  });
  assert.ok(tokenStyle.floating&&tokenStyle.font.includes("Onest")&&
   tokenStyle.hintFont.includes("Onest")&&tokenStyle.top<=tokenStyle.bottom+24,
   "Reset OTP must use the same floating Onest field: "+JSON.stringify(tokenStyle));
  await resetPage.close();
 }
 await context.addCookies([{name:"vatra-language",value:"en",url:base}]);
 console.log("VATRA password recovery request with CAPTCHA and privacy-safe messaging: OK");
 console.log("VATRA password recovery typography and responsive OTP stage: OK");
 console.log("VATRA supporting page footers: OK");

 // Exercise signup confirmation, one-click correction and CAPTCHA-protected resend (offline mocks only).
 const confirmationPage=await context.newPage();
 const lifecycleWarnings=[];
 confirmationPage.on("console",msg=>{if(msg.type()==="warning"&&msg.text().includes("Widget"))lifecycleWarnings.push(msg.text());});
 await confirmationPage.addInitScript(()=>{
  localStorage.setItem("vatra-language","uk");
  window.__removedWithAttachedContainer=false;
  window.turnstile={
   render(element,options){window.__captchaWidget={element,options};return "mock-turnstile-1";},
   execute(){window.__captchaWidget.options.callback("mock-token-for-ui-test");},
   remove(){
    window.__removedWithAttachedContainer=!!window.__captchaWidget.element.isConnected;
    if(!window.__removedWithAttachedContainer)console.warn("Cannot find Widget");
   }
  };
 });
 await confirmationPage.route("**/cdn.jsdelivr.net/**",route=>route.fulfill({
  status:200,contentType:"text/javascript",
  body:'window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:window.__verifiedMockUser||null},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signUp:async params=>{window.__signupCaptcha=!!params.options?.captchaToken;return {data:{user:{id:"mock"},session:null},error:null};},resend:async params=>{window.__resendParams=params;return {data:{},error:null};}}})};'
 }));
 await confirmationPage.goto(base+"create-account.html",{waitUntil:"domcontentloaded"});
 await waitReady(confirmationPage);
 assert.equal(await confirmationPage.title(),"VATRA");
 await confirmationPage.locator("#first-name").fill("Тест");
 await confirmationPage.locator("#last-name").fill("Користувач");
 await confirmationPage.evaluate(()=>{
  for(const [id,value] of [["birth-day","01"],["birth-month","01"],["birth-year","2000"]]){
   const select=document.getElementById(id);select.value=value;select.dispatchEvent(new Event("change",{bubbles:true}));
  }
 });
 await confirmationPage.locator("#create-account-next").click();
 await confirmationPage.locator("#email").fill("demoexample@example.test");
 await confirmationPage.locator("#password").fill("VeryStrong@12345");
 await confirmationPage.locator("#password-confirm").fill("VeryStrong@12345");
 await confirmationPage.locator("#consent").check();
 await confirmationPage.locator('#signup-form button[type="submit"]').click();
 await confirmationPage.locator("#signup-confirmation").waitFor({state:"visible"});
 assert.equal(await confirmationPage.locator(".signup-form-panel .narrow-form").isVisible(),false);
 assert.equal(await confirmationPage.locator(".signup-confirmation-emblem").count(),0);
 const confirmedMotion=await confirmationPage.evaluate(()=>{
  const content=document.querySelector("#signup-confirmation");
  return {content:getComputedStyle(content).animationName,
   heading:getComputedStyle(content.querySelector(".signup-step-heading")).animationName,
   resend:getComputedStyle(content.querySelector(".signup-confirmation-resend")).animationName,
   card:getComputedStyle(document.querySelector(".signup-form-panel")).animationName};
 });
 assert.ok(confirmedMotion.content==="vatraAuthReveal"&&
  ["heading","resend","card"].every(key=>confirmedMotion[key]==="none"),
  "Signup confirmation should animate all content as one layer with a still card: "+JSON.stringify(confirmedMotion));
 assert.equal(await confirmationPage.locator(".signup-confirmation-overline .signup-confirmation-back-nav a").isVisible(),true,
  "A back-to-login link must remain visible beside the last-step kicker during email confirmation");
 assert.equal(await confirmationPage.locator(".signup-form-overline .create-account-back-nav a").isVisible(),false,
  "The inactive registration form navigation must be hidden during confirmation");
 assert.equal(await confirmationPage.locator("#signup-confirmation-resend").isDisabled(),true);
 const typeScale=await confirmationPage.evaluate(()=>{
  const selectors={heading:".signup-confirmation .signup-step-heading h1",
   description:".signup-confirmation-description",tips:".signup-confirmation-tips p",
   countdown:".signup-confirmation-timer-row",delay:".signup-confirmation-delay",
   signIn:".signup-confirmation-signin"};
  return Object.fromEntries(Object.entries(selectors).map(([k,v])=>{
   const style=getComputedStyle(document.querySelector(v));
   return [k,{size:parseFloat(style.fontSize),font:style.fontFamily}];
  }));
 });
 assert.ok(typeScale.heading.size>=31&&typeScale.heading.size<=40,
  "Confirmation heading must match the form scale: "+JSON.stringify(typeScale));
 for(const [name,style] of Object.entries(typeScale)){
  assert.ok(style.font.includes("Onest"),"Confirmation must use Onest: "+name);
  if(name!=="heading")assert.ok(style.size>=13&&style.size<=14,
   "Confirmation secondary text must be 13–14px: "+name+" "+JSON.stringify(style));
 }

 assert.equal(await confirmationPage.locator("#signup-confirmation-expiry").textContent(),"15:00");
 assert.equal(await confirmationPage.evaluate(()=>window.__signupCaptcha),true);
 assert.equal(await confirmationPage.evaluate(()=>window.__removedWithAttachedContainer),true);
 assert.deepEqual(lifecycleWarnings,[]);
 assert.equal(await confirmationPage.locator("#signup-confirmation-restart").count(),0,
  "Email-change button must be entirely removed");
 assert.equal(await confirmationPage.locator(".signup-confirmation-disclaimer,.signup-confirmation-change-note").count(),0,
  "Confirmation must not show server internals or duplicate-account warning");
 assert.equal(await confirmationPage.locator(".signup-confirmation-signin").count(),1,
  "Confirmation must have one consistent sign-in link");
 const emailMask=await confirmationPage.locator("#signup-confirmation-address").textContent();
 assert.equal(emailMask,"dem•••ple@example.test",
  "Show first three and last three email-local-part characters while masking the rest");
 const linkStyle=await confirmationPage.locator(".signup-confirmation-signin").evaluate(el=>({
  font:getComputedStyle(el).fontFamily,
  transition:getComputedStyle(el).transitionProperty,
  centered:getComputedStyle(el).justifyContent
 }));
 assert.ok(linkStyle.font.includes("Onest")&&linkStyle.transition.includes("background")&&linkStyle.centered==="center",
  "Confirmation sign-in link should be centered, legible and use the VATRA hover transition");
 await confirmationPage.reload({waitUntil:"domcontentloaded"});
 await waitReady(confirmationPage);
 assert.equal(await confirmationPage.locator("#signup-confirmation").isVisible(),true);
 await confirmationPage.evaluate(()=>{const key="vatra-signup-confirmation";const p=JSON.parse(sessionStorage.getItem(key));p.nextAllowedAt=Date.now()-1000;sessionStorage.setItem(key,JSON.stringify(p));});
 await confirmationPage.reload({waitUntil:"domcontentloaded"});
 await waitReady(confirmationPage);
 await confirmationPage.waitForFunction(()=>!document.querySelector("#signup-confirmation-resend").disabled);
 await confirmationPage.locator("#signup-confirmation-resend").click();
 await confirmationPage.waitForFunction(()=>!!window.__resendParams);
 const data=await confirmationPage.evaluate(()=>window.__resendParams);
 assert.equal(data.type,"signup");assert.equal(data.email,"demoexample@example.test");
 assert.ok(data.options.captchaToken,"Resend must use CAPTCHA");
 assert.equal(await confirmationPage.locator("#signup-confirmation-resend").isDisabled(),true);
 // Cross-tab messages must not authorize redirects. Always recheck the server
 // and require the exact pending address and email_confirmed_at.
 for(const mockUser of [
  {id:"wrong",email:"another@example.test",email_confirmed_at:"2026-11-08T12:00:00Z"},
  {id:"pending",email:"demoexample@example.test",email_confirmed_at:null}
 ]){
  await confirmationPage.evaluate(user=>{
   window.__verifiedMockUser=user;
   const channel=new BroadcastChannel("vatra-auth-verified");
   channel.postMessage({type:"check-confirmed-session"});
   channel.close();
  },mockUser);
  await confirmationPage.waitForTimeout(150);
  assert.equal(await confirmationPage.locator("#signup-confirmation").isVisible(),true,
   "Unverified or different-user cross-tab signals must not navigate");
 }
 // Simulate the Supabase-confirmed session becoming available in the waiting tab.
 // An independently opened account page broadcasts only a wake-up hint.
 await confirmationPage.evaluate(()=>{
  window.__verifiedMockUser={id:"matched",email:"demoexample@example.test",
   email_confirmed_at:"2026-11-08T12:00:00Z"};
 });
 await confirmationPage.route("**/feed",route=>route.fulfill({
  status:200,contentType:"text/html",body:"<!doctype html><title>Verified VATRA</title><main id='verified-account'>VATRA account</main>"
 }));
 const verifiedTab=await context.newPage();
 await verifiedTab.route("**/cdn.jsdelivr.net/**",route=>route.fulfill({
  status:200,contentType:"text/javascript",
  body:'window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:"matched",email:"demoexample@example.test",email_confirmed_at:"2026-11-08T12:00:00Z",user_metadata:{first_name:"Test"}}},error:null})},from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{vatra_id:1},error:null})})})})})};'
 }));
 await verifiedTab.goto(base+"verify",{waitUntil:"domcontentloaded"});
 await waitReady(verifiedTab);
 await confirmationPage.waitForURL(/\/feed$/,{timeout:10000});
 assert.equal(await confirmationPage.locator("#verified-account").count(),1,
  "Matching server-verified user should automatically open the account from the waiting tab");
 await verifiedTab.close();
 await confirmationPage.close();
 console.log("VATRA signup confirmation and secure cross-tab verification: OK");
 // Security and typography regression: password fields on both recovery pages.
 for(const [route,width,language] of [["forgot.html",360,"uk"],["reset.html",1440,"en"]]){
  await context.addCookies([{name:"vatra-language",value:language,url:base}]);
  const view=await context.newPage();
  await view.setViewportSize({width,height:900});
  await view.goto(base+route,{waitUntil:"domcontentloaded"});
  await waitReady(view);
  await view.waitForFunction(lang=>document.documentElement.lang===lang,language);
  await view.evaluate(()=>{
   document.querySelector("#recovery-code-form").hidden=true;
   document.querySelector("#reset-form").hidden=false;
   const stage=document.querySelector("#recovery-step");
   if(stage)stage.hidden=false;
   const initial=document.querySelector("#forgot-form");
   if(initial)initial.hidden=true;
  });
  for(const [id,expected] of [["password",language==="uk"?"Введіть пароль":"Enter password"],
    ["password-confirm",language==="uk"?"Повторіть пароль":"Confirm password"]]){
   const field=view.locator("#"+id),shell=field.locator("..");
   const hint=shell.locator(".vatra-floating-hint");
   const toggle=view.locator("[data-password-toggle='"+id+"']");
   assert.equal(await field.getAttribute("placeholder")," ");
   assert.equal(await hint.textContent(),expected);
   assert.equal(await toggle.isVisible(),false,"Password visibility button must start hidden");
   await field.focus();
   await view.waitForTimeout(230);
   const scale=await field.evaluate(node=>{
    const shell=node.closest(".vatra-input-shell");
    const hint=shell.querySelector(".vatra-floating-hint");
    return {floating:shell.classList.contains("is-floating")||shell.matches(":focus-within"),
     inputFont:getComputedStyle(node).fontFamily,hintFont:getComputedStyle(hint).fontFamily,
     inputSize:parseFloat(getComputedStyle(node).fontSize),
     hintSize:parseFloat(getComputedStyle(hint).fontSize)};
   });
   assert.ok(scale.floating&&scale.inputFont.includes("Onest")&&scale.hintFont.includes("Onest")&&
    scale.inputSize===15&&scale.hintSize===11,
    "Recovery password typography and animation must match other forms: "+JSON.stringify(scale));
   await field.fill("StrongPassword@12345");
   assert.equal(await toggle.isVisible(),true,"Show password should appear for nonempty input");
   await field.fill("");
   assert.equal(await toggle.isVisible(),false,"Show password should hide when field becomes empty");
   await field.blur();
   await view.waitForTimeout(240);
   const clearedHint=await field.evaluate(node=>{
    const shell=node.closest(".vatra-input-shell"),hint=shell.querySelector(".vatra-floating-hint");
    const input=node.getBoundingClientRect(),label=hint.getBoundingClientRect();
    return {floating:shell.classList.contains("is-floating")||shell.matches(":focus-within"),
     offset:Math.abs((label.top+label.bottom)/2-(input.top+input.bottom)/2)};
   });
   assert.ok(!clearedHint.floating&&clearedHint.offset<=3,
    "Clearing either password input must restore its hint: "+id+" "+JSON.stringify(clearedHint));
  }
  const overflow=await view.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  assert.ok(overflow<=3,"Recovery password stage must not overflow "+width+": "+overflow);
  await view.close();
 }
 // Ensure the legacy direct-login security checks do not inherit a remembered
 // account from earlier signup tests in this same browser context.
 await context.addInitScript(()=>{
  try{localStorage.removeItem("vatra-remembered-account");}catch(_){}
 });
 // If CAPTCHA could not initialize, sign-in must never call Supabase Auth.
 const noCaptcha=await context.newPage();
 await noCaptcha.route("**/assets/js/captcha.js",route=>route.fulfill({
  status:200,contentType:"text/javascript",body:""
 }));
 await noCaptcha.route("**/cdn.jsdelivr.net/**",route=>route.fulfill({
  status:200,contentType:"text/javascript",
  body:'window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:null},error:null}),signInWithPassword:async()=>{window.__unsafeLoginAttempt=true;return {error:null}}}})};'
 }));
 await noCaptcha.goto(base,{waitUntil:"domcontentloaded"});
 await waitReady(noCaptcha);
 await noCaptcha.locator("#email").fill("example@example.test");
 await noCaptcha.locator("#password").fill("StrongPassword@12345");
 await noCaptcha.locator('#login-form button[type="submit"]').click();
 await noCaptcha.waitForFunction(()=>!!document.querySelector(".vatra-toast-item--error.is-visible"));
 const declined=await noCaptcha.evaluate(()=>({
  authCalled:window.__unsafeLoginAttempt===true,
  message:document.querySelector(".vatra-toast-item--error.is-visible")?.textContent||"",
  type:document.querySelector(".vatra-toast-item--error.is-visible")?"error":""
 }));
 assert.ok(!declined.authCalled&&declined.type==="error"&&declined.message.length>0,
  "Failed CAPTCHA script must block login, not fail open: "+JSON.stringify(declined));
 await noCaptcha.close();
 // Unconfirmed sessions must never render protected account content or ping-pong between pages.
 const unconfirmed=await context.newPage();
 await unconfirmed.route("**/cdn.jsdelivr.net/**",route=>route.fulfill({
  status:200,contentType:"text/javascript",
  body:'window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:"unconfirmed",email:"pending@example.test",email_confirmed_at:null}},error:null})}})};'
 }));
 await unconfirmed.goto(base+"verify",{waitUntil:"domcontentloaded"});
 await unconfirmed.waitForURL(url=>url.pathname==="/VATRA/"||url.pathname==="/VATRA/index.html",{timeout:10000});
 await waitReady(unconfirmed);
 assert.equal(await unconfirmed.locator("#login-form").isVisible(),true,
  "Unconfirmed user must stay at login without redirect loops");
 await unconfirmed.close();
 console.log("VATRA security guards, recovery typography and responsive password fields: OK");

 // Multi-engine responsive audit. All network calls for Auth are mocked:
 // screenshots and interactions must never create production users or emails.
 // Console warnings must not surface as app toasts in any browser.
 const warnPage=await context.newPage();
 await warnPage.goto(base+"forgot.html",{waitUntil:"domcontentloaded"});
 await waitReady(warnPage);
 await warnPage.evaluate(()=>console.warn("VATRA audit: warning stays in DevTools"));
 assert.equal(await warnPage.locator(".vatra-error-toast").count(),0,
  "Browser warnings must not obscure VATRA forms");
 await warnPage.close();

 // Saved-account state is an optional display-only local choice. It must
 // never keep the password or bypass a fresh Supabase password + CAPTCHA check.
 const savedContext=await browser.newContext({locale:"uk-UA",serviceWorkers:"block"});
 await savedContext.route(url=>url.pathname.endsWith("/assets/js/host.js"),route=>route.fulfill({
  status:200,contentType:"text/javascript",body:"window.VATRA_HOST_ALLOWED=true;"
 }));
 await savedContext.route("**/assets/js/captcha.js",route=>route.fulfill({
  status:200,contentType:"text/javascript",
  body:'window.VATRA_CAPTCHA={enabled:true,token:async()=>"fake-captcha",reset:async()=>{}};'
 }));
 await savedContext.route("**/cdn.jsdelivr.net/**",route=>route.fulfill({
  status:200,contentType:"text/javascript",
  body:`window.supabase={createClient:()=>({
   auth:{
    getUser:async()=>({data:{user:sessionStorage.getItem("mockLoggedIn")==="1"?{
     id:"saved-user",email:"example@vatra.test",email_confirmed_at:"2026-11-09T00:00:00Z",
     user_metadata:{first_name:"Тест",last_name:"Акаунт"}}:null},error:null}),
    signInWithPassword:async({email,password})=>{
     sessionStorage.setItem("mockAttemptEmail",email);
     if(password!=="CorrectPass@123")return {data:{user:null},error:{code:"invalid_credentials"}};
     sessionStorage.setItem("mockLoggedIn","1");
     const user={id:"saved-user",email,email_confirmed_at:"2026-11-09T00:00:00Z",
      user_metadata:{first_name:"Тест",last_name:"Акаунт"}};
     return {data:{user,session:{access_token:"ci-mock-access-token",user}},error:null};
    },
    signOut:async()=>{sessionStorage.removeItem("mockLoggedIn");return {error:null};}
   },
   from:table=>table==="feed_posts"?
    {select:()=>({order(){return this;},range:async()=>({data:[],error:null})})}:
    {select:()=>({eq:()=>({maybeSingle:async()=>({data:{vatra_id:112233},error:null})})})}
  })};`
 }));
 const savedPage=await savedContext.newPage();
 await savedPage.goto(base,{waitUntil:"domcontentloaded"});
 await waitReady(savedPage);
 assert.equal(await savedPage.locator("#saved-account-panel").isVisible(),false);
 assert.equal(await savedPage.locator("#saved-switch-back").isVisible(),false,
  "Normal login must never show a return-to-saved-account button");
 await savedPage.locator("#email").fill("example@vatra.test");
 await savedPage.locator("#password").fill("CorrectPass@123");
 await savedPage.locator('#login-form button[type="submit"]').click();
 await savedPage.waitForURL("**/feed");
 await waitReady(savedPage);
 const savedData=await savedPage.evaluate(()=>localStorage.getItem("vatra-remembered-account"));
 assert.ok(savedData&&JSON.parse(savedData).email==="example@vatra.test"&&
  !savedData.includes("CorrectPass@123")&&!savedData.includes("token"),
  "Remembered account must store only name and email after real verified sign-in");
 await savedPage.locator(".feed-account-toggle").click();
 await savedPage.locator("#feed-logout").click();
 await savedPage.waitForURL(base);
 await waitReady(savedPage);
 assert.equal(await savedPage.locator("#saved-account-panel").isVisible(),true);
  const savedMotion=await savedPage.locator("#saved-account-panel").evaluate(el=>({
   card:getComputedStyle(el).animationName,
   content:getComputedStyle(el.querySelector("#saved-account-content")).animationName,
   child:getComputedStyle(el.querySelector(".saved-account-top")).animationName
  }));
  assert.equal(savedMotion.card,"none","Saved-account card may not translate");
  assert.equal(savedMotion.content,"vatraAuthReveal","The whole saved-account content must reveal");
  assert.equal(savedMotion.child,"none","Content children must not animate independently");
 assert.equal(await savedPage.locator(".saved-account-wordmark").count(),0,
  "Saved account must not display a redundant VATRA wordmark");
 assert.equal(await savedPage.locator("#standard-login-panel").isVisible(),false);
 assert.equal(await savedPage.locator("#password").inputValue(),"");
 // The icon-only remove action must retain its accessible, localized hint;
 // native title would display the browser's dark tooltip outside VATRA styling.
 const removeHint=savedPage.locator("#saved-account-remove");
 assert.equal(await removeHint.locator("svg[aria-hidden='true']").count(),1,
  "Saved-account removal must use one accessible SVG icon, not text");
 const removeSize=await removeHint.evaluate(node=>{const button=node.getBoundingClientRect(),icon=node.querySelector("svg").getBoundingClientRect();return {button:button.width,height:button.height,icon:icon.width,iconHeight:icon.height};});
 assert.ok(removeSize.button>=39.9&&removeSize.height>=39.9&&removeSize.icon>=23.9&&removeSize.iconHeight>=23.9,"Saved-account remove icon must remain clearly visible: "+JSON.stringify(removeSize));
 assert.equal((await removeHint.textContent()).trim(),"",
  "Saved-account remove action must not show a redundant text label");
 assert.equal(await removeHint.getAttribute("title"),null);
 assert.equal(await removeHint.getAttribute("data-vatra-tooltip"),"Вилучити збережений акаунт");
 assert.equal(await removeHint.getAttribute("aria-label"),"Вилучити збережений акаунт");
 await removeHint.hover();
 const hint=savedPage.locator("#vatra-saved-account-tooltip");
 await hint.waitFor({state:"visible",timeout:2500});
 await savedPage.waitForFunction(()=>{
  const node=document.querySelector("#vatra-saved-account-tooltip");
  return getComputedStyle(node).opacity==="1";
 },null,{timeout:2500});
 const brandedHint=await hint.evaluate(node=>{
  const style=getComputedStyle(node),rect=node.getBoundingClientRect();
  return {visible:style.display!=="none",font:style.fontFamily,
   background:style.backgroundColor,x:rect.x,y:rect.y,right:rect.right,bottom:rect.bottom,
   viewportWidth:innerWidth,viewportHeight:innerHeight,content:node.textContent.trim()};
 });
 assert.ok(brandedHint.visible&&brandedHint.font.includes("Onest")&&
  brandedHint.background==="rgb(255, 255, 255)"&&
  brandedHint.x>=-1&&brandedHint.y>=-1&&
  brandedHint.right<=brandedHint.viewportWidth+1&&
  brandedHint.bottom<=brandedHint.viewportHeight+1,
  "Localized VATRA tooltip must stay fully in the viewport: "+JSON.stringify(brandedHint));
 await savedPage.evaluate(()=>localStorage.setItem("vatra-language","en"));
 await savedPage.reload({waitUntil:"domcontentloaded"});
 await waitReady(savedPage);
 assert.equal(await savedPage.locator("#saved-account-remove").getAttribute("title"),null);
 assert.equal(await savedPage.locator("#saved-account-remove").getAttribute("data-vatra-tooltip"),"Remove saved account");
 assert.equal(await savedPage.locator("#saved-account-remove").getAttribute("aria-label"),"Remove saved account");
 assert.equal((await savedPage.locator("#saved-account-remove").textContent()).trim(),"",
  "English saved-account removal stays icon-only; localized text belongs in accessible hint");
 await savedPage.setViewportSize({width:360,height:700});
 await savedPage.locator("#saved-account-remove").hover();
 const smallHint=await savedPage.locator("#vatra-saved-account-tooltip").evaluate(node=>{
  const b=node.getBoundingClientRect();return {left:b.left,top:b.top,right:b.right,bottom:b.bottom,width:innerWidth,height:innerHeight,text:node.textContent};
 });
 assert.ok(smallHint.left>=0&&smallHint.top>=0&&
  smallHint.right<=smallHint.width&&smallHint.bottom<=smallHint.height&&
  smallHint.text==="Remove saved account",
  "Saved-account tooltip must flip/clamp inside a narrow viewport: "+JSON.stringify(smallHint));
 await savedPage.setViewportSize({width:1280,height:900});
 const alternateStyle=await savedPage.locator("#saved-account-other").evaluate(button=>{
  const style=getComputedStyle(button);
  return {background:style.backgroundColor,color:style.color,
   borderStyle:style.borderTopStyle,borderWidth:parseFloat(style.borderTopWidth)};
 });
 assert.ok(alternateStyle.background==="rgb(255, 255, 255)"&&
  alternateStyle.borderStyle==="solid"&&alternateStyle.borderWidth>=1,
  "Alternate account action must be a visible white, blue-outlined button: "+JSON.stringify(alternateStyle));
 await savedPage.locator("#saved-account-other").click();
 assert.equal(await savedPage.locator("#standard-login-panel").isVisible(),true);
 assert.equal(await savedPage.locator("#saved-switch-back").isVisible(),true);
 const backAlignment=await savedPage.locator("#saved-switch-back").evaluate(button=>{
  const buttonRect=button.getBoundingClientRect(),parentRect=button.parentElement.getBoundingClientRect();
  return {rightGap:Math.abs(buttonRect.right-parentRect.right),alignment:getComputedStyle(button).justifyContent,
   font:getComputedStyle(button).fontFamily};
 });
 assert.ok(backAlignment.rightGap<=2&&backAlignment.alignment==="flex-end"&&backAlignment.font.includes("Onest"),
  "Return to saved account must align with the right edge of the login form");
 assert.equal(await savedPage.locator("#email").inputValue(),"");
 assert.equal(await savedPage.locator("#password").inputValue(),"");
 await savedPage.locator("#saved-switch-back").click();
 assert.equal(await savedPage.locator("#saved-account-panel").isVisible(),true);
 await savedPage.evaluate(()=>{
  window.__vatraSavedRevealCount=0;
  document.querySelector("#saved-account-content").addEventListener("animationstart",()=>{
   window.__vatraSavedRevealCount++;
  });
 });
 const savedViewport=savedPage.viewportSize();
 await savedPage.setViewportSize({width:1536,height:740});
 const savedHero=await savedPage.locator(".vatra-login-hero-image-001").evaluate(img=>({width:img.getBoundingClientRect().width,panel:img.closest(".intro-side").getBoundingClientRect().width}));
 assert.ok(savedHero.width>=savedHero.panel*.77-2&&savedHero.width<=savedHero.panel*.85+2,"Remembered account must retain a balanced login hero: "+JSON.stringify(savedHero));
 if(savedViewport)await savedPage.setViewportSize(savedViewport);
 const savedOverviewHeight=await savedPage.locator("#saved-account-panel").evaluate(node=>node.getBoundingClientRect().height);
 const overviewNote=await savedPage.locator(".saved-account-note").evaluate(node=>({
  visibility:getComputedStyle(node).visibility,height:node.getBoundingClientRect().height
 }));
 assert.ok(overviewNote.visibility==="visible"&&overviewNote.height>0,
  "The remembered-account reminder must be readable on the first screen");
 assert.equal(await savedPage.locator("#saved-account-return").isVisible(),false);
 await savedPage.locator("#saved-account-continue").click();
 await savedPage.waitForFunction(()=>window.__vatraSavedRevealCount>0);
 const savedPasswordGeometry=await savedPage.locator("#saved-account-panel").evaluate(node=>{
  const top=node.querySelector(".saved-account-top").getBoundingClientRect();
  const back=node.querySelector("#saved-account-return").getBoundingClientRect();
  const remove=node.querySelector("#saved-account-remove").getBoundingClientRect();
  return {cardHeight:node.getBoundingClientRect().height,aligned:Math.abs((back.top+back.bottom)/2-(remove.top+remove.bottom)/2)<=2,
   backInside:back.left>=top.left-1&&back.right<=remove.left,removeAligned:Math.abs(remove.right-top.right)<=1};
 });
 const passwordNote=await savedPage.locator(".saved-account-note").evaluate(node=>({
  visibility:getComputedStyle(node).visibility,height:node.getBoundingClientRect().height
 }));
 assert.ok(passwordNote.visibility==="hidden"&&Math.abs(passwordNote.height-overviewNote.height)<1,
  "Password entry must hide the reminder but preserve its layout slot: "+JSON.stringify({overviewNote,passwordNote}));
 assert.ok(Math.abs(savedPasswordGeometry.cardHeight-savedOverviewHeight)<=2&&
  savedPasswordGeometry.aligned&&savedPasswordGeometry.backInside&&savedPasswordGeometry.removeAligned,
  "Saved account overview and password phases must have equal card height with left/right top controls: "+JSON.stringify({savedOverviewHeight,...savedPasswordGeometry}));
 await savedPage.locator("#saved-account-return").hover();
 await savedPage.waitForTimeout(220);
 const savedReturnMotion=await savedPage.locator("#saved-account-return").evaluate(el=>({
  color:getComputedStyle(el).color,transform:getComputedStyle(el).transform
 }));
 assert.ok(savedReturnMotion.transform.startsWith("matrix(")&&
  parseFloat(savedReturnMotion.transform.split(",")[4])<=-1.8,
  "Saved account return button should slide left like registration back link");
 await savedPage.locator("#saved-account-return").click();
 assert.equal(await savedPage.locator(".saved-account-note").isVisible(),true,
  "Reminder must reappear when returning to the saved-account overview");
 await savedPage.locator("#saved-account-continue").click();
 assert.equal(await savedPage.locator(".saved-account-note").isVisible(),false,
  "Reminder must disappear every time password entry opens");
 const passwordMotion=await savedPage.locator("#saved-account-panel").evaluate(panel=>({
  shell:getComputedStyle(panel).animationName,
  content:getComputedStyle(panel.querySelector("#saved-account-content")).animationName,
  top:getComputedStyle(panel.querySelector(".saved-account-top")).animationName,
  form:getComputedStyle(panel.querySelector("#saved-login-form")).animationName,
  hasCommonParent:panel.querySelector("#saved-account-content").contains(panel.querySelector("#saved-login-form"))
 }));
 assert.ok(passwordMotion.shell==="none"&&passwordMotion.content==="vatraAuthReveal"&&
  passwordMotion.top==="none"&&passwordMotion.form==="none"&&passwordMotion.hasCommonParent,
  "On the password step, avatar, name, fields and note must reveal as one inner content block: "+JSON.stringify(passwordMotion));
 assert.equal(await savedPage.locator(".vatra-home-saved-field-title-001").evaluate(
  node=>getComputedStyle(node).clipPath),"inset(50%)",
  "Saved account captions must be screen-reader-only");
 await savedPage.locator("#saved-password").fill("WrongPass@123");
 await savedPage.locator('#saved-login-form button[type="submit"]').click();
 assert.equal(await savedPage.evaluate(()=>sessionStorage.getItem("mockAttemptEmail")),"example@vatra.test");
 await savedPage.waitForFunction(()=>[...document.querySelectorAll(".vatra-toast-item--error.is-visible")].some(el=>el.textContent.includes(document.documentElement.lang==="en"?"Could not sign in":"Не вдалося увійти")));
 const expectedSavedError=await savedPage.evaluate(()=>
  document.documentElement.lang==="en"?"Could not sign in. Check your password.":"Не вдалося увійти. Перевірте пароль.");
 assert.ok((await savedPage.locator(".vatra-toast-item--error.is-visible").first().textContent()).includes(expectedSavedError),
  "Saved password failure must use translated toast feedback");
 assert.equal(await savedPage.locator("#saved-account-response").count(),0,
  "Old saved-account response block must not exist");
 await savedPage.locator("#saved-password").fill("CorrectPass@123");
 await savedPage.locator('#saved-login-form button[type="submit"]').click();
 await savedPage.waitForURL("**/feed");
 await waitReady(savedPage);
 await savedPage.locator(".feed-account-toggle").click();
 await savedPage.locator("#feed-logout").click();
 await savedPage.waitForURL(base);
 await waitReady(savedPage);
 await savedPage.locator("#saved-account-remove").click();
 assert.equal(await savedPage.locator("#saved-account-remove-dialog").isVisible(),true);
 const savedButtons=await savedPage.locator(".saved-remove-actions").evaluate(el=>[...el.querySelectorAll("button")].map(b=>({w:b.offsetWidth,h:b.offsetHeight})));
 assert.deepEqual(savedButtons[0],savedButtons[1],"Confirmation buttons have equal outer dimensions");
 await savedPage.locator("#saved-remove-cancel").click();
 assert.equal(await savedPage.locator("#saved-account-remove-dialog").isVisible(),false);
 await savedPage.waitForTimeout(250);
 assert.equal(await savedPage.locator("#vatra-saved-account-tooltip").isVisible(),false,
  "Cancel must not reveal tooltip from native dialog focus restoration");
 assert.notEqual(await savedPage.evaluate(()=>localStorage.getItem("vatra-remembered-account")),null,
  "Cancel must not remove remembered user information");
 await savedPage.locator("#saved-account-remove").hover();
 await savedPage.locator("#vatra-saved-account-tooltip").waitFor({state:"visible",timeout:2500});
 await savedPage.locator("#saved-account-remove").click();
 assert.equal(await savedPage.locator("#saved-account-remove-dialog").isVisible(),true);
 await savedPage.locator("#saved-remove-confirm").click();
 assert.equal(await savedPage.evaluate(()=>localStorage.getItem("vatra-remembered-account")),null);
 assert.equal(await savedPage.locator("#standard-login-panel").isVisible(),true);
 assert.equal(await savedPage.locator("#saved-switch-back").isVisible(),false);
 await savedPage.close();
 await savedContext.close();
 console.log("VATRA remembered account: return, alternate login, password check, removal and logout: OK");

 // First Feed release: protected route, text composer, safe rendering, deletion,
 // responsive layout and language switch. All data remains in a browser mock.
 const feedContext=await browser.newContext({locale:"uk-UA",serviceWorkers:"block"});
 await feedContext.route(url=>url.pathname.endsWith("/assets/js/host.js"),route=>route.fulfill({
  status:200,contentType:"text/javascript",body:"window.VATRA_HOST_ALLOWED=true;"
 }));
 const onePixelPng=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=","base64");
 await feedContext.route("**/storage/v1/object/public/vatra-*/**",route=>route.fulfill({
  status:200,contentType:"image/png",headers:{"access-control-allow-origin":"*"},body:onePixelPng
 }));
 // The gallery smoke fixture uses /sign/example as a fictional image URL.
 // Unlike the main context, the gallery runs in feedContext; intercept it here
 // so HeadlessChrome never creates HTTP 400 / NoSuchBucket production logs.
 await feedContext.route("**/storage/v1/object/sign/album-photos/**",route=>route.fulfill({status:200,contentType:"image/png",body:onePixelPng}));
 await feedContext.route("**/storage/v1/object/sign/example",route=>route.fulfill({
  status:200,contentType:"image/png",headers:{"access-control-allow-origin":"*"},body:onePixelPng
 }));
 // Test-only fake thumbnails must never hit live Supabase Storage.
 await feedContext.route("**/storage/v1/object/sign/post-images/12/posts/**",route=>
  route.fulfill({status:200,contentType:"image/png",headers:{"access-control-allow-origin":"*"},body:onePixelPng}));
 await feedContext.route("**/storage/v1/object/sign/post-images/654321/posts/**",route=>
  route.fulfill({status:200,contentType:"image/png",headers:{"access-control-allow-origin":"*"},body:onePixelPng}));
 // A click-to-play fixture must not request the real Supabase Storage project.
 await feedContext.route("**/storage/v1/object/sign/videos/12/posts/00000000-0000-4000-8000-000000000123.mp4**",
  route=>route.abort("blockedbyclient"));
 await feedContext.route("**/cdn.jsdelivr.net/**",route=>route.fulfill({
  status:200,contentType:"text/javascript",body:`
  window.__feedTestPosts=[];window.__feedTestCounter=0;
  const columnAliases={"author_member-id":"author_vatra_id","shared_post-kind":"shared_post_kind","shared_post-id":"shared_post_id","member_id":"vatra_id","parent_comment-id":"parent_comment_id"};
  const fixtureColumn=key=>columnAliases[key]||key;
  const fixtureRow=row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[fixtureColumn(key),value]));
  window.__feedLastInsertKeys=[];
   window.__feedMockDenyDelete=false;window.__feedMockMediaRemovals=0;
   window.__vatraAvatarRemovedPaths=[];window.__vatraAvatarRestoredPaths=[];
   window.__vatraAvatarDownloadedPaths=[];
  window.__feedMockStory={id:"00000000-0000-4000-8000-000000000001",body:"Моя тестова історія",
   theme:2,expires_at:"2099-12-31T23:59:59Z"};
  window.__profileDetailRows=[];
  window.__vatraFriendLimitCalls=[];window.__vatraGiftLimitCalls=[];
  window.__vatraFriendActionRows=new URLSearchParams(location.search).has("friend-action-test")?
   [{id:"00000000-0000-4000-8000-000000000882",requester_id:654321,
    recipient_id:789012,status:"accepted",created_at:"2026-11-14T12:00:00Z"}]:[];
  window.__vatraFriendDenyDelete=true;window.__vatraFriendDeleteAttempts=0;
  window.__profileVisibility=new URLSearchParams(location.search).has("locked-test")?"friends":"public";
  window.supabase={createClient:()=>({
   auth:{
    getUser:async()=>({data:{user:{id:"feed-mock-user",email:"feed-mock@vatra.test",
     email_confirmed_at:"2026-11-09T00:00:00Z",
     user_metadata:{first_name:"Тест",last_name:"VATRA"}}},error:null}),
    signOut:async()=>({error:null})
   },
   from:table=>table==="profile_preferences"?
    {select:()=>({eq:()=>({maybeSingle:async()=>({
     data:window.__profileVisibility==="public"?null:{profile_visibility:window.__profileVisibility},error:null
    })})}),
     upsert:row=>({select:()=>({maybeSingle:async()=>{
      window.__profileVisibility=row.profile_visibility;
      return {data:{profile_visibility:window.__profileVisibility},error:null};
     }})})}:
    table==="member_blocks"?
    {select:()=>({or(){return this;},limit:async()=>{
      const mode=new URLSearchParams(location.search).get("block-test");
      return {data:mode==="them"?[{blocker_vatra_id:789012,blocked_vatra_id:654321}]:
       mode==="me"?[{blocker_vatra_id:654321,blocked_vatra_id:789012}]:[],error:null};
     }}),
     insert:async()=>({error:null}),
     delete:()=>({eq(){return this;},then:resolve=>Promise.resolve(resolve({error:null}))})}:
    table==="friendships"?
    {select:()=>({or(){return this;},eq(){return this;},order(){return this;},
     limit:async n=>{window.__vatraFriendLimitCalls.push(n);
      return {data:window.__vatraFriendActionRows||[],error:null};},
     maybeSingle:async()=>({data:window.__vatraFriendActionRows[0]||null,error:null})}),
     insert:row=>({select:()=>({maybeSingle:async()=>{
      const inserted={...row,id:"00000000-0000-4000-8000-000000000883",status:"pending"};
      window.__vatraFriendActionRows.push(inserted);
      return {data:{id:inserted.id},error:null};
     }})}),
     delete:()=>({
      filters:[],
      eq(column,value){this.filters.push([column,String(value)]);return this;},
      or(){return this;},
      select(){return this;},
      async maybeSingle(){
       window.__vatraFriendDeleteAttempts++;
       if(window.__vatraFriendDenyDelete)return {data:null,error:null};
       const deleted=window.__vatraFriendActionRows.find(row=>
        this.filters.every(([k,v])=>String(row[k])===v));
       if(deleted)window.__vatraFriendActionRows=
        window.__vatraFriendActionRows.filter(row=>row!==deleted);
       return {data:deleted?{id:deleted.id}:null,error:null};
      },
      then(resolve,reject){return this.maybeSingle().then(resolve,reject);}
     })}:
    table==="profile_gifts"?
    {select:()=>({eq(){return this;},order(){return this;},
     limit:async n=>{window.__vatraGiftLimitCalls.push(n);return {data:[
      {gift_code:"first_flame",created_at:"2026-11-10T00:00:00Z"}],error:null};}})}:
    table==="profile_details"?
    {select:()=>({eq:async()=>({data:window.__profileDetailRows,error:null})}),
     upsert:rows=>({select:async()=>{
      for(const row of rows)window.__profileDetailRows=
       window.__profileDetailRows.filter(x=>x.field_key!==row.field_key).concat(row);
      return {data:rows.map(x=>({field_key:x.field_key})),error:null};
     }}),
     delete:()=>({eq:()=>({in:async(_key,keys)=>{
      window.__profileDetailRows=window.__profileDetailRows.filter(x=>!keys.includes(x.field_key));
      return {error:null};
     }})})}:
    table==="accounts"?
    {select:()=>({eq:()=>({maybeSingle:async()=>({data:{vatra_id:654321},error:null})})})}:
    table==="member_directory"?
    {select:()=>({eq:(_field,id)=>({maybeSingle:async()=>({
     data:["654321","789012"].includes(String(id))?{vatra_id:id}:null,error:null
    })})})}:
    table==="account_states"?
    {select:()=>({in:async(_field,ids)=>{
     const state=new URLSearchParams(location.search).get("state-test");
     return {data:state&&ids.includes("999999")?[{
      vatra_id:999999,state,blocked_until:state==="blocked"?"2099-01-01T00:00:00Z":null
     }]:[],error:null};
    }})}:
    table==="verified_accounts"?
    {select:()=>({in:async(_key,ids)=>({data:ids.filter(id=>String(id)==="654321").map(vatra_id=>({vatra_id})),error:null})})}:
    table==="photo_album-summaries"?
    {select:()=>({eq(_field,id){this.owner=String(id);return this;},order(){return this;},async limit(){return {data:[{id:"11111111-1111-4111-8111-111111111111",title:"Album fixture",description:"",visibility:"public",comments_mode:"all",show_in_photos:false,created_at:"2026-11-20T00:00:00Z",photo_count:2,cover_path:this.owner+"/albums/11111111-1111-4111-8111-111111111111/latest.jpg",is_personal:false}],error:null};}})}:
    table==="profile_media"?
    {select:()=>({
      eq:(_field,id)=>({maybeSingle:async()=>({
       data:location.pathname.includes("/feed")?null:{
        avatar_path:new URLSearchParams(location.search).has("no-avatar-test")?null:id+"/avatar/test-profile.webp",
        cover_path:id+"/cover/test-cover.webp"
       },error:null
      })})
    })}:
    table==="member_notifications"&&Array.isArray(window.__vatraNoticeRows)?
    {select:()=>({
     readFilter:null,ascending:false,eq(){return this;},is(){this.readFilter="unread";return this;},
     not(key,operator){if(key==="read_at"&&operator==="is")this.readFilter="read";return this;},
     order(key,options){if(key==="created_at")this.ascending=options.ascending;return this;},
     rows(){return window.__vatraNoticeRows.filter(row=>this.readFilter==="unread"?!row.read_at:this.readFilter==="read"?!!row.read_at:true)
      .sort((a,b)=>(this.ascending?1:-1)*a.created_at.localeCompare(b.created_at));},
     range:async function(a,b){return {data:this.rows().slice(a,b+1),error:null};},
     then(resolve,reject){return Promise.resolve({count:this.rows().length,error:null}).then(resolve,reject);}
    })}:
    table==="stories"?
    {select:()=>({
      eq(){this.singleAuthor=true;return this;},
      gt(){return this;},order(){return this;},
      limit:async function(){
       if(this.singleAuthor&&new URLSearchParams(location.search).has("story-sequence-test")){
        window.__profileStoryReads=(window.__profileStoryReads||0)+1;
        return {data:[
         {id:"00000000-0000-4000-8000-000000000012",body:"Second story",theme:1,expires_at:"2099-12-31T23:59:59Z",created_at:"2026-11-30T06:00:00Z",visibility:"friends"},
         {id:"00000000-0000-4000-8000-000000000013",body:"Expired story",theme:0,expires_at:"2000-01-01T00:00:00Z",created_at:"1999-12-31T00:00:00Z"},
         {id:"00000000-0000-4000-8000-000000000011",body:"First story",theme:2,expires_at:"2099-12-31T23:59:59Z",created_at:"2026-11-30T05:00:00Z",visibility:"friends"}
        ],error:null};
       }
       return {data:window.__feedMockStory&&(this.singleAuthor||window.__feedMockStory.id==="00000000-0000-4000-8000-000000000002")?[window.__feedMockStory]:[],error:null};
      }
    }),
    delete:()=>({
     eq(){return this;},
     select:async()=>{const former=window.__feedMockStory;window.__feedMockStory=null;
      return {data:former?[{id:former.id}]:[],error:null};}
    }),
    insert:async item=>{
     if(window.__feedStoryBatchTest){
      const batch=window.__feedStoryBatchTest;
      batch.attempts++;
      if(batch.attempts===2)return {error:{message:"Mock story insert failure"}};
      batch.saved.push(item.media_path);
     }
     window.__feedMockStory={...fixtureRow(item),id:"00000000-0000-4000-8000-000000000002",
      expires_at:"2099-12-31T23:59:59Z"};
     return {error:null};
    }}:
    table==="communities"?
    {select:()=>({order(){return this;},limit:async()=>({
      data:[{club_id:42,name:"Спільнота тесту",description:"Опис спільноти",
       created_at:"2026-11-10T00:00:00Z"}],error:null
    })})}:
    {select:()=>({filterId:null,clipFilter:null,mediaFilter:null,after:null,before:null,postId:null,
      async maybeSingle(){return {data:table==="feed_posts"?window.__feedTestPosts.find(p=>String(p.id)===this.postId&&(this.filterId===null||String(p.author_vatra_id)===this.filterId))||null:null,error:null};},
      or(value){
       this.mediaFilter=/media_kind\.eq\.(image|video)/.exec(value)?.[1]||null;
       (window.__vatraGalleryQueries??=[]).push(value);
       return this;
      },
      eq(field,id){if(field==="is_clip")this.clipFilter=Boolean(id);else if(table==="feed_posts"&&field==="id")this.postId=String(id);else this.filterId=String(id);return this;},
      is(){return this;},
      limit:async function(n){return {data:table==="feed_posts"?window.__feedTestPosts.filter(p=>this.filterId===null||String(p.author_vatra_id)===this.filterId).slice(0,n):[],error:null};},
      gte(column,date){if(column==="created_at")this.after=date;return this;},
      lt(column,date){if(column==="created_at")this.before=date;return this;},
      order(){return this;},range:async function(a,b){
       if(window.__feedHoldNextRange){
        window.__feedHoldNextRange=false;
        await new Promise(resolve=>{window.__feedReleaseRange=resolve;});
       }else await new Promise(resolve=>setTimeout(resolve,320));
       return {data:window.__feedTestPosts.filter(p=>
        (this.filterId===null||String(p.author_vatra_id)===this.filterId)&&
        (this.clipFilter===null||Boolean(p.is_clip)===this.clipFilter)&&
        (!this.mediaFilter||p.media_kind===this.mediaFilter||
         (Array.isArray(p.media_items)&&p.media_items.some(item=>item.media_kind===this.mediaFilter)))&&
        (!this.after||new Date(p.created_at)>=new Date(this.after))&&
        (!this.before||new Date(p.created_at)<new Date(this.before))
       ).slice(a,b+1),error:null};
      }}),
     insert:async(data)=>{if(table==="feed_posts")window.__feedLastInsertKeys=Object.keys(data);
      window.__feedTestPosts.unshift({...fixtureRow(data),
      id:"feed-mock-"+(++window.__feedTestCounter),created_at:new Date().toISOString()});return {error:null};},
     update:changes=>({
      filters:[],
      eq(column,value){this.filters.push([column,value]);return this;},
      is(column,value){this.filters.push([column,value]);return this;},
      select(){return this;},
      async maybeSingle(){
       const post=table==="feed_posts"&&window.__feedTestPosts.find(row=>this.filters.every(([column,value])=>{
        const actual=row[fixtureColumn(column)];return value===null?actual===null:typeof actual==="object"?JSON.stringify(actual)===value:String(actual)===String(value);
       }));
       if(post)Object.assign(post,fixtureRow(changes));
       return {data:post?{id:post.id}:null,error:null};
      }
     }),
     delete:()=>({
       filters:[],
       eq(column,value){this.filters.push([column,String(value)]);return this;},
       select(){return this;},
       async maybeSingle(){
        if(window.__feedMockDenyDelete)return {data:null,error:null};
        const deleted=window.__feedTestPosts.find(post=>
         this.filters.every(([column,value])=>String(post[fixtureColumn(column)])===value));
        if(deleted)window.__feedTestPosts=window.__feedTestPosts.filter(p=>p!==deleted);
        return {data:deleted?{id:deleted.id}:null,error:null};
       },
       then(resolve,reject){return this.maybeSingle().then(resolve,reject);}
      })},
   storage:{from:bucket=>({getPublicUrl:path=>({
    data:{publicUrl:"https://cxrcycxrlkufozomsxcs.supabase.co/storage/v1/object/public/"+bucket+"/"+path}
   }),
   list:async(folder,options)=>({data:bucket==="avatars"&&folder==="654321/avatar"&&!new URLSearchParams(location.search).has("no-avatar-test")&&!options?.offset?[{name:"test-profile.webp"},{name:"previous-profile.webp"}]:[],error:null}),
   download:async path=>{
    if(bucket==="covers")(window.__vatraCoverDownloadedPaths??=[]).push(path);
    else if(bucket==="avatars")window.__vatraAvatarDownloadedPaths.push(path);
    const bytes=Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII="),c=>c.charCodeAt(0));
    return {data:new Blob([bytes],{type:"image/png"}),error:null};
   },
   upload:async path=>{if(bucket==="avatars")window.__vatraAvatarRestoredPaths.push(path);return {error:null};},
   remove:async paths=>{window.__feedMockMediaRemovals++;
    if(bucket==="avatars")window.__vatraAvatarRemovedPaths.push(...paths);
    return {data:[],error:null};},
   createSignedUrl:async path=>({data:{signedUrl:"https://cxrcycxrlkufozomsxcs.supabase.co/storage/v1/object/sign/"+bucket+"/"+path+"?token=mock"},error:null})
   })}
  })};
  // Count all client constructors in this browser tab, on the Feed.
  window.__feedMockCreateClientCalls=0;
  const originalCreateClient=window.supabase.createClient;
  window.supabase.createClient=(...args)=>{
   window.__feedMockCreateClientCalls++;
   return originalCreateClient(...args);
  };
  `
 }));
 // Real browser regression for the compact inbox and header preview.
 const noticeProbe=await feedContext.newPage();
 try{
  await noticeProbe.setViewportSize({width:1366,height:844});
  await noticeProbe.route("**/storage/v1/object/public/avatars/**",route=>route.fulfill({status:200,contentType:"image/png",body:onePixelPng}));
  await noticeProbe.addInitScript(()=>{
   localStorage.setItem("vatra-language","uk");
   window.__vatraNoticeRows=Array.from({length:5},(_,i)=>({
    id:"00000000-0000-4000-8000-00000000001"+i,actor_vatra_id:789012,kind:"avatar_like",target_kind:"avatar",
    avatar_owner_vatra_id:654321,event_key:"avatar_like:654321:654321/avatar/notification-test.webp:789012",
    read_at:"2026-11-26T10:00:00Z",created_at:new Date(Date.now()-i*3600000-3600000).toISOString()
   }));
  });
  await noticeProbe.goto(base+"notifications.html",{waitUntil:"domcontentloaded"});
  await noticeProbe.waitForFunction(()=>document.querySelectorAll("#notifications-list .vatra-notification-row").length===5);
  await noticeProbe.locator("#notifications-list .vatra-notice-preview-thumb-001").first().waitFor({state:"visible"});
  const fullNotice=await noticeProbe.locator("#notifications-list .vatra-notification-row").first().evaluate(row=>{
   const title=row.querySelector(".vatra-notification-link").getBoundingClientRect(),time=row.querySelector("time").getBoundingClientRect();
   const preview=row.querySelector(".vatra-notice-preview-001");
   return {timeRight:time.left>=title.right-1,timeTop:Math.abs(time.top-title.top)<=2,previewBorder:getComputedStyle(preview).borderTopWidth};
  });
  assert.deepEqual(fullNotice,{timeRight:true,timeTop:true,previewBorder:"0px"},"Inbox uses compact borderless previews and right-aligned time");
  await noticeProbe.locator(".ui-feed-notifications-button-001").click();
  await noticeProbe.waitForFunction(()=>document.querySelectorAll("#vatra-notification-panel .vatra-notification-row").length===3);
  await noticeProbe.locator("#vatra-notification-panel .vatra-notice-preview-thumb-001").first().waitFor({state:"visible"});
  for(const width of [1366,390]){
   await noticeProbe.setViewportSize({width,height:844});
   await noticeProbe.waitForFunction(()=>document.querySelector("#vatra-notification-panel").getBoundingClientRect().right<=innerWidth);
   const compact=await noticeProbe.locator("#vatra-notification-panel").evaluate(el=>{
    const p=el.getBoundingClientRect(),h=el.querySelector(".vatra-notification-panel-heading").getBoundingClientRect(),f=el.querySelector(".vatra-notification-all-001").getBoundingClientRect(),l=el.querySelector(".vatra-notification-list");
    l.scrollTop=l.scrollHeight;
    return {height:p.height,header:h.top>=p.top,footer:f.bottom<=p.bottom+1,scroll:getComputedStyle(l).overflowY,panelScroll:getComputedStyle(el).overflowY,left:p.left,right:p.right,viewport:document.documentElement.clientWidth,radius:getComputedStyle(el).borderBottomRightRadius};
   });
   assert.ok(compact.height<=441&&compact.header&&compact.footer&&compact.scroll==="auto"&&compact.panelScroll==="hidden"&&compact.left>=0&&Math.abs(compact.right-compact.viewport)<=1&&compact.radius==="0px","Notification dropdown must fit viewport with a fixed header/footer: "+JSON.stringify(compact));
  }
  await noticeProbe.keyboard.press("Escape");
  assert.equal(await noticeProbe.locator("#vatra-notification-panel").isVisible(),false);
  await noticeProbe.locator('[data-notification-filter="unread"]').click();
  await noticeProbe.locator("#notifications-empty").waitFor({state:"visible"});
  assert.equal(await noticeProbe.locator("#notifications-list .vatra-notification-row").count(),0);
  await noticeProbe.locator('[data-notification-filter="all"]').click();
  await noticeProbe.waitForFunction(()=>document.querySelectorAll("#notifications-list .vatra-notification-row").length===5);
  assert.equal(await noticeProbe.locator("#notifications-empty").isVisible(),false);
 }finally{await noticeProbe.close();}
 console.log("VATRA notifications: compact three-row dropdown, full inbox, scrolling and filters verified.");
 // The signed-in pages for friends and gifts are first-class VATRA routes.
 const friendsProbe=await feedContext.newPage();
 await friendsProbe.goto(base+"friends.html",{waitUntil:"domcontentloaded"});
 await friendsProbe.locator("#friends-heading").waitFor({state:"visible",timeout:14000});
 assert.equal(await friendsProbe.locator("#friends-search").isVisible(),true);
 assert.equal(await friendsProbe.locator("[data-friends-switch]").count(),0);
 assert.equal(await friendsProbe.locator("[data-friends-tab]").count(),4);
 await friendsProbe.locator('[data-friends-tab="incoming"]').click();
 assert.equal(await friendsProbe.locator('[data-friends-tab="incoming"]').getAttribute("aria-pressed"),"true");
 assert.ok(new URL(friendsProbe.url()).pathname.endsWith("/VATRA/friends"),
  "Legacy friends.html links must canonicalize to the short /friends route");
 assert.equal(await friendsProbe.locator(".ui-social-top-friends-001").getAttribute("aria-current"),"page",
  "Friends page should mark its own navigation tab active");
 await friendsProbe.close();
 // A private profile must not expose its friend list through the standalone route.
 const privateFriends=await feedContext.newPage();
 await privateFriends.goto(base+"friends.html?member=789012&locked-test=1",{waitUntil:"domcontentloaded"});
 await privateFriends.locator("#friends-empty").waitFor({state:"visible",timeout:14000});
 assert.ok((await privateFriends.locator("#friends-empty").textContent()).includes(
  "Список друзів цього профілю закритий"),
  "Another member's friend list must be private");
 assert.equal(await privateFriends.locator(".vatra-friends-person").count(),0);
 assert.equal(await privateFriends.evaluate(()=>window.__vatraFriendLimitCalls.length),0,
  "A third-party friends route must not query someone else's relationships");
 assert.equal(await privateFriends.locator('[data-friends-tab="online"]').isDisabled(),true,"Locked friends lists cannot switch to another view");
 assert.equal(await privateFriends.locator("#friends-search").isDisabled(),true);
 await privateFriends.close();
 const publicFriends=await feedContext.newPage();
 await publicFriends.goto(base+"friends.html?member=789012&friend-action-test=1",{waitUntil:"domcontentloaded"});
 await publicFriends.locator(".vatra-friends-person").first().waitFor({state:"visible",timeout:14000});
 assert.match(await publicFriends.locator("#friends-heading").textContent(),/^Друзі: /);
 assert.equal(await publicFriends.locator('[data-friends-tab="incoming"]').isVisible(),false);
 assert.equal(await publicFriends.locator('[data-friends-tab="outgoing"]').isVisible(),false);
 assert.equal(await publicFriends.locator("#friends-search").isEnabled(),true);
 await publicFriends.close();


 // Confirm a zero-row DELETE does not pretend it removed a friend.
 const ownerFriends=await feedContext.newPage();
 await ownerFriends.goto(base+"friends.html?friend-action-test=1",{waitUntil:"domcontentloaded"});
 await ownerFriends.locator(".vatra-friends-person").first().waitFor({state:"visible",timeout:14000});
 const friendIcons=ownerFriends.locator(".vatra-friends-tabs .vatra-discovery-nav-icon svg");
 assert.equal(await friendIcons.count(),4,"Friends tabs use the same inline SVG containers as the community directory");
 const friendIconMarkup=await friendIcons.evaluateAll(nodes=>nodes.map(el=>el.outerHTML));
 await ownerFriends.locator('[data-friends-tab="incoming"]').click();
 await ownerFriends.locator('[data-friends-tab="accepted"]').click();
 assert.deepEqual(await friendIcons.evaluateAll(nodes=>nodes.map(el=>el.outerHTML)),friendIconMarkup,"Filtering must preserve all four SVG icons");
 const friendViewport=ownerFriends.viewportSize();
 for(const size of [{width:1440,height:900},{width:390,height:844}]){
  await ownerFriends.setViewportSize(size);
  const geometry=await ownerFriends.evaluate(()=>{
   const sidebar=document.querySelector(".vatra-friends-sidebar").getBoundingClientRect(),content=document.querySelector(".vatra-friends-content").getBoundingClientRect(),header=document.querySelector(".feed-header").getBoundingClientRect();
   return {gap:sidebar.top-header.bottom,aligned:innerWidth>950?sidebar.right<=content.left+1:sidebar.bottom<=content.top+1,overflow:document.documentElement.scrollWidth-innerWidth};
  });
  assert.ok(Math.abs(geometry.gap)<=2&&geometry.aligned&&geometry.overflow<=3,"Friends layout: "+JSON.stringify(geometry));
 }
 if(friendViewport)await ownerFriends.setViewportSize(friendViewport);
 const typography=await ownerFriends.evaluate(async()=>{
  await document.fonts.ready;
  const read=selector=>{const s=getComputedStyle(document.querySelector(selector));return {family:s.fontFamily,size:parseFloat(s.fontSize),weight:Number(s.fontWeight),line:parseFloat(s.lineHeight)};};
  return {loaded:document.fonts.check('16px Onest'),heading:read("#friends-heading"),name:read(".vatra-friends-name-1"),status:read(".vatra-friends-subtitle-1"),action:read(".vatra-friends-remove-1"),label:read(".vatra-friends-tab-label-accepted"),count:read(".vatra-friends-tab-count-accepted")};
 });
 assert.ok(typography.loaded&&[typography.heading,typography.name,typography.status,typography.action,typography.label,typography.count].every(s=>s.family.includes("Onest")&&s.line>s.size)&&typography.heading.size===24&&typography.name.size===16&&typography.name.weight>typography.status.weight&&typography.status.size===13&&typography.count.size<typography.label.size,"Friends typography must follow the Onest hierarchy: "+JSON.stringify(typography));
 await ownerFriends.locator(".vatra-friends-remove-1").click();
 await ownerFriends.waitForFunction(()=>window.__vatraFriendDeleteAttempts===1);
 assert.equal(await ownerFriends.locator(".vatra-friends-person").count(),1,
  "Denied deletion must leave the friend row intact");
 assert.ok((await ownerFriends.locator("#friends-empty").textContent()).includes(
  "Не вдалося виконати дію"),
  "A zero-row DELETE must be reported as unsuccessful");
 await ownerFriends.evaluate(()=>{window.__vatraFriendDenyDelete=false;});
 await ownerFriends.locator(".vatra-friends-remove-1").click();
 await ownerFriends.waitForFunction(()=>window.__vatraFriendDeleteAttempts===2&&
  document.querySelectorAll(".vatra-friends-person").length===0);
 assert.equal(await ownerFriends.evaluate(()=>window.__vatraFriendActionRows.length),0);
 await ownerFriends.close();
 console.log("VATRA Friends: visitor privacy, rejected and confirmed deletion OK");
 const giftsProbe=await feedContext.newPage();
 await giftsProbe.goto(base+"gifts.html",{waitUntil:"domcontentloaded"});
 await giftsProbe.locator(".vatra-gifts-card").first().waitFor({state:"visible",timeout:14000});
 await giftsProbe.locator(".vatra-gifts-card").first().click();
 const giftMetrics=await giftsProbe.locator(".vatra-gift-viewer").evaluate(el=>{
  const bounds=el.getBoundingClientRect(),stage=el.querySelector(".vatra-gift-viewer-stage");
  const art=stage.querySelector(".vatra-gift-viewer-picture");
  return {open:el.open,width:bounds.width,height:bounds.height,
   screenWidth:innerWidth,screenHeight:innerHeight,
   background:getComputedStyle(art).backgroundImage,
   artTag:art.tagName,
   effects:stage.querySelectorAll(".vatra-gift-particle").length,
   ember:!!stage.querySelector('[data-shape="ember"]'),
   spark:!!stage.querySelector('[data-shape="spark"]')};
 });
 assert.ok(giftMetrics.open&&giftMetrics.width>=giftMetrics.screenWidth-2&&
  giftMetrics.height>=giftMetrics.screenHeight-2,
  "Gift must occupy the whole viewport, not a small modal: "+JSON.stringify(giftMetrics));
 assert.ok(giftMetrics.background.includes("gift_first-flame.webp")&&
  giftMetrics.artTag==="SPAN"&&
  giftMetrics.effects===20&&giftMetrics.ember&&giftMetrics.spark,
  "First flame PNG must appear as decorative art with floating flame sparks");
 const preventsMenu=await giftsProbe.locator(".vatra-gift-viewer-stage").evaluate(el=>{
  const event=new MouseEvent("contextmenu",{bubbles:true,cancelable:true});
  return el.dispatchEvent(event)===false;
 });
 assert.equal(preventsMenu,true,"Decorative gift stage cannot expose the image context menu");
 await giftsProbe.locator(".vatra-gift-viewer-close-001").click();
 await giftsProbe.waitForFunction(()=>document.querySelectorAll(".vatra-gift-particle").length===0);
 assert.equal(await giftsProbe.locator(".vatra-gift-particle").count(),0,
  "Closing the viewer must tear down its visual effects");
 await giftsProbe.locator('[data-gifts-tab="free"]').click();
 assert.equal(await giftsProbe.locator(".vatra-gifts-card").count(),1,
  "Only released First Flame should appear in the available gifts catalogue");
 assert.equal(await giftsProbe.locator(".ui-vatra-gifts-card-first_flame").count(),1);
 assert.equal(await giftsProbe.locator('[data-gifts-tab="paid"]').count(),0,
  "Unreleased paid gifts must not have a placeholder tab");
 assert.equal(await giftsProbe.evaluate(()=>
  window.VATRA_GIFT_VIEWER.open("unreleased")),false,
  "Unreleased gifts must not be previewable");
 await giftsProbe.close();
 console.log("VATRA friends and gifts: authenticated list, free catalogue and gift viewer OK");
 let desktopHeaderCenters=null;
 const navCenters=page=>page.locator(".feed-header-brand,.feed-search-form,.social-top-link,.feed-header-icon-button,.feed-account-toggle").evaluateAll(links=>links.map(link=>{
  const rect=link.getBoundingClientRect();return rect.left+rect.width/2;
 }));
 const assertStableHeader=(actual,section)=>{
  assert.equal(actual.length,desktopHeaderCenters.length,section+": header control count must match Feed");
  assert.ok(actual.every((x,i)=>Math.abs(x-desktopHeaderCenters[i])<=1),
   section+": header controls must not move when changing section: "+JSON.stringify({feed:desktopHeaderCenters,current:actual}));
 };
 for(const language of ["uk","en"]){
  await feedContext.addCookies([{name:"vatra-language",value:language,url:base}]);
  const feedProbe=await feedContext.newPage();
  await feedProbe.addInitScript(lang=>localStorage.setItem("vatra-language",lang),language);
  await feedProbe.setViewportSize({width:language==="en"?390:1366,height:844});
  const feedErrors=[];
  feedProbe.on("pageerror",err=>feedErrors.push(err.message));
  await feedProbe.goto(base+"feed",{waitUntil:"domcontentloaded"});
  await feedProbe.locator("#feed-app").waitFor({state:"visible",timeout:14000});
  assert.equal(await feedProbe.locator("#feed-loading").isVisible(),false,
   "Authenticated Feed must not block its header while posts load");
  // Existing accounts can replay Vatryk's tour, but a mock account without
  // a verified fresh signup timestamp is not interrupted automatically.
  assert.equal(await feedProbe.evaluate(()=>typeof window.VATRA_ONBOARDING?.replay),"function");
  assert.equal(await feedProbe.locator("#vatra-tour-dialog").count(),0);
  await feedProbe.locator(".feed-account-toggle").click();
  await feedProbe.locator("#vatra-onboarding-replay").click();
  await feedProbe.locator("#vatra-tour-dialog").waitFor({state:"visible"});
  assert.equal(await feedProbe.locator(".vatra-tour-mascot-001").evaluate(el=>
   el.tagName==="SPAN"&&getComputedStyle(el).backgroundImage.includes("vatryk_welcome.webp")),
   true,"Welcome Vatryk must be decorative and non-draggable");
  assert.equal(await feedProbe.locator(".vatra-tour-mascot-001").evaluate(async el=>{
   const image=new Image();
   image.src="/VATRA/assets/vatryk/vatryk_welcome.webp";
   try{await image.decode();return image.naturalWidth>0;}catch(_){return false;}
  }),true,"The original welcome PNG must load");
  await feedProbe.locator(".vatra-tour-next-001").click();
  assert.equal(await feedProbe.locator(".vatra-tour-heading-001").textContent(),
   language==="uk"?"Пошук у VATRA":"Search VATRA");
  await feedProbe.locator(".vatra-tour-spotlight-001").waitFor({state:"visible",timeout:3000});
  assert.equal(await feedProbe.locator(".vatra-tour-spotlight-001").isVisible(),true,
   "An actual Feed control should be highlighted");
  assert.ok((await feedProbe.locator(".vatra-tour-progress-001").textContent()).includes("1"));
  await feedProbe.locator(".vatra-tour-next-001").click();
  assert.ok((await feedProbe.locator(".vatra-tour-progress-001").textContent()).includes("2"));
  assert.equal(await feedProbe.locator(".vatra-tour-heading-001").textContent(),
   language==="uk"?"Твоя стрічка":"Your feed");
  await feedProbe.locator(".vatra-tour-back-001").click();
  assert.ok((await feedProbe.locator(".vatra-tour-progress-001").textContent()).includes("1"));
  await feedProbe.locator(".vatra-tour-skip-001").click();
  assert.equal(await feedProbe.locator("#vatra-tour-dialog").isVisible(),false);
  const firstSteps=feedProbe.locator("#vatra-first-steps");
  await firstSteps.waitFor({state:"visible"});
  assert.equal(await firstSteps.locator(".ui-feed-first-steps-list-001 a").count(),5);
  const marks=await firstSteps.locator('[class^="ui-feed-first-step-mark-"]').evaluateAll(nodes=>nodes.map(el=>{
   const r=el.getBoundingClientRect();return {x:r.x,w:r.width,h:r.height,text:el.textContent};
  }));
  assert.ok(marks.every(mark=>Math.abs(mark.x-marks[0].x)<1&&Math.abs(mark.w-mark.h)<1&&mark.text===""),"First step markers must share one centered, circular geometry without font glyphs");
  const stepsGeometry=await feedProbe.evaluate(()=>{
   const filter=document.querySelector(".feed-filter-row").getBoundingClientRect(),steps=document.querySelector("#vatra-first-steps").getBoundingClientRect();
   return {gap:steps.top-filter.bottom,left:Math.abs(steps.left-filter.left),width:Math.abs(steps.width-filter.width)};
  });
  assert.ok(stepsGeometry.gap>=10&&stepsGeometry.gap<=20&&stepsGeometry.left<2&&stepsGeometry.width<2,"First steps must sit immediately under the Feed filter at the same width");
  await firstSteps.locator(".vatra-feed-first-steps-refresh-001").click();
  assert.equal(await feedProbe.locator("#vatra-tour-dialog").isVisible(),false);
  console.log("VATRA first-visit: UK/EN welcome artwork, spotlight, Back, Skip, replay and tasks: OK");

  assert.equal(await feedProbe.evaluate(()=>typeof window.VATRA_MOTION),"undefined",
   "Section and profile tab crossfades must not delay content");
  assert.equal(await feedProbe.evaluate(()=>typeof window.VATRA_NAVIGATE?.to),"function",
   "Internal links must retain router-safe navigation without a fade");
  const routeMotion=await feedProbe.evaluate(()=>({
   header:getComputedStyle(document.querySelector(".feed-header")).viewTransitionName,
   supported:CSS.supports("view-transition-name","none")
  }));
  if(routeMotion.supported)assert.equal(routeMotion.header,"none",
   "The header must not participate in cross-document transitions");
  assert.equal(await feedProbe.locator(".feed-header").isVisible(),true,
   "The persistent header must render before slow Feed posts");
  assert.equal(await feedProbe.locator(".vatra-route-skeleton:visible").count(),0,
   "A full-route skeleton must disappear once the shell is ready");
  assert.equal(await feedProbe.evaluate(()=>window.__feedMockCreateClientCalls),1,
   "Feed uses exactly one Supabase auth client");
  const expectedTitle="VATRA";
  assert.equal(await feedProbe.title(),expectedTitle);
  assert.equal((await feedProbe.locator(".feed-title").textContent()).trim(),language==="en"?"Feed":"Стрічка");
  assert.equal(await feedProbe.locator(".feed-nav-link").count(),0);
  assert.equal(await feedProbe.locator(".social-top-nav").isVisible(),true,
   "Four primary destinations must be centered in the header");
  assert.equal(await feedProbe.locator(".feed-sidebar").count(),0,
   "The old sidebar must be removed, not hidden");
  assert.equal(await feedProbe.locator(".social-top-link:visible").count(),5,
   "The centered navigation must show five icon destinations");
  if(language==="uk")desktopHeaderCenters=await navCenters(feedProbe);
  assert.deepEqual(await feedProbe.locator(".social-top-link span").allTextContents(),
   language==="en"?["Feed","Friends","Communities","Clips","Marketplace"]:
   ["Стрічка","Друзі","Спільноти","Кліпи","Маркетплейс"]);
  assert.equal(await feedProbe.locator(".social-top-link:disabled").count(),0,
   "All VATRA header icons must be interactive, including coming-soon previews");
  assert.equal(await feedProbe.locator(".feed-header-icon-button:disabled").count(),0,
   "Right header controls must not be inert");
  assert.equal((await feedProbe.locator(".vatra-shell-nav-label-feed-001").textContent()).trim(),
   language==="en"?"Feed":"Стрічка");
  assert.ok((await feedProbe.locator(".feed-header-brand img").getAttribute("src")).endsWith("logo_symbol.svg"),
   "The VATRA V symbol, not the full wordmark, belongs at the left edge");
  assert.equal(await feedProbe.locator(".feed-aside").count(),0,
   "The Feed must not contain the New Communities rail");
  // The onboarding tour may scroll its spotlight into view. Establish the actual top-of-page state before checking the rail.
  await feedProbe.evaluate(()=>window.scrollTo({top:0,behavior:"instant"}));
  await feedProbe.waitForFunction(()=>window.scrollY<=1&&document.querySelector(".vatra-scroll-rail")?.hidden);
  const shellPolish=await feedProbe.evaluate(()=>{
   const header=document.querySelector(".feed-header").getBoundingClientRect();
   const active=document.querySelector(".social-top-active");
   const nav=active.getBoundingClientRect();
   const line=getComputedStyle(active,"::after");
   const portrait=document.querySelector(".feed-account-toggle .feed-header-avatar").getBoundingClientRect();
   const adStyle=getComputedStyle(document.querySelector(".feed-ad-sidebar"));
   const rail=document.querySelector(".vatra-scroll-rail");
   const railStyle=getComputedStyle(rail);
   return {underlineBottom:nav.bottom-parseFloat(line.bottom||"0"),
    headerBottom:header.bottom,underlineColor:line.backgroundColor,
    underlineHeight:parseFloat(line.height),
    portrait:portrait.width,adBorder:adStyle.borderTopWidth,
    adShadow:adStyle.boxShadow,adBackground:adStyle.backgroundColor,
    railMode:rail.dataset.mode,railPosition:railStyle.position,railHidden:rail.hidden};
  });
  assert.ok(Math.abs(shellPolish.underlineBottom-shellPolish.headerBottom)<=2&&
   shellPolish.underlineColor==="rgb(36, 100, 215)"&&
   shellPolish.underlineHeight===3&&
   shellPolish.portrait<=35&&shellPolish.adBorder==="0px"&&
   shellPolish.adShadow==="none"&&
   shellPolish.adBackground==="rgba(0, 0, 0, 0)"&&
   shellPolish.railPosition==="fixed"&&shellPolish.railHidden,
   "Header avatar, flush muted line, unboxed ads and initially hidden scroll control: "+JSON.stringify(shellPolish));
  // Keep the scroll fixture outside the real post list so the test does not
  // depend on the number of mocked posts or trigger the load-more sentinel.
  await feedProbe.evaluate(()=>{
   const spacer=document.createElement("div");spacer.className="ui-scroll-rail-test-spacer-001";
   spacer.style.height="1800px";spacer.setAttribute("aria-hidden","true");
   document.body.append(spacer);window.scrollTo({top:500,behavior:"instant"});
  });
  try{
   const rail=feedProbe.locator(".vatra-scroll-rail");
   await rail.waitFor({state:"visible"});
   const dimensions=await rail.evaluate(el=>{
    const r=el.getBoundingClientRect(),header=document.querySelector(".feed-header").getBoundingClientRect();
    const content=(document.querySelector(".feed-layout")||document.querySelector("main")).getBoundingClientRect();
    return {mode:el.dataset.mode,left:r.left,right:r.right,top:r.top,bottom:r.bottom,
     width:r.width,height:r.height,headerBottom:header.bottom,contentLeft:content.left,viewport:innerHeight};
   });
   if(language==="uk"){
    assert.equal(dimensions.mode,"rail",JSON.stringify(dimensions));
    assert.ok(dimensions.left===0&&dimensions.right<=dimensions.contentLeft-7&&
     Math.abs(dimensions.top-dimensions.headerBottom)<=2&&Math.abs(dimensions.bottom-dimensions.viewport)<=2,
     "Desktop rail must fill the safe left gutter below the header: "+JSON.stringify(dimensions));
   }else{
    assert.equal(dimensions.mode,"compact");
    assert.ok(dimensions.width>=44&&dimensions.width<=50&&dimensions.height===dimensions.width,
     "Mobile scroll control must remain compact: "+JSON.stringify(dimensions));
   }
   assert.equal(await rail.getAttribute("aria-label"),language==="en"?"Scroll to top":"Повернутися вгору");
   await rail.click();
   await feedProbe.waitForFunction(()=>window.scrollY<=1);
   await rail.waitFor({state:"hidden"});
  }finally{
   await feedProbe.evaluate(()=>{document.querySelector(".ui-scroll-rail-test-spacer-001")?.remove();window.scrollTo({top:0,behavior:"instant"});});
  }
  if(language==="uk"){
   const geometry=await feedProbe.evaluate(()=>{
    const r=selector=>document.querySelector(selector).getBoundingClientRect();
    const story=r(".feed-stories"),posts=r(".feed-posts-section"),
     composer=r(".feed-quick-compose"),
     nav=r(".social-top-nav"),logo=r(".ui-feed-logo-001"),
     account=r(".feed-account-toggle"),search=r(".feed-header .feed-search-form"),
     brand=r(".feed-header-brand");
    return {storyLeft:story.left,postLeft:posts.left,storyWidth:story.width,postWidth:posts.width,
     composerWidth:composer.width,composerLeft:composer.left,storyBottom:story.bottom,composerTop:composer.top,mainWidth:r(".feed-main").width,
     storyHidden:document.querySelector(".feed-stories").hidden,
     storyCenter:(story.left+story.right)/2,
     navCenter:(nav.left+nav.right)/2,viewportCenter:document.documentElement.clientWidth/2,
     logoMargin:logo.left,rightMargin:document.documentElement.clientWidth-account.right,
     logoToSearch:search.left-brand.right,
     headerHeight:r(".feed-header").height};
   });
   assert.ok(geometry.storyHidden&&
    Math.abs(geometry.postWidth-geometry.composerWidth)<3&&
    Math.abs(geometry.postLeft-geometry.composerLeft)<3&&
    Math.abs(geometry.navCenter-geometry.viewportCenter)<45&&
    Math.abs(geometry.logoMargin-geometry.rightMargin)<17&&
    geometry.logoToSearch<=9&&geometry.headerHeight<=65,
    "VATRA header symmetry and compact reading column without stories: "+
    JSON.stringify(geometry));
  }
  assert.equal(await feedProbe.locator(".feed-nav-pending").count(),0,
   "Obsolete sidebar controls must not remain in the DOM");
  assert.equal(await feedProbe.locator(".social-right-panel").count(),0);
  assert.equal(await feedProbe.locator("#feed-community-list").count(),0);
  assert.equal(await feedProbe.locator("#feed-stories-next").count(),1,
   "Friend Story cards use a working overflow control, not a decorative arrow");
  const hashtagProbe=await feedProbe.evaluate(()=>{
   const p=document.createElement("p");
   p.textContent="Тест #Вакансії #НГУ #26полк #служба_в_нгу <script>alert(1)</script>";
   window.VATRA_POST_MEDIA.linkifyHashtags(p);
   return {
    tags:[...p.querySelectorAll("a")].map(a=>a.textContent),
    searches:[...p.querySelectorAll("a")].map(a=>new URL(a.href).searchParams.get("q")),
    unsafeElements:p.querySelectorAll("script,img").length
   };
  });
  assert.deepEqual(hashtagProbe.tags,["#Вакансії","#НГУ","#26полк","#служба_в_нгу"]);
  assert.deepEqual(hashtagProbe.searches,hashtagProbe.tags,
   "Hashtag links must open a real Feed query");
  assert.equal(hashtagProbe.unsafeElements,0,"Post text must not execute arbitrary HTML");
  const gallerySafety=await feedProbe.evaluate(()=>{
   const image=new File([new Uint8Array([1])],"one.png",{type:"image/png"});
   const video=new File([new Uint8Array([1])],"one.mp4",{type:"video/mp4"});
   let tooMany=false,tooManyVideos=false;
   try{window.VATRA_POST_MEDIA.validateGallery(Array(13).fill(image));}catch(_){tooMany=true;}
   try{window.VATRA_POST_MEDIA.validateGallery(Array(5).fill(video));}catch(_){tooManyVideos=true;}
   const host=document.createElement("div");host.id="vatra-smoke-gallery";document.body.append(host);
   const media_items=Array.from({length:7},(_,i)=>({
    media_kind:"image",media_path:"12/posts/"+String(i).padStart(8,"0")+"-1234-4567-abcd-0123456789ab.jpg"
   }));
   void window.VATRA_POST_MEDIA.mount({storage:{from:()=>({
    createSignedUrl:async()=>({data:{signedUrl:"https://cxrcycxrlkufozomsxcs.supabase.co/storage/v1/object/sign/example"}})
   })}},{author_vatra_id:"12",media_items},host);
   return {tooMany,tooManyVideos};
  });
  assert.equal(gallerySafety.tooMany,true,"A post must reject more than twelve attachments");
  assert.equal(gallerySafety.tooManyVideos,true,"A post must reject more than four videos");
  assert.equal(await feedProbe.locator("#vatra-smoke-gallery .vatra-post-gallery-tile").count(),5,
   "A seven-photo post must render a five-tile mosaic, not seven giant images");
  assert.equal((await feedProbe.locator("#vatra-smoke-gallery .vatra-post-gallery-extra-001").textContent()).trim(),"+2");
  await feedProbe.locator("#vatra-smoke-gallery").evaluate(el=>el.remove());
  // Neither a gallery video nor an inline player should sign an asset before
  // an explicit click. This prevents full-file MP4 metadata range requests.
  await feedProbe.evaluate(async()=>{
   const host=document.createElement("div");
   host.id="vatra-smoke-video";document.body.append(host);
   const path="12/posts/00000000-0000-4000-8000-000000000123.mp4";
   window.__vatraVideoSmoke={signed:0,batched:0};
   const client={storage:{from:()=>({
    async createSignedUrl(){window.__vatraVideoSmoke.signed++;return {
     data:{signedUrl:"https://cxrcycxrlkufozomsxcs.supabase.co/storage/v1/object/sign/videos/"+path+"?token=mock"},
     error:null
    };},
    async createSignedUrls(){window.__vatraVideoSmoke.batched++;return {data:[],error:null};}
   })}};
   await window.VATRA_POST_MEDIA.mount(client,{author_vatra_id:"12",
    media_items:[{media_kind:"video",media_path:path}]},host);
   await window.VATRA_POST_MEDIA.mount(client,{author_vatra_id:"12",
    media_kind:"video",media_path:path},host);
  });
  await feedProbe.locator("#vatra-smoke-video .vatra-post-gallery-tile").scrollIntoViewIfNeeded();
  await feedProbe.waitForFunction(()=>document.querySelector(
   "#vatra-smoke-video .vatra-post-gallery-tile")?.classList.contains("is-gallery-ready"));
  assert.equal(await feedProbe.locator("#vatra-smoke-video video").count(),0,
   "Video preview must not create a hidden video element that fetches MP4 bytes");
  assert.deepEqual(await feedProbe.evaluate(()=>window.__vatraVideoSmoke),{signed:0,batched:0},
   "Unplayed videos must not request signed URLs");
  const playVideo=feedProbe.locator("#vatra-smoke-video .vatra-feed-post-video-play-001");
  assert.equal(await playVideo.isVisible(),true);
  assert.equal((await playVideo.innerText()).trim(),language==="en"?"Play video":"Відтворити відео");
  await playVideo.click();
  await playVideo.waitFor({state:"visible"});
  await feedProbe.waitForFunction(()=>document.querySelector("#vatra-smoke-video .vatra-feed-post-video-play-001")?.textContent.includes(
   document.documentElement.lang==="en"?"Retry loading video":"Повторити завантаження відео"));
  assert.equal(await feedProbe.evaluate(()=>window.__vatraVideoSmoke.signed),1,
   "User-triggered playback should sign exactly one media file before a failed download");
  await playVideo.click();
  await feedProbe.waitForFunction(()=>window.__vatraVideoSmoke.signed===2);
  await playVideo.waitFor({state:"visible"});
  await feedProbe.waitForFunction(()=>document.querySelector("#vatra-smoke-video .vatra-feed-post-video-play-001")?.textContent.includes(
   document.documentElement.lang==="en"?"Retry loading video":"Повторити завантаження відео"));
  assert.equal(await feedProbe.evaluate(()=>window.__vatraVideoSmoke.signed),2,"Failed video download must request a fresh signature on retry");
  await feedProbe.locator("#vatra-smoke-video").evaluate(el=>{
   for(const video of el.querySelectorAll("video")){
    video.pause();video.removeAttribute("src");video.load();
   }
   el.remove();
  });
  console.log("VATRA media: deferred video signatures, zero preview MP4 requests and failed-download retry");
  // End-to-end: preserve an original PNG and upload a smaller WebP into
  // the same private bucket, then sign only the WebP while scrolling Feed.
  const previewFixture=await feedProbe.evaluate(async()=>{
   const canvas=document.createElement("canvas");
   canvas.width=960;canvas.height=720;
   const context=canvas.getContext("2d");
   const image=context.createImageData(canvas.width,canvas.height);
   let seed=1839;
   for(let y=0;y<720;y++)for(let x=0;x<960;x++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const n=(seed>>>28)-8,i=(y*960+x)*4;
    image.data[i]=Math.min(255,Math.max(0,Math.round(x*.3+n+50)));
    image.data[i+1]=Math.min(255,Math.max(0,Math.round(y*.35+n+30)));
    image.data[i+2]=Math.min(255,Math.max(0,Math.round((x+y)*.12+n+75)));
    image.data[i+3]=255;
   }
   context.putImageData(image,0,0);
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
   const file=new File([blob],"full-original.png",{type:"image/png"});
   const calls={uploads:[],signed:[],removes:[]};
   const client={storage:{from:bucket=>({
    async upload(path,asset,options){
     calls.uploads.push({bucket,path,size:asset.size,type:options.contentType});
     return {error:null};
    },
    async createSignedUrl(path){
     calls.signed.push(path);
     return {data:{signedUrl:"https://cxrcycxrlkufozomsxcs.supabase.co/storage/v1/object/sign/post-images/"+path+"?token=local-preview"},error:null};
    },
    async remove(paths){calls.removes.push({bucket,paths});return {error:null};}
   })}};
   const [item]=await window.VATRA_POST_MEDIA.uploadGallery(client,"12",[file]);
   const host=document.createElement("article");host.id="vatra-smoke-webp";host.className="feed-post-card";
   host.dataset.vatraViewerId="12";
   document.querySelector("#feed-posts").prepend(host);
   await window.VATRA_POST_MEDIA.mount(client,{author_vatra_id:"12",media_items:[item]},host);
   window.__vatraWebpFixture={item,calls,client};
   return {fileSize:file.size,item,uploads:calls.uploads};
  });
  assert.ok(previewFixture.fileSize>256*1024,"Test image must qualify for preview encoding");
  assert.ok(previewFixture.item.preview_path?.endsWith(".webp"),
   "Large PNG must produce a separate WebP thumbnail");
  assert.equal(previewFixture.item.media_path.endsWith(".png"),true);
  assert.equal(previewFixture.uploads.length,2,"Keep full-size original and one thumbnail");
  assert.ok(previewFixture.uploads[1].size<previewFixture.fileSize*.8,"WebP must be materially smaller");
  assert.equal(previewFixture.uploads[1].type,"image/webp");
  await feedProbe.locator("#vatra-smoke-webp .vatra-post-gallery-tile").scrollIntoViewIfNeeded();
  await feedProbe.waitForFunction(()=>document.querySelector(
   "#vatra-smoke-webp .vatra-post-gallery-tile")?.classList.contains("is-gallery-ready"));
  assert.deepEqual(await feedProbe.evaluate(()=>window.__vatraWebpFixture.calls.signed),
   [previewFixture.item.preview_path],"Feed should sign only the thumbnail");
  await feedProbe.locator("#vatra-smoke-webp .vatra-post-gallery-tile").click();
  await feedProbe.waitForFunction(()=>window.__vatraWebpFixture.calls.signed.includes(
   window.__vatraWebpFixture.item.media_path));
  assert.deepEqual(await feedProbe.evaluate(()=>window.__vatraWebpFixture.calls.signed),
   [previewFixture.item.preview_path,previewFixture.item.media_path],
   "Opening fullscreen must sign the unmodified original");
  await feedProbe.waitForFunction(()=>{const photo=document.querySelector("#vatra-post-media-viewer .ui-vatra-post-expanded-image-001");return photo?.complete&&photo.naturalWidth>0;});
  const postFrame=await feedProbe.evaluate(()=>{
   const dialog=document.querySelector("#vatra-post-media-viewer");
   const rect=dialog.getBoundingClientRect();
   const canvas=dialog.querySelector(".ui-vatra-post-media-viewer-content-001");
   const photo=canvas.querySelector(".ui-vatra-post-expanded-image-001");
   return {open:dialog.open,w:rect.width,h:rect.height,vw:innerWidth,vh:innerHeight,x:rect.left,y:rect.top,
    caption:dialog.querySelector(".vatra-post-media-caption-001")?.textContent,
    imageFit:getComputedStyle(photo).objectFit,
    imageWidth:photo.getBoundingClientRect().width,
    imageHeight:photo.getBoundingClientRect().height,
    canvasWidth:canvas.getBoundingClientRect().width,
    canvasHeight:canvas.getBoundingClientRect().height,
    matte:getComputedStyle(canvas,"::before").content,
    background:getComputedStyle(canvas).backgroundColor,
    rootGutter:getComputedStyle(document.documentElement).scrollbarGutter};
  });
  assert.ok(postFrame.open&&Math.abs(postFrame.w-postFrame.vw)<=2&&Math.abs(postFrame.h-postFrame.vh)<=2&&Math.abs(postFrame.x)<=2&&Math.abs(postFrame.y)<=2,
   "Photo viewer must fill the entire viewport regardless of image aspect ratio: "+JSON.stringify(postFrame));
  assert.equal(postFrame.caption,
   language==="en"?"Photograph from a post":"Фотографія з публікації",
   "Own post photos must not repeat the owner's name or a decorative separator");
  assert.equal(postFrame.rootGutter,"auto","Root scrollbar gutter must not reserve a vertical stripe beside post photos");
  assert.equal(postFrame.imageFit,"contain","Post photos must preserve original proportions");
  assert.ok(Math.abs(postFrame.imageWidth-postFrame.canvasWidth)<=2&&
   Math.abs(postFrame.imageHeight-postFrame.canvasHeight)<=2,
   "Post image must use all available dark graphite canvas space, without CSS shrinkage: "+JSON.stringify(postFrame));
  assert.equal(postFrame.matte,"none","Post photos must not render a blurred duplicate");
  assert.equal(postFrame.background,"rgb(17, 20, 25)",
   "Original PNG photographs must not have white letterboxing");
  const zoomPlus=feedProbe.locator("#vatra-post-media-viewer .vatra-photo-zoom-in-001"),zoomMinus=feedProbe.locator("#vatra-post-media-viewer .vatra-photo-zoom-out-001");
  assert.equal(await feedProbe.locator("#vatra-post-media-viewer .vatra-photo-viewer-brand-001").isVisible(),true);
  const matteProbe=await feedProbe.evaluate(()=>{
   const logo=document.querySelector("#vatra-post-media-viewer .vatra-photo-viewer-brand-001"),style=getComputedStyle(logo);
   return {analysis:typeof window.VATRA_POST_MEDIA.photoMatte,background:getComputedStyle(document.querySelector(".ui-vatra-post-media-viewer-content-001")).backgroundColor,logoBackground:style.backgroundColor,logoShadow:style.boxShadow};
  });
  assert.deepEqual(matteProbe,{analysis:"undefined",background:"rgb(17, 20, 25)",logoBackground:"rgba(0, 0, 0, 0)",logoShadow:"none"});
  assert.equal(await zoomMinus.isDisabled(),true);
  const zoomValue=feedProbe.locator("#vatra-post-media-viewer .vatra-photo-zoom-value-001");
  await feedProbe.mouse.move(0,0);
  assert.equal(await zoomValue.isVisible(),false);
  for(const control of [zoomPlus,zoomMinus]){
   await control.hover({force:true});await zoomValue.waitFor({state:"visible"});
   const b=await control.boundingBox(),v=await zoomValue.boundingBox();
   assert.ok(Math.abs(b.x+b.width/2-v.x-v.width/2)<2&&v.y>=b.y+b.height,"Zoom percentage must be centered under hovered button");
  }
  await feedProbe.mouse.move(0,0);assert.equal(await zoomValue.isVisible(),false);
  for(let i=0;i<8;i++)await zoomPlus.click();
  assert.equal(await zoomPlus.isDisabled(),true);
  assert.equal(await zoomValue.textContent(),"300%");
  assert.equal(await feedProbe.evaluate(()=>getSelection()?.toString()||""),"","Rapid zoom clicks must not select text");
  for(let i=0;i<8;i++)await zoomMinus.click();
  assert.equal(await zoomMinus.isDisabled(),true);
  assert.equal(await zoomValue.textContent(),"100%");
  await feedProbe.mouse.move(0,0);assert.equal(await zoomValue.isVisible(),false);
  const postSidebar=await feedProbe.evaluate(()=>{
   const dialog=document.querySelector("#vatra-post-media-viewer");
   const side=dialog.querySelector(".ui-vatra-post-media-side-001");
   const initiallyHidden=side.hidden;
   const node=(tag,className)=>{
    const element=document.createElement(tag);element.className=className;return element;
   };
   const author=node("header","ui-vatra-post-media-author-001 vatra-media-author-unified-001");
   const authorAvatar=node("span","feed-post-avatar");
   const authorCopy=node("span","feed-post-author");
   const authorName=node("span","feed-post-name");
   authorName.textContent="VATRA";
   const authorDate=node("span","feed-post-date");
   authorDate.textContent="2 дні тому";
   authorCopy.append(authorName,authorDate);author.append(authorAvatar,authorCopy);
   const shell=node("section","vatra-post-interactions");
   const actions=node("div","vatra-post-action-row vatra-media-actions-unified-001");
   actions.append(node("button","vatra-post-like-001"),node("button","vatra-post-share-toggle-001"));
   const panel=node("div","vatra-post-comments-panel");
   const entries=node("div","vatra-post-comment-list vatra-media-comments-unified-001");
   const empty=node("p","vatra-post-comments-empty-001 vatra-media-empty-unified-001");
   empty.textContent="Коментарів поки немає. Будьте першими!";
   entries.append(empty);
   const form=node("form","vatra-post-comment-form vatra-media-form-unified-001");
   const portrait=node("span","vatra-post-comment-composer-avatar");
   const composer=node("div","vatra-post-comment-composer vatra-media-composer-content-unified-001");
   const inputWrap=node("div","vatra-post-comment-input-wrap");
   const input=node("textarea","ui-vatra-post-comment-input-001");
   input.rows=1;
   const toolbar=node("div","vatra-post-comment-toolbar");
   toolbar.append(node("button","vatra-post-comment-emoji-001"));
   inputWrap.append(input,toolbar);composer.append(inputWrap);form.append(portrait,composer);
   panel.append(entries,form);shell.append(actions,panel);side.replaceChildren(author,shell);
   side.hidden=false;
   const bounds=element=>element.getBoundingClientRect();
   const root=bounds(side),head=bounds(author),row=bounds(actions),
    list=bounds(entries),footer=bounds(form),pic=bounds(authorAvatar),
    inputBox=bounds(input);
   const results={
    headerHeight:head.height,actionHeight:row.height,formHeight:footer.height,
    avatarWidth:pic.width,avatarHeight:pic.height,
    avatarNameGap:authorCopy.getBoundingClientRect().left-pic.right,
    inputHeight:inputBox.height,
    headToActions:row.top-head.bottom,
    actionsToComments:list.top-row.bottom,
    commentsToForm:footer.top-list.bottom,
    formToBottom:root.bottom-footer.bottom,
    panelToViewport:bounds(dialog).right-root.right,
    emptyCenterOffset:Math.abs((bounds(empty).top+bounds(empty).bottom)/2-
     (list.top+list.bottom)/2)
   };
   side.replaceChildren();side.hidden=initiallyHidden;
   return results;
  });
  const compactPostSidebar=(feedProbe.viewportSize()?.width||0)<=680;
  const expectedPostSidebar=compactPostSidebar?
   {header:78,actions:54,form:72,avatar:46}:{header:89,actions:62,form:84,avatar:50};
  assert.ok(Math.abs(postSidebar.headerHeight-expectedPostSidebar.header)<=2&&
   Math.abs(postSidebar.actionHeight-expectedPostSidebar.actions)<=2&&
   Math.abs(postSidebar.formHeight-expectedPostSidebar.form)<=3&&
   Math.abs(postSidebar.avatarNameGap-11)<=2&&
   Math.abs(postSidebar.avatarWidth-expectedPostSidebar.avatar)<=1&&
   Math.abs(postSidebar.avatarHeight-expectedPostSidebar.avatar)<=1&&
   Math.abs(postSidebar.inputHeight-40)<=2,
   "Fullscreen post panel sections must match shared responsive photo sidebar sizing: "+JSON.stringify(postSidebar));
  assert.ok(Math.abs(postSidebar.headToActions)<=2&&
   Math.abs(postSidebar.actionsToComments)<=2&&
   Math.abs(postSidebar.commentsToForm)<=2&&
   Math.abs(postSidebar.formToBottom)<=2&&
   Math.abs(postSidebar.panelToViewport)<=2&&
   postSidebar.emptyCenterOffset<=3,
   "Fullscreen photo panel must have flush aligned sections, centered empty comments and no right-side gap: "+JSON.stringify(postSidebar));

  await feedProbe.keyboard.press("Escape");
  const removed=await feedProbe.evaluate(async()=>{
   const {client,item,calls}=window.__vatraWebpFixture;
   await window.VATRA_POST_MEDIA.removeGallery(client,[item]);
   document.querySelector("#vatra-smoke-webp")?.remove();
   return calls.removes;
  });
  assert.ok(removed.some(entry=>entry.bucket==="post-images"&&
   entry.paths.includes(previewFixture.item.preview_path)&&
   entry.paths.includes(previewFixture.item.media_path)),
   "Deleting an image also cleans up its preview object");
  console.log("VATRA WebP: private thumbnail, original-on-click and paired cleanup OK");
  await feedProbe.evaluate(async()=>{
   const {client,item}=window.__vatraWebpFixture,root=document.querySelector("#feed-posts");
   for(const [i,label] of [[1,"FeedAlpha"],[2,"FeedBeta"]]){
    const card=document.createElement("article");card.className="feed-post-card";card.id="feed-nav-fixture-"+i;
    card.dataset.postId="00000000-0000-4000-8000-00000000000"+i;card.dataset.postKind="person";card.dataset.vatraViewerId="99";
    const header=document.createElement("header");header.className="feed-post-header";
    const author=document.createElement("div");author.className="feed-post-author";
    const authorName=document.createElement("span");authorName.className="feed-post-name";authorName.textContent=label;
    author.append(authorName);header.append(author);card.append(header);root.append(card);
    await window.VATRA_POST_MEDIA.mount(client,{id:card.dataset.postId,author_vatra_id:"12",kind:"person",body:label,media_kind:"image",media_path:item.media_path},card);
   }
  });
  // The actual photo viewer must pass a description only for a single attachment.
  // The navigation fixture has no mounted social interactions; supply a minimal panel
  // adapter here, leaving the production viewer and description component unchanged.
  await feedProbe.evaluate(()=>{
   const api=window.VATRA_POST_INTERACTIONS,original=api.attachMediaPanel;
   window.__vatraRestoreCaptionAdapter=()=>{api.attachMediaPanel=original;};
   api.attachMediaPanel=(container,side,description)=>{
    if(!container.id.startsWith("feed-nav-fixture-"))return original(container,side,description);
    if(description)side.append(description);
    return ()=>description?.remove();
   };
  });
  const captionChecks=await feedProbe.evaluate(async()=>{
   let saved=null;const component=window.VATRA_POST_MEDIA.mediaDescription({kind:"test-photo",limit:2000,onSave:async value=>{saved=value;return value;}});
   const root=component.root;document.body.append(root);
   try{
    const full=("VATRA description ".repeat(35)+"\n\n#VATRA #Верифікація https://example.com").trim();component.paint(full,true);
    const copy=root.querySelector(".vatra-media-description-copy-001"),more=root.querySelector(".vatra-media-description-more-001"),edit=root.querySelector(".vatra-media-description-edit-001"),form=root.querySelector("form"),input=root.querySelector("textarea");
    const collapsed=copy.textContent.length<full.length&&!more.hidden&&edit.hidden;
    more.click();const expanded=copy.textContent===full&&more.getAttribute("aria-expanded")==="true";
    const feedBody=document.createElement("p");feedBody.className="feed-post-body";feedBody.textContent=full;document.body.append(feedBody);window.VATRA_POST_MEDIA.collapsibleBody(feedBody);
    try{
     const feedMore=feedBody.querySelector(".vatra-feed-post-read-more-001");feedMore.click();
     const sameLinks=[...copy.querySelectorAll("a")].map(a=>a.href).join("|")===[...feedBody.querySelectorAll("a")].map(a=>a.href).join("|")&&copy.querySelectorAll("a").length===3;
     const sameControl=more.classList.contains("vatra-feed-post-read-more-001")&&more.querySelector("svg")?.innerHTML===feedMore.querySelector("svg")?.innerHTML&&more.textContent===feedMore.textContent;
     if(!sameLinks||!sameControl)throw Error("Photo descriptions must share post links and expand/collapse icon");
     const tag=copy.querySelector("a");tag.addEventListener("click",e=>e.preventDefault(),{once:true});tag.click();if(!form.hidden)throw Error("Clicking a hashtag must not enter edit mode");
    }finally{feedBody.remove();}
    more.click();const recollapsed=copy.textContent!==full&&more.getAttribute("aria-expanded")==="false";
    copy.click();const editing=!form.hidden&&input.value===full;
    input.value="Updated caption";form.requestSubmit();await Promise.resolve();await Promise.resolve();
    const committed=saved==="Updated caption"&&copy.textContent===saved&&form.hidden;
    component.paint("Visitor caption",false);copy.click();const readonly=form.hidden&&edit.hidden&&!copy.hasAttribute("tabindex");
    component.paint("",true);const emptyOwner=!edit.hidden&&copy.hidden;
    component.paint("",false);const emptyVisitor=root.hidden;
    let resolveSave,rejectSave,errors=0;
    const pending=window.VATRA_POST_MEDIA.mediaDescription({kind:"test-race-photo",limit:300,onSave:()=>new Promise((resolve,reject)=>{resolveSave=resolve;rejectSave=reject;}),onError:()=>{errors++;}});
    document.body.append(pending.root);
    try{
     const copy=pending.root.querySelector(".vatra-media-description-copy-001"),form=pending.root.querySelector("form"),input=form.querySelector("textarea"),cancel=form.querySelector(".vatra-media-description-cancel-001"),save=form.querySelector(".vatra-media-description-save-001");
     pending.paint("Original caption",true);copy.click();input.value="Unsaved";cancel.click();
     const cancelled=form.hidden&&copy.textContent==="Original caption";
     copy.click();input.value="First photo update";form.requestSubmit();
     const busy=save.disabled&&cancel.disabled&&input.disabled;
     pending.paint("Next photo",true);resolveSave("First photo update");await Promise.resolve();await Promise.resolve();
     const staleIgnored=copy.textContent==="Next photo"&&form.hidden&&!save.disabled;
     copy.click();input.value="Retry caption";form.requestSubmit();rejectSave(new Error("offline"));await Promise.resolve();await Promise.resolve();
     const retryable=errors===1&&!form.hidden&&input.value==="Retry caption"&&!save.disabled&&!input.disabled;
     form.requestSubmit();resolveSave("Retry caption");await Promise.resolve();await Promise.resolve();
     const retried=copy.textContent==="Retry caption"&&form.hidden;
     return {collapsed,expanded,recollapsed,editing,committed,readonly,emptyOwner,emptyVisitor,cancelled,busy,staleIgnored,retryable,retried};
    }finally{pending.root.remove();}
   }finally{root.remove();}
  });
  assert.ok(Object.values(captionChecks).every(Boolean),"Photo description expand, collapse, inline edit and ownership: "+JSON.stringify(captionChecks));
  const firstFeedPhoto=feedProbe.locator("#feed-nav-fixture-1 .vatra-feed-post-media-open-001");
  await feedProbe.locator("#feed-nav-fixture-1").scrollIntoViewIfNeeded();await firstFeedPhoto.click();
  const feedViewer=feedProbe.locator("#vatra-post-media-viewer"),feedCounter=feedViewer.locator(".vatra-post-gallery-counter-001");
  await feedViewer.waitFor({state:"visible"});
  assert.equal(await feedViewer.locator(".vatra-media-description-copy-001").textContent(),"FeedAlpha","Single attachment shows the post text");
  assert.equal(await feedViewer.locator(".vatra-media-description-edit-001").isVisible(),false,"Visitor cannot edit another member’s photo description");
  assert.equal(await feedViewer.locator(".vatra-post-media-footer-delete-001").isVisible(),false,"Visitor cannot delete another member's post");
  assert.equal(await feedViewer.locator(".vatra-post-media-footer-download-001").isVisible(),true,"Visitor can download the selected photo");
  assert.equal(await feedViewer.locator(".vatra-post-media-original-001").isVisible(),true,"Visitor has direct original-photo action");
  assert.equal(await feedViewer.locator(".vatra-post-media-footer-open-post-001").isVisible(),false,"Photo viewer does not show redundant Go to post");
  assert.equal(await feedViewer.locator(".vatra-post-media-footer-share-001").isVisible(),false,"Photo viewer does not show the post share action");
  assert.equal(await feedViewer.locator(".vatra-post-gallery-nav-next:visible,.vatra-post-gallery-nav-prev:visible,.vatra-post-gallery-counter-001:visible").count(),0,"Single post photo has no gallery navigation");
  await feedProbe.keyboard.press("ArrowRight");
  assert.equal(await feedViewer.locator(".ui-vatra-post-media-author-001 .feed-post-name").textContent(),"FeedAlpha");
  await feedProbe.keyboard.press("Escape");
  await feedProbe.evaluate(async()=>{
   const {client,item}=window.__vatraWebpFixture,card=document.querySelector("#feed-nav-fixture-1");
   card.querySelector(".feed-post-media")?.remove();
   const second={...item};
   second.media_path="12/posts/00000000-0000-4000-8000-000000000099.png";
   second.preview_path="12/posts/00000000-0000-4000-8000-000000000098.webp";
   await window.VATRA_POST_MEDIA.mount(client,{id:card.dataset.postId,author_vatra_id:"12",kind:"person",body:"FeedAlpha",media_items:[item,second]},card);
  });
  await feedProbe.locator("#feed-nav-fixture-1 .vatra-post-gallery-tile").first().click();
  await feedCounter.waitFor({state:"attached"});assert.equal(await feedCounter.textContent(),"1 / 2");
  assert.equal(await feedViewer.locator(".vatra-media-description-001").count(),0,"A multi-attachment post must not show the post description beside its photos");
  const feedNext=feedViewer.locator(".vatra-post-gallery-nav-next");
  assert.equal(await feedNext.isDisabled(),false);
  await feedViewer.locator(".ui-vatra-post-media-viewer-content-001").hover();
  await feedNext.click();
  await feedProbe.waitForFunction(()=>document.querySelector("#vatra-post-media-viewer .vatra-post-gallery-counter-001")?.textContent==="2 / 2");
  assert.equal(await feedViewer.locator(".ui-vatra-post-media-author-001 .feed-post-name").textContent(),"FeedAlpha");
  assert.ok((await feedViewer.locator(".vatra-post-media-footer-open-post-001").getAttribute("data-href")).includes("00000000-0000-4000-8000-000000000001"));
  assert.equal(await feedNext.isDisabled(),true);
  assert.equal(await feedViewer.locator(".vatra-media-description-001").count(),0,"Gallery navigation must never reintroduce the multi-post description");
  await feedProbe.keyboard.press("ArrowRight");
  assert.equal(await feedCounter.textContent(),"2 / 2");
  await feedProbe.keyboard.press("ArrowLeft");
  await feedProbe.waitForFunction(()=>document.querySelector("#vatra-post-media-viewer .vatra-post-gallery-counter-001")?.textContent==="1 / 2");
  await feedProbe.keyboard.press("Escape");
  await feedProbe.evaluate(()=>{window.__vatraRestoreCaptionAdapter?.();delete window.__vatraRestoreCaptionAdapter;document.querySelector("#feed-nav-fixture-1")?.remove();document.querySelector("#feed-nav-fixture-2")?.remove();});
  console.log("VATRA Feed photo navigation: single photo isolation, same-post gallery and keyboard bounds verified.");
  assert.equal(await feedProbe.locator("#feed-create-menu").isVisible(),true,
   "Members can create from their Feed");
  const feedCreateGeometry=await feedProbe.locator("#feed-create-menu").evaluate(button=>{const card=button.closest(".vatra-quick-compose-001"),a=card.getBoundingClientRect(),b=button.getBoundingClientRect(),style=getComputedStyle(card);return {card:a.height,button:b.height,top:b.top-a.top,bottom:a.bottom-b.bottom,borders:parseFloat(style.borderTopWidth)+parseFloat(style.borderBottomWidth)};});
  assert.ok(Math.abs(feedCreateGeometry.card-feedCreateGeometry.button-feedCreateGeometry.borders)<=1&&Math.abs(feedCreateGeometry.top-feedCreateGeometry.bottom)<=1&&Math.abs(feedCreateGeometry.button-64)<=1,"Create card must match the shared compact height with no empty vertical space: "+JSON.stringify(feedCreateGeometry));
  await feedProbe.locator("#feed-create-menu").hover();
  await feedProbe.locator("#feed-compose-open").waitFor({state:"visible"});
  assert.equal(await feedProbe.locator("#feed-create-menu-story").isVisible(),true);
  await feedProbe.locator("#feed-create-menu").evaluate(el=>{el.closest("[data-create-menu]").style.display="none";});
  await feedProbe.waitForFunction(()=>document.querySelector("#feed-create-menu-panel").hidden&&document.querySelector("#feed-create-menu").getAttribute("aria-expanded")==="false");
  await feedProbe.locator("#feed-create-menu").evaluate(el=>{el.closest("[data-create-menu]").style.removeProperty("display");});
  await feedProbe.locator("#feed-create-menu").click();
  await feedProbe.locator("#feed-compose-open").waitFor({state:"visible"});
  await feedProbe.keyboard.press("Escape");
  assert.equal(await feedProbe.locator("#feed-compose-open").isVisible(),false);
  await feedProbe.locator("#feed-create-menu").click();
  await feedProbe.locator("#feed-compose-open").waitFor({state:"visible"});
  assert.equal(await feedProbe.evaluate(()=>!!window.VATRA_COMPOSER_UI),false,
   "Post composer should not load before opening it");
  const createMenuPlacement=await feedProbe.locator("#feed-create-menu-panel").evaluate(el=>{const r=el.getBoundingClientRect(),header=document.querySelector(".feed-header").getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,headerBottom:header.bottom,viewportWidth:innerWidth,viewportHeight:innerHeight,topLayer:typeof el.showPopover!=="function"||el.matches(":popover-open")};});
  assert.ok(createMenuPlacement.topLayer&&createMenuPlacement.top>=createMenuPlacement.headerBottom&&createMenuPlacement.bottom<=createMenuPlacement.viewportHeight&&createMenuPlacement.left>=0&&createMenuPlacement.right<=createMenuPlacement.viewportWidth,"Create menu must remain reachable below the sticky header: "+JSON.stringify(createMenuPlacement));
  await feedProbe.locator("#feed-compose-open").click();
  await feedProbe.locator("#feed-compose-dialog").waitFor({state:"visible"});
  assert.equal(await feedProbe.locator("#feed-compose-dialog").evaluate(el=>el.open),true);
  assert.equal(await feedProbe.locator("#feed-compose-dialog").evaluate(el=>el.classList.contains("vatra-post-composer-dialog")),true,
   "Feed uses the shared VATRA post editor");
  await feedProbe.locator(".vatra-post-composer-poll-toggle-001").click();
  await feedProbe.locator(".vatra-post-composer-poll-question-001").fill("Що нового?");
  await feedProbe.locator(".vatra-post-composer-poll-option-input").nth(0).fill("Фото");
  await feedProbe.locator(".vatra-post-composer-poll-option-input").nth(1).fill("Відео");
  assert.equal(await feedProbe.locator(".vatra-post-composer-next-001").isEnabled(),true,
   "A valid poll without media or post text must unlock the shared editor");
  await feedProbe.locator(".vatra-post-composer-next-001").click();
  const scheduleToggle=feedProbe.locator(".vatra-select-trigger-feed-publication-mode");
  await scheduleToggle.click();
  await feedProbe.locator(".ui-select-options-feed-publication-mode [data-value='scheduled']").click();
  const plannedDate=await feedProbe.evaluate(()=>{
   const date=new Date(Date.now()+15*60*1000);
   return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
  });
  const scheduleFields=feedProbe.locator(".vatra-post-composer-schedule-date-001");
  assert.equal(await scheduleFields.locator(".vatra-select-trigger").count(),5,"Schedule uses the shared VATRA date and time selectors");
  const dateParts=plannedDate.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  for(const [key,value] of [["year",dateParts[1]],["month",dateParts[2]],["day",dateParts[3]],["hour",dateParts[4]],["minute",dateParts[5]]]){
   await feedProbe.locator(".vatra-select-trigger-feed-schedule-"+key).click();
   await feedProbe.locator(".ui-select-options-feed-schedule-"+key+" [data-value='"+value+"']").click();
  }
  assert.equal(await scheduleFields.evaluate(el=>el.value),plannedDate);
  assert.equal(await feedProbe.locator("#feed-compose-save").isEnabled(),true,
   "Valid future schedule must allow a server-managed publication");
  await scheduleToggle.click();
  await feedProbe.locator(".ui-select-options-feed-publication-mode [data-value='now']").click();
  assert.equal(await scheduleFields.isVisible(),false);
  await feedProbe.locator(".vatra-post-composer-back-001").click();
  await feedProbe.locator(".vatra-post-composer-poll-toggle-001").click();
  assert.equal(await feedProbe.locator(".vatra-post-composer-next-001").isDisabled(),true,
   "Removing the poll should restore empty composer validation");
  await feedProbe.locator("#feed-compose-media").setInputFiles([
   {name:"vatra-test-a.png",mimeType:"image/png",
    buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXNcAAAAASUVORK5CYII=","base64")},
   {name:"vatra-test-b.png",mimeType:"image/png",
    buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC0lEQVR42mP8/x8AAwMCAO+jXNcAAAAASUVORK5CYII=","base64")}
  ]);
  assert.equal(await feedProbe.locator("#feed-compose-media-preview .vatra-gallery-picker-tile").count(),2,
   "Two media attachments must render as independent removable previews");
  await feedProbe.locator("#feed-compose-media-preview .vatra-gallery-picker-tile>button").first().click();
  assert.equal(await feedProbe.locator("#feed-compose-media-preview .vatra-gallery-picker-tile").count(),1,
   "Removing one attachment must preserve the other");
  assert.equal(await feedProbe.locator(".vatra-post-composer-next-001").isEnabled(),true,
   "Selecting media without text must unlock Next in Feed");
  await feedProbe.locator(".vatra-post-composer-next-001").click();
  assert.equal(await feedProbe.locator(".vatra-post-composer-settings").isVisible(),true,
   "Media-only Feed post must reach visibility settings");
  await feedProbe.locator(".vatra-post-composer-back-001").click();
  await feedProbe.locator("#feed-compose-media-remove").click();
  assert.equal(await feedProbe.locator(".vatra-post-composer-next-001").isDisabled(),true,
   "Removing the only attachment must lock Next in Feed");
  assert.equal(await feedProbe.locator("#feed-compose-text").getAttribute("maxlength"),"20000");
  await feedProbe.locator("#feed-compose-text").fill("x".repeat(17999));
  assert.equal(await feedProbe.locator("#feed-compose-counter").isVisible(),false);
  await feedProbe.locator("#feed-compose-text").fill("x".repeat(18000));
  assert.equal(await feedProbe.locator("#feed-compose-counter").textContent(),"18000 / 20000");
  assert.equal(await feedProbe.locator("#feed-compose-counter").isVisible(),true);
  await feedProbe.locator("#feed-compose-text").fill("VATRA Feed publishing smoke test");
  await feedProbe.locator(".vatra-post-composer-next-001").click();
  await feedProbe.locator("#feed-compose-save").click();
  await feedProbe.waitForFunction(()=>document.querySelectorAll(".feed-post-card").length===1);
  assert.equal((await feedProbe.locator(".feed-post-body").textContent()).trim(),
   "VATRA Feed publishing smoke test",
   "Feed composer must save to the real feed_posts repository");
  assert.equal(await feedProbe.evaluate(()=>window.__feedLastInsertKeys.includes("author_member-id")&&!window.__feedLastInsertKeys.includes("author_vatra_id")),true,
   "Published Feed must write the canonical author column without falling back");
  // The feed storage mock uses non-UUID IDs for deletion tests, so mount a
  // realistic UUID post separately to cover inline comments and icon actions.
  await feedProbe.evaluate(()=>{
   window.__vatraSmokeParentCountQueries=0;
   window.__vatraSmokeStickerUpload=null;
   window.__vatraSmokeStickerInsert=null;
   const query=new Proxy({},{
    get(_target,key){
     if(key==="then")return resolve=>Promise.resolve({data:[],error:null,count:0}).then(resolve);
     return (...args)=>{
      if(key==="eq"&&["parent_comment_id","parent_comment-id"].includes(args[0]))window.__vatraSmokeParentCountQueries++;
      if(key==="insert"&&args[0]?.media_path?.includes("/comments/sticker-"))window.__vatraSmokeStickerInsert=args[0];
      return query;
     };
    }
   });
   const host=document.createElement("div");host.id="vatra-smoke-inline-interactions";
   document.body.append(host);
   window.__vatraSmokeCommentCalls=[];
   window.__vatraSmokeReplyBatches=[];
   window.__vatraSmokeReleaseFirstComment=null;
   const rootA="00000000-0000-4000-8000-000000000101";
   const rootB="00000000-0000-4000-8000-000000000102";
   window.VATRA_POST_INTERACTIONS.mount({
    from:()=>query,
    storage:{from:bucket=>({upload:async(path,file)=>{window.__vatraSmokeStickerUpload={bucket,path,type:file.type,size:file.size};return {error:null};},remove:async()=>({error:null})})},
    rpc:async(name,args)=>{
     if(name==="post_engagement-page")return {data:args.p_posts.map(item=>({
      post_kind:item.kind,post_id:item.id,like_count:0,comment_count:0,
      share_count:0,viewer_liked:false,viewer_saved:false
     })),error:null};
     if(name==="comment_reply-counts"){
      window.__vatraSmokeReplyBatches.push(args.p_parents);
      return {data:[{parent_id:rootA,reply_count:2},{parent_id:rootB,reply_count:1}],error:null};
     }
     window.__vatraSmokeCommentCalls.push(args.p_sort);
     if(window.__vatraSmokeCommentCalls.length===1){
      await new Promise(resolve=>{window.__vatraSmokeReleaseFirstComment=resolve;});
     }
     return {data:[rootA,rootB].map((id,i)=>({
      id,author_vatra_id:"12",body:"Root comment "+(i+1),
      created_at:"2026-11-13T11:00:00Z",moderation_status:"visible",likes:0
     })),error:null};
    }
   },{id:"00000000-0000-4000-8000-000000000099",kind:"person",body:"Test"},
   host,{ownId:"654321",userId:"00000000-0000-4000-8000-000000000123"});
  });
  assert.equal(await feedProbe.locator("#vatra-smoke-inline-interactions .vatra-post-comments-panel").isVisible(),false,
   "Comment threads must stay hidden until the member opens the post viewer");
  assert.equal(await feedProbe.locator(".vatra-post-comment-dialog").count(),0,
   "The viewer is created only when requested");
  assert.equal(await feedProbe.evaluate(()=>window.__vatraSmokeCommentCalls.length),0,
   "Comment content must not trigger an RPC before opening the viewer");
  await feedProbe.locator("#vatra-smoke-inline-interactions .vatra-post-comments-toggle-001").click();
  assert.equal(await feedProbe.locator(".vatra-post-comment-dialog").evaluate(el=>el.open),true,
   "Clicking the SVG comment action opens a native centered dialog");
  assert.equal(await feedProbe.locator("#vatra-smoke-inline-interactions .vatra-post-comments-panel").isVisible(),true,
   "The comment thread becomes visible inside the dialog");
  assert.notEqual(await feedProbe.locator(".vatra-post-comment-dialog").evaluate(el=>
   getComputedStyle(el,"::backdrop").backdropFilter),"none",
   "The underlying Feed should blur while comments are open");
  assert.equal(await feedProbe.locator(".ui-vatra-post-comments-sort-001").count(),0,"No comment ranking selector");
  assert.deepEqual(await feedProbe.evaluate(()=>window.__vatraSmokeCommentCalls),["newest"]);
  await feedProbe.evaluate(()=>window.__vatraSmokeReleaseFirstComment());
  await feedProbe.waitForFunction(()=>document.querySelector(".ui-vatra-post-comment-list-001")?.getAttribute("aria-busy")==="false");
  assert.deepEqual(await feedProbe.evaluate(()=>window.__vatraSmokeCommentCalls),["newest"],"One chronological request");
  assert.deepEqual(await feedProbe.evaluate(()=>window.__vatraSmokeReplyBatches),[
   ["00000000-0000-4000-8000-000000000101","00000000-0000-4000-8000-000000000102"]
  ],"Both roots must have a single batched reply count query");
  assert.equal(await feedProbe.evaluate(()=>window.__vatraSmokeParentCountQueries),0,
   "No per-comment reply count queries may run for root comments");
  const replyLabels=await feedProbe.locator(
   "#vatra-smoke-inline-interactions .vatra-comment-expand-replies-001").allTextContents();
  const replyLocale=await feedProbe.evaluate(()=>document.documentElement.lang);
  assert.deepEqual(replyLabels,replyLocale==="en"?
   ["2 replies","1 reply"]:["2 відповідей","1 відповідь"],
   "Batched totals must preserve each localized reply count label");
  await feedProbe.locator(".vatra-post-comment-dialog-close-001").click();
  assert.equal(await feedProbe.locator(".vatra-post-comment-dialog").count(),0,
   "Closing the viewer must restore the original post without a duplicate");
  await feedProbe.locator("#vatra-smoke-inline-interactions .vatra-post-comments-toggle-001").click();
  await feedProbe.waitForFunction(()=>{
   const list=document.querySelector(".vatra-post-comment-dialog .ui-vatra-post-comment-list-001");
   return list?.getAttribute("aria-busy")==="false"&&
    list.querySelectorAll(".vatra-post-comment").length===2;
  });
  assert.deepEqual(await feedProbe.evaluate(()=>window.__vatraSmokeCommentCalls),["newest"],
   "Reopening within four seconds should reuse the chronological comment page without another RPC");
  const postDividers=await feedProbe.locator("#vatra-smoke-inline-interactions").evaluate(host=>{
   const width=selector=>getComputedStyle(host.querySelector(selector)).borderTopWidth;
   return {
    interactions:width(".vatra-post-interactions"),
    actions:width(".vatra-post-action-row"),
    comments:width(".vatra-post-comment-list"),
    composer:width(".vatra-post-comment-form")
   };
  });
  assert.deepEqual(postDividers,{
   interactions:"1px",actions:"0px",comments:"0px",composer:"0px"
  },"One divider immediately beneath media, above post action counts");
  assert.equal(await feedProbe.locator("#vatra-smoke-inline-interactions .vatra-post-action-label-001").first().evaluate(
   el=>getComputedStyle(el).position),"absolute",
   "Post actions must show only icons while retaining accessible names");
  for(const selector of [
   ".vatra-post-like-count-001",
   ".vatra-post-comments-count-001",
   ".vatra-post-shares-count-001"
  ]){
   assert.equal((await feedProbe.locator("#vatra-smoke-inline-interactions "+selector).textContent()).trim(),"0",
    "Each SVG post action starts with a visible numeric count");
  }
  assert.equal(await feedProbe.locator("#vatra-smoke-inline-interactions .vatra-post-social-summary").count(),0,
   "No duplicate summary or preview between photo and actions");

  assert.equal(await feedProbe.locator("#vatra-smoke-inline-interactions .vatra-post-comment-composer-avatar").count(),1,
   "Inline comment composer has the same circular member portrait as the feed");
  const emojiControl=feedProbe.locator("#vatra-smoke-inline-interactions .vatra-post-comment-emoji-001");
  await emojiControl.click();
  await feedProbe.locator(".vatra-post-comment-dialog>.vatra-post-comment-popovers .vatra-post-comment-emoji-panel").waitFor({state:"visible"});
  assert.equal(await feedProbe.locator(".vatra-post-comment-dialog>.vatra-post-comment-popovers .vatra-post-comment-emoji-panel").isVisible(),true,
   "Emoji picker opens inside the current comment composer");
  await feedProbe.waitForFunction(()=>document.querySelectorAll(".vatra-post-comment-emoji-option-001").length>1000);
  assert.equal(await feedProbe.locator(".vatra-post-comment-sticker-tab-001,.vatra-sticker-option-001").count(),0,"Only ordinary emoji are available");
  const attachmentControl=feedProbe.locator("#vatra-smoke-inline-interactions .vatra-post-comment-attach-001");
  await attachmentControl.click();
  assert.equal(await feedProbe.locator(".vatra-post-comment-dialog>.vatra-post-comment-popovers .vatra-post-comment-attach-menu").isVisible(),true);
  assert.equal(await feedProbe.locator(".vatra-post-comment-dialog>.vatra-post-comment-popovers .vatra-post-comment-attach-menu [role=menuitem]").count(),3,
   "Only supported photo, video and device media choices are shown");
  await feedProbe.waitForFunction(()=>{const anchor=document.querySelector("#vatra-smoke-inline-interactions .vatra-post-comment-attach-001");const menu=document.querySelector(".vatra-post-comment-dialog>.vatra-post-comment-popovers .vatra-post-comment-attach-menu");if(!anchor||!menu||menu.hidden)return false;const a=anchor.getBoundingClientRect(),m=menu.getBoundingClientRect();return m.left>=0&&m.top>=0&&m.right<=innerWidth+1&&m.bottom<=innerHeight+1&&m.left<=a.right+2&&m.right>=a.left-2&&Math.min(Math.abs(m.bottom-a.top),Math.abs(m.top-a.bottom))<=14;},null,{timeout:3000});

  await feedProbe.locator(".vatra-post-comment-dialog-close-001").click();
  await feedProbe.locator("#vatra-smoke-inline-interactions").evaluate(el=>el.remove());

  const batchedPostStats=await feedProbe.evaluate(async()=>{
   const idA="00000000-0000-4000-8000-000000000201";
   const idB="00000000-0000-4000-8000-000000000202";
   const calls=[];let rowQueries=0;
   const query=new Proxy({},{
    get(_target,key){
     if(key==="then")return done=>Promise.resolve({data:[],error:null,count:0}).then(done);
     return ()=>query;
    }
   });
   const client={
    from:()=>{rowQueries++;return query;},
    rpc:async(name,args)=>{
     calls.push({name,posts:args.p_posts});
     return {data:args.p_posts.map((post,i)=>({
      post_kind:post.kind,post_id:post.id,like_count:i+9,
      comment_count:i+3,share_count:i+2,viewer_liked:true,viewer_saved:true
     })),error:null};
    }
   };
   const posts=[{kind:"person",id:idA},{kind:"group",id:idB}];
   const batch=await window.VATRA_POST_INTERACTIONS.prefetchEngagement(client,posts);
   const el=document.createElement("div");
   el.id="vatra-smoke-batch-engagement";document.body.append(el);
   window.VATRA_POST_INTERACTIONS.mount(client,posts[0],el,{
    ownId:"654321",userId:"00000000-0000-4000-8000-000000000099",
    engagement:batch.get("person:"+idA)
   });
   await new Promise(done=>setTimeout(done,200));
   const value=selector=>el.querySelector(selector)?.textContent?.trim();
   const result={
    rpcCalls:calls.length,rpcName:calls[0]?.name,postCount:calls[0]?.posts?.length,
    records:batch.size,rowQueries,
    likes:value(".vatra-post-like-count-001"),
    comments:value(".vatra-post-comments-count-001"),
    shares:value(".vatra-post-shares-count-001"),
    liked:el.querySelector(".vatra-post-like-001")?.getAttribute("aria-pressed"),
    saved:el.querySelector(".vatra-post-save-001")?.getAttribute("aria-pressed")
   };
   el.remove();return result;
  });
  assert.deepEqual(batchedPostStats,{
   rpcCalls:1,rpcName:"post_engagement-page",postCount:2,records:2,rowQueries:0,
   likes:"9",comments:"3",shares:"2",liked:"true",saved:"true"
  },"Two posts must hydrate from one RPC without per-post network queries");
  // Reaction integrity: an RLS no-op must not toggle local like/bookmark
  // state; the same controls must still work when DELETE returns their row.
  await feedProbe.evaluate(()=>{
   const postId="00000000-0000-4000-8000-000000000777",
    commentId="00000000-0000-4000-8000-000000000778",
    userId="00000000-0000-4000-8000-000000000779";
   const host=document.createElement("div");host.id="vatra-reaction-integrity-test";
   document.body.append(host);
   const state={postId,commentId,userId,allow:false,deleted:[],reads:[],liked:true,saved:true,commentLiked:true};
   window.__vatraReactionTest=state;
   const client={
    auth:{onAuthStateChange:()=>{}},
    from(table){
     let operation="select",countOnly=false;
     return {
      delete(){operation="delete";return this;},
      select(columns,options){countOnly=options?.head===true;return this;},eq(){return this;},in(){return this;},is(){return this;},
      async maybeSingle(){
       if(operation==="select"){
        state.reads.push(table);
        return {data:table==="post_saves"&&state.saved?{post_id:postId}:table==="post_comment-likes"&&state.commentLiked?{comment_id:commentId}:null,error:null};
       }
       state.deleted.push(table);
       if(!state.allow)return {data:null,error:null};
       if(table==="post_likes")state.liked=false;
       if(table==="post_saves")state.saved=false;
       if(table==="post_comment-likes")state.commentLiked=false;
       return {data:table==="post_likes"?{liker_id:userId}:
        table==="post_saves"?{post_id:postId}:
        table==="post_comment-likes"?{comment_id:commentId}:null,error:null};
      },
      then(resolve,reject){
       if(countOnly&&table==="post_comment-likes"){
        state.reads.push("comment_like_count");
        return Promise.resolve({data:null,error:null,count:state.commentLiked?1:0}).then(resolve,reject);
       }
       return Promise.resolve({data:table==="post_comment-likes"&&operation==="select"&&state.commentLiked?
        [{comment_id:commentId}]:[],error:null,count:0}).then(resolve,reject);
      }
     };
    },
    async rpc(name){
     if(name==="post_engagement-page"){
      state.reads.push(name);
      return {data:[{post_id:postId,post_kind:"person",like_count:state.liked?1:0,comment_count:1,share_count:0,viewer_liked:state.liked,viewer_saved:state.saved}],error:null};
     }
     if(name==="comment_reply-counts")return {data:[],error:null};
     if(name==="comment_thread-page")return {data:[{
      id:commentId,author_vatra_id:"654321",body:"Reaction RLS smoke",
      created_at:"2026-11-14T12:00:00Z",moderation_status:"visible",
      likes:1,parent_comment_id:null
     }],error:null};
     return {data:[],error:null};
    }
   };
   window.VATRA_POST_INTERACTIONS.mount(client,{
    id:postId,kind:"person",body:"Reactions smoke"
   },host,{ownId:"654321",userId,engagement:{
    post_id:postId,post_kind:"person",like_count:1,
    comment_count:1,share_count:0,viewer_liked:true,viewer_saved:true
   }});
  });
  const reactHost="#vatra-reaction-integrity-test";
  const reactLike=feedProbe.locator(reactHost+" .vatra-post-like-001");
  for(const cls of [".vatra-post-like-001",".vatra-post-comments-toggle-001",".vatra-post-share-toggle-001"]){
   const action=feedProbe.locator(reactHost+" "+cls);
   assert.equal(await action.getAttribute("title"),null,"Post actions must not show native tooltips");
   assert.ok(await action.getAttribute("aria-label"),"Post actions retain accessible labels");
  }
  const reactSave=feedProbe.locator(reactHost+" .vatra-post-save-001");
  await reactLike.click();
  await feedProbe.waitForFunction(()=>window.__vatraReactionTest.deleted.includes("post_likes")&&
   !document.querySelector("#vatra-reaction-integrity-test .vatra-post-like-001").disabled);
  assert.equal(await reactLike.getAttribute("aria-pressed"),"true");
  assert.equal((await feedProbe.locator(reactHost+" .vatra-post-like-count-001").textContent()).trim(),"1");
  await reactSave.click();
  await feedProbe.waitForFunction(()=>window.__vatraReactionTest.deleted.includes("post_saves")&&
   !document.querySelector("#vatra-reaction-integrity-test .vatra-post-save-001").disabled);
  assert.equal(await reactSave.getAttribute("aria-pressed"),"true",
   "Silent zero-row unsave must preserve the bookmark");
  assert.equal(await feedProbe.locator(reactHost+" .vatra-post-interactions-status-001")
   .getAttribute("data-state"),"error");
  assert.equal(await feedProbe.locator(reactHost+" .vatra-post-interactions-status-001")
   .isVisible(),false,
   "Failed unsave feedback must not stay inline");
  await feedProbe.locator(".vatra-toast-item--error.is-visible").last().waitFor({state:"visible"});
  await feedProbe.locator(reactHost+" .vatra-post-comments-toggle-001").click();
  const commentHeart=feedProbe.locator(".vatra-post-comment-dialog .vatra-post-comment-like-001");
  await commentHeart.waitFor({state:"visible"});
  assert.equal(await commentHeart.getAttribute("aria-pressed"),"true");
  await commentHeart.click();
  await feedProbe.waitForFunction(()=>window.__vatraReactionTest.deleted.includes("post_comment-likes")&&
   !document.querySelector(".vatra-post-comment-dialog .vatra-post-comment-like-001").disabled);
  assert.equal(await commentHeart.getAttribute("aria-pressed"),"true",
   "Silent zero-row comment unlike must preserve the heart");
  assert.equal((await feedProbe.locator(".vatra-post-comment-dialog .vatra-post-comment-like-count-001")
   .textContent()).trim(),"1");
  await feedProbe.evaluate(()=>{window.__vatraReactionTest.allow=true;});
  await commentHeart.click();
  await feedProbe.waitForFunction(()=>{
   const button=document.querySelector(".vatra-post-comment-dialog .vatra-post-comment-like-001");
   return button&&!button.disabled&&button.getAttribute("aria-pressed")==="false";
  });
  assert.ok(await feedProbe.evaluate(()=>window.__vatraReactionTest.reads.includes("post_comment-likes")&&window.__vatraReactionTest.reads.includes("comment_like_count")),"Failed comment unlike must reconcile viewer state and count before retry");
  await feedProbe.locator(".vatra-post-comment-dialog .vatra-post-comment-dialog-close-001").click();
  await reactLike.click();
  await feedProbe.waitForFunction(()=>{
   const button=document.querySelector("#vatra-reaction-integrity-test .vatra-post-like-001");
   return button&&!button.disabled&&button.getAttribute("aria-pressed")==="false";
  });
  await reactSave.click();
  await feedProbe.waitForFunction(()=>{
   const button=document.querySelector("#vatra-reaction-integrity-test .vatra-post-save-001");
   return button&&!button.disabled&&button.getAttribute("aria-pressed")==="false";
  });
  assert.ok(await feedProbe.evaluate(()=>window.__vatraReactionTest.reads.includes("post_engagement-page")),"Retry after ambiguous like failure must read authoritative engagement");
  assert.ok(await feedProbe.evaluate(()=>window.__vatraReactionTest.reads.includes("post_saves")),"Retry after ambiguous save failure must read authoritative bookmark");
  assert.deepEqual(await feedProbe.evaluate(()=>window.__vatraReactionTest.deleted),[
   "post_likes","post_saves","post_comment-likes",
   "post_comment-likes","post_likes","post_saves"
  ],"All three reaction DELETE operations must confirm their affected rows");
  await feedProbe.locator(reactHost).evaluate(el=>el.remove());
  console.log("VATRA reactions: RLS no-op and confirmed unlike/unsave preserved across Feed");
  // Reposting is durable even if the caller's Feed refresh throws.
  // The share dialog must be allocated only on activation and detached after close.
  const shareDialogsBefore=await feedProbe.locator(".vatra-post-share-dialog").count();
  await feedProbe.evaluate(()=>{
   const id="00000000-0000-4000-8000-000000000991",
    userId="00000000-0000-4000-8000-000000000992";
   const state={reposts:[],onShared:0};
   window.__vatraShareSmoke=state;
   const host=document.createElement("div");host.id="vatra-share-smoke";document.body.append(host);
   const client={
    auth:{onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}};},
     async getUser(){return {data:{user:{email:"share-smoke@vatra.example",user_metadata:{}}},error:null};}},
    from(table){
     const query={
      select(){return this;},or(){return this;},eq(){return this;},
      is(){return this;},in(){return this;},
      limit:async()=>({data:table==="friendships"?[
       {requester_id:"12",recipient_id:"13",status:"accepted"}]:[],error:null}),
      then(resolve,reject){return Promise.resolve({data:[],error:null,count:0}).then(resolve,reject);},
      insert(payload){
       if(table==="feed_posts"){
        state.reposts.push(payload);return Promise.resolve({error:null});
       }
       return Promise.resolve({error:null});
      }
     };
     return query;
    }
   };
   window.VATRA_POST_INTERACTIONS.mount(client,{id,kind:"person",body:"Share smoke"},
    host,{ownId:"12",userId,engagement:{
     post_id:id,post_kind:"person",like_count:0,viewer_liked:false,
     viewer_saved:false,comment_count:0,share_count:0
    },onShared(){state.onShared++;throw Error("Feed refresh failed after committed share");}});
  });
  const shareRoot="#vatra-share-smoke";
  const shareDialog="#vatra-share-smoke-dialog";
  assert.equal(await feedProbe.locator(".vatra-post-share-dialog").count(),shareDialogsBefore,"Mounting a post must not allocate a share dialog");
  await feedProbe.locator(shareRoot+" .vatra-post-share-toggle-001").click();
  await feedProbe.locator(".vatra-post-share-dialog[open]").evaluate(dialog=>{dialog.id="vatra-share-smoke-dialog";});
  await feedProbe.locator(shareDialog+" .vatra-post-share-profile-001").click();
  await feedProbe.waitForFunction(()=>window.__vatraShareSmoke.reposts.length===1);
  await feedProbe.locator(shareDialog).waitFor({state:"detached"});
  assert.equal(await feedProbe.locator(".vatra-post-share-dialog").count(),shareDialogsBefore,
   "A successfully committed repost must detach its dialog");
  assert.ok((await feedProbe.locator(shareRoot+" .vatra-post-interactions-status-001").textContent())
   .includes(language==="en"?"Shared to your profile":"Публікацію додано"),
   "An exception in the caller's refresh cannot change a successful repost into an error");
  assert.equal(await feedProbe.evaluate(()=>window.__vatraShareSmoke.onShared),1);
  await feedProbe.locator(shareRoot+" .vatra-post-share-toggle-001").click();
  await feedProbe.locator(shareDialog).waitFor({state:"visible"});
  await feedProbe.locator(shareRoot).evaluate(host=>host.remove());
  await feedProbe.locator(shareDialog).waitFor({state:"detached"});
  assert.equal(await feedProbe.locator(".vatra-post-share-dialog").count(),shareDialogsBefore);
  console.log("VATRA sharing: lazy dialog, durable repost, reopen and detached-host cleanup OK");
  // An old all-posts result must never flash into the newer friends filter.
  await feedProbe.evaluate(()=>{
   document.querySelector('[data-feed-filter="friends"]').click();
  });
  await feedProbe.waitForFunction(()=>document.querySelector("#feed-posts")?.getAttribute("aria-busy")==="false"&&
   document.querySelectorAll("#feed-posts .feed-post-card").length===0);
  // Global header search no longer submits a Feed filter. Expire the actual
  // twelve-second cursor cache before holding the next network response.
  await feedProbe.waitForTimeout(12100);
  await feedProbe.evaluate(()=>{
   window.__feedHoldNextRange=true;window.__feedReleaseRange=null;
   window.__feedStaleFilterPaint=false;
   const feed=document.querySelector("#feed-posts");
   const observer=new MutationObserver(()=>{
    if(document.querySelector('[data-feed-filter="friends"]')?.getAttribute("aria-pressed")==="true"&&
     feed.querySelectorAll(".feed-post-card").length>0)window.__feedStaleFilterPaint=true;
   });
   observer.observe(feed,{childList:true,subtree:true});
   window.__feedStaleFilterObserver=observer;
   document.querySelector('[data-feed-filter="all"]').click();
  });
  await feedProbe.waitForFunction(()=>typeof window.__feedReleaseRange==="function");
  await feedProbe.evaluate(()=>{
   document.querySelector('[data-feed-filter="friends"]').click();
   window.__feedReleaseRange();
  });
  await feedProbe.waitForFunction(()=>document.querySelector("#feed-posts")?.getAttribute("aria-busy")==="false"&&
   document.querySelector('[data-feed-filter="friends"]')?.getAttribute("aria-pressed")==="true");
  assert.equal(await feedProbe.evaluate(()=>window.__feedStaleFilterPaint),false,
   "An old all-posts response cannot draw in a newer friends filter");
  assert.equal(await feedProbe.locator("#feed-posts .feed-post-card").count(),0);
  await feedProbe.evaluate(()=>{
   window.__feedStaleFilterObserver.disconnect();
   document.querySelector('[data-feed-filter="all"]').click();
  });
  await feedProbe.waitForFunction(()=>document.querySelector("#feed-posts")?.getAttribute("aria-busy")==="false"&&
   document.querySelectorAll("#feed-posts .feed-post-card").length===1);
  console.log("VATRA filters: older in-flight pages cannot repaint a newer category");
  // Service error must use the browser top layer, not replace the Feed.
  const serviceNotice=feedProbe.locator("dialog.ui-vatra-service-notice-001");
  for(const code of [500,503,429,403]){
   await feedProbe.evaluate(code=>{
    window.__vatraServiceRetry=0;
    window.VATRA_SERVICE_NOTICE.show(String(code),{retry:()=>{window.__vatraServiceRetry++;}});
   },code);
   await serviceNotice.waitFor({state:"visible"});
   const modal=await serviceNotice.evaluate(el=>({modal:el.matches(":modal"),body:el.parentElement===document.body,shade:getComputedStyle(el,"::backdrop").backgroundColor,rect:el.getBoundingClientRect().toJSON()}));
   assert.ok(modal.modal&&modal.body&&modal.shade!=="rgba(0, 0, 0, 0)"&&modal.rect.width>0&&modal.rect.height>0,"Service notice must dim the page and open as a modal: "+code);
   await feedProbe.keyboard.press("Escape");
   assert.equal(await serviceNotice.count(),1,"Escape must not silently bypass the service notice");
   await serviceNotice.locator(".vatra-service-notice-action-001").click();
   await serviceNotice.waitFor({state:"detached"});
   assert.equal(await feedProbe.evaluate(()=>window.__vatraServiceRetry),code===500||code===503?1:0);
  }
  assert.equal(await feedProbe.locator("#feed-posts .feed-post-card").count(),1,"Dismissal must preserve loaded posts");

  // A zero-row RLS denial must not be misreported as successful deletion.
  await feedProbe.evaluate(()=>{window.__feedMockDenyDelete=true;});
  await feedProbe.locator(".vatra-post-owner-toggle").click();
  await feedProbe.locator(".feed-post-delete").click();
  const storyDeleteButtons=await feedProbe.evaluate(()=>{
   const dialog=document.querySelector("#feed-story-delete-dialog");dialog.showModal();
   try{return [...dialog.querySelectorAll(".feed-delete-actions button")].map(b=>{const r=b.getBoundingClientRect(),c=getComputedStyle(b);return {w:r.width,h:r.height,top:r.top,radius:c.borderRadius,border:c.borderTopWidth,font:c.fontWeight};});}
   finally{dialog.close();}
  });
  const [storyCancel,storyAccept]=storyDeleteButtons;
  assert.ok(Math.abs(storyCancel.w-storyAccept.w)<=1&&Math.abs(storyCancel.h-storyAccept.h)<=1&&Math.abs(storyCancel.top-storyAccept.top)<=1,"Actual story deletion buttons must have equal geometry: "+JSON.stringify(storyDeleteButtons));
  assert.equal(storyCancel.radius,storyAccept.radius);assert.equal(storyCancel.border,storyAccept.border);assert.equal(storyCancel.font,storyAccept.font);
  const postDeleteButtons=await feedProbe.locator("#feed-delete-dialog .feed-delete-actions").evaluate(el=>[...el.querySelectorAll("button")].map(b=>({w:b.offsetWidth,h:b.offsetHeight,radius:getComputedStyle(b).borderRadius})));
  assert.deepEqual(postDeleteButtons[0],postDeleteButtons[1],"Actual post deletion buttons must have equal geometry");
  await feedProbe.locator("#feed-delete-confirm").click();
  await feedProbe.locator(".vatra-post-undo-001").waitFor({state:"visible"});
  await feedProbe.evaluate(()=>window.VATRA_POST_INTERACTIONS.finalizePendingPostDeletes());
  await feedProbe.locator(".vatra-post-undo-001").waitFor({state:"detached",timeout:20000});
  assert.equal(await feedProbe.locator(".feed-post-card").count(),1,
   "Denied deletion must leave the existing post untouched");
  assert.equal(await feedProbe.evaluate(()=>window.__feedMockMediaRemovals),0,
   "Denied deletion must never remove media");
  assert.ok((await feedProbe.locator("#feed-status").textContent()).includes(
   language==="en"?"Could not delete":"Не вдалося видалити"),
   "Zero-row deletion must display an error, not a false success");
  await feedProbe.evaluate(()=>{window.__feedMockDenyDelete=false;});
  await feedProbe.locator(".vatra-post-owner-toggle").click();
  await feedProbe.locator(".feed-post-delete").click();
  await feedProbe.locator("#feed-delete-confirm").click();
  await feedProbe.waitForTimeout(13000);
  assert.equal(await feedProbe.locator(".vatra-post-undo-001").isVisible(),true,"Undo must remain available without a timer");
  await feedProbe.locator(".vatra-post-undo-001").click();
  assert.equal(await feedProbe.locator(".vatra-post-owner-toggle").isVisible(),true,"Undo restores the original card without deleting media");
  assert.equal(await feedProbe.evaluate(()=>window.__feedMockMediaRemovals),0);
  await feedProbe.locator(".vatra-post-owner-toggle").click();
  await feedProbe.locator(".feed-post-delete").click();
  await feedProbe.locator("#feed-delete-confirm").click();
  await feedProbe.locator(".vatra-post-undo-001").waitFor({state:"visible"});
  await feedProbe.evaluate(()=>window.VATRA_POST_INTERACTIONS.finalizePendingPostDeletes());
  await feedProbe.waitForFunction(()=>document.querySelectorAll(".feed-post-card").length===0,null,{timeout:20000});
  assert.ok((await feedProbe.locator(".ui-social-top-communities-001").getAttribute("href")).endsWith("/VATRA/communities"));
  assert.equal(await feedProbe.locator("#feed-search-input").count(),1);
  assert.equal(await feedProbe.locator(".ui-feed-music-button-001").count(),1);
  assert.equal(await feedProbe.locator(".ui-feed-notifications-button-001").count(),1);
  assert.equal(await feedProbe.locator(".feed-account-toggle").count(),1);
  assert.equal((await feedProbe.locator("#feed-menu-name").textContent()).trim(),"Тест",
   "Only the member's given name appears immediately after the avatar");
  assert.equal(await feedProbe.locator(".feed-account-toggle #feed-menu-name").count(),1,
   "The account name must be inside the rounded avatar pill");
  assert.equal(await feedProbe.locator(".feed-account-dropdown #feed-menu-name").count(),0);
  const headerOrder=await feedProbe.evaluate(()=>{
   const controls=document.querySelector(".feed-header-controls");
   const direct=[...controls.children].map(el=>el.className.split(" ").find(c=>c.startsWith("ui-")||c.startsWith("vatra-")));
   return direct;
  });
  assert.deepEqual(headerOrder,[
    "ui-shell-header-messenger-001","ui-feed-notifications-button-001","ui-feed-music-button-001",
    "ui-feed-account-menu-001"],
   "Right controls must be Messenger, notifications, music and the avatar-name pill");
  assert.equal(await feedProbe.locator('.ui-shell-header-messenger-001[data-vatra-coming-soon="messenger"]').count(),1,
   "Messenger must be visible as a single coming-soon header button");
  assert.equal(await feedProbe.locator(".feed-header .feed-search-form").isVisible(),true,
   "Search VATRA must be next to the V logo on every page");
  const searchStyles=await feedProbe.evaluate(()=>{
   const input=document.querySelector("#feed-search-input");
   const field=document.querySelector(".feed-header .feed-search-form");
   const nav=[...document.querySelectorAll(".social-top-link")];
   return {font:getComputedStyle(input).fontFamily,size:parseFloat(getComputedStyle(input).fontSize),
    border:getComputedStyle(field).borderColor,
    colors:nav.filter(el=>!el.classList.contains("social-top-active"))
     .map(el=>getComputedStyle(el).color),
    activeColor:getComputedStyle(document.querySelector(".social-top-active")).color,
    activeBackground:getComputedStyle(document.querySelector(".social-top-active")).backgroundColor};
  });
  assert.ok(searchStyles.font.includes("Onest")&&searchStyles.size>=14,
   "The search box must use the same VATRA Onest typography as authentication forms");
  assert.equal(new Set(searchStyles.colors).size,1,
   "Inactive top navigation icons must share the same muted color");
  assert.equal(searchStyles.activeColor,"rgb(36, 100, 215)",
   "Active header navigation uses the same blue as login");
  assert.equal(searchStyles.activeBackground,"rgba(0, 0, 0, 0)",
   "Active header item must remain unfilled; only the icon and underline turn blue");
  await feedProbe.evaluate(()=>{
   if(window.VATRA_AUTH_MEMBER_ID!=="654321"||!window.VATRA_SEARCH_HISTORY?.setViewer)
    throw Error("Search history must be associated with the verified member");
   // A legacy unscoped history must never be used by either member.
   localStorage.setItem("vatra.search.history.v1",JSON.stringify(["Чужий старий пошук"]));
   localStorage.setItem("vatra.search.history.v2.member.654321",JSON.stringify(
    Array.from({length:12},(_,i)=>"VATRA запит "+(12-i))));
   dispatchEvent(new StorageEvent("storage",{key:"vatra.search.history.v2.member.654321"}));
  });
  await feedProbe.locator("#feed-search-input").click();
  assert.equal(await feedProbe.locator("#vatra-search-panel").isVisible(),true,
   "Search history must open on input focus");
  assert.equal(await feedProbe.locator("#vatra-search-back").isVisible(),true,
   "Search focus replaces the logo with a back arrow without shifting the header");
  assert.equal(await feedProbe.locator(".feed-brand-search").evaluate(el=>el.classList.contains("vatra-search-active")),true);
  await feedProbe.waitForFunction(()=>{
   const back=document.querySelector("#vatra-search-back");
   const icon=document.querySelector(".ui-feed-search-icon-001");
   return back.getAttribute("aria-hidden")!=="true"&&
    Number(getComputedStyle(back).opacity)>.85&&
    Number(getComputedStyle(icon).opacity)<.15;
  },null,{timeout:2400});
  assert.equal((await feedProbe.locator(".vatra-search-panel-heading-001").innerText()).trim(),
   language==="en"?"Recent":"Нещодавні");
  assert.equal((await feedProbe.locator("#vatra-search-edit").innerText()).trim(),
   language==="en"?"Edit":"Редагувати");
  assert.equal(await feedProbe.locator("#feed-search-clear-input").isVisible(),false,
   "Empty search has no clear button");
  assert.equal(await feedProbe.locator(".vatra-search-history-row").count(),12,
   "All history entries remain available beyond five visible rows");
  assert.equal((await feedProbe.locator(".vatra-search-history-term").first().innerText()).trim(),
   "VATRA запит 12","Search history must display newest first");
  // Read final geometry after the native 5px entrance transition.
  await feedProbe.waitForFunction(()=>{
   const panel=document.querySelector("#vatra-search-panel")?.getBoundingClientRect();
   const header=document.querySelector(".feed-header")?.getBoundingClientRect();
   const first=document.querySelector(".vatra-search-panel-header")?.getBoundingClientRect();
   return panel&&header&&first&&Math.abs(panel.top-header.bottom)<=2&&first.top>=header.bottom;
  },null,{timeout:3500});
  const menuGeometry=await feedProbe.evaluate(()=>{
   const panel=document.querySelector("#vatra-search-panel");
   const p=panel.getBoundingClientRect();
   const l=document.querySelector("#vatra-search-history");
   const header=document.querySelector(".feed-header").getBoundingClientRect();
   const first=document.querySelector(".vatra-search-panel-header").getBoundingClientRect();
   const navigation=[...document.querySelectorAll(".social-top-link")].map(el=>{
    const rect=el.getBoundingClientRect();return rect.left+rect.width/2;
   });
   return {left:p.left,right:p.right,top:p.top,bottom:p.bottom,
    viewportWidth:innerWidth,viewportHeight:innerHeight,
    scrollHeight:l.scrollHeight,clientHeight:l.clientHeight,
    headerTop:header.top,headerBottom:header.bottom,firstRowTop:first.top,
    searchLeft:document.querySelector("#feed-search-form").getBoundingClientRect().left,
    backLeft:document.querySelector("#vatra-search-back").getBoundingClientRect().left,
    searchRight:document.querySelector("#feed-search-form").getBoundingClientRect().right,
    panelZ:parseInt(getComputedStyle(panel).zIndex),
    headerZ:parseInt(getComputedStyle(document.querySelector(".feed-header")).zIndex),
    navigation};
  });
  assert.ok(Math.abs(menuGeometry.top-menuGeometry.headerBottom)<=2&&
   menuGeometry.firstRowTop>=menuGeometry.headerBottom&&
   Math.abs(menuGeometry.left)<=1&&
   (menuGeometry.viewportWidth<=600?
    menuGeometry.right>=menuGeometry.viewportWidth-1:
    menuGeometry.right>=menuGeometry.searchRight-1&&
    menuGeometry.right-menuGeometry.left<=790)&&
   menuGeometry.panelZ<menuGeometry.headerZ,
   "Search sheet must reach the left viewport edge and stay below the header: "+JSON.stringify(menuGeometry));
  assert.ok(menuGeometry.left>=0&&menuGeometry.right<=menuGeometry.viewportWidth+1&&
   menuGeometry.top>=0&&menuGeometry.bottom<=menuGeometry.viewportHeight+1&&
   menuGeometry.scrollHeight>menuGeometry.clientHeight&&
   menuGeometry.clientHeight<=291,
   "VATRA search menu must fit viewport and scroll beyond five items: "+JSON.stringify(menuGeometry));
  await feedProbe.locator("#vatra-search-edit").click();
  assert.equal((await feedProbe.locator("#vatra-search-edit").innerText()).trim(),
   language==="en"?"Done":"Готово");
  assert.equal(await feedProbe.locator("#vatra-search-clear").isVisible(),true,
   "Edit mode exposes a clear-all history action");
  await feedProbe.locator("#vatra-search-edit").click();
  assert.equal(await feedProbe.locator("#vatra-search-clear").isVisible(),false);
  await feedProbe.locator(".vatra-search-history-remove").first().click();
  assert.equal(await feedProbe.locator(".vatra-search-history-row").count(),11);
  assert.equal(await feedProbe.evaluate(()=>JSON.parse(localStorage.getItem("vatra.search.history.v2.member.654321")).length),11,
   "Deleting one history item must persist immediately in localStorage");
  await feedProbe.keyboard.press("Escape");
  assert.equal(await feedProbe.locator("#vatra-search-panel").isVisible(),false,
   "Escape closes the VATRA search menu");
  await feedProbe.locator("#feed-search-input").click();
  await feedProbe.locator("#vatra-search-back").click();
  assert.equal(await feedProbe.locator("#vatra-search-panel").isVisible(),false,
   "Back closes Recent searches and restores the VATRA logo");
  assert.equal(await feedProbe.locator(".feed-header-brand").isVisible(),true);
  await feedProbe.waitForFunction(()=>{
   const brand=document.querySelector(".feed-brand-search");
   const icon=document.querySelector(".ui-feed-search-icon-001");
   return !brand.classList.contains("vatra-search-active")&&icon.getBoundingClientRect().width>=14;
  },null,{timeout:2400});

  // Replacing a search term and closing the panel cancel stale API requests.
  // All calls below are mocked locally; no production Supabase traffic.
  await feedProbe.evaluate(()=>{
   const provider=window.VATRA_SITE_SEARCH;
   if(!provider?.search)throw Error("Live search provider unavailable");
   const history={queries:[],original:provider.search};
   window.__vatraLiveAbortSmoke=history;
   provider.search=(term,signal)=>new Promise(resolve=>{
    if(!signal)throw Error("Live search needs an AbortSignal");
    history.queries.push({term,signal});
    signal.addEventListener("abort",()=>resolve({
     people:[],communities:[],posts:[]
    }),{once:true});
   });
  });
  await feedProbe.locator("#feed-search-input").fill("vatra alpha");
  await feedProbe.waitForFunction(()=>window.__vatraLiveAbortSmoke.queries.length===1,
   null,{timeout:3500});
  await feedProbe.locator("#feed-search-input").fill("vatra beta");
  assert.equal(await feedProbe.evaluate(()=>
   window.__vatraLiveAbortSmoke.queries[0].signal.aborted),true,
   "Typing a new term aborts the previous live search batch");
  await feedProbe.waitForFunction(()=>window.__vatraLiveAbortSmoke.queries.length===2,
   null,{timeout:3500});
  await feedProbe.keyboard.press("Escape");
  const abortState=await feedProbe.evaluate(()=>{
   const history=window.__vatraLiveAbortSmoke;
   const result={queries:history.queries.map(q=>q.term),
    aborted:history.queries.map(q=>q.signal.aborted)};
   window.VATRA_SITE_SEARCH.search=history.original;
   document.querySelector("#feed-search-input").value="";
   delete window.__vatraLiveAbortSmoke;
   return result;
  });
  assert.deepEqual(abortState,{queries:["vatra alpha","vatra beta"],aborted:[true,true]},
   "Closing the search panel must abort the last in-flight request");
  console.log("VATRA live search: input changes and panel close abort obsolete requests");

  // A second signed-in member on this browser may not see the first
  // member's recent searches, including the legacy global history.
  await feedProbe.evaluate(()=>{
   localStorage.removeItem("vatra.search.history.v2.member.789012");
   window.VATRA_SEARCH_HISTORY.setViewer("789012");
  });
  await feedProbe.locator("#feed-search-input").click();
  assert.equal(await feedProbe.locator(".vatra-search-history-row").count(),0,
   "A different account cannot see another member's search history");
  await feedProbe.locator("#vatra-search-back").click();
  await feedProbe.evaluate(()=>window.VATRA_SEARCH_HISTORY.setViewer("654321"));
  await feedProbe.locator("#feed-search-input").click();
  assert.equal(await feedProbe.locator(".vatra-search-history-row").count(),11,
   "Switching back restores only the original member's local search history");
  await feedProbe.locator("#vatra-search-back").click();
  console.log("VATRA search history: no cross-account or legacy global history leakage");

  assert.equal(await feedProbe.locator(".feed-stories").isVisible(),false);
  assert.equal(await feedProbe.locator(".feed-story-preview").count(),0,
   "No friends means no fabricated Story previews");
  assert.equal(await feedProbe.locator("#feed-friend-stories").count(),1);
  assert.equal(await feedProbe.locator(".feed-story-empty-note").count(),0,
   "A missing story must not create an explanatory row");
  assert.equal(await feedProbe.locator(".feed-stories").evaluate(el=>el.classList.contains("is-empty")),true);
  assert.equal(await feedProbe.locator(".ui-feed-story-logo-001").count(),0);
  assert.equal(await feedProbe.locator("#feed-story-create-avatar").count(),0);
  assert.equal(await feedProbe.locator("#feed-create-story").count(),0);
  assert.equal(await feedProbe.locator("[data-feed-filter] svg").count(),0);
  assert.equal(await feedProbe.locator(".vatra-feed-story-create-subtitle-001").count(),0);
  assert.equal(await feedProbe.evaluate(()=>!!window.VATRA_STORY_EDITOR),false,
   "Story editor should not load before opening it");
  const openStoryComposer=async()=>{await feedProbe.locator("#feed-create-menu").hover();await feedProbe.locator("#feed-create-menu-story").waitFor({state:"visible"});await feedProbe.locator("#feed-create-menu-story").click();};
  await openStoryComposer();
  await feedProbe.locator("#feed-story-dialog").waitFor({state:"visible"});
  assert.equal(await feedProbe.locator("#feed-story-dialog").evaluate(el=>el.open),true);
  assert.deepEqual(await feedProbe.locator("#feed-story-dialog").evaluate(el=>({background:getComputedStyle(el).backgroundColor,scheme:getComputedStyle(el).colorScheme})),{background:"rgb(255, 255, 255)",scheme:"light"},"Story editor must respect the current light-only VATRA design");
  assert.equal(await feedProbe.locator(".vatra-story-tool-filters-001").isDisabled(),true,"Photo tools are disabled until artwork exists");
  await feedProbe.locator("#feed-story-cancel").click();
  assert.equal(await feedProbe.locator("#feed-story-dialog").evaluate(el=>el.open),false);
  // Image-only stories can be published without the old mandatory text field.
  await openStoryComposer();
  await feedProbe.locator("#feed-story-media").setInputFiles({
   name:"story-test.png",mimeType:"image/png",buffer:onePixelPng
  });
  await feedProbe.waitForFunction(()=>document.querySelector("#feed-story-media-preview")?.dataset.ready==="true"&&!document.querySelector("#feed-story-media-preview canvas")?.hidden);
  const storyCanvas=feedProbe.locator("#feed-story-media-preview canvas");
  assert.ok(await storyCanvas.isVisible(),"Photo must be drawn into the real story canvas");
  assert.equal(await storyCanvas.evaluate(el=>el.width/el.height),540/960);
  assert.equal(await feedProbe.locator(".ui-vatra-story-sidebar-001").getAttribute("data-panel"),"overview");
  assert.equal(await feedProbe.locator(".ui-vatra-story-tools-001 button svg").count(),5,"All story tools use SVG icons");
  await feedProbe.locator("#feed-story-cancel").click();
  await feedProbe.locator(".ui-vatra-story-discard-dialog-001").waitFor({state:"visible"});
  await feedProbe.locator(".vatra-story-discard-keep-001").click();
  assert.equal(await feedProbe.locator("#feed-story-dialog").evaluate(el=>el.open),true,"Cancel discard keeps the draft");
  await feedProbe.locator(".vatra-story-frame-001").click();
  assert.equal(await feedProbe.locator(".ui-vatra-story-sidebar-001").getAttribute("data-panel"),"media");
  await feedProbe.locator(".vatra-story-photo-contain-001").click();
  assert.equal(await feedProbe.locator(".vatra-story-photo-contain-001").getAttribute("aria-pressed"),"true");
  await feedProbe.locator(".ui-vatra-story-photo-zoom-range-001").evaluate(el=>{el.value="175";el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));});
  assert.equal(await feedProbe.locator(".vatra-story-photo-zoom-value-001").textContent(),"175");
  await feedProbe.locator(".vatra-story-undo-001").click();
  assert.equal(await feedProbe.locator(".ui-vatra-story-photo-zoom-range-001").inputValue(),"100");
  await feedProbe.locator(".vatra-story-photo-reset-001").click();
  assert.equal(await feedProbe.locator(".vatra-story-photo-cover-001").getAttribute("aria-pressed"),"true");
  await feedProbe.locator(".vatra-story-tool-text-001").click();
  await feedProbe.locator(".vatra-story-add-text-001").click();
  const inlineStoryText=feedProbe.locator(".ui-vatra-story-inline-text-001");
  assert.equal(await inlineStoryText.isVisible(),true,"New text opens directly on the canvas");
  await inlineStoryText.fill("First");
  assert.equal(await feedProbe.locator(".ui-vatra-story-text-001").inputValue(),"First","Canvas text updates the same layer as the side panel");
  await inlineStoryText.press("Escape");
  assert.equal(await inlineStoryText.isVisible(),false);
  await feedProbe.locator(".vatra-story-edit-inline-001").click();
  assert.equal(await inlineStoryText.inputValue(),"First");
  await inlineStoryText.press("Escape");
  await feedProbe.locator(".vatra-story-add-text-001").click();
  await feedProbe.locator(".ui-vatra-story-text-001").fill("Second");
  assert.equal(await feedProbe.locator(".vatra-story-text-layer-001").count(),2);
  await feedProbe.locator(".vatra-story-text-layer-001").first().click();
  assert.equal(await feedProbe.locator(".ui-vatra-story-text-001").inputValue(),"First");
  await feedProbe.locator(".ui-vatra-story-text-width-range-001").evaluate(el=>{el.value="200";el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));});
  assert.equal(await feedProbe.locator(".vatra-story-text-width-value-001").textContent(),"200");
  await feedProbe.locator(".vatra-story-text-layer-001").nth(1).click();
  assert.equal(await feedProbe.locator(".ui-vatra-story-text-001").inputValue(),"Second");
  await feedProbe.locator(".vatra-story-delete-text-001").click();
  await feedProbe.locator(".vatra-story-text-layer-001").first().click();
  await feedProbe.locator(".vatra-story-delete-text-001").click();
  await feedProbe.locator(".vatra-story-tool-brush-001").click();
  assert.equal(await feedProbe.locator(".ui-vatra-story-brush-preview-001").count(),1);
  await feedProbe.locator(".vatra-story-tool-adjust-001").click();
  const beforeNoise=await storyCanvas.evaluate(el=>el.toDataURL());
  await feedProbe.locator(".ui-vatra-story-noise-range-001").evaluate(el=>{el.value="75";el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));});
  assert.notEqual(await storyCanvas.evaluate(el=>el.toDataURL()),beforeNoise,"Noise must change the actual canvas");
  await feedProbe.locator(".vatra-story-undo-001").click();
  assert.equal(await feedProbe.locator(".ui-vatra-story-noise-range-001").inputValue(),"0");
  assert.equal(await storyCanvas.evaluate(el=>el.toDataURL()),beforeNoise);
  await feedProbe.locator(".ui-vatra-story-sharpness-range-001").evaluate(el=>{el.value="50";el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));});
  assert.equal(await feedProbe.locator(".vatra-story-sharpness-value-001").textContent(),"50");
  await feedProbe.locator(".vatra-story-reset-adjust-001").click();
  await feedProbe.locator(".vatra-story-tool-filters-001").click();
  assert.equal(await feedProbe.locator(".ui-vatra-story-filter-preview-001").count(),20,"Every filter has a local visual preview");
  await feedProbe.locator(".vatra-story-filter-001").nth(1).click();
  assert.equal(await feedProbe.locator(".vatra-story-filter-001").nth(1).getAttribute("aria-pressed"),"true");
  await feedProbe.locator(".vatra-story-undo-001").click();
  assert.equal(await feedProbe.locator(".vatra-story-filter-001").first().getAttribute("aria-pressed"),"true");
  assert.equal(await feedProbe.locator("#feed-story-audience").inputValue(),"friends","Story privacy defaults to friends");
  await feedProbe.locator(".vatra-story-panel-back-001").click();
  assert.equal(await feedProbe.locator(".ui-vatra-story-sidebar-001").getAttribute("data-panel"),"overview");
  assert.ok(await feedProbe.locator("#feed-story-audience").isVisible(),"Story viewer styles must not hide editor audience controls");
  assert.ok(await feedProbe.locator("#feed-story-save").isVisible(),"Story viewer styles must not hide editor publication controls");
  await feedProbe.locator("#feed-story-audience").selectOption("public");
  await feedProbe.locator(".vatra-story-draft-add-001").click();
  assert.equal(await feedProbe.locator(".vatra-story-draft-item-001").count(),2);
  assert.equal(await feedProbe.locator("#feed-story-audience").inputValue(),"friends","Each new draft defaults to friends");
  assert.equal(await feedProbe.locator("#feed-story-media-preview").getAttribute("data-ready"),"false");
  await feedProbe.locator(".vatra-story-draft-item-001").first().click();
  assert.equal(await feedProbe.locator("#feed-story-media-preview").getAttribute("data-ready"),"true");
  assert.equal(await feedProbe.locator("#feed-story-audience").inputValue(),"public","Switching drafts retains their separate audience");
  await feedProbe.locator(".vatra-story-draft-item-001").nth(1).click();
  await feedProbe.locator(".vatra-story-draft-remove-001").click();
  assert.equal(await feedProbe.locator(".vatra-story-draft-item-001").count(),1);
  await feedProbe.locator("#feed-story-audience").selectOption("public");
  await feedProbe.locator("#feed-story-save").click();
  await feedProbe.waitForFunction(()=>!document.querySelector("#feed-story-dialog").open);
  assert.equal(await feedProbe.evaluate(()=>window.__feedMockStory?.visibility),"public","Explicit public story audience must be persisted");
  assert.equal(await feedProbe.evaluate(()=>window.__feedMockStory?.media_kind),"image",
   "Image-only story must persist media metadata");
  assert.equal(await feedProbe.evaluate(()=>window.__feedMockStory?.body),"",
   "Story captions are optional when media exists");
  // A rejected second insert must leave only that draft available for retry.
  await feedProbe.evaluate(()=>{window.__feedStoryBatchTest={attempts:0,saved:[],removalsBefore:window.__feedMockMediaRemovals};});
  await openStoryComposer();
  await feedProbe.locator("#feed-story-media").setInputFiles([
   {name:"batch-first.png",mimeType:"image/png",buffer:onePixelPng},
   {name:"batch-second.png",mimeType:"image/png",buffer:onePixelPng}
  ]);
  await feedProbe.waitForFunction(()=>document.querySelectorAll(".ui-vatra-story-draft-thumb-001").length===2&&!document.querySelector("#feed-story-save")?.disabled);
  await feedProbe.locator("#feed-story-save").click();
  await feedProbe.waitForFunction(()=>window.__feedStoryBatchTest.attempts===2&&!document.querySelector("#feed-story-save")?.disabled);
  assert.equal(await feedProbe.locator("#feed-story-dialog").evaluate(el=>el.open),true,"A failed batch must keep the editor open");
  assert.equal(await feedProbe.locator(".vatra-story-draft-item-001").count(),1,"Only the failed draft remains");
  assert.equal(await feedProbe.locator(".ui-vatra-story-publish-progress-001").evaluate(el=>({value:el.value,max:el.max,hidden:el.hidden})).then(p=>p.value===1&&p.max===2&&p.hidden),true,"Progress counts only confirmed stories and hides on failure");
  assert.equal(await feedProbe.evaluate(()=>window.__feedStoryBatchTest.saved.length),1);
  assert.equal(await feedProbe.evaluate(()=>window.__feedMockMediaRemovals-window.__feedStoryBatchTest.removalsBefore),1,"Only the rejected upload is removed");
  await feedProbe.locator("#feed-story-save").click();
  await feedProbe.waitForFunction(()=>!document.querySelector("#feed-story-dialog").open);
  assert.deepEqual(await feedProbe.evaluate(()=>({attempts:window.__feedStoryBatchTest.attempts,saved:window.__feedStoryBatchTest.saved.length,unique:new Set(window.__feedStoryBatchTest.saved).size})),{attempts:3,saved:2,unique:2},"Retry publishes the failed draft once, not the entire batch again");
  await feedProbe.evaluate(()=>{delete window.__feedStoryBatchTest;});
  await feedProbe.evaluate(()=>{
   window.__storyStopMount=document.createElement("dialog");document.body.append(window.__storyStopMount);
   window.__storyStopTrigger=document.createElement("button");document.body.append(window.__storyStopTrigger);
   window.__storyStopInserts=0;window.__storyStopRemoved=[];window.__storyStopRelease=null;
   window.__storyStopMedia=window.VATRA_POST_MEDIA;
   window.VATRA_POST_MEDIA={...window.__storyStopMedia,remove:async(client,attachment)=>{window.__storyStopRemoved.push(attachment.media_path);return {error:null};},uploadStory:()=>new Promise(resolve=>{window.__storyStopRelease=()=>resolve({media_kind:"video",media_path:"42/story-media/test.mp4"});})};
   VATRA_STORY_EDITOR.mount({dialog:window.__storyStopMount,trigger:window.__storyStopTrigger,client:{from(){return {async insert(){window.__storyStopInserts++;return {error:null};}};}},id:"42",prefix:"cancel-probe"});
   window.__storyStopTrigger.click();
  });
  const stopProbe=feedProbe.locator("#cancel-probe-form");
  try{
   await stopProbe.locator('input[type="file"]').setInputFiles([{name:"first.mp4",mimeType:"video/mp4",buffer:Buffer.from("first")},{name:"second.mp4",mimeType:"video/mp4",buffer:Buffer.from("second")}]);
   await feedProbe.waitForFunction(()=>document.querySelectorAll("#cancel-probe-form .vatra-story-draft-item-001").length===2&&!document.querySelector("#cancel-probe-save").disabled);
   await stopProbe.locator("#cancel-probe-save").evaluate(el=>el.click());
   await feedProbe.waitForFunction(()=>typeof window.__storyStopRelease==="function");
   assert.equal(await stopProbe.locator(".ui-vatra-story-upload-status-001").isVisible(),true);
   await stopProbe.locator(".vatra-story-stop-publish-001").evaluate(el=>el.click());
   await feedProbe.evaluate(()=>window.__storyStopRelease());
   await feedProbe.waitForFunction(()=>!document.querySelector("#cancel-probe-save").disabled);
   assert.equal(await feedProbe.evaluate(()=>window.__storyStopInserts),0,"Cancelling during upload must prevent story insertion");
   assert.deepEqual(await feedProbe.evaluate(()=>window.__storyStopRemoved),["42/story-media/test.mp4"],"Cancelled upload is cleaned up");
   assert.equal(await stopProbe.locator(".vatra-story-draft-item-001").count(),2,"Unpublished stories remain available");
   assert.equal(await stopProbe.locator(".ui-vatra-story-upload-status-001").isVisible(),false);
  }finally{await feedProbe.evaluate(()=>{window.__storyStopMount.close();window.__storyStopMount.remove();window.__storyStopTrigger.remove();window.VATRA_POST_MEDIA=window.__storyStopMedia;});}
  await openStoryComposer();
  assert.equal(await feedProbe.locator("#feed-story-audience").inputValue(),"friends","New stories must reset to private friends-only visibility");
  assert.equal(await feedProbe.locator("#feed-story-media-preview").getAttribute("data-ready"),"false",
   "Reopening the story editor must not retain the previous upload");
  await feedProbe.locator("#feed-story-cancel").click();
  await feedProbe.evaluate(()=>window.scrollTo({top:0,behavior:"instant"}));
  await feedProbe.waitForFunction(()=>window.scrollY<=1);
  await feedProbe.locator(".feed-story-preview").first().waitFor({state:"visible"});
  assert.equal(await feedProbe.locator(".feed-story-preview").count(),1,"Only the published story is visible");
  const storyGeometry=await feedProbe.evaluate(()=>{
   const composer=document.querySelector(".feed-quick-compose").getBoundingClientRect();
   const stories=document.querySelector(".feed-stories").getBoundingClientRect();
   const posts=document.querySelector(".feed-posts-section").getBoundingClientRect();
   const header=document.querySelector(".feed-header").getBoundingClientRect();
   return {storiesTop:stories.top,storiesBottom:stories.bottom,composerTop:composer.top,
    composerBottom:composer.bottom,postsTop:posts.top,headerBottom:header.bottom,scrollY:window.scrollY};
  });
  assert.ok(storyGeometry.storiesTop<storyGeometry.composerTop&&
   storyGeometry.composerBottom<=storyGeometry.postsTop+1&&
   storyGeometry.storiesBottom<=storyGeometry.composerTop+1&&
   storyGeometry.storiesTop>=storyGeometry.headerBottom-1,
   "Stories, then Composer, then posts: "+JSON.stringify(storyGeometry));
  await feedProbe.locator(".ui-social-top-friends-001").hover();
  assert.equal(await feedProbe.locator(".vatra-shell-tooltip").getAttribute("data-open"),"true",
   "Each header icon needs a VATRA tooltip on hover");
  const tip=await feedProbe.evaluate(()=>{
   const r=document.querySelector(".vatra-shell-tooltip").getBoundingClientRect();
   const style=getComputedStyle(document.querySelector(".vatra-shell-tooltip"));
   return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,w:innerWidth,h:innerHeight,
    background:style.backgroundColor,color:style.color};
  });
  assert.equal(tip.background,"rgb(255, 255, 255)","VATRA icon tips must match the white auth tooltip");
  assert.ok(tip.left>=0&&tip.right<=tip.w+1&&tip.top>=0&&tip.bottom<=tip.h+1,
   "Header tooltip must be kept inside viewport: "+JSON.stringify(tip));
  await feedProbe.mouse.move(16,420);
  assert.equal(await feedProbe.locator(".vatra-shell-tooltip").getAttribute("data-open"),"false",
   "Tooltip must dismiss immediately when the pointer leaves the header icon");
  // Friends is a real destination now, not the old coming-soon dialog.
  // Use a separate tab so the ongoing feed state stays intact.
  const friendsNav=await feedContext.newPage();
  await friendsNav.goto(base+"feed",{waitUntil:"domcontentloaded"});
  await friendsNav.locator(".ui-social-top-friends-001").click();
  await friendsNav.waitForURL(/\/VATRA\/friends(?:\?.*)?$/,{timeout:14000});
  assert.ok(await friendsNav.locator("#friends-heading").count()===1,
   "Header Friends must navigate to VATRA's dedicated friends directory");
  await friendsNav.close();
  // Prior UI scenarios may have left <details> open. Start with a known closed
  // menu so clicking the avatar verifies opening rather than accidentally closing it.
  await feedProbe.locator(".feed-account-menu").evaluate(menu=>{menu.open=false;});
  await feedProbe.locator(".feed-account-toggle").click();
  await feedProbe.locator(".feed-account-dropdown").waitFor({state:"visible",timeout:5000});
  assert.equal(await feedProbe.locator(".feed-account-dropdown").isVisible(),true,
   "Avatar must reveal the account menu");
  // Open details can leave the cursor over the avatar. Repeated pointer motion
  // must not revive the menu tooltip above the dropdown.
  await feedProbe.locator(".feed-account-toggle").hover();
  assert.equal(await feedProbe.locator(".vatra-shell-tooltip").getAttribute("data-open"),"false",
   "Account tooltip must not cover an expanded account dropdown");
  const menuTipStyle=await feedProbe.locator(".vatra-shell-tooltip").evaluate(el=>getComputedStyle(el).visibility);
  assert.equal(menuTipStyle,"hidden",
   "Expanded account dropdown must fully suppress VATRA tooltip rendering");
  assert.ok((await feedProbe.locator(".feed-account-profile").getAttribute("href")).endsWith("/VATRA/id654321"));
  assert.equal(await feedProbe.locator(".feed-menu-support").getAttribute("href"),
   "mailto:vatra.support@gmail.com");
  const accountPanel=feedProbe.locator(".feed-account-dropdown");
  const accountProfileGroup=accountPanel.locator(":scope > .ui-vatra-account-profile-group-001");
  assert.equal(await accountProfileGroup.count(),1);
  assert.equal(await accountPanel.locator(":scope > a").count(),3,
   "Support, Settings and VATRA Documents are the standalone account links");
  assert.equal(await accountPanel.locator("a").count(),5,
   "Profile, VATRA ID, Support, Settings and VATRA Documents must remain available");
  assert.deepEqual(await accountProfileGroup.locator(":scope > a").evaluateAll(links=>links.map(link=>link.classList.contains("feed-account-profile")?"profile":link.classList.contains("vatra-account-manage-001")?"manage":"unexpected")),["profile","manage"],
   "VATRA ID must be directly below My Profile in the same group");
  const manageAccount=accountProfileGroup.locator(".vatra-account-manage-001");
  assert.ok(await manageAccount.isVisible());
  assert.equal(await manageAccount.evaluate(link=>new URL(link.href).pathname),"/VATRA/vatra-id");
  assert.equal(await manageAccount.locator(".ui-vatra-account-id-symbol-001").count(),1);
  assert.equal((await manageAccount.locator(".vatra-account-id-label-001").textContent()).trim(),"ID");
  const accountRowGeometry=await accountProfileGroup.evaluate(group=>{
   const profile=group.querySelector(".feed-account-profile"),manage=group.querySelector(".vatra-account-manage-001");
   const avatar=profile.querySelector(".ui-vatra-account-panel-avatar-001"),name=profile.querySelector(".vatra-account-panel-name-001");
   const box=el=>el.getBoundingClientRect(),center=el=>box(el).left+box(el).width/2;
   const label=manage.querySelector(".vatra-account-manage-label-001"),brand=manage.querySelector(".ui-vatra-account-id-brand-001");
   return {avatarSize:box(avatar).width,avatarHeight:box(avatar).height,avatarCenter:Math.abs(center(avatar)-center(profile)),
    nameCenter:Math.abs(center(name)-center(profile)),nameBelowAvatar:box(name).top>=box(avatar).bottom,
    manageBelowName:box(manage).top>=box(name).bottom,rowX:Math.abs(box(profile).left-box(manage).left),
    brandGap:box(brand).left-box(label).right,manageCenter:Math.abs((box(label).left+box(brand).right)/2-center(manage)),
    nameMatches:name.textContent===(document.querySelector("#feed-menu-name")?.dataset.vatraAccountFullName||document.querySelector("#feed-menu-name")?.textContent?.trim()||"VATRA")};
  });
  assert.ok(accountRowGeometry.avatarSize>=64&&Math.abs(accountRowGeometry.avatarSize-accountRowGeometry.avatarHeight)<2&&accountRowGeometry.avatarCenter<2&&accountRowGeometry.nameCenter<2&&accountRowGeometry.nameBelowAvatar&&accountRowGeometry.manageBelowName&&accountRowGeometry.rowX<2&&accountRowGeometry.brandGap>=0&&accountRowGeometry.brandGap<=10&&accountRowGeometry.manageCenter<2&&accountRowGeometry.nameMatches,"Centered account identity, full name and management button must match the new design: "+JSON.stringify(accountRowGeometry));
  assert.deepEqual(await manageAccount.locator(":scope > span").evaluateAll(nodes=>nodes.map(node=>node.className)),["vatra-account-manage-label-001","ui-vatra-account-id-brand-001"]);
  assert.equal(await manageAccount.locator(".ui-vatra-account-id-brand-001 > .vatra-account-id-label-001").count(),1);
  assert.deepEqual(await accountPanel.locator(":scope > a").evaluateAll(links=>links.map(link=>link.classList.contains("feed-menu-support")?"support":link.classList.contains("feed-menu-settings-link")?"settings":link.classList.contains("feed-menu-documents-link")?"documents":"unexpected")),["support","settings","documents"],
   "Support, Settings and VATRA Documents must appear in order");
  assert.equal(await feedProbe.locator(".feed-account-dropdown > button").count(),2,
   "Account menu contains logout and the tutorial replay action");
  assert.equal(await feedProbe.locator("#vatra-onboarding-replay").count(),1);
  assert.equal(await feedProbe.locator("#vatra-onboarding-tasks").count(),0);
  assert.equal(await feedProbe.locator(".feed-account-dropdown > svg").count(),0);
  assert.equal(await feedProbe.locator(".feed-account-profile > svg").count(),1);
  assert.equal(await feedProbe.locator(".feed-menu-settings-link > svg").count(),1);
  assert.equal(await feedProbe.locator(".feed-menu-support > svg").count(),1);
  assert.equal(await feedProbe.locator(".feed-menu-documents-link > svg").count(),1);
  assert.equal(await feedProbe.locator(".feed-menu-documents-link").evaluate(el=>new URL(el.href).pathname.split("/").pop()),"documents");
  assert.equal((await feedProbe.locator(".vatra-account-documents-label-001").textContent()).trim(),language==="en"?"VATRA documents":"Документи VATRA");
  assert.equal(await feedProbe.locator("#feed-logout > svg").count(),1,
   "All account actions must have persistent SVG icons in UK and EN");
  assert.equal((await feedProbe.locator(".vatra-account-settings-label-001").textContent()).trim(),
   language==="en"?"Settings":"Налаштування");
  assert.equal(await feedProbe.locator(".feed-menu-settings-link").evaluate(el=>{const url=new URL(el.href);return url.pathname.split("/").pop()+url.search+url.hash;}),"settings#general","Settings must navigate directly");
  assert.equal(await feedProbe.locator(".feed-menu-settings-panel, .feed-account-dropdown [data-language-trigger]").count(),0,"Language controls belong to Settings, not the avatar dropdown");
  // The right account panel must be flush to the common header edge,
  // not a floating card with a 10px gap or a displaced navigation row.
  const navBeforeMenu=await navCenters(feedProbe);
  const checkAccountGeometry=()=>feedProbe.evaluate(()=>{
   const r=document.querySelector(".feed-account-dropdown").getBoundingClientRect();
   const header=document.querySelector(".feed-header").getBoundingClientRect();
   const dropdown=document.querySelector(".feed-account-dropdown");
   return {left:r.left,right:r.right,width:innerWidth,top:r.top,bottom:r.bottom,
    height:innerHeight,headerBottom:header.bottom,headerRight:header.right,
    toggleRight:document.querySelector(".feed-account-toggle").getBoundingClientRect().right,
    toggleBottom:document.querySelector(".feed-account-toggle").getBoundingClientRect().bottom,
    rightEdge:document.documentElement.clientWidth,bottomRightRadius:getComputedStyle(dropdown).borderBottomRightRadius,topRightRadius:getComputedStyle(dropdown).borderTopRightRadius,
    positioned:!!dropdown.style.getPropertyValue("--vatra-account-dropdown-top")};
  });
  await feedProbe.waitForFunction(()=>
   !!document.querySelector(".feed-account-dropdown").style.getPropertyValue("--vatra-account-dropdown-top"));
  await feedProbe.waitForFunction(()=>{
   const menu=document.querySelector(".feed-account-dropdown").getBoundingClientRect();
   const header=document.querySelector(".feed-header").getBoundingClientRect();
   return Math.abs(menu.top-header.bottom)<=2&&Math.abs(menu.right-document.documentElement.clientWidth)<=2;
  });
  const menuRect=await checkAccountGeometry();
  assert.ok(menuRect.left>=-1&&menuRect.right<=menuRect.rightEdge+1&&
   menuRect.top>=0&&menuRect.bottom<=menuRect.height+1&&
   Math.abs(menuRect.top-menuRect.headerBottom)<=2&&
   Math.abs(menuRect.right-menuRect.rightEdge)<=2&&
   menuRect.bottomRightRadius==="0px"&&menuRect.topRightRadius==="0px",
   "Account menu must meet the header and right viewport edge without rounded right corners: "+JSON.stringify(menuRect));
  assert.deepEqual(await navCenters(feedProbe),navBeforeMenu,
   "Opening account menu must not move header icons");
  const savedViewport=feedProbe.viewportSize();
  await feedProbe.setViewportSize({width:600,height:800});
  await feedProbe.waitForFunction(()=>{
   const menu=document.querySelector(".feed-account-dropdown").getBoundingClientRect();
   const header=document.querySelector(".feed-header").getBoundingClientRect();
   return Math.abs(menu.top-header.bottom)<=2&&Math.abs(menu.right-document.documentElement.clientWidth)<=2;
  },null,{timeout:3500});
  const mobileMenu=await checkAccountGeometry();
  assert.ok(Math.abs(mobileMenu.top-mobileMenu.headerBottom)<=2&&
   Math.abs(mobileMenu.right-mobileMenu.rightEdge)<=2&&
   mobileMenu.topRightRadius==="0px"&&mobileMenu.bottomRightRadius==="0px"&&
   mobileMenu.left>=-1&&mobileMenu.bottom<=mobileMenu.height+1,
   "Account menu must join the two-row mobile header too: "+JSON.stringify(mobileMenu));
  await feedProbe.setViewportSize(savedViewport);
  await feedProbe.keyboard.press("Escape");
  await feedProbe.locator(".feed-account-dropdown").waitFor({state:"hidden"});
  assert.equal(await feedProbe.locator(".feed-account-dropdown").isVisible(),false,
   "Escape must close the account dropdown");
  assert.equal(await feedProbe.locator("footer:not(dialog footer), .auth-footer-content").count(),0,
   "Signed-in VATRA Feed must not have a page footer");
  assert.equal(await feedProbe.locator("#feed-story-dialog footer.ui-vatra-story-editor-footer-001").count(),1,
   "The story editor must retain its own publication controls");
  assert.equal(await feedProbe.locator("#feed-story-dialog footer.ui-vatra-story-editor-footer-001").isVisible(),false,
   "Story editor controls must be hidden when its dialog is closed");
  assert.ok(new URL(feedProbe.url()).pathname.endsWith("/VATRA/feed"),
   "Feed must use an extensionless public URL");
  assert.equal(await feedProbe.locator(".feed-nav-pending").count(),0);
  assert.equal(await feedProbe.locator("#feed-my-id").count(),0);
  assert.ok((await feedProbe.locator(".feed-account-profile").getAttribute("href")).endsWith("/VATRA/id654321"),
   "Avatar menu must target the signed-in member's numeric ID");
  const injectionText="<img src=x onerror=alert(1)> VATRA";
  await feedProbe.evaluate(text=>{
   window.__feedTestPosts.unshift({id:"11111111-1111-4111-8111-111111111119",author_id:"feed-mock-user",
    author_vatra_id:654321,body:text,created_at:new Date().toISOString()});
  },injectionText);
  // Header search now expands global results, not Feed. Refresh the real
  // cursor by switching categories after the twelve-second cache lifetime.
  await feedProbe.waitForTimeout(12100);
  assert.equal(await feedProbe.locator("#feed-filter-options").isVisible(),true);
  assert.equal(await feedProbe.locator("#feed-filter-toggle").count(),0);
  assert.equal(await feedProbe.locator("#feed-filter-options").isVisible(),true);
  await feedProbe.locator('[data-feed-filter="friends"]').click();
  await feedProbe.waitForFunction(()=>document.querySelector("#feed-posts")?.getAttribute("aria-busy")==="false"&&document.querySelector('[data-feed-filter="friends"]')?.getAttribute("aria-pressed")==="true");
  await feedProbe.locator('[data-feed-filter="all"]').click();
  await feedProbe.waitForFunction(()=>document.querySelectorAll(".feed-post-card").length===1);
  await feedProbe.keyboard.press("Escape");
  assert.equal(await feedProbe.locator("#feed-filter-options").isVisible(),true);
  assert.ok((await feedProbe.locator(".feed-post-profile-link").getAttribute("href")).endsWith("/VATRA/id654321"),
   "Feed author names must link to numeric member profile URLs");
  assert.ok((await feedProbe.locator(".feed-post-profile-avatar").getAttribute("href")).endsWith("/VATRA/id654321"),
   "Feed author avatars must link to numeric member profile URLs");
  assert.equal((await feedProbe.locator(".feed-post-body").textContent()).trim(),injectionText,
   "Feed must render user posts as text, not HTML");
  assert.equal(await feedProbe.locator(".feed-post-body img").count(),0);
  assert.equal(await feedProbe.locator("[data-feed-filter]").count(),3,
   "Feed must provide three distinct source filters");
  if(language==="uk"){
   const filterGeometry=await feedProbe.evaluate(()=>{
    const wrap=document.querySelector(".feed-main").getBoundingClientRect();
    const ad=document.querySelector(".feed-ad-sidebar").getBoundingClientRect();
    const filters=document.querySelector(".feed-filter-row").getBoundingClientRect();
    const composer=document.querySelector(".feed-quick-compose").getBoundingClientRect();
    const stories=document.querySelector(".feed-stories").getBoundingClientRect();
    const posts=document.querySelector(".feed-posts-section").getBoundingClientRect();
    return {right:filters.right,edge:wrap.right,adLeft:ad.left,adRight:ad.right,
     adTop:ad.top,adBottom:ad.bottom,viewportWidth:document.documentElement.clientWidth,
     composerTop:composer.top,storyTop:stories.top,
     postLeft:posts.left,postWidth:posts.width,
     composerBottom:composer.bottom,filterBottom:filters.bottom,
     filterTop:filters.top,storyBottom:stories.bottom,filterLeft:filters.left,
     filterWidth:filters.width,composeLeft:composer.left,
     composeRight:composer.right,composerWidth:composer.width,storiesWidth:stories.width,
     storiesLeft:stories.left,screenWidth:innerWidth,mainWidth:wrap.width,
     storyBottom:stories.bottom,postsTop:posts.top,
     gridGap:getComputedStyle(document.querySelector(".feed-main")).rowGap,
     statusVisible:!document.querySelector(".feed-status").hidden};
   });
   assert.ok(Math.abs(filterGeometry.right-filterGeometry.edge)<=3,
    "Feed filter must stay at the far right edge: "+JSON.stringify(filterGeometry));
   assert.ok(Math.abs(filterGeometry.storiesWidth-filterGeometry.composerWidth)<3&&
    Math.abs(filterGeometry.storiesLeft-filterGeometry.composeLeft)<3&&
    Math.abs(filterGeometry.postWidth-filterGeometry.composerWidth)<3&&
    Math.abs(filterGeometry.postLeft-filterGeometry.composeLeft)<3,
    "Stories, composer and posts align in the reading column");
   assert.ok(filterGeometry.postWidth<=770&&
    filterGeometry.gridGap===(filterGeometry.screenWidth>770?"16px":"12px")&&
    (filterGeometry.screenWidth<=950||filterGeometry.statusVisible||
     filterGeometry.postsTop-filterGeometry.composerBottom>=8&&
     filterGeometry.postsTop-filterGeometry.composerBottom<=21),
    "Posts must remain compact; composer-to-post gap cannot double: "+JSON.stringify(filterGeometry));
   assert.ok(filterGeometry.screenWidth>950?
    (filterGeometry.composerWidth>filterGeometry.filterWidth*1.7&&
     filterGeometry.filterLeft>=filterGeometry.composeRight+10&&
     Math.abs(filterGeometry.storyTop-filterGeometry.filterTop)<3):
    (Math.abs(filterGeometry.filterWidth-filterGeometry.composerWidth)<3&&
     Math.abs(filterGeometry.filterLeft-filterGeometry.composeLeft)<3&&
     filterGeometry.storyBottom<=filterGeometry.composerTop+1&&
     filterGeometry.filterTop>=filterGeometry.composerBottom-3),
    "Feed post lane and independent filter must fit without overlap: "+JSON.stringify(filterGeometry));
   if(filterGeometry.screenWidth>950){
    const tallRail=await feedProbe.evaluate(()=>{
     const rail=document.querySelector(".ui-feed-right-rail-001"),stories=document.querySelector(".feed-stories"),composer=document.querySelector(".feed-quick-compose"),posts=document.querySelector(".feed-posts-section"),status=document.querySelector(".feed-status");
     const prev={minHeight:rail.style.minHeight,stories:stories.hidden,status:status.hidden,text:status.textContent,toast:document.documentElement.classList.contains("vatra-toast-enabled")};
     const measure=()=>({gap:posts.getBoundingClientRect().top-composer.getBoundingClientRect().bottom,storyGap:composer.getBoundingClientRect().top-stories.getBoundingClientRect().bottom,railHeight:rail.getBoundingClientRect().height});
     try{rail.style.minHeight="850px";stories.hidden=false;status.hidden=true;
      const visible=measure();stories.hidden=true;const hidden=measure();
      stories.hidden=false;status.textContent="Story published";status.hidden=false;
      document.documentElement.classList.add("vatra-toast-enabled");
      const toast=measure(),toastStatusHidden=getComputedStyle(status).display==="none";
      document.documentElement.classList.remove("vatra-toast-enabled");
      const notice=measure(),noticeGap=status.getBoundingClientRect().top-composer.getBoundingClientRect().bottom,afterNotice=posts.getBoundingClientRect().top-status.getBoundingClientRect().bottom;
      return {visible,hidden,toast,toastStatusHidden,notice,noticeGap,afterNotice};
     }finally{rail.style.minHeight=prev.minHeight;stories.hidden=prev.stories;status.hidden=prev.status;status.textContent=prev.text;document.documentElement.classList.toggle("vatra-toast-enabled",prev.toast);}
    });
    for(const state of [tallRail.visible,tallRail.hidden,tallRail.toast])assert.ok(state.gap>=8&&state.gap<=21&&state.railHeight>=850,"Tall sidebar cannot move posts down: "+JSON.stringify(tallRail));
    assert.ok(tallRail.toastStatusHidden&&tallRail.visible.storyGap>=8&&tallRail.visible.storyGap<=21&&tallRail.noticeGap>=8&&tallRail.noticeGap<=21&&tallRail.afterNotice>=8&&tallRail.afterNotice<=21,"Story publication status must not introduce blank space: "+JSON.stringify(tallRail));
   }
   const stickyGeometry=await feedProbe.evaluate(async()=>{
    const rail=document.querySelector(".ui-feed-right-rail-001"),ad=document.querySelector(".feed-ad-sidebar"),header=document.querySelector(".feed-header"),filter=document.querySelector(".feed-filter-row"),heading=filter.querySelector(".vatra-feed-filter-heading-text-001"),lane=document.querySelector(".ui-feed-reading-lane-001");
    const start=window.scrollY,oldMin=lane.style.minHeight;
    const rect=el=>el.getBoundingClientRect();
    const settle=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    try{
     lane.style.minHeight="2400px";
     window.scrollTo({top:0,behavior:"instant"});await settle();
     const centerError=Math.abs((rect(heading).left+rect(heading).right)/2-(rect(filter).left+rect(filter).right)/2);
     window.scrollTo({top:600,behavior:"instant"});await settle();
     const first={rail:rect(rail).top,ad:rect(ad).top,head:rect(header).bottom,scroll:window.scrollY};
     window.scrollTo({top:1000,behavior:"instant"});await settle();
     const second={rail:rect(rail).top,ad:rect(ad).top,head:rect(header).bottom,scroll:window.scrollY};
     return {centerError,summaryAlign:getComputedStyle(filter.querySelector(".vatra-feed-filter-summary-001")).textAlign,first,second,width:innerWidth,railPosition:getComputedStyle(rail).position,adPosition:getComputedStyle(ad).position,railHeight:rect(rail).height,viewport:innerHeight};
    }finally{lane.style.minHeight=oldMin;window.scrollTo({top:start,behavior:"instant"});await settle();}
   });
   assert.ok(stickyGeometry.centerError<=2,"Filter title text itself must be centered independently of the icon: "+JSON.stringify(stickyGeometry));
   assert.equal(stickyGeometry.summaryAlign,"center","All feed filter summary labels are centered");
   if(stickyGeometry.width>950){
    assert.equal(stickyGeometry.railPosition,"sticky");
    assert.ok(stickyGeometry.second.scroll-stickyGeometry.first.scroll>=200&&Math.abs(stickyGeometry.first.rail-stickyGeometry.second.rail)<=2&&stickyGeometry.second.rail>=stickyGeometry.second.head,"Right rail remains below header on scroll: "+JSON.stringify(stickyGeometry));
    assert.ok(stickyGeometry.railHeight<=stickyGeometry.viewport-stickyGeometry.second.head,"Tall right rail fits the available viewport");
   }else assert.equal(stickyGeometry.railPosition,"static","Mobile filter must not cover the reading lane");
   if(stickyGeometry.width>1200){
    assert.equal(stickyGeometry.adPosition,"sticky");
    assert.ok(Math.abs(stickyGeometry.first.ad-stickyGeometry.second.ad)<=2&&stickyGeometry.second.ad>=stickyGeometry.second.head,"Desktop ads remain below header on scroll");
   }else assert.equal(stickyGeometry.adPosition,"static","Ads below reading lane must scroll normally");
   if(filterGeometry.viewportWidth>1200){
    assert.ok(filterGeometry.adRight+12<=filterGeometry.composeLeft&&
     filterGeometry.filterLeft>=filterGeometry.composeRight+10&&
     filterGeometry.adLeft>=0&&
     filterGeometry.right<=filterGeometry.viewportWidth&&
     Math.abs((filterGeometry.composeLeft+filterGeometry.composeRight)/2-filterGeometry.viewportWidth/2)<30,
     "Desktop Feed uses symmetric ad / centred posts / filter columns: "+JSON.stringify(filterGeometry));
   }else{
    assert.ok(filterGeometry.adTop>=filterGeometry.storyBottom-2,
     "At narrower widths ads move below the reading lane rather than squeezing posts");
   }
  }
  assert.equal(await feedProbe.locator("#feed-filter-options").isVisible(),true,
   "Feed filter choices remain visible");
  assert.equal(await feedProbe.locator("#feed-filter-toggle").count(),0);
  assert.equal(await feedProbe.locator("#feed-filter-options").isVisible(),true,
   "Feed filter choices are always visible");
  await feedProbe.locator('[data-feed-filter="friends"]').click();
  await feedProbe.waitForFunction(()=>
   document.querySelector('#feed-posts')?.getAttribute('aria-busy')==='false'&&
   document.querySelectorAll('#feed-posts .feed-post-card').length===0&&
   !document.querySelector('#feed-empty').hidden);
  assert.equal(await feedProbe.locator('[data-feed-filter="friends"]').getAttribute("aria-pressed"),"true");
  assert.equal((await feedProbe.locator("#feed-filter-summary").textContent()).trim(),
   language==="en"?"Posts from your friends":"Дописи ваших друзів");
  assert.equal(await feedProbe.locator('[data-feed-filter="all"]').getAttribute("aria-pressed"),"false");
  await feedProbe.locator('[data-feed-filter="communities"]').click();
  await feedProbe.waitForFunction(()=>
   document.querySelector('#feed-posts')?.getAttribute('aria-busy')==='false'&&
   document.querySelector('#feed-empty .feed-empty-subtitle')?.textContent.includes(
     document.documentElement.lang==='en'?'No posts from your communities yet.':'У ваших спільнотах поки немає дописів.'));
  assert.equal(await feedProbe.locator('[data-feed-filter="communities"]').getAttribute("aria-pressed"),"true");
  assert.equal((await feedProbe.locator("#feed-filter-summary").textContent()).trim(),
   language==="en"?"Posts from your communities":"Дописи ваших спільнот");
  await feedProbe.locator('[data-feed-filter="all"]').click();
  await feedProbe.waitForFunction(()=>
   document.querySelector("#feed-posts")?.getAttribute("aria-busy")==="false"&&
   document.querySelectorAll("#feed-posts .feed-post-card").length===1);
  assert.equal(await feedProbe.locator('[data-feed-filter="all"]').getAttribute("aria-pressed"),"true",
   "All Feed restores the previously visible own post after Friends/Communities filters");
  assert.equal(await feedProbe.locator(".vatra-post-owner-toggle").count(),1);
  assert.equal(await feedProbe.locator(".vatra-post-owner-panel").isVisible(),false);
  await feedProbe.locator(".vatra-post-owner-toggle").click();
  await feedProbe.locator(".vatra-post-owner-panel").waitFor({state:"visible",timeout:5000});
  assert.equal(await feedProbe.locator(".vatra-post-owner-panel").isVisible(),true);
  assert.equal(await feedProbe.locator(".feed-post-card:has(.vatra-post-owner-menu[open])").evaluate(
   el=>getComputedStyle(el).zIndex),"35",
   "Open post options must rise above subsequent animated post cards");
  assert.equal(await feedProbe.locator(".vatra-post-owner-panel .vatra-post-owner-archive-001").isVisible(),true);
  assert.equal(await feedProbe.locator(".vatra-post-owner-panel .vatra-post-owner-delete-001").isVisible(),true);
  for(const action of ["pin","edit","copy","comments"])assert.equal(await feedProbe.locator(".vatra-post-owner-panel .vatra-post-owner-"+action+"-001").isVisible(),true);
  await feedProbe.locator(".vatra-post-owner-edit-001").click();
  await feedProbe.locator(".ui-vatra-post-edit-dialog-001").waitFor({state:"visible"});
  assert.equal(await feedProbe.locator(".ui-vatra-post-edit-dialog-001 .vatra-post-composer-zone").isVisible(),true);
  assert.equal(await feedProbe.locator(".ui-vatra-post-edit-dialog-001").evaluate(el=>el.classList.contains("vatra-post-composer-dialog")),true,"Create and edit must use the same composer");
  assert.equal(await feedProbe.locator(".ui-vatra-post-edit-text-001").isVisible(),true);
  await feedProbe.locator(".vatra-post-edit-cancel-001").click();
  await feedProbe.locator(".vatra-post-owner-toggle").click();
  await feedProbe.locator(".vatra-post-owner-toggle").click();
  await feedProbe.locator(".vatra-post-owner-panel").waitFor({state:"hidden"});
  await feedProbe.locator(".vatra-post-owner-toggle").click();
  await feedProbe.locator(".feed-post-delete").click();
  assert.equal(await feedProbe.locator("#feed-delete-dialog").evaluate(el=>el.open),true);
  await feedProbe.locator("#feed-delete-cancel").click();
  assert.equal(await feedProbe.locator(".feed-post-card").count(),1,"Cancelling must not delete a post");
  await feedProbe.locator(".vatra-post-owner-toggle").click();
  await feedProbe.locator(".feed-post-delete").click();
  await feedProbe.locator("#feed-delete-confirm").click();
  await feedProbe.locator(".vatra-post-undo-001").waitFor({state:"visible"});
  await feedProbe.evaluate(()=>window.VATRA_POST_INTERACTIONS.finalizePendingPostDeletes());
  await feedProbe.waitForFunction(()=>document.querySelectorAll(".feed-post-card").length===0,null,{timeout:20000});
  await feedProbe.locator("#feed-empty").waitFor({state:"visible",timeout:4500});
  assert.equal(await feedProbe.locator("#feed-empty").isVisible(),true);
  await feedProbe.locator("#feed-search-input").fill("Новий пошук VATRA");
  await feedProbe.locator("#feed-search-input").press("Enter");
  await feedProbe.waitForFunction(()=>
   JSON.parse(localStorage.getItem("vatra.search.history.v2.member.654321")||"[]")[0]==="Новий пошук VATRA");
  assert.equal(await feedProbe.locator("#vatra-search-panel").isVisible(),true,
   "Submit persists the latest query and expands global search results");
  assert.equal(await feedProbe.locator("#vatra-search-panel").evaluate(el=>el.classList.contains("is-expanded")),true);
  await feedProbe.keyboard.press("Escape");
  assert.equal(await feedProbe.locator("#vatra-search-panel").isVisible(),false,
   "Escape closes expanded global search results");
  const mobileGeometry=await feedProbe.evaluate(()=>({
   overflow:document.documentElement.scrollWidth-innerWidth,
   culprits:[...document.querySelectorAll("body *")].map(el=>{
    const rect=el.getBoundingClientRect();
    return {tag:el.tagName.toLowerCase(),cls:String(el.className?.baseVal||el.className||"").slice(0,105),
     left:Math.round(rect.left),right:Math.round(rect.right),width:Math.round(rect.width)};
   }).filter(rect=>rect.right>innerWidth+3||rect.left< -3).slice(0,20)
  }));
  assert.ok(mobileGeometry.overflow<=3,
   "Feed must fit viewport: "+language+" "+JSON.stringify(mobileGeometry));
  assert.deepEqual(feedErrors,[],"Feed JavaScript error: "+language);
  assert.equal(await feedProbe.locator("#vatra-tour-dialog").count(),1,
   "Replaying the Vatryk tour must reuse one dialog, not create duplicates");
  assert.equal(await feedProbe.locator("#vatra-tour-dialog").isVisible(),false,
   "After closing the tutorial, the Feed must be interactive and unblocked");
  await feedProbe.close();
  const profilePage=await feedContext.newPage();
  profilePage.on("console",message=>{
   if(message.type()==="error")console.log("VATRA browser console:",message.text());
  });
  profilePage.on("pageerror",error=>console.log("VATRA browser pageerror:",error.message));
  // The public cover is a real image now; serve a deterministic pixel in mocks.
  await profilePage.route("**/storage/v1/object/public/covers/**",route=>{
   // The visitor's legacy cover is present, but its optional -original is absent.
   // The viewer must never request a square original as its primary image.
   if(/-original\.(?:jpe?g|png|webp)(?:\?|$)/.test(route.request().url()))
    return route.fulfill({status:404,contentType:"text/plain",body:"Not found"});
   return route.fulfill({status:200,contentType:"image/gif",
    body:Buffer.from("R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=","base64")});
  });
  // New canonical Storage buckets start empty. Supply the sample uploaded
  // avatar locally instead of depending on legacy objects in Supabase.
  await profilePage.route("**/storage/v1/object/public/avatars/**",route=>route.fulfill({
   status:200,contentType:"image/png",headers:{"access-control-allow-origin":"*"},body:onePixelPng
  }));
  if(language==="uk")await profilePage.setViewportSize({width:1366,height:844});
  await profilePage.addInitScript(lang=>localStorage.setItem("vatra-language",lang),language);
  await profilePage.goto(base+"profile",{waitUntil:"domcontentloaded"});
  assert.equal(await profilePage.locator(".vatra-route-skeleton").count(),1,
   "The profile must have a structural skeleton instead of the VATRA loading logo");
  await profilePage.locator("#profile-app").waitFor({state:"visible",timeout:14000});
  await profilePage.waitForTimeout(900);
  await profilePage.waitForFunction(()=>window.__vatraFriendLimitCalls?.includes(4)&&
   window.__vatraGiftLimitCalls?.includes(3),null,{timeout:12000});
  assert.equal(await profilePage.evaluate(()=>window.__vatraFriendLimitCalls.includes(300)),false,
   "Opening a profile must not fetch 300 friendships without opening the Friends tab");

  // Real browser smoke for VATRA albums: archive opens independently before the photo tab.
  await profilePage.locator("#profile-archive-toggle").click();
  assert.equal(await profilePage.locator("#profile-archive-menu [data-profile-archive]").count(),3);
  await profilePage.locator('[data-profile-archive="archive-photos"]').click();
  await profilePage.locator("#profile-archive-photos-section .vatra-album-archive-pane-001").waitFor({state:"visible"});
  assert.equal(await profilePage.locator("#profile-photos-section").isVisible(),false);
  assert.equal(await profilePage.locator("#profile-archive-toggle").evaluate(el=>el.classList.contains("social-profile-tab-active")),true);
   assert.ok(await profilePage.locator("#profile-archive-toggle").evaluate(el=>Math.abs(el.getBoundingClientRect().bottom-el.closest(".social-profile-tabs").getBoundingClientRect().bottom)<2),"Archive active underline must align with the tab row bottom");
  await profilePage.locator("#profile-tab-photos").click();
  assert.equal(await profilePage.locator("#profile-archive-photos-section").isVisible(),false);
  await profilePage.locator(".ui-vatra-albums-controls-001").waitFor({state:"visible"});
  assert.equal(await profilePage.locator(".vatra-albums-tab-001").count(),2,"Photos must only contain Photos and Albums tabs");
  await profilePage.locator(".vatra-albums-tab-001").nth(1).click();
  await profilePage.locator(".vatra-albums-card-001").first().waitFor({state:"visible",timeout:6000});
  assert.equal(await profilePage.locator(".vatra-albums-card-001").count(),1,"Only the real album must appear, not the avatar collection");
  assert.equal(await profilePage.locator(".vatra-albums-card-title-001").first().textContent(),"Album fixture");
  await profilePage.locator(".ui-vatra-albums-cover-image-001").scrollIntoViewIfNeeded();
  await profilePage.waitForFunction(()=>{const img=document.querySelector(".ui-vatra-albums-cover-image-001");return img?.complete&&img.naturalWidth>0&&img.src.includes("/albums/11111111-1111-4111-8111-111111111111/latest.jpg");},null,{timeout:12000});
  const albumCreate=profilePage.locator(".ui-vatra-albums-controls-001 .vatra-albums-primary-001");
  assert.equal(await albumCreate.isVisible(),true,"Only profile owners can create photo albums");
  await albumCreate.click();
  assert.equal(await profilePage.locator(".ui-vatra-albums-dialog-001").evaluate(el=>el.open),true);
  assert.equal(await profilePage.locator(".ui-vatra-albums-visibility-select-001 option").count(),3,
   "Album privacy must support public, friends and private");
  assert.equal(await profilePage.locator(".ui-vatra-albums-comments-select-001 option").count(),3,
   "Album discussions must support viewer permissions");
  assert.equal(await profilePage.locator(".ui-vatra-albums-check-001").count(),0,"No redundant photo display checkbox");
  const privacyTrigger=profilePage.locator(".vatra-select-trigger-vatra-album-visibility");
  await privacyTrigger.waitFor({state:"visible"});
  await privacyTrigger.click();
  await profilePage.locator('.ui-select-options-vatra-album-visibility [data-value="friends"]').click();
  assert.equal(await profilePage.locator(".ui-vatra-albums-visibility-select-001").inputValue(),"friends");
  await profilePage.locator(".ui-vatra-albums-title-input-001").fill("Моменти VATRA");
  await profilePage.locator(".ui-vatra-albums-dialog-actions-001 .vatra-albums-secondary-001").click();
  assert.equal(await profilePage.locator(".ui-vatra-albums-dialog-001").evaluate(el=>el.open),false,
   "Cancel dismisses the album editor without creating an album");
  await profilePage.locator("#profile-tab-posts").click();

  assert.equal(await profilePage.evaluate(()=>window.__vatraGiftLimitCalls.includes(100)),false,
   "Opening a profile must not fetch 100 gifts without opening the Gifts tab");
  await profilePage.evaluate(()=>window.VATRA_PROFILE_SHOW_FRIENDS?.());
  await profilePage.waitForFunction(()=>window.__vatraFriendLimitCalls.includes(300));
  await profilePage.evaluate(()=>window.VATRA_PROFILE_SHOW_GIFTS?.());
  await profilePage.waitForFunction(()=>window.__vatraGiftLimitCalls.includes(100));
  await profilePage.evaluate(()=>{window.VATRA_PROFILE_SHOW_FRIENDS?.();window.VATRA_PROFILE_SHOW_GIFTS?.();});
  assert.deepEqual(await profilePage.evaluate(()=>({
   friends:window.__vatraFriendLimitCalls.filter(n=>n===300).length,
   gifts:window.__vatraGiftLimitCalls.filter(n=>n===100).length
  })),{friends:1,gifts:1},"Each full profile list should be fetched once and reused");
  console.log("VATRA profile boot diagnostic",JSON.stringify(await profilePage.evaluate(()=>({
   ready:document.body.dataset.authReady,loader:document.querySelector("#profile-loading")?.dataset,
   loadingCopy:document.querySelector("#profile-loading .vatra-auth-loading-caption")?.textContent,
   coverHidden:document.querySelector("#profile-cover-view")?.hidden,
   coverSrc:document.querySelector("#profile-cover-photo")?.src,
   coverLoaded:document.querySelector("#profile-cover-photo")?.complete,
   currentUrl:location.href,heading:document.querySelector("#profile-heading")?.textContent
  }))));
  await profilePage.locator("#profile-cover-view").waitFor({state:"visible",timeout:14000});
  await profilePage.locator("#profile-cover-view").waitFor({state:"visible",timeout:14000});
  // Both the owner's and a friend's legacy square source must open as the
  // same 2000:580 banner; the shared avatar viewer is never activated.
  assert.equal(await profilePage.locator("#profile-cover-view").isVisible(),true);
  await profilePage.locator("#profile-cover-view").evaluate(el=>el.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"}));
  const profileBeforeCover=await profilePage.evaluate(()=>({
   cover:document.querySelector("#profile-cover-photo").getBoundingClientRect().toJSON(),
   avatar:document.querySelector("#profile-avatar-wrap").getBoundingClientRect().toJSON(),
   name:document.querySelector("#profile-heading").getBoundingClientRect().toJSON()
  }));
  assert.equal(await profilePage.locator('script[data-vatra-lazy-script*="profile-cover-viewer.js"]').count(),0,
   "Cover viewer must not download until the cover is clicked");
  await profilePage.locator("#profile-cover-view").click({position:{x:80,y:80}});
  await profilePage.locator("#profile-cover-viewer").waitFor({state:"visible",timeout:8000});
  assert.equal(await profilePage.locator('script[data-vatra-lazy-script*="profile-cover-viewer.js"]').count(),1,
   "Opening cover viewer must download its implementation once");
  assert.equal(await profilePage.locator("#profile-cover-viewer").evaluate(el=>el.open),true);
  assert.equal(await profilePage.locator("#profile-media-viewer").evaluate(el=>el.open),false,
   "Opening a cover must not activate the avatar photo dialog");
  const transitionState=await profilePage.evaluate(()=>{
   const modal=document.querySelector("#profile-cover-viewer");
   const stage=document.querySelector("#profile-cover-viewer-stage");
   const flight=modal.querySelector(".ui-profile-cover-flight-001");
   return {ready:modal.classList.contains("is-ready"),flight:!!flight,
    flightSource:flight?.currentSrc||flight?.src,
    source:document.querySelector("#profile-cover-photo").currentSrc,
    stageVisibility:getComputedStyle(stage).visibility,
    stageOpacity:getComputedStyle(stage).opacity};
  });
  if(!transitionState.ready){
   assert.equal(transitionState.flight,true,
    "The exact displayed cover must stay visible while the zoom runs or the image decodes");
   assert.equal(transitionState.flightSource,transitionState.source,
    "Never animate a stale avatar or different cover source");
   assert.equal(transitionState.stageVisibility,"hidden",
    "The destination image must not overlap the flying thumbnail mid-animation");
   assert.equal(transitionState.stageOpacity,"0",
    "Do not crossfade two photos during opening");
  }
  await profilePage.locator("#profile-cover-viewer.is-ready").waitFor({state:"visible",timeout:8000});
  await profilePage.waitForFunction(()=>
   !document.querySelector("#profile-cover-viewer .ui-profile-cover-flight-001"));
  const coverLayout=await profilePage.evaluate(()=>{
   const modal=document.querySelector("#profile-cover-viewer");
   const stage=document.querySelector("#profile-cover-viewer-stage");
   const image=document.querySelector("#profile-cover-viewer-image");
   const cover=document.querySelector("#profile-cover-photo");
   const avatar=document.querySelector("#profile-avatar-wrap").getBoundingClientRect();
   const name=document.querySelector("#profile-heading").getBoundingClientRect();
   const rect=stage.getBoundingClientRect();
   return {
    modalWidth:modal.getBoundingClientRect().width,
    backdrop:getComputedStyle(modal,"::backdrop").backgroundColor,
     backdropBlur:getComputedStyle(modal,"::backdrop").backdropFilter,
     modalAnimation:getComputedStyle(modal).animationName,
    dialogBackground:getComputedStyle(modal).backgroundColor,
    stageVisibility:getComputedStyle(stage).visibility,
    aspect:rect.width/rect.height,
    centeredX:Math.abs(rect.left-(innerWidth-rect.width)/2),
    centeredY:Math.abs(rect.top-(innerHeight-rect.height)/2),
    width:rect.width,
    source:image.currentSrc||image.src,profileCover:cover.currentSrc||cover.src,
    fit:getComputedStyle(image).objectFit,
    avatarX:avatar.x,avatarY:avatar.y,nameX:name.x,nameY:name.y,
    originalAbsent:!document.querySelector("#profile-cover-viewer-original")
   };
  });
  assert.equal(coverLayout.source,coverLayout.profileCover,
   "Cover stays on the exact visible banner image; it must never switch to an avatar or original");
  assert.equal(coverLayout.fit,"contain",
   "Legacy square uploads must remain uncropped and preserve their natural aspect ratio in the viewer");
  assert.ok(Math.abs(coverLayout.aspect-2000/580)<.02&&
   coverLayout.centeredX<=3&&coverLayout.centeredY<=3&&coverLayout.width<=1122,
   "Expanded cover must keep its 2000:580 ratio and remain centered: "+JSON.stringify(coverLayout));
  assert.equal(coverLayout.backdrop,"rgba(15, 24, 44, 0.48)",
   "Cover viewer must share the standard VATRA modal dimming");
  assert.equal(coverLayout.backdropBlur,"blur(3px)","Cover viewer must share the standard VATRA modal blur");
  assert.equal(coverLayout.modalAnimation,"none","The fullscreen cover shell must stay fixed; only the photo and backdrop may animate");
  assert.equal(coverLayout.dialogBackground,"rgb(17, 20, 25)",
   "Expanded cover must use the same solid VATRA graphite background as other photos");
  assert.equal(coverLayout.stageVisibility,"visible",
   "The final photo must appear fully opaque after its decode completes");
  assert.equal(coverLayout.originalAbsent,true,
   "Cover viewer must not expose an original link");
  assert.ok(Math.abs(coverLayout.avatarX-profileBeforeCover.avatar.x)<2&&
   Math.abs(coverLayout.avatarY-profileBeforeCover.avatar.y)<2&&
   Math.abs(coverLayout.nameX-profileBeforeCover.name.x)<2&&
   Math.abs(coverLayout.nameY-profileBeforeCover.name.y)<2,
   "Avatar and profile heading must not jump when opening the cover: "+JSON.stringify({before:profileBeforeCover,after:{avatarX:coverLayout.avatarX,avatarY:coverLayout.avatarY,nameX:coverLayout.nameX,nameY:coverLayout.nameY}}));
  await profilePage.locator("#profile-cover-viewer-close").click();
  assert.equal(await profilePage.locator("#profile-cover-viewer").evaluate(el=>el.open),false);
  const storyAvatar=profilePage.locator("#profile-avatar-wrap");
  assert.equal(await storyAvatar.evaluate(el=>el.classList.contains("has-active-story")),true,
   "Only a visible active story should create a colored avatar ring");
  const activeRing=await storyAvatar.evaluate(el=>({
   kind:el.getAttribute("data-vatra-ring-kind"),
   gradient:getComputedStyle(el,"::before").backgroundImage,
   inset:getComputedStyle(el,"::before").top,
   border:getComputedStyle(el.querySelector("#profile-avatar")).borderTopColor
  }));
  assert.equal(activeRing.inset,"-3px","Active story uses the reduced three-pixel outer rim");
  assert.equal(await profilePage.locator("#profile-visitor-story").count(),0,"No separate visitor story badge");
  assert.equal(activeRing.kind,null,
   "A member with an uploaded photo must never be treated as a system portrait");
  assert.ok(activeRing.gradient.includes("conic-gradient")&&
   activeRing.border==="rgb(255, 255, 255)",
   "Only real avatars with a story get the colored story gradient");
  await profilePage.locator("#profile-avatar-plus").hover();
  await profilePage.locator("#profile-avatar-menu").waitFor({state:"visible"});
  assert.equal(await profilePage.locator("#profile-avatar-story").isVisible(),true);
  assert.equal(await profilePage.locator("#profile-avatar-photo").isVisible(),false,"Owner opens their avatar directly");
  const avatarLayers=await profilePage.evaluate(()=>({avatar:Number(getComputedStyle(document.querySelector("#profile-avatar-wrap")).zIndex),header:Number(getComputedStyle(document.querySelector(".feed-header")).zIndex)}));
  assert.ok(avatarLayers.avatar<avatarLayers.header,"Opening the avatar menu must never lift the avatar above the sticky header");
  for(const panel of ["photos","videos","clips","communities","saved","archive-stories","archive-posts","archive-photos"])
   assert.equal(await profilePage.locator('[data-profile-panel="'+panel+'"] > h2').count(),0,"Profile tabs must not duplicate their headings");
  const avatarMenuRect=await profilePage.locator("#profile-avatar-menu").boundingBox();
  assert.ok(avatarMenuRect&&avatarMenuRect.width>=200,
   "Avatar hover actions must not be clipped by the profile card");
  const viewport=profilePage.viewportSize();assert.ok(avatarMenuRect.x>=0&&avatarMenuRect.y>=0&&avatarMenuRect.x+avatarMenuRect.width<=viewport.width+1&&avatarMenuRect.y+avatarMenuRect.height<=viewport.height+1,"Avatar menu must fit in the viewport");
  for(const name of ["story-views.js","story-view-progress.js","story-reactions.js"])
   assert.equal(await profilePage.locator('script[data-vatra-lazy-script*="'+name+'"]').count(),0,"Live story runtime must not load before the first open");
  await profilePage.locator("#profile-avatar-story").click();
  await profilePage.locator("#profile-story-viewer").waitFor({state:"visible",timeout:15000});
  for(const name of ["story-views.js","story-view-progress.js","story-reactions.js"])
   assert.equal(await profilePage.locator('script[data-vatra-lazy-script*="'+name+'"]').count(),1,"Live story runtime loads exactly once on demand");
  assert.equal(await profilePage.locator("#profile-story-viewer").evaluate(el=>el.open),true);
  assert.equal(await profilePage.locator("#profile-story-viewer").evaluate(el=>getComputedStyle(el).colorScheme),"light","Story viewer chrome must remain light");
  assert.equal((await profilePage.locator("#profile-story-viewer-text").textContent()).trim(),
   "Моя тестова історія");
  assert.equal(await profilePage.locator("#profile-story-viewer-close svg").count(),1);
  assert.equal(await profilePage.locator("#profile-story-viewer progress").isVisible(),true,"Active story has a real progress track");
  await profilePage.locator("#profile-story-viewer .vatra-story-progress-pause-001").click();
  assert.equal(await profilePage.locator("#profile-story-viewer .vatra-story-progress-pause-001").getAttribute("aria-pressed"),"true");
  const viewerStage=await profilePage.locator("#profile-story-viewer .ui-vatra-story-view-stage-001").boundingBox();
  const viewerHeader=await profilePage.locator("#profile-story-viewer .ui-vatra-story-view-header-001").boundingBox();
  assert.ok(viewerHeader.y>=viewerStage.y&&viewerHeader.y+viewerHeader.height<=viewerStage.y+viewerStage.height,"Viewer identity must be over the story card");
  assert.equal(await profilePage.locator("#profile-story-viewer .vatra-story-view-avatar-001").count(),1);

  assert.ok(Math.abs(viewerStage.width/viewerStage.height-9/16)<.02,"Story viewer has a vertical 9:16 stage");
  const fullStory=await profilePage.locator("#profile-story-viewer").boundingBox();
  const storyViewport=profilePage.viewportSize();
  assert.ok(fullStory&&Math.abs(fullStory.x)<1&&Math.abs(fullStory.y)<1&&Math.abs(fullStory.width-storyViewport.width)<2&&Math.abs(fullStory.height-storyViewport.height)<2,"Story viewer fills the viewport");
  assert.ok(viewerStage.x>=0&&viewerStage.y>=0&&viewerStage.x+viewerStage.width<=storyViewport.width+1&&viewerStage.y+viewerStage.height<=storyViewport.height+1,"Story media stays inside the fullscreen viewer");
  await profilePage.locator("#profile-story-viewer-close").click();
  assert.equal(await profilePage.locator('script[data-vatra-lazy-script*="profile-avatar-comment-row.js"]').count(),0,
   "Avatar comment cards must not load during initial profile render");
  await profilePage.locator("#profile-avatar-plus").hover();
  await profilePage.locator("#profile-avatar-trigger").click();
  assert.equal(await profilePage.locator("#profile-media-viewer").evaluate(el=>el.open),true);
  await profilePage.locator("#profile-photo-owner .vatra-verified-badge").waitFor({state:"visible",timeout:6000});
  const passiveBadge=profilePage.locator("#profile-photo-owner .vatra-verified-badge");
  assert.equal(await passiveBadge.getAttribute("role"),"img");
  assert.equal(await passiveBadge.getAttribute("tabindex"),null);
  await passiveBadge.hover();
  assert.equal(await profilePage.locator("#vatra-verified-tooltip").count(),0,"Photo verification badge must not display a tooltip");
  const badgePolicy=await profilePage.evaluate(async()=>{
   const client={from(){return {select(){return {in:async()=>({data:[{vatra_id:"987654321"}],error:null})};}};}};
   const root=document.createElement("section");root.className="profile-identity";
   const profileName=document.createElement("h2");profileName.className="profile-name";profileName.textContent="Profile";
   const postName=document.createElement("a");postName.className="feed-post-name";postName.textContent="Post";
   root.style.cssText="position:fixed;inset:24px auto auto 24px;display:block;width:260px;height:auto;z-index:100";
   profileName.style.cssText="display:flex;align-items:center;position:static;visibility:visible";
   postName.style.cssText="display:flex;align-items:center;position:static;visibility:visible";
   root.append(profileName,postName);document.querySelector("#profile-media-viewer").append(root);
   await window.VATRA_VERIFIED.attach(client,profileName,"987654321");
   await window.VATRA_VERIFIED.attach(client,postName,"987654321");
   const interactive=profileName.querySelector(".vatra-verified-badge"),passive=postName.querySelector(".vatra-verified-badge");
   if(!interactive||!passive){root.remove();return null;}
   passive.dispatchEvent(new PointerEvent("pointerenter",{pointerType:"mouse"}));
   const postTip=!!document.querySelector("#vatra-verified-tooltip");
   interactive.dispatchEvent(new PointerEvent("pointerenter",{pointerType:"mouse"}));
   const profileTip=!!document.querySelector("#vatra-verified-tooltip");
   interactive.dispatchEvent(new PointerEvent("pointerleave",{pointerType:"mouse"}));
   const result={postTip,profileTip,postRole:passive.getAttribute("role"),profileRole:interactive.getAttribute("role")};
   root.remove();return result;
  });
  assert.deepEqual(badgePolicy,{postTip:false,profileTip:true,postRole:"img",profileRole:"button"});
  assert.equal(await profilePage.locator("#profile-photo-owner .vatra-verified-badge").count(),1,
   "Verified profile must show the existing badge inside the avatar photo sidebar");
  await profilePage.waitForFunction(()=>
   document.querySelector("#profile-photo-comments")?.getAttribute("aria-busy")==="false",
   null,{timeout:8000});
  const renderedAvatarComments=await profilePage.locator("#profile-photo-comments [data-comment-id]").count();
  assert.equal(await profilePage.locator('script[data-vatra-lazy-script*="profile-avatar-comment-row.js"]').count(),
   renderedAvatarComments>0?1:0,
   "Avatar comment card code must load only when there are comments to display");
  const avatarSidebar=await profilePage.evaluate(()=>{
   const header=document.querySelector(".profile-photo-info"),
    avatar=document.querySelector("#profile-photo-owner-avatar"),
    copy=document.querySelector(".ui-profile-photo-owner-copy-001"),
    actions=document.querySelector(".profile-photo-actions"),
    composer=document.querySelector(".profile-photo-comment-form"),
    close=document.querySelector("#profile-media-viewer-close");
   const bound=el=>el.getBoundingClientRect();
   return {headerHeight:bound(header).height,actionHeight:bound(actions).height,
    formHeight:bound(composer).height,avatarWidth:bound(avatar).width,
    avatarNameGap:bound(copy).left-bound(avatar).right,closeX:bound(close).left-bound(close.closest("dialog")).left,closeY:bound(close).top-bound(close.closest("dialog")).top};
  });
  assert.ok(Math.abs(avatarSidebar.headerHeight-89)<=2&&
   Math.abs(avatarSidebar.actionHeight-62)<=2&&
   Math.abs(avatarSidebar.formHeight-84)<=3&&
   Math.abs(avatarSidebar.avatarWidth-50)<=1&&
   Math.abs(avatarSidebar.avatarNameGap-11)<=2&&
   Math.abs(avatarSidebar.closeX-18)<=2&&Math.abs(avatarSidebar.closeY-18)<=2,
   "Avatar viewer must share exact sidebar spacing and close-button geometry with posts: "+JSON.stringify(avatarSidebar));
  assert.ok(/\/avatars\/654321\/avatar\/test-profile(?:-original)?\.webp/.test(await profilePage.locator("#profile-media-viewer-image").getAttribute("src")));
  await profilePage.locator("#profile-photo-content").hover();
  await profilePage.locator("#profile-avatar-next").waitFor({state:"visible"});
  await profilePage.waitForFunction(()=>getComputedStyle(document.querySelector("#profile-avatar-next")).pointerEvents==="auto");
  await profilePage.locator("#profile-avatar-next").click();
  assert.ok(/\/avatars\/654321\/avatar\/previous-profile(?:-original)?\.webp/.test(await profilePage.locator("#profile-media-viewer-image").getAttribute("src")));
  assert.equal(await profilePage.locator("#profile-avatar-gallery-count").textContent(),
   (language==="en"?"Profile photo":"Фотографія профілю"),
   "Own photo captions should have no repeated name or decorative separator");
  await profilePage.waitForFunction(()=>{const photo=document.querySelector("#profile-media-viewer-image");return photo?.complete&&photo.naturalWidth>0;});
  const fullscreenAvatar=await profilePage.evaluate(()=>{
   const dialog=document.querySelector("#profile-media-viewer"),rect=dialog.getBoundingClientRect();
   return {w:rect.width,h:rect.height,vw:innerWidth,vh:innerHeight,x:rect.left,y:rect.top};
  });
  assert.ok(Math.abs(fullscreenAvatar.w-fullscreenAvatar.vw)<=2&&Math.abs(fullscreenAvatar.h-fullscreenAvatar.vh)<=2&&Math.abs(fullscreenAvatar.x)<=2&&Math.abs(fullscreenAvatar.y)<=2,
   "Photo viewer must fill the entire viewport regardless of image aspect ratio: "+JSON.stringify(fullscreenAvatar));
  assert.equal(await profilePage.locator("#profile-photo-footer-tag").count(),0,
   "Person tagging was removed from the photo viewer altogether");
  assert.equal(await profilePage.locator("#profile-photo-report").isVisible(),false,
   "Members cannot report their own avatar photo");
  assert.ok(await profilePage.locator("#profile-photo-footer-download").isVisible(),"Download is a direct owner action");
  assert.ok(await profilePage.locator("#profile-photo-footer-more").isVisible(),"Owner retains More");
  await profilePage.locator("#profile-photo-footer-more").click();
  assert.equal(await profilePage.locator("#profile-photo-footer-more").getAttribute("aria-expanded"),"true","More must open on click");
  await profilePage.locator("#profile-photo-footer-edit").waitFor({state:"visible",timeout:5000});
  await profilePage.locator("#profile-photo-original").waitFor({state:"visible",timeout:5000});
  assert.ok(await profilePage.locator("#profile-photo-footer-edit").isVisible(),"Photo editor is in More");
  assert.ok(await profilePage.locator("#profile-photo-original").isVisible(),"Original is in More");
  await profilePage.locator("#profile-photo-footer-more").click();
  assert.equal(await profilePage.locator("#profile-photo-footer-more").getAttribute("aria-expanded"),"false");
  assert.equal(await profilePage.locator("#profile-media-viewer-image").evaluate(el=>getComputedStyle(el).objectFit),"contain",
   "Portrait and landscape profile photos must preserve their aspect ratio");
  const arrowLayout=await profilePage.evaluate(()=>{
   const left=document.querySelector("#profile-avatar-prev"),right=document.querySelector("#profile-avatar-next");
   const photo=document.querySelector("#profile-photo-canvas");
   const parent=document.querySelector("#profile-photo-content");
   return {left:left.getBoundingClientRect().toJSON(),right:right.getBoundingClientRect().toJSON(),
    photo:photo.getBoundingClientRect().toJSON(),parent:parent.getBoundingClientRect().toJSON(),
    leftParent:left.parentElement.id,rightParent:right.parentElement.id,
    background:getComputedStyle(parent).backgroundColor,
    matte:getComputedStyle(parent,"::before").content,
    leftRadius:getComputedStyle(left).borderRadius};
  });
  assert.equal(arrowLayout.leftParent,"profile-photo-content");
  assert.equal(arrowLayout.rightParent,"profile-photo-content");
  assert.ok(arrowLayout.left.left>=arrowLayout.parent.left-2&&arrowLayout.right.right<=arrowLayout.parent.right+2&&
   arrowLayout.left.right<arrowLayout.right.left,
   "Navigation arrows remain aligned inside opposite edges of the photo surface: "+
   JSON.stringify(arrowLayout));
  assert.equal(arrowLayout.background,"rgb(17, 20, 25)",
   "WebP avatar must use the neutral dark photo surface");
  assert.equal(arrowLayout.matte,"none","Avatar photos must not display a blurred duplicate");
  assert.ok(!arrowLayout.leftRadius.includes("50%"),
   "Navigation must use unframed chevrons, not round floating buttons");
  await profilePage.locator("#profile-avatar-gallery-delete").click();
  assert.equal(await profilePage.locator("#profile-confirm-dialog").evaluate(el=>el.open),true);
  const confirmationGeometry=await profilePage.evaluate(()=>{
   const classes=[["profile-confirm-dialog","profile-confirm-actions"],["feed-delete-dialog","feed-delete-actions"],
    ["ui-vatra-albums-confirm-001","ui-vatra-albums-confirm-actions-001"],["ui-vatra-story-discard-dialog-001","ui-vatra-story-discard-actions-001"],
    ["ui-vatra-section-confirm-001","ui-vatra-market-controls-001"],["saved-remove-dialog","saved-remove-actions"]];
   return classes.map(([dialogClass,actionsClass])=>{
    const d=document.createElement("dialog");d.className=dialogClass;d.style.animation="none";
    const actions=document.createElement("div");actions.className=actionsClass;
    for(const label of ["Скасувати","Підтвердити дію з довгою назвою"]){const button=document.createElement("button");button.type="button";button.textContent=label;actions.append(button);}
    d.append(actions);document.body.append(d);d.showModal();
    const buttons=[...actions.children].map(b=>{const r=b.getBoundingClientRect(),c=getComputedStyle(b);return {width:r.width,height:r.height,top:r.top,radius:c.borderRadius,border:c.borderTopWidth,background:c.backgroundColor,font:c.fontWeight};});
    d.close();d.remove();return {dialogClass,buttons};
   });
  });
  for(const {dialogClass,buttons:[cancel,accept]} of confirmationGeometry){
   assert.ok(Math.abs(cancel.width-accept.width)<=1&&Math.abs(cancel.height-accept.height)<=1&&Math.abs(cancel.top-accept.top)<=1,
    dialogClass+": equal outer button geometry "+JSON.stringify([cancel,accept]));
   assert.equal(cancel.radius,accept.radius);assert.equal(cancel.radius,"999px");assert.equal(cancel.border,accept.border);
   assert.equal(cancel.font,accept.font);assert.equal(cancel.background,"rgb(255, 255, 255)");
  }

  await profilePage.locator("#profile-confirm-accept").click();
  await profilePage.locator("#profile-photo-deleted-notice").waitFor({state:"visible",timeout:6000});
  assert.equal((await profilePage.locator("#profile-photo-deleted-message").textContent()).trim(),
   language==="en"?"Photo deleted.":"Фотографію видалено.");
  assert.equal(await profilePage.locator("#profile-media-viewer").evaluate(el=>el.open),true,
   "Deleting a gallery photo must keep the viewer open for recovery");
  assert.ok((await profilePage.locator("#profile-media-viewer-image").getAttribute("src")).startsWith("blob:"),
   "The photo stays visible from a safe temporary backup after server deletion");
  assert.equal(await profilePage.evaluate(()=>window.__vatraAvatarRemovedPaths.includes(
   "654321/avatar/previous-profile.webp")),true);
  await profilePage.locator("#profile-photo-restore").click();
  assert.equal(await profilePage.locator("#profile-photo-deleted-notice").isVisible(),false);
  assert.ok(await profilePage.evaluate(()=>
   window.__vatraAvatarRestoredPaths.includes("654321/avatar/previous-profile.webp")),
   "Restore must actually re-upload the deleted photo, not merely remove the notice");
  await profilePage.waitForFunction(()=>
   /\/avatars\/654321\/avatar\/previous-profile(?:-original)?\.webp/.test(
    document.querySelector("#profile-media-viewer-image")?.getAttribute("src")||""),null,{timeout:7000});
  assert.ok(/\/avatars\/654321\/avatar\/previous-profile(?:-original)?\.webp/.test(
   await profilePage.locator("#profile-media-viewer-image").getAttribute("src")),
   "Restore must return to the same gallery photo after the profile refresh completes");

  assert.equal(await profilePage.locator("#profile-avatar-engagement").isVisible(),true,"Historical avatars retain their own engagement panel");
  assert.equal(await profilePage.locator("#profile-media-viewer .vatra-media-description-001").count(),0,"Historical avatars have no description editor");
  assert.equal(await profilePage.locator("#profile-media-viewer-heading").isVisible(),false,"Avatar gallery has no redundant heading");
  await profilePage.keyboard.press("ArrowLeft");
  assert.ok(/\/avatars\/654321\/avatar\/test-profile(?:-original)?\.webp/.test(await profilePage.locator("#profile-media-viewer-image").getAttribute("src")));
  assert.equal(await profilePage.locator("#profile-media-viewer .vatra-media-description-001").count(),0,"Current avatar has no description editor");
  await profilePage.keyboard.press("Escape");
  assert.equal(await profilePage.locator("#profile-media-viewer").evaluate(el=>el.open),false,
   "Escape should close the fullscreen avatar viewer");
  // After viewing avatars, the next cover opening must still contain only
  // the cover photo: never reuse a stale avatar frame from the shared gallery.
  await profilePage.locator("#profile-cover-view").click({position:{x:80,y:80}});
  await profilePage.locator("#profile-cover-viewer").waitFor({state:"visible",timeout:8000});
  assert.equal(await profilePage.locator('script[data-vatra-lazy-script*="profile-cover-viewer.js"]').count(),1,
   "Reopening cover viewer must not duplicate its script or handlers");
  assert.equal(await profilePage.locator("#profile-cover-viewer").evaluate(el=>el.open),true);
  assert.equal(await profilePage.locator("#profile-media-viewer").evaluate(el=>el.open),false);
  assert.equal(await profilePage.locator("#profile-cover-viewer-image").evaluate(el=>el.src),
   await profilePage.locator("#profile-cover-photo").evaluate(el=>el.src));
  await profilePage.keyboard.press("Escape");
  assert.equal(await profilePage.locator("#profile-cover-viewer").evaluate(el=>el.open),false);
  await profilePage.locator("#profile-cover-image").hover();
  await profilePage.waitForFunction(()=>getComputedStyle(document.querySelector("#profile-cover-change")).opacity==="1");
  await profilePage.locator("#profile-cover-change").hover();
  await profilePage.locator("#profile-owner-media-menu [data-action=trash]").click();
  await profilePage.locator("#profile-confirm-dialog").waitFor({state:"visible"});
  const coverDeleteButtons=await profilePage.locator(".profile-confirm-actions").evaluate(el=>[...el.querySelectorAll("button")].map(b=>({w:b.offsetWidth,h:b.offsetHeight,radius:getComputedStyle(b).borderRadius})));
  assert.deepEqual(coverDeleteButtons[0],coverDeleteButtons[1],"Actual cover deletion buttons must have equal geometry");
  await profilePage.locator("#profile-confirm-cancel").click();
  assert.equal(await profilePage.locator("#profile-confirm-dialog").isVisible(),false);
  assert.equal(await profilePage.locator("#profile-cover-photo").isVisible(),true,"Cancellation must preserve the existing cover");

  await profilePage.locator("#profile-avatar-plus").hover();
  assert.equal(await profilePage.locator("#profile-avatar-story-delete").isVisible(),false,
   "Story deletion belongs in the story viewer");
  assert.deepEqual(await profilePage.locator("#profile-avatar-menu button:not([hidden])").evaluateAll(nodes=>nodes.map(el=>el.id)),["profile-add-story","profile-avatar-story","profile-avatar-change","profile-avatar-area","profile-avatar-remove"],"Owner menu follows the active story action order");
  await profilePage.locator("#profile-avatar-story").click();
  await profilePage.locator("#profile-story-viewer").waitFor({state:"visible",timeout:15000});
  assert.equal(await profilePage.locator("#profile-story-viewer-delete").isVisible(),false,"Owner actions start closed");
  await profilePage.locator("#profile-story-viewer-menu-toggle").click();
  assert.equal(await profilePage.locator("#profile-story-viewer-delete").isVisible(),true,"Owner can delete from the viewer action menu");
  await profilePage.keyboard.press("Escape");
  assert.equal(await profilePage.locator("#profile-story-viewer").evaluate(el=>el.open),true,"Escape dismisses actions before the viewer");
  assert.equal(await profilePage.locator("#profile-story-viewer-delete").isVisible(),false);
  await profilePage.locator("#profile-story-viewer-menu-toggle").click();
  await profilePage.locator("#profile-story-viewer-delete").click();
  assert.equal(await profilePage.locator("#profile-confirm-dialog").isVisible(),true,
   "Story deletion must use VATRA's styled confirmation instead of a browser alert");
  await profilePage.locator("#profile-confirm-accept").click();
  await profilePage.waitForFunction(()=>!document.querySelector("#profile-avatar-wrap").classList.contains("has-active-story"));
  assert.equal(await profilePage.locator("#profile-avatar-story-delete").isVisible(),false,
   "Deleting a story must immediately remove its menu action and ring");
  const ownRingAfterStory=await storyAvatar.evaluate(el=>({
   kind:el.getAttribute("data-vatra-ring-kind"),
   background:getComputedStyle(el,"::before").backgroundColor,
   image:getComputedStyle(el,"::before").backgroundImage,
   inset:getComputedStyle(el,"::before").top,
   border:getComputedStyle(el.querySelector("#profile-avatar")).borderTopColor
  }));
  assert.equal(ownRingAfterStory.inset,activeRing.inset,"Story activation must not change the rim geometry");
  assert.ok(ownRingAfterStory.kind===null&&
   ownRingAfterStory.background==="rgb(255, 255, 255)"&&
   ownRingAfterStory.image==="none"&&
   ownRingAfterStory.border==="rgb(255, 255, 255)",
   "Member's uploaded photo without a story must have a white ring");
  const profileCoverGap=await profilePage.evaluate(()=>{
   const header=document.querySelector(".feed-header").getBoundingClientRect();
   const cover=document.querySelector(".profile-cover").getBoundingClientRect();
   return cover.top+window.scrollY-header.bottom;
  });
  assert.ok(Math.abs(profileCoverGap)<=2,
   "Member cover must begin directly below the header without a top gap: "+profileCoverGap);
  await profilePage.waitForFunction(()=>document.querySelector("#profile-cover-image")?.classList.contains("has-photo"));
  const coverArtwork=await profilePage.evaluate(()=>{
   const cover=document.querySelector("#profile-cover-image");
   const photo=document.querySelector("#profile-cover-photo");
   const motif=cover.querySelector(".profile-cover-motif");
   const label=cover.querySelector(".profile-cover-signature");
   return {
    before:getComputedStyle(cover,"::before").display,
    after:getComputedStyle(cover,"::after").display,
    motif:getComputedStyle(motif).display,
    signature:getComputedStyle(label).display,
    photoFit:getComputedStyle(photo).objectFit,
    photoFilter:getComputedStyle(photo).filter,
    imageLoaded:photo.complete&&photo.naturalWidth>0&&!photo.hidden
   };
  });
  assert.deepEqual(coverArtwork,{
   before:"none",after:"none",motif:"none",signature:"none",
   photoFit:"cover",photoFilter:"none",imageLoaded:true
  },"Uploaded member cover must be a crisp rectangular image without decorative layers");
  if(language==="uk")assertStableHeader(await navCenters(profilePage),"Profile");
  assert.equal((await profilePage.locator("#profile-heading").textContent()).trim(),"Тест VATRA");
  assert.equal(await profilePage.locator(".feed-sidebar").count(),0,
   "Profile has only the actual header navigation");
  assert.equal(await profilePage.locator(".social-top-nav").isVisible(),true);
  assert.equal(await profilePage.locator(".feed-header .feed-search-form").isVisible(),true,
   "Profiles must use the same header search as the Feed");
  assert.equal(await profilePage.locator(".social-profile-tabs").isVisible(),true,
   "Profile must have a visible navigation bar beneath the cover");
  assert.equal(await profilePage.locator("[data-profile-tab]").count(),8,
   "Profile has Home, Photos, Videos, Clips, Communities, Saved, and hidden Friends/Gifts detail tabs");
  assert.equal(await profilePage.locator("#profile-tab-saved").isVisible(),true);
  assert.equal(await profilePage.locator("#profile-archive-toggle").isVisible(),true);
  assert.equal(await profilePage.locator("#profile-tab-friends").isVisible(),false,
   "Only visitors see the Friends tab");
  assert.equal(await profilePage.locator("#profile-edit-open").isVisible(),true,
   "Owner edits profile media separately from the public status");
  assert.equal(await profilePage.locator("#profile-write-post").isVisible(),true);
  const profileCreateGeometry=await profilePage.locator("#profile-write-post").evaluate(button=>{const card=button.closest(".vatra-quick-compose-001"),a=card.getBoundingClientRect(),b=button.getBoundingClientRect(),style=getComputedStyle(card);return {card:a.height,button:b.height,top:b.top-a.top,bottom:a.bottom-b.bottom,borders:parseFloat(style.borderTopWidth)+parseFloat(style.borderBottomWidth)};});
  assert.ok(Math.abs(profileCreateGeometry.card-profileCreateGeometry.button-profileCreateGeometry.borders)<=1&&Math.abs(profileCreateGeometry.top-profileCreateGeometry.bottom)<=1&&Math.abs(profileCreateGeometry.button-64)<=1,"Create card must match the shared compact height with no empty vertical space: "+JSON.stringify(profileCreateGeometry));
  assert.equal((await profilePage.locator("#profile-write-post").innerText()).trim(),
   language==="en"?"Create a post":"Створити публікацію");
  assert.equal(await profilePage.locator("#profile-avatar-plus").isVisible(),true,"Owner plus is always available");
  await profilePage.locator("#profile-edit-open").hover();
  // The cover action fades out in 160ms; wait for the settled non-hover state.
  // A real stacking/hover regression still times out instead of being masked.
  await profilePage.waitForFunction(()=>getComputedStyle(document.querySelector("#profile-cover-change")).opacity==="0",null,{timeout:3000});
  assert.equal(await profilePage.locator("#profile-cover-change").evaluate(el=>getComputedStyle(el).opacity),"0","Cover edit is hidden at rest");
  await profilePage.locator("#profile-cover-image").hover();
  await profilePage.waitForFunction(()=>getComputedStyle(document.querySelector("#profile-cover-change")).opacity==="1");
  const initialCover=await profilePage.locator("#profile-cover-photo").getAttribute("src");
  await profilePage.locator("#profile-cover-change").hover();
  const coverActions=profilePage.locator("#profile-owner-media-menu");await coverActions.waitFor({state:"visible"});
  assert.equal(await coverActions.locator('[data-action="upload"]').count(),1);
  assert.equal(await coverActions.locator('[data-action="crop"]').count(),initialCover?1:0);
  assert.equal(await coverActions.locator('[data-action="trash"]').count(),initialCover?1:0);
  await coverActions.locator('[data-action="upload"]').hover();
  assert.equal(await coverActions.isVisible(),true,"Moving from the trigger into the menu must keep it open");
  const menuIcons=await coverActions.locator("button").evaluateAll(buttons=>buttons.map(button=>({action:button.dataset.action,unique:button.classList.contains("vatra-profile-owner-media-action-"+button.dataset.action+"-001"),icon:button.querySelector("svg")?.getAttribute("class"),label:button.querySelector("span")?.className,stroke:getComputedStyle(button.querySelector("svg")).strokeWidth,width:button.querySelector("svg").getBoundingClientRect().width})));
  for(const icon of menuIcons)assert.ok(icon.unique&&icon.icon.includes("ui-profile-owner-media-icon-"+icon.action+"-001")&&icon.label.includes("vatra-profile-owner-media-label-"+icon.action+"-001")&&icon.stroke==="1.8px"&&Math.abs(icon.width-18)<=1,"Each menu action owns its SVG, text class and geometry: "+JSON.stringify(icon));
  await profilePage.locator("#profile-heading").hover();await coverActions.waitFor({state:"hidden",timeout:1500});
  assert.equal(await profilePage.locator("#profile-cover-change").getAttribute("aria-expanded"),"false");
  await profilePage.locator("#profile-cover-image").hover();
  await profilePage.waitForFunction(()=>getComputedStyle(document.querySelector("#profile-cover-change")).opacity==="1");
  await profilePage.locator("#profile-cover-change").hover();await coverActions.waitFor({state:"visible"});
  await profilePage.keyboard.press("Escape");await coverActions.waitFor({state:"hidden"});
  const coverFixture=await profilePage.evaluate(()=>{const c=document.createElement("canvas");c.width=960;c.height=640;const ctx=c.getContext("2d");ctx.fillStyle="#927fe4";ctx.fillRect(0,0,960,640);ctx.fillStyle="#fff";ctx.fillRect(0,240,960,160);return c.toDataURL("image/png").split(",")[1];});
  assert.equal(await profilePage.locator('script[data-vatra-lazy-script*="profile-cover-editor.js"]').count(),0,
   "Opening a profile must not preload the cover crop editor");
  await profilePage.locator("#profile-cover-file").setInputFiles({name:"cover-preview.png",mimeType:"image/png",buffer:Buffer.from(coverFixture,"base64")});
  await profilePage.locator("#profile-cover-edit-dialog").waitFor({state:"visible"});
  assert.equal(await profilePage.locator('script[data-vatra-lazy-script*="profile-cover-editor.js"]').count(),1,
   "Choosing a new cover must load the cover crop editor once");
  assert.equal(await profilePage.locator("#profile-cover-crop-panel").isVisible(),true);
  await profilePage.locator("#profile-cover-crop-zoom").evaluate(el=>{el.value="1.5";el.dispatchEvent(new Event("input",{bubbles:true}));});
  const coverEffects=profilePage.locator(".vatra-profile-cover-photo-editor");
  const coverPixels=()=>profilePage.locator("#profile-cover-crop-canvas").evaluate(c=>Array.from(c.getContext("2d").getImageData(10,10,1,1).data));
  const beforeEffects=await coverPixels();
  await coverEffects.click();await profilePage.locator(".vatra-photo-editor").waitFor({state:"visible"});
  await profilePage.locator(".vatra-photo-editor-cancel").click();
  await profilePage.locator(".vatra-photo-editor").waitFor({state:"detached"});
  await coverEffects.waitFor({state:"visible"});
  assert.deepEqual(await coverPixels(),beforeEffects,"Cancelling effects preserves the existing crop pixels");
  assert.equal(await profilePage.locator("#profile-cover-crop-zoom").inputValue(),"1.5");
  await coverEffects.click();await profilePage.locator(".vatra-photo-editor").waitFor({state:"visible"});
  await profilePage.locator('.vatra-photo-editor-tool[data-tool="filters"]').click();
  await profilePage.locator('[data-filter="mono"].vatra-photo-editor-filter').click();
  await profilePage.locator(".vatra-photo-editor-done").click();
  await profilePage.locator(".vatra-photo-editor-done").click();
  await profilePage.locator(".vatra-photo-editor").waitFor({state:"detached"});
  await profilePage.waitForFunction(()=>!document.querySelector(".vatra-profile-cover-photo-editor").disabled);
  assert.notDeepEqual(await coverPixels(),beforeEffects,"Accepted effects update the cover crop source");
  assert.equal(await profilePage.locator("#profile-cover-crop-zoom").inputValue(),"1.5","Color edits preserve crop zoom");
  await profilePage.locator("#profile-cover-edit-step").click();
  await profilePage.locator("#profile-cover-preview-panel").waitFor({state:"visible"});
  const previewRatio=()=>profilePage.locator("#profile-cover-preview-image").evaluate(el=>el.width/el.height);
  assert.ok(Math.abs(await previewRatio()-2000/580)<.01,"Desktop preview matches the 2000×580 cover crop");
  await profilePage.locator("#profile-cover-preview-mobile").click();
  assert.ok(Math.abs(await previewRatio()-390/185)<.01,"Mobile preview shows the outer crop");
  await profilePage.locator("#profile-cover-edit-step").click();
  assert.equal(await profilePage.locator("#profile-cover-crop-zoom").inputValue(),"1.5","Returning to cropping preserves zoom");
  await profilePage.locator("#profile-cover-edit-close").click();
  assert.equal(await profilePage.locator("#profile-cover-edit-dialog").isVisible(),false);
  assert.equal(await profilePage.locator("#profile-cover-photo").getAttribute("src"),initialCover,"Cancel never changes the existing cover");
  if(initialCover){
   const originalPath=new URL(initialCover).pathname.split("/covers/")[1].replace(/\.(jpe?g|png|webp)$/i,"-original.$1");
   await profilePage.locator("#profile-cover-change").hover();
   await profilePage.locator('#profile-owner-media-menu [data-action="crop"]').click();
   await profilePage.locator("#profile-cover-edit-dialog").waitFor({state:"visible"});
   assert.equal(await profilePage.evaluate(()=>window.__vatraCoverDownloadedPaths?.at(-1)),originalPath,
    "Display area must reopen the original stored cover without a file picker");
   assert.equal(await profilePage.locator('script[data-vatra-lazy-script*="profile-cover-editor.js"]').count(),1,
    "Re-cropping must reuse the existing lazy editor");
   await profilePage.locator("#profile-cover-edit-close").click();
   assert.equal(await profilePage.locator("#profile-cover-photo").getAttribute("src"),initialCover,
    "Cancelling a new display area preserves the current cover");
  }

  await profilePage.locator("#profile-avatar-plus").hover();
  await profilePage.locator("#profile-add-story").waitFor({state:"visible"});
  assert.equal(await profilePage.locator("#profile-avatar-change").isVisible(),true);
  assert.equal(await profilePage.locator("#profile-avatar-remove").isVisible(),true);
  assert.equal(await profilePage.locator('script[data-vatra-lazy-script*="profile-avatar-editor.js"]').count(),0,
   "Viewing the profile and cover editor must not load the avatar crop editor");
  await profilePage.locator("#profile-avatar-file").setInputFiles({name:"avatar-preview.png",mimeType:"image/png",buffer:onePixelPng});
  await profilePage.locator("#profile-avatar-crop-dialog").waitFor({state:"visible"});
  assert.equal(await profilePage.locator('script[data-vatra-lazy-script*="profile-avatar-editor.js"]').count(),1,
   "Selecting avatar media must load the avatar crop editor once");
  await profilePage.locator("#profile-avatar-crop-next").click();
  await profilePage.locator("#profile-avatar-finish-dialog").waitFor({state:"visible"});
  assert.equal(await profilePage.locator("#profile-avatar-publish-post").isChecked(),false,"Sharing must be opt-in");
  assert.equal(await profilePage.locator("#profile-avatar-publish-story").isChecked(),false);
  await profilePage.locator("#profile-avatar-finish-back").click();
  await profilePage.locator("#profile-avatar-crop-cancel").click();
  await profilePage.locator("#profile-avatar-file").setInputFiles({name:"avatar-again.png",mimeType:"image/png",buffer:onePixelPng});
  await profilePage.locator("#profile-avatar-crop-dialog").waitFor({state:"visible"});
  assert.equal(await profilePage.locator('script[data-vatra-lazy-script*="profile-avatar-editor.js"]').count(),1,
   "Reopening avatar cropping must reuse its existing script and listeners");
  await profilePage.locator("#profile-avatar-crop-cancel").click();
  await profilePage.locator("#profile-avatar-plus").hover();
  await profilePage.locator("#profile-add-story").click();
  await profilePage.locator("#profile-story-compose-dialog").waitFor({state:"visible"});
  assert.equal(await profilePage.locator("#profile-story-compose-dialog").evaluate(el=>el.open),true,
   "Story composer must open in the profile itself");
  await profilePage.locator("#profile-story-compose-cancel").click();
  assert.equal(await profilePage.locator("#profile-story-compose-dialog").evaluate(el=>el.open),false);
  assert.equal(await profilePage.locator("#profile-edit-open svg").count(),1,
   "Owner's edit action uses a VATRA SVG icon");
  assert.equal(await profilePage.locator("#profile-status svg").count(),0,"Status has no pencil");
   const editAlignment=await profilePage.evaluate(()=>{const edit=document.querySelector("#profile-edit-open"),row=edit.parentElement,identity=document.querySelector(".profile-identity"),er=edit.getBoundingClientRect(),ir=identity.getBoundingClientRect();return {inRow:row.classList.contains("profile-actions"),outsideTabs:!document.querySelector(".social-profile-tabs").contains(edit),rightGap:Math.abs(row.getBoundingClientRect().right-er.right),sameLine:Math.abs((er.top+er.bottom-ir.top-ir.bottom)/2)<=5,height:er.height,background:getComputedStyle(edit).backgroundColor};});
  assert.ok(editAlignment.inRow&&editAlignment.outsideTabs&&editAlignment.rightGap<=2&&editAlignment.background!=="rgba(0, 0, 0, 0)","Edit action uses the shared right-aligned action container");
  if((await profilePage.viewportSize()).width>970)assert.ok(editAlignment.sameLine&&Math.abs(editAlignment.height-46)<=1,"Desktop edit action aligns with the identity and shares visitor button height");
  assert.equal(await profilePage.locator("#profile-write-post svg").count(),1,
   "Profile has a direct create-post action");
  assert.equal(await profilePage.locator("#profile-posts-section").isVisible(),true);
  assert.equal((await profilePage.locator(".vatra-social-profile-posts-tab-label-001").textContent()).trim(),
   language==="en"?"Home":"Головна","First member tab uses Home, but the post panel remains Publications");
  assert.equal(await profilePage.locator("#profile-about-card").isVisible(),true,
   "Information must be beside compact posts instead of its own tab");
  const profileSpacing=await profilePage.evaluate(()=>{
   const grid=document.querySelector(".profile-posts-section");
   const left=document.querySelector(".profile-left-stack");
   const right=document.querySelector(".profile-posts-main");
   const first=document.querySelector(".profile-posts-overview");
   return {columnGap:getComputedStyle(grid).columnGap,
    leftGap:getComputedStyle(left).rowGap,
    rightGap:getComputedStyle(right).rowGap,
    overviewHeight:first.getBoundingClientRect().height};
  });
  assert.ok(profileSpacing.columnGap==="16px"&&
   profileSpacing.leftGap==="16px"&&profileSpacing.rightGap==="16px"&&
   profileSpacing.overviewHeight<80,
   "Profile About/Friends/Gifts/Posts spacing must be consistent: "+JSON.stringify(profileSpacing));
  assert.equal((await profilePage.locator(".vatra-profile-posts-overview-title-001").textContent()).trim(),
   language==="en"?"Posts":"Публікації",
   "The publications column must have a clear localized section heading");
  const profileColumns=await profilePage.locator("#profile-posts-section").evaluate(section=>{
   const about=section.querySelector("#profile-about-card")?.getBoundingClientRect();
   const posts=section.querySelector(".profile-posts-main")?.getBoundingClientRect();
   return {width:section.getBoundingClientRect().width,
    aboutWidth:about?.width,postsWidth:posts?.width,aligned:Math.abs((about?.top||0)-(posts?.top||0))<3};
  });
  assert.ok(profileColumns.aligned&&
   profileColumns.aboutWidth/profileColumns.width>=.34&&
   profileColumns.aboutWidth/profileColumns.width<=.42&&
   profileColumns.postsWidth>profileColumns.aboutWidth,
   "About and publications should be two balanced columns on desktop: "+JSON.stringify(profileColumns));
  assert.equal(await profilePage.locator("#profile-about-card").evaluate(el=>getComputedStyle(el).position),"static",
   "Information must not follow a reader scrolling long profile posts");
  await profilePage.locator("#profile-last-seen").waitFor({state:"visible"});
  const deviceTips=await profilePage.evaluate(()=>{
   const root=document.createElement("div");root.style.cssText="position:fixed;top:100px;left:100px";document.body.append(root);
   const results=[];
   for(const device of ["desktop","mobile","tablet"]){
    root.replaceChildren(document.createTextNode("Online"));window.VATRA_PRESENCE.appendDevice(root,device);
    const icon=root.querySelector("svg"),range=document.createRange();range.selectNode(root.firstChild);
    const textBounds=range.getBoundingClientRect(),iconBounds=icon.getBoundingClientRect();
    const spacing=iconBounds.left-textBounds.right;
    if(Math.abs(iconBounds.width-16)>0.5||Math.abs(iconBounds.height-16)>0.5||spacing<7.5||spacing>8.5||
     Math.abs((iconBounds.top+iconBounds.bottom-textBounds.top-textBounds.bottom)/2)>3||
     icon.querySelectorAll("rect").length!==1||icon.querySelectorAll("path").length!==1)
     throw Error("Device icon geometry or spacing: "+device+" gap="+spacing);
    icon.dispatchEvent(new PointerEvent("pointerenter",{pointerType:"mouse"}));
    const tip=document.querySelector(".vatra-verified-tooltip");results.push({branded:!!tip?.textContent,native:!!icon.querySelector("title"),label:!!icon.getAttribute("aria-label")});
    icon.dispatchEvent(new PointerEvent("pointerleave",{pointerType:"mouse"}));
   }
   root.remove();return results;
  });
  assert.deepEqual(deviceTips,Array.from({length:3},()=>({branded:true,native:false,label:true})),"Device icons share the VATRA tooltip");
  assert.equal(await profilePage.locator("#profile-online-dot").count(),0,"Online status is textual, not a green badge");
  await profilePage.locator("#profile-status").click();
  assert.equal(await profilePage.locator("#profile-status-dialog").evaluate(el=>el.open),true,
   "Clicking status opens a dedicated status editor");
  assert.equal(await profilePage.locator("#profile-edit-dialog").count(),0,"Legacy media dialog must be removed");
  assert.equal(await profilePage.locator("#profile-edit-workspace").isVisible(),false,"Status editing must not open the profile workspace");
  assert.equal(await profilePage.locator("#profile-status-input").getAttribute("maxlength"),"50");
  await profilePage.locator("#profile-status-input").fill("x".repeat(50));
  assert.equal(await profilePage.locator("#profile-status-counter").textContent(),"50 / 50");
  await profilePage.locator("#profile-status-cancel").click();
  assert.equal(await profilePage.locator("#profile-about-more").isVisible(),false,
   "Do not show a More details action if no additional information exists");
  await profilePage.locator("#profile-edit-open").click();
  assert.equal(await profilePage.locator("#profile-edit-workspace").isVisible(),true,
   "Profile editing must open the VATRA information workspace");
  const editorAlignment=await profilePage.evaluate(()=>{const main=document.querySelector(".profile-editor-main").getBoundingClientRect(),side=document.querySelector(".profile-editor-sidebar").getBoundingClientRect(),nav=document.querySelector(".social-top-nav").getBoundingClientRect();return {width:document.documentElement.clientWidth,mainCenter:(main.left+main.right)/2,navCenter:(nav.left+nav.right)/2,mainTop:main.top,sideTop:side.top,mainRight:main.right,sideLeft:side.left,sideRight:side.right};});
  if(editorAlignment.width>=1161)assert.ok(Math.abs(editorAlignment.mainCenter-editorAlignment.navCenter)<=3&&Math.abs(editorAlignment.mainTop-editorAlignment.sideTop)<=2&&editorAlignment.sideLeft>editorAlignment.mainRight&&editorAlignment.sideRight<=editorAlignment.width,"Editor main card must center under the header, with a top-aligned right rail: "+JSON.stringify(editorAlignment));
  assert.equal(await profilePage.locator(".profile-editor-nav-link").count(),7,
   "The editor keeps seven profile sections");
  assert.equal(await profilePage.locator(".profile-editor-nav-link [class^='ui-vatra-profile-editor-nav-symbol-']").count(),7,
   "Each editor section needs a recognizable VATRA icon");
  assert.equal(await profilePage.locator("#profile-editor-short_bio").getAttribute("maxlength"),"101");
  await profilePage.locator("#profile-editor-short_bio").fill("x".repeat(101));
  assert.equal(await profilePage.locator("#profile-short-bio-counter").textContent(),"101 / 101");
  await profilePage.locator("#profile-editor-short_bio").fill("Тестова інформація");
  const chooseProfileEditorOption=async(id,value,label)=>{
   const trigger=profilePage.locator("#"+id);
   await trigger.click();
   assert.equal(await trigger.getAttribute("aria-expanded"),"true");
   const panelId=await trigger.getAttribute("aria-controls");
   assert.ok(panelId);
   await profilePage.locator("#"+panelId).getByText(label,{exact:true}).click();
   assert.equal(await profilePage.locator("#"+id+"-native").inputValue(),value);
   assert.equal(await trigger.getAttribute("aria-expanded"),"false");
  };
  const countryOptions=await profilePage.locator("#profile-editor-country-native").evaluate(el=>Array.from(el.options,option=>({value:option.value,label:option.textContent})));
  assert.deepEqual(countryOptions.map(option=>option.value),["","UA","GB","PL","DE","FR","IT","BG","GE"],
   "Country is a fixed list of exactly the eight VATRA interface countries");
  assert.equal(await profilePage.locator("#profile-editor-country").evaluate(el=>el.tagName),"BUTTON",
   "Country must be selected rather than typed");
  const selectCountry=async code=>chooseProfileEditorOption("profile-editor-country",code,countryOptions.find(option=>option.value===code).label);
  const checkCityOptions=async(id,expected,excluded)=>{
   const input=profilePage.locator("#"+id);
   await input.scrollIntoViewIfNeeded();
   await input.click();
   const panelId=await input.getAttribute("aria-controls");
   assert.ok(panelId,"A country-specific city menu must open");
   const panel=profilePage.locator("#"+panelId);
   assert.equal(await panel.getByRole("option",{name:expected,exact:true}).count(),1);
   assert.equal(await panel.getByRole("option",{name:excluded,exact:true}).count(),0);
   await panel.getByRole("option",{name:expected,exact:true}).click();
   assert.equal(await input.inputValue(),expected);
  };
  await selectCountry("PL");
  await profilePage.locator("#profile-editor-hometown").fill("Львів, Україна");
  for(const key of ["city","hometown"]){
   const label=profilePage.locator(".vatra-profile-editor-label-"+key);
   assert.equal(await label.getAttribute("id"),"profile-editor-"+key+"-type","The visible label itself opens the settlement menu");
   assert.equal(await label.evaluate(el=>el.tagName),"BUTTON");
   assert.equal(await label.locator("..").locator(".vatra-editor-select").count(),0,"No separate boxed selector next to the settlement label");
   assert.equal(await label.evaluate(el=>getComputedStyle(el).borderTopWidth),"0px");
  }
  await chooseProfileEditorOption("profile-editor-hometown-type","city",language==="uk"?"Місто":"City");
  assert.equal(await profilePage.locator(".vatra-profile-editor-label-hometown").textContent(),language==="uk"?"Рідне місто":"Hometown");
  await chooseProfileEditorOption("profile-editor-hometown-type","village",language==="uk"?"Село":"Village");
  assert.equal(await profilePage.locator(".vatra-profile-editor-label-hometown").textContent(),language==="uk"?"Рідне село":"Home village");
  assert.equal(await profilePage.locator("#profile-editor-hometown").inputValue(),"Львів, Україна");
  await chooseProfileEditorOption("profile-editor-hometown-type","",language==="uk"?"Не вибрано":"Not selected");
  assert.equal(await profilePage.locator("#profile-editor-hometown").getAttribute("aria-haspopup"),null,"Hometown is independent of residence and accepts arbitrary places");
  await checkCityOptions("profile-editor-city","Warszawa","Київ");
  await selectCountry("UA");
  assert.equal(await profilePage.locator("#profile-editor-hometown").inputValue(),"Львів, Україна","Changing residence country must not alter hometown");
  await checkCityOptions("profile-editor-city","Невицьке","Warszawa");
  await checkCityOptions("profile-editor-city","Київ","Warszawa");
  await chooseProfileEditorOption("profile-editor-city-type","city",language==="uk"?"Місто":"City");
  assert.equal(await profilePage.locator(".vatra-profile-editor-label-city").textContent(),language==="uk"?"Місто проживання":"City of residence");
  await chooseProfileEditorOption("profile-editor-city-type","",language==="uk"?"Не вибрано":"Not selected");
  const identityGeometry=await profilePage.locator(".ui-profile-editor-identity-001").evaluate(el=>{
   const cover=el.querySelector(".ui-profile-editor-cover-preview-001").getBoundingClientRect(),avatar=el.querySelector(".ui-profile-editor-avatar-preview-001").getBoundingClientRect(),name=el.querySelector(".vatra-profile-editor-identity-name-001").getBoundingClientRect();
   return {ratio:cover.width/cover.height,overlap:cover.bottom-avatar.top,nameClear:name.left>=avatar.right,avatarSquare:Math.abs(avatar.width-avatar.height)<1};
  });
  assert.ok(Math.abs(identityGeometry.ratio-2000/580)<.02&&identityGeometry.overlap>0&&identityGeometry.nameClear&&identityGeometry.avatarSquare,"Editor identity geometry: "+JSON.stringify(identityGeometry));
  assert.equal(await profilePage.locator(".ui-profile-editor-field-control-short_bio #profile-editor-visibility-short_bio").count(),1,"Visibility must be inside the same field box");
  for(const key of ["short_bio","country","hometown","languages","relationship"]){
   const geometry=await profilePage.locator(".ui-profile-editor-field-control-"+key).evaluate(box=>{
    const privacy=box.querySelector(".vatra-editor-select[data-variant='compact']"),trigger=privacy?.querySelector("button");
    const field=box.firstElementChild.getBoundingClientRect(),icon=trigger.getBoundingClientRect(),bounds=box.getBoundingClientRect();
    return {right:Math.abs(bounds.right-icon.right),top:Math.abs(bounds.top-icon.top),overlap:field.right-icon.left,svg:trigger.querySelectorAll("svg").length,text:trigger.textContent.trim(),iconSize:trigger.querySelector("svg").getBoundingClientRect().width,height:bounds.height,fieldHeight:field.height};
   });
   assert.ok(geometry.right>=3&&geometry.right<=6&&geometry.top>=3&&geometry.top<=6&&geometry.overlap<2&&geometry.svg===1&&geometry.iconSize<=18&&!geometry.text&&geometry.height<=Math.max(44,geometry.fieldHeight)+3,
    "Privacy icon must occupy the trailing edge without adding a row: "+key+" "+JSON.stringify(geometry));
  }
  const privacy=profilePage.locator("#profile-editor-visibility-short_bio");await privacy.click();
  const privacyPanel=profilePage.locator("#"+await privacy.getAttribute("aria-controls"));
  assert.equal(await privacyPanel.getByRole("option").count(),3,"Only supported privacy levels are offered");
  assert.equal(await privacyPanel.locator('[aria-selected="true"] .ui-profile-editor-option-check-001').count(),1);
  await profilePage.locator("#profile-editor-visibility-country").click();
  assert.equal(await privacy.getAttribute("aria-expanded"),"false","Only one dropdown stays open");
  await profilePage.keyboard.press("Escape");
  assert.ok(await profilePage.locator("#profile-editor-languages-native option").count()>=170,"Extended language catalog");
  assert.ok(await profilePage.locator("#profile-editor-languages-native option").evaluateAll(options=>options.every(option=>!option.value||!(/^[a-z]{2}$/i.test(option.value)))),"Language labels must not fall back to codes");
  assert.equal(await profilePage.locator('#profile-editor-languages-native option[value="Русский"]').count(),0,"Russian must not be a new selectable language");
  const languageSearch=profilePage.locator("#profile-editor-languages");await languageSearch.fill("English");
  const languagePanelId=await languageSearch.getAttribute("aria-controls");
  assert.ok(languagePanelId&&await languageSearch.getAttribute("aria-expanded")==="true","Language search must open its results even when focus moves the viewport");
  const languagePanel=profilePage.locator("#"+languagePanelId);
  await languagePanel.getByRole("option").filter({hasText:"English"}).waitFor({state:"visible"});
  assert.equal(await languagePanel.getByRole("option").filter({hasText:"English"}).count(),1,"Language search finds matching names");
  await languagePanel.getByRole("option").filter({hasText:"English"}).click();
  assert.equal(await profilePage.locator(".vatra-profile-editor-language-chip-001").filter({hasText:"English"}).count(),1);
  await chooseProfileEditorOption("profile-editor-visibility-short_bio","only_me",language==="en"?"Only me":"Лише для мене");
  assert.equal(await privacy.locator("svg.ui-vatra-profile-information-icon-lock").count(),1,"Privacy icon reflects the saved choice");
  await profilePage.locator("#profile-editor-hometown").fill("Львів");
  await chooseProfileEditorOption("profile-editor-relationship","Зустрічаюся",language==="en"?"In a relationship":"Зустрічаюся");
  assert.equal(await profilePage.locator("#profile-editor-page-visibility, #profile-editor-page-visibility-native").count(),0,
   "Global profile visibility belongs exclusively in Settings");
  await profilePage.locator('.profile-editor-nav-link[data-group="personal"]').click();
  for(const [key,options] of [["life_priorities",[["Родина та діти","Family and children"],["Здоров’я","Health"]]],["important_in_people",[["Доброта та чесність","Kindness and honesty"],["Вірність та надійність","Loyalty and reliability"]]]]){
   for(const [uk,en] of options)await chooseProfileEditorOption("profile-editor-"+key,uk,language==="en"?en:uk);
   const native=profilePage.locator("#profile-editor-"+key+"-native");
   assert.equal(await native.inputValue(),options.at(-1)[0]);
   assert.equal(await native.evaluate(el=>el.multiple),false);
  }
  await profilePage.locator('.profile-editor-nav-link[data-group="contacts"]').click();
  assert.equal(await profilePage.locator("#profile-editor-city").count(),0,"Residence city belongs with residence country, not contacts");
  await profilePage.locator("#profile-editor-address").click();
  const addressDialog=profilePage.locator("#profile-editor-address-dialog");
  await addressDialog.waitFor({state:"visible"});
  assert.equal(await addressDialog.locator("#profile-editor-place-city").inputValue(),"Київ");
  assert.equal(await profilePage.locator("#profile-editor-visibility-address-native").inputValue(),"only_me");
  await addressDialog.locator("#profile-editor-place-street").fill("Тестова");
  await addressDialog.locator("#profile-editor-place-name").fill("Дім");
  await addressDialog.locator(".vatra-profile-editor-record-cancel-001").click();
  await profilePage.locator("#profile-editor-address").click();
  assert.equal(await addressDialog.locator("#profile-editor-place-street").inputValue(),"","Cancel leaves address unchanged");
  await addressDialog.locator("#profile-editor-place-street").fill("Тестова");
  await addressDialog.locator("#profile-editor-place-name").fill("Дім");
  await addressDialog.locator(".vatra-profile-editor-record-save-001").click();
  assert.equal(await profilePage.locator(".vatra-profile-editor-address-value-001").textContent(),"Київ, Тестова, Дім");
  await profilePage.locator("#profile-editor-website").fill("https://example.org");
  await chooseProfileEditorOption("profile-editor-visibility-website","public",language==="en"?"Everyone":"Для всіх");
  await profilePage.locator('.profile-editor-nav-link[data-group="profile"]').click();
  assert.equal(await profilePage.locator("#profile-editor-short_bio").inputValue(),"Тестова інформація",
   "Changing editor sections must preserve unsaved personal details");
  await profilePage.locator(".vatra-profile-editor-save-001").click();
  await profilePage.waitForFunction(()=>[...document.querySelectorAll(".vatra-toast-item--success.is-visible")].some(el=>/Зміни збережено|Changes saved/.test(el.textContent)));
  assert.equal(await profilePage.locator("#profile-editor-short_bio").inputValue(),"Тестова інформація");
  for(const [key,value] of [["life_priorities","Здоров’я"],["important_in_people","Вірність та надійність"]]){
   const stored=await profilePage.evaluate(key=>window.__profileDetailRows.find(row=>row.field_key===key)?.field_value,key);
   assert.equal(stored,value,"Only the last selected value is saved");
  }
  await profilePage.locator('.profile-editor-nav-link[data-group="education"]').click();
  const educationTabs=profilePage.locator(".vatra-profile-editor-education-tab-001");
  assert.equal(await educationTabs.count(),2);
  assert.equal(await educationTabs.first().getAttribute("aria-pressed"),"true");
  await profilePage.locator(".vatra-profile-editor-record-open-001").click();
  assert.equal(await profilePage.locator("#profile-editor-school").isVisible(),true);
  assert.equal(await profilePage.locator("#profile-editor-university").count(),0);
  await profilePage.locator("#profile-editor-school").fill("Temporary school");
  await profilePage.locator(".vatra-profile-editor-record-dialog .vatra-profile-editor-record-cancel-001").click();
  await educationTabs.last().click();
  assert.equal(await educationTabs.last().getAttribute("aria-pressed"),"true");
  await profilePage.locator(".vatra-profile-editor-record-open-001").click();
  assert.equal(await profilePage.locator("#profile-editor-university").isVisible(),true);
  assert.equal(await profilePage.locator("#profile-editor-school").count(),0);
  await profilePage.locator(".vatra-profile-editor-record-dialog .vatra-profile-editor-record-cancel-001").click();
  await educationTabs.first().click();
  await profilePage.locator(".vatra-profile-editor-record-open-001").click();
  assert.notEqual(await profilePage.locator("#profile-editor-school").inputValue(),"Temporary school","Cancelled education draft must not persist");
  await profilePage.locator(".vatra-profile-editor-record-dialog .vatra-profile-editor-record-cancel-001").click();
  await profilePage.locator('.profile-editor-nav-link[data-group="profile"]').click();
  assert.equal(await profilePage.locator(".vatra-profile-editor-feedback-001").count(),0,
   "Profile editor must not construct a legacy feedback node");
   await profilePage.locator(".vatra-toast-item--success.is-visible").last().waitFor({state:"visible"});
  assert.equal(await profilePage.locator(".vatra-profile-editor-media-button-001, #profile-edit-dialog").count(),0,
   "Redundant media action and dialog must not exist");
  for(const [selector,inputId,action] of [[".vatra-profile-editor-avatar-change-001","profile-avatar-file","profile-avatar-change"],[".vatra-profile-editor-cover-change-001","profile-cover-file","upload"]]){
   await profilePage.locator(selector).click();
   const menu=profilePage.locator("#profile-owner-media-menu");await menu.waitFor({state:"visible"});
   assert.ok(await menu.evaluate(el=>el.classList.contains("is-compact")),"Editor media menu is compact");
   if(action==="profile-avatar-change")assert.deepEqual(await menu.locator("[data-action]").evaluateAll(nodes=>nodes.map(el=>el.dataset.action)),["profile-avatar-change","profile-avatar-area","profile-avatar-remove"],"Editor avatar menu has only photo actions");
   const [chooser]=await Promise.all([profilePage.waitForEvent("filechooser",{timeout:10000}),menu.locator('[data-action="'+action+'"]').click()]);
   assert.equal(await chooser.element().getAttribute("id"),inputId,"Media menu action opens the existing file picker");
  }
  await profilePage.locator(".vatra-profile-editor-back-001").click();
  assert.equal(await profilePage.locator("#profile-confirm-dialog").isVisible(),false,"Saving must clear the dirty state");
  assert.equal(await profilePage.locator("#profile-edit-workspace").isVisible(),false);
  assert.equal(await profilePage.locator("#profile-about-card").isVisible(),true);
  assert.equal((await profilePage.locator("#profile-about-heading").textContent()).trim(),
   language==="en"?"About me":"Про мене");
  assert.equal(await profilePage.locator("#profile-about-card .profile-information-item").count(),3,
   "Compact About me card should show at most three prioritized facts");
  assert.equal(await profilePage.locator("#profile-about-card .vatra-profile-summary-icon").count(),0,
   "Read-only About facts should not use decorative icon tiles");
  assert.equal((await profilePage.locator("#profile-about-text").textContent()).trim(),"Тестова інформація");
  assert.equal(await profilePage.locator("#profile-about-text").evaluate(el=>getComputedStyle(el).textAlign),"start");
  assert.equal(await profilePage.locator("#profile-about-card .vatra-profile-information-label-short_bio").count(),0);
  assert.equal((await profilePage.locator(".vatra-profile-information-value-city").textContent()).trim(),"Київ, "+countryOptions.find(option=>option.value==="UA").label,
   "Current city has priority over hometown");
  assert.equal(await profilePage.locator(".vatra-profile-information-value-hometown").count(),0,
   "Current city and hometown should not compete in the compact summary");
  assert.equal((await profilePage.locator(".vatra-profile-information-value-relationship").textContent()).trim(),language==="en"?"In a relationship":"Зустрічаюся");
  assert.equal((await profilePage.locator(".vatra-profile-about-website-001").textContent()).trim(),"https://example.org");
  await profilePage.locator("#profile-about-more").click();
  assert.equal(await profilePage.locator("#vatra-profile-details-dialog").evaluate(el=>el.open),true,
   "More details opens the full personal-information dialog");
  assert.equal((await profilePage.locator(".vatra-profile-detail-value-country").textContent()).trim(),countryOptions.find(option=>option.value==="UA").label,
   "The stored country is displayed using its localized name");
  assert.equal(await profilePage.evaluate(()=>window.__profileDetailRows.find(row=>row.field_key==="country")?.field_value),"UA",
   "Country must persist as an ISO code, not as translated text");
  assert.equal((await profilePage.locator(".vatra-profile-detail-value-hometown").textContent()).trim(),"Львів",
   "Both location fields belong in the full dialog");
  assert.equal((await profilePage.locator(".vatra-profile-detail-bio-001").textContent()).trim(),"Тестова інформація");
  assert.equal(await profilePage.locator("#vatra-profile-details-dialog [class^='vatra-profile-detail-audience-']").count(),0,
   "Privacy visibility belongs only in the editor, never the read-only information dialog");
  assert.equal(await profilePage.locator("#vatra-profile-details-dialog .vatra-profile-detail-icon").count(),0,
   "Detail sections use typography and labels rather than repetitive icons");
  assert.equal(await profilePage.locator("#vatra-profile-details-dialog .vatra-profile-details-edit-001").count(),0,
   "Read-only details must not include a duplicate edit button");
  await profilePage.locator(".vatra-profile-details-close-001").click();
  assert.equal(await profilePage.locator("#vatra-profile-details-dialog").evaluate(el=>el.open),false);
  await profilePage.evaluate(()=>{
   window.__vatraGalleryFixture="00000000-0000-4000-8000-000000000777";
   window.__feedTestPosts.push({
    id:window.__vatraGalleryFixture,author_vatra_id:654321,body:"Keep this text",poll:null,
    visibility:"public",is_clip:false,media_kind:null,media_path:null,
    created_at:"2026-11-22T08:00:00Z",media_items:[
     {media_kind:"image",media_path:"654321/posts/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg"},
     {media_kind:"image",media_path:"654321/posts/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.png"},
     {media_kind:"video",media_path:"654321/posts/cccccccc-cccc-4ccc-8ccc-cccccccccccc.mp4"}
    ]
   });
   // Simulate the media mutation event emitted by real post writes.
   window.dispatchEvent(new Event("vatra:profile-media-changed"));
  });
  await profilePage.locator("#profile-tab-photos").click();
  await profilePage.locator(".ui-vatra-albums-controls-001").waitFor({state:"visible"});
  assert.equal(await profilePage.locator("#profile-photos-section").isVisible(),true,
   "Photo tab must open a real on-demand gallery");
  await profilePage.waitForFunction(()=>document.querySelectorAll("#profile-photo-gallery .profile-media-tile").length===2);
  assert.equal(await profilePage.locator("#profile-photo-gallery .profile-media-tile").count(),2,
   "All photos from media_items-only posts must appear individually in the Photos tab");
  // The album tab remembers its selection when returning to profile media.
  // Explicitly open Photos before testing the visible photo tiles.
  await profilePage.locator(".ui-vatra-albums-controls-001").getByRole("button",{name:language==="en"?"Photos":"Фотографії",exact:true}).click();
  assert.equal(await profilePage.locator(".vatra-albums-edit-upload").count(),0,"Photos must have only the regular upload button");
  assert.equal(await profilePage.locator(".ui-vatra-albums-source-group-001,.ui-vatra-albums-featured-head-001").count(),0,"No separate photo source headings");
  const galleryTiles=profilePage.locator("#profile-photo-gallery .profile-media-tile");
  const firstGalleryPhoto=galleryTiles.first().locator(".vatra-post-gallery-tile");
  await firstGalleryPhoto.waitFor({state:"visible"});
  const tileGeometry=await firstGalleryPhoto.boundingBox();
  assert.ok(tileGeometry&&tileGeometry.width>30&&tileGeometry.height>30&&Math.abs(tileGeometry.width-tileGeometry.height)<2,
   "A gallery photo must fill a visible square clickable surface regardless of preview loading");
  await firstGalleryPhoto.click();
  const photoViewer=profilePage.locator("#vatra-post-media-viewer");
  await photoViewer.waitFor({state:"visible"});
  const photoCounter=photoViewer.locator(".vatra-post-gallery-counter-001");
  assert.equal(await photoCounter.textContent(),"1 / 2","Gallery opens with navigation across the loaded photos");
  assert.equal(await photoViewer.locator(".vatra-media-description-001").count(),0,"Photos tab preserves the original post attachment count");
  await photoViewer.locator(".ui-vatra-post-media-viewer-content-001").hover();
  await photoViewer.locator(".vatra-post-gallery-nav-next").click();
  await profilePage.waitForFunction(()=>document.querySelector("#vatra-post-media-viewer .vatra-post-gallery-counter-001")?.textContent==="2 / 2");
  await photoViewer.locator(".ui-vatra-post-media-viewer-content-001").hover();
  await photoViewer.locator(".vatra-post-gallery-nav-prev").click();
  await profilePage.waitForFunction(()=>document.querySelector("#vatra-post-media-viewer .vatra-post-gallery-counter-001")?.textContent==="1 / 2");
  await photoViewer.locator(".vatra-post-media-close-001").click();
  assert.equal(await photoViewer.evaluate(el=>el.open),false,"Gallery navigation does not leave nested dialogs open");
  await galleryTiles.first().hover();
  const tileMenu=galleryTiles.first().locator(".ui-vatra-album-tile-menu-001");
  await tileMenu.locator("summary").hover();
  await tileMenu.locator(".vatra-album-photo-menu-danger-001").waitFor({state:"visible"});
  assert.equal(await tileMenu.locator(".vatra-photo-menu-icon-001").count(),4,"Post photo menu has one trigger and three action icons");
  assert.equal(await tileMenu.locator("button").count(),3,"Post photo menu exposes only Select, Archive and Delete");
  for(const name of language==="en"?["Select","Archive","Delete"]:["Вибрати","Архівувати","Видалити"]){
   assert.equal(await tileMenu.getByRole("button",{name,exact:true}).count(),1);
  }
  await tileMenu.locator(".vatra-album-photo-menu-danger-001").hover();
  assert.ok(await tileMenu.evaluate(el=>el.open),"Moving into the menu must not close it");
  await profilePage.locator("#profile-tab-photos").hover();
  await tileMenu.locator(".vatra-album-photo-menu-danger-001").waitFor({state:"hidden"});
  await galleryTiles.first().hover();await tileMenu.locator("summary").hover();
  await tileMenu.locator("summary").focus();await profilePage.keyboard.press("Escape");
  assert.equal(await tileMenu.evaluate(el=>el.open),false,"Escape dismisses the photo tile menu");
  await profilePage.locator("#profile-tab-photos").hover();
  await galleryTiles.first().hover();await tileMenu.locator("summary").hover();
  await tileMenu.getByRole("button",{name:language==="en"?"Select":"Вибрати",exact:true}).click();
  await galleryTiles.nth(1).locator("[data-vatra-select-photo]").click();
  assert.equal(await profilePage.locator(".vatra-album-bulk-count-001").textContent(),language==="en"?"Selected: 2":"Вибрано: 2");
  await profilePage.locator(".vatra-album-bulk-more-001").click();
  await profilePage.locator(".vatra-album-bulk-menu-items-001 .vatra-albums-danger-001").click();
  await profilePage.locator(".ui-vatra-albums-confirm-001 .vatra-albums-danger-001").click();
  await profilePage.waitForFunction(()=>window.__feedTestPosts.find(post=>post.id===window.__vatraGalleryFixture)?.media_items.length===1);
  const preserved=await profilePage.evaluate(()=>window.__feedTestPosts.find(post=>post.id===window.__vatraGalleryFixture));
  assert.equal(preserved.body,"Keep this text","Bulk photo deletion must preserve post text");
  assert.equal(preserved.media_items[0].media_kind,"video","Bulk photo deletion must preserve unselected video");
  await profilePage.waitForFunction(()=>!document.querySelector(".vatra-album-selection-active-001"));
  assert.ok(await profilePage.evaluate(()=>(window.__vatraGalleryQueries||[]).some(q=>
   q.includes('media_items.cs.[{"media_kind":"image"}]'))),
   "Photos query must include modern JSONB attachments on the server");
  await profilePage.locator("#profile-tab-videos").click();
  assert.equal(await profilePage.locator("#profile-videos-section").isVisible(),true,
   "Video tab must open a real on-demand gallery");
  await profilePage.waitForFunction(()=>document.querySelectorAll("#profile-video-gallery .profile-media-tile").length===1);
  assert.equal(await profilePage.locator("#profile-video-gallery .profile-media-tile").count(),1,
   "Video from a mixed attachment post must appear only in the Videos tab");
  assert.ok(await profilePage.evaluate(()=>(window.__vatraGalleryQueries||[]).some(q=>
   q.includes('media_items.cs.[{"media_kind":"video"}]'))),
   "Videos query must include JSONB media attachments on the server");
  await profilePage.evaluate(()=>{
   window.__feedTestPosts=window.__feedTestPosts.filter(post=>post.id!==window.__vatraGalleryFixture);
   window.dispatchEvent(new Event("vatra:profile-media-changed"));
  });
  await profilePage.locator("#profile-tab-posts").click();
  assert.equal(await profilePage.locator("#profile-write-post").isVisible(),true,
   "Only the signed-in member may open the real post creator on their profile");
  await profilePage.locator("#profile-write-post").click();
  await profilePage.locator("#profile-compose-dialog").waitFor({state:"visible"});
  assert.equal(await profilePage.locator("#profile-compose-dialog").evaluate(el=>el.open),true);
  assert.equal(await profilePage.locator("#profile-compose-dialog").evaluate(
   el=>el.classList.contains("vatra-post-composer-dialog")),true,
   "Profile and Feed must use the same post editor");
  await profilePage.locator("#profile-compose-media").setInputFiles({
   name:"vatra-test.png",mimeType:"image/png",
   buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC0lEQVR42mP8/x8AAwMCAO+jXNcAAAAASUVORK5CYII=","base64")
  });
  assert.equal(await profilePage.locator(".vatra-post-composer-next-001").isEnabled(),true,
   "Selecting photo without text unlocks the Profile editor");
  await profilePage.locator(".vatra-post-composer-next-001").click();
  assert.equal(await profilePage.locator(".vatra-post-composer-settings").isVisible(),true,
   "Media-only Profile post must reach visibility settings");
  await profilePage.locator(".vatra-post-composer-back-001").click();
  await profilePage.locator("#profile-compose-media-remove").click();
  assert.equal(await profilePage.locator("#profile-compose-text").getAttribute("maxlength"),"20000");
  await profilePage.locator("#profile-compose-text").fill("x".repeat(18000));
  assert.equal(await profilePage.locator("#profile-compose-counter").isVisible(),true);
  await profilePage.locator("#profile-compose-text").fill(injectionText);
  await profilePage.locator(".vatra-post-composer-next-001").click();
  await profilePage.locator("#profile-compose-submit").click();
  await profilePage.waitForFunction(()=>document.querySelectorAll("#profile-posts .feed-post-card").length===1);
  assert.equal((await profilePage.locator("#profile-posts .feed-post-body").textContent()).trim(),injectionText);
  // Year/month filters must restrict database results, not just hide the
  // first loaded page on the client. The mock records actual date predicates.
  assert.equal(await profilePage.locator("#profile-post-filter-button").isVisible(),true);
  await profilePage.locator("#profile-post-filter-button").click();
  assert.equal(await profilePage.locator("#profile-post-filter-panel").isVisible(),true);
  assert.equal(await profilePage.locator("#profile-post-filter-month").isDisabled(),true);
  const filterYear=await profilePage.evaluate(()=>String(new Date().getFullYear()));
  await profilePage.evaluate(year=>{
   const item=(name,month)=>({
    id:"period-"+name,author_vatra_id:654321,visibility:"public",
    body:"Period "+name,
    created_at:new Date(Number(year),month-1,12,12).toISOString()
   });
   window.__feedTestPosts.push(item("october",10),item("november",11));
  },filterYear);
  await profilePage.locator("#profile-post-filter-year").selectOption(filterYear);
  assert.equal(await profilePage.locator("#profile-post-filter-month").isEnabled(),true);
  await profilePage.locator("#profile-post-filter-month").selectOption("10");
  await profilePage.waitForFunction(()=>document.querySelector("#profile-posts")?.dataset.loading==="false"&&
   document.querySelectorAll("#profile-posts .feed-post-card").length===1&&
   document.querySelector("#profile-posts .feed-post-body")?.textContent==="Period october");
  assert.equal(await profilePage.locator("#profile-post-filter-button").getAttribute("data-active"),"true");
  await profilePage.locator("#profile-post-filter-month").selectOption("11");
  await profilePage.waitForFunction(()=>document.querySelector("#profile-posts")?.dataset.loading==="false"&&
   [...document.querySelectorAll("#profile-posts .feed-post-body")].some(el=>el.textContent==="Period november"));
  await profilePage.locator("#profile-post-filter-reset").click();
  await profilePage.waitForFunction(()=>document.querySelector("#profile-posts")?.dataset.loading==="false"&&
   document.querySelectorAll("#profile-posts .feed-post-card").length===3);
  assert.equal(await profilePage.locator("#profile-post-filter-status").isVisible(),false);
  assert.equal(await profilePage.locator("#profile-post-filter-panel").isVisible(),false);
  assert.equal(await profilePage.locator("#profile-posts img").count(),0,
   "Profile posts render user input as text, not executable HTML");
  assert.equal(await profilePage.locator("#profile-compose-dialog").evaluate(el=>el.open),false);
  assert.equal((await profilePage.locator("#profile-status").textContent()).trim(),
   language==="en"?"Add a status":"Додайте статус");
  assert.equal(await profilePage.locator("footer:not(dialog footer), .auth-footer-content").count(),0,
   "The personal profile must not show a page-level or guest legal footer");
  assert.equal(await profilePage.locator("dialog .ui-profile-editor-record-footer-001").count(),1,
   "The record editor retains its own semantic dialog footer");
  assert.ok(new URL(profilePage.url()).pathname.endsWith("/VATRA/id654321"),
   "The signed-in member profile must use /idN");
  // A direct /idN bookmark is handled by the GitHub Pages 404 fallback.
  // The browser must still render the real profile without showing the error.
  const rawProfile=await profilePage.request.get(base+"id789012");
  assert.equal(rawProfile.status(),404,"GitHub Pages cannot serve dynamic member URLs with HTTP 200");
  const routerHTML=await rawProfile.text();
  assert.ok(/src="\/VATRA\/assets\/js\/not-found\.js(?:\?rev=[a-f0-9]{40})?"/.test(routerHTML),
   "Deep member URLs must use the custom 404 router");
  const templateResponse=await profilePage.request.get(base+"profile.html");
  assert.equal(templateResponse.status(),200,"Internal profile template must remain fetchable");
  assert.ok((await templateResponse.text()).includes('id="profile-app"'),
   "Router must load the genuine profile document");
  if(language==="uk"){
   await profilePage.goto(base+"id789012?story-sequence-test=1",{waitUntil:"domcontentloaded"});
   await profilePage.locator("#profile-app").waitFor({state:"visible",timeout:14000});
   await profilePage.waitForFunction(()=>document.querySelector("#profile-avatar-wrap")?.classList.contains("has-active-story"));
   await profilePage.locator("#profile-avatar-trigger").click();
   await profilePage.locator("#profile-avatar-story").click();
   await profilePage.locator("#profile-story-viewer").waitFor({state:"visible"});
   assert.equal(await profilePage.locator("#profile-story-viewer-text").textContent(),"First story");
   assert.equal(await profilePage.locator("#profile-story-position").textContent(),"1 / 2");
   assert.equal(await profilePage.locator("#profile-story-prev").isDisabled(),true);
   assert.equal(await profilePage.locator("#profile-story-viewer .vatra-story-progress-segment-001").count(),1);
   const reads=await profilePage.evaluate(()=>window.__profileStoryReads);
   await profilePage.locator("#profile-story-next").click();
   assert.equal(await profilePage.locator("#profile-story-viewer-text").textContent(),"Second story");
   assert.equal(await profilePage.locator("#profile-story-position").textContent(),"2 / 2");
   assert.equal(await profilePage.locator("#profile-story-next").isDisabled(),true);
   await profilePage.locator("#profile-story-prev").click();
   assert.equal(await profilePage.locator("#profile-story-viewer-text").textContent(),"First story");
   assert.equal(await profilePage.evaluate(()=>window.__profileStoryReads),reads,"Profile navigation must reuse its authorized story snapshot");
   await profilePage.locator("#profile-story-viewer-close").click();
  }
  const profileResponse=await profilePage.goto(base+"id789012",{waitUntil:"domcontentloaded"});
  assert.equal(profileResponse?.status(),404,"Direct /idN navigation uses GitHub Pages fallback");
  await profilePage.locator("#profile-app").waitFor({state:"visible",timeout:14000});
  assert.equal(new URL(profilePage.url()).pathname,"/VATRA/id789012",
   "The visitor must retain only the clean /idN URL");
  assert.equal(await profilePage.locator(".error-card").count(),0,
   "The 404 error screen must be replaced by the real profile");
  assert.equal(await profilePage.locator("#profile-status").isVisible(),false,
   "A visitor sees no placeholder when another member has not set a status");
  assert.equal((await profilePage.locator("#profile-heading").textContent()).trim(),
   language==="en"?"VATRA user · ID 789012":"Користувач VATRA · ID 789012");

  await profilePage.locator("#profile-tab-photos").click();
  await profilePage.locator(".ui-vatra-albums-controls-001").waitFor({state:"visible"});
  assert.equal(await profilePage.locator(".vatra-albums-tab-001").count(),2,"Photos must only contain Photos and Albums tabs");
  await profilePage.locator(".vatra-albums-tab-001").nth(1).click();
  await profilePage.locator(".vatra-albums-card-001").first().waitFor({state:"visible",timeout:6000});
  assert.equal(await profilePage.locator(".ui-vatra-albums-controls-001 .vatra-albums-primary-001").isVisible(),false,
   "A visitor must not see the create-album action on another member's profile");
  await profilePage.locator("#profile-tab-posts").click();

  // Visitor-only regression: the close handler must never reference the
  // owner-only upload state before it exists.
  await profilePage.locator("#profile-avatar-trigger").hover();
  await profilePage.locator("#profile-avatar-menu").waitFor({state:"visible"});
  assert.equal(await profilePage.locator("#profile-avatar-photo").isVisible(),true);
  assert.equal(await profilePage.locator("#profile-avatar-story").isVisible(),true);
  assert.equal(await profilePage.locator("#profile-visitor-story").count(),0);
  assert.equal(await profilePage.locator("#profile-avatar-change").isVisible(),false);
  await profilePage.locator("#profile-avatar-photo").click();
  assert.equal(await profilePage.locator("#profile-media-viewer").evaluate(el=>el.open),true,
   "Visitor avatar should open in the shared photo dialog");
  await profilePage.locator("#profile-media-viewer-close").click();
  assert.equal(await profilePage.locator("#profile-media-viewer").evaluate(el=>el.open),false,
   "The close button must work for a friend's avatar (not just our own)");
  await profilePage.locator("#profile-avatar-trigger").click();
  await profilePage.locator("#profile-avatar-photo").click();
  await profilePage.keyboard.press("Escape");
  assert.equal(await profilePage.locator("#profile-media-viewer").evaluate(el=>el.open),false,
   "Escape must also dismiss the friend's avatar and release modal scroll lock");
  await profilePage.locator("#profile-avatar-trigger").click();
  await profilePage.locator("#profile-avatar-story").click();
  await profilePage.locator("#profile-story-viewer").waitFor({state:"visible",timeout:15000});
  assert.equal(await profilePage.locator("#profile-story-viewer").evaluate(el=>el.open),true,"Story opens from the same visitor menu");
  await profilePage.locator("#profile-story-viewer-close").click();

  assert.equal(await profilePage.locator("#profile-write-post").isVisible(),false,
   "The personal post action must not appear on other members' profiles");
  const visitorColumns=await profilePage.locator("#profile-posts-section").evaluate(section=>{
   const about=section.querySelector("#profile-about-card")?.getBoundingClientRect();
   const posts=section.querySelector(".profile-posts-main")?.getBoundingClientRect();
   return {width:section.getBoundingClientRect().width,
    aboutWidth:about?.width,postsWidth:posts?.width,
    aligned:Math.abs((about?.top||0)-(posts?.top||0))<3};
  });
  assert.ok(visitorColumns.aligned&&
   Math.abs(visitorColumns.aboutWidth-profileColumns.aboutWidth)<2&&
   Math.abs(visitorColumns.postsWidth-profileColumns.postsWidth)<2,
   "Owner and visitor profiles must have matching About/Posts columns: "+
   JSON.stringify({profileColumns,visitorColumns}));
  assert.equal(await profilePage.locator("#profile-post-filter-button").isVisible(),true,
   "Visitors can filter the publications they are allowed to see");
  assert.equal(await profilePage.locator("#profile-about-text").isVisible(),false,
   "An absent short biography must not show placeholder text");
  assert.equal(await profilePage.locator("#profile-friend-button").isVisible(),true,
   "Other member profile must offer Add Friend");
  assert.equal(await profilePage.locator("#profile-message-button").count(),0);
  assert.equal(await profilePage.locator("#profile-friend-button svg").count(),1,
   "Visitor's add-friend button needs a persistent line icon");
  assert.equal(await profilePage.locator("#profile-tab-friends").isVisible(),false,
   "Friends are accessible from the About-side Friends card, not the main tabs");
  assert.equal(await profilePage.locator("#profile-more-menu").isVisible(),true,
   "Visitors have a clearly visible More menu beside friend actions");
  const visitorFriendButton=profilePage.locator("#profile-friend-button");
  await profilePage.waitForFunction(()=>{const el=document.querySelector("#profile-friend-button");return el?.dataset.friendState==="none"&&!el.disabled;});
  await visitorFriendButton.click();
  await profilePage.waitForFunction(()=>{const el=document.querySelector("#profile-friend-button");return el?.dataset.friendState==="outgoing"&&!el.disabled;});
  await profilePage.mouse.move(0,0);
  await visitorFriendButton.hover();
  await profilePage.locator("#profile-friend-menu-action").waitFor({state:"visible"});
  await profilePage.locator("#profile-friend-menu-action").hover();
  const friendMenuPlacement=await profilePage.locator("#profile-friend-menu").evaluate(el=>{const r=el.getBoundingClientRect(),header=document.querySelector(".feed-header").getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,headerBottom:header.bottom,viewportWidth:innerWidth,viewportHeight:innerHeight,topLayer:typeof el.showPopover!=="function"||el.matches(":popover-open")};});
  assert.ok(friendMenuPlacement.topLayer&&friendMenuPlacement.top>=friendMenuPlacement.headerBottom&&friendMenuPlacement.bottom<=friendMenuPlacement.viewportHeight&&friendMenuPlacement.left>=0&&friendMenuPlacement.right<=friendMenuPlacement.viewportWidth,"Friend menu must remain above the page content and inside the usable viewport: "+JSON.stringify(friendMenuPlacement));
  await profilePage.waitForTimeout(430);
  assert.equal(await profilePage.locator("#profile-friend-menu-action").isVisible(),true,
   "Request cancellation must remain reachable while moving from button into submenu");
  const friendColor=await profilePage.locator("#profile-friend-menu").evaluate(el=>getComputedStyle(el).backgroundColor);
  assert.equal(friendColor,"rgb(255, 255, 255)","Friend-request submenu must match white VATRA surfaces");
  await profilePage.evaluate(()=>{window.__vatraFriendDenyDelete=false;});
  await profilePage.locator("#profile-friend-menu-action").click();
  await profilePage.waitForFunction(()=>{const el=document.querySelector("#profile-friend-button");return el?.dataset.friendState==="none"&&!el.disabled;});
  assert.equal(await profilePage.locator("#profile-friend-menu").isVisible(),false,"Cancel request must close the submenu");
  assert.equal(await profilePage.evaluate(()=>window.__vatraFriendActionRows.length),0,"Cancel request must remove the pending friendship from the fixture");
  await profilePage.locator("#profile-more-trigger").click();
  const moreColor=await profilePage.locator("#profile-more-panel").evaluate(el=>getComputedStyle(el).backgroundColor);
  assert.equal(moreColor,"rgb(255, 255, 255)","More submenu must not have a dark visual theme");
  assert.equal(await profilePage.locator("#profile-report-open").isVisible(),true,
   "Visitor's More menu exposes the report action");
  assert.equal(await profilePage.locator("#profile-report-open svg").count(),1,
   "Report action retains the accessible SVG icon in the menu");
  // A photo-specific report can open above the existing avatar viewer and
  // binds to a concrete profile-owned avatar path without submitting it.
  const reportTarget="789012/avatar/test-visitor-photo.webp";
  await profilePage.evaluate(path=>window.VATRA_REPORT_PROFILE_PHOTO?.(path),reportTarget);
  assert.equal(await profilePage.locator("#profile-report-dialog").evaluate(el=>el.open),true,
   "Visitors should be able to report a specific profile photo");
  assert.ok((await profilePage.locator("#profile-report-content").textContent()).includes(
   language==="en"?"Why are you reporting this photo?":"Чому ви скаржитеся на цю фотографію?"));
  await profilePage.locator(".ui-profile-report-option-001").first().click();
  assert.ok((await profilePage.locator("#profile-report-content").textContent()).includes(
   language==="en"?"Profile photo":"Фотографія профілю"));
  assert.ok((await profilePage.locator(".ui-profile-report-photo-preview-001").getAttribute("src")).includes(reportTarget));
  await profilePage.locator("#profile-report-close").click();
  assert.equal(await profilePage.locator("#profile-report-dialog").evaluate(el=>el.open),false);
  await profilePage.waitForFunction(()=>!document.querySelector("#profile-report-content").childElementCount);
  await profilePage.evaluate(()=>{
   window.__reportProbeTarget={type:"post",owner:"789012",viewer:"123456",postId:"10000000-0000-4000-8000-000000000001",path:"789012/posts/00000000-0000-4000-8000-000000000001.jpg"};
   window.__reportProbePayloads=[];window.__reportProbeResolve=null;
   window.__reportProbeClient={from(){return {insert(data){window.__reportProbePayloads.push(data);return new Promise(resolve=>{window.__reportProbeResolve=resolve;});}};}};
   if(!VATRA_REPORT.open(window.__reportProbeClient,window.__reportProbeTarget))throw Error("Cannot open report probe");
   window.__reportProbeTarget.postId="10000000-0000-4000-8000-000000000002";
  });
  await profilePage.locator(".ui-profile-report-option-001").first().click();
  await profilePage.locator("#profile-report-submit").click();
  await profilePage.waitForFunction(()=>typeof window.__reportProbeResolve==="function");
  assert.equal(await profilePage.evaluate(()=>window.__reportProbePayloads[0].post_id),"10000000-0000-4000-8000-000000000001","Submission must retain the reviewed target");
  await profilePage.evaluate(()=>document.querySelector("#profile-report-dialog").close());
  await profilePage.waitForFunction(()=>!document.querySelector("#profile-report-content").childElementCount);
  await profilePage.evaluate(()=>{if(!VATRA_REPORT.open(window.__reportProbeClient,window.__reportProbeTarget))throw Error("Cannot reopen report");window.__reportProbeResolve({error:null});});
  await profilePage.waitForFunction(()=>document.querySelectorAll(".ui-profile-report-option-001").length===7);
  assert.equal(await profilePage.locator(".vatra-profile-report-done-001").count(),0,"Old response must not replace the new report");
  await profilePage.locator("#profile-report-close").click();

  await profilePage.locator("#profile-more-trigger").click();
  assert.equal(await profilePage.locator("#profile-block-toggle").isVisible(),true,
   "The More menu exposes Block next to Report");
  assert.equal(await profilePage.locator("#profile-block-toggle svg").count(),1);
  const firstVisitorName=await profilePage.evaluate(()=>window.VATRA_LANGUAGE.personLabel(document.querySelector("#profile-heading").textContent,"accusative"));
  assert.ok((await profilePage.locator("#profile-block-toggle").getAttribute("aria-label")).includes(firstVisitorName),
   "Block action must identify only the first name, not the surname");
  assert.equal(await profilePage.locator(".ui-profile-block-member-icon-001").count(),1,
   "VATRA block icon should depict a member with a prohibition marker");
  assert.equal(await profilePage.locator(".ui-profile-report-warning-icon-001").count(),1,
   "VATRA report icon should depict a warning in a message bubble");
  await profilePage.locator("#profile-block-toggle").click();
  assert.equal(await profilePage.locator("#profile-confirm-dialog").isVisible(),true,
   "Blocking opens a custom styled dialog instead of window.confirm");
  assert.ok((await profilePage.locator("#profile-confirm-heading").textContent()).includes(
   language==="en"?"Block":"Заблокувати"));
  await profilePage.locator("#profile-confirm-cancel").click();
  assert.equal(await profilePage.locator("#profile-confirm-dialog").isVisible(),false,
   "Cancel closes the dialog without persisting a block");
  await profilePage.locator("#profile-more-trigger").click();
  await profilePage.locator("#profile-block-toggle").click();
  await profilePage.keyboard.press("Escape");
  assert.equal(await profilePage.locator("#profile-confirm-dialog").isVisible(),false,
   "Escape dismisses the modal and preserves the user's current state");
  assert.equal(await profilePage.locator("#profile-edit-open").isVisible(),false,
   "Visitors cannot edit another member's page");
  assert.equal((await profilePage.locator("#feed-menu-name").textContent()).trim(),"Тест",
   "The header must retain the signed-in first name when viewing another profile");
  assert.equal((await profilePage.locator("#feed-menu-name").textContent()).trim(),"Тест",
   "Own given name beside avatar must not be replaced by the visited member's identity");
  // A blocked member still sees public header artwork and name, but cannot
  // view personal details, posts, friends or stories.
  await profilePage.goto(base+"id789012?block-test=them",{waitUntil:"domcontentloaded"});
  await profilePage.locator("#profile-app").waitFor({state:"visible",timeout:14000});
  // Visible shell can precede the async RLS/block checks on a cold page load.
  // Validate the *ready, locked* state instead of racing initialization.
  await profilePage.waitForFunction(()=>
   document.body.dataset.authReady==="true"&&
   document.body.dataset.profileLocked==="true",null,{timeout:14000});
  assert.equal(await profilePage.locator(".profile-locked-notice[data-lock-reason='block']").isVisible(),true);
  const lockedGap=await profilePage.evaluate(()=>
   document.querySelector(".profile-locked-notice").getBoundingClientRect().top-
   document.querySelector(".profile-hero").getBoundingClientRect().bottom);
  assert.ok(lockedGap>=12&&lockedGap<=22,
   "Restricted profiles must have one gap below the hero: "+lockedGap);
  assert.equal(await profilePage.locator("#profile-cover-photo").isVisible(),true);
  assert.equal(await profilePage.locator("#profile-avatar").isVisible(),true);
  assert.equal(await profilePage.locator(".profile-panels").isVisible(),false);
  assert.equal(await profilePage.locator("#profile-message-button").count(),0);
  assert.equal(await profilePage.locator("#profile-friend-button").isVisible(),false);
  assert.equal(await profilePage.locator("#profile-more-menu").isVisible(),true);
  await profilePage.locator("#profile-more-trigger").click();
  assert.equal(await profilePage.locator("#profile-block-toggle").isVisible(),true);
  assert.ok((await profilePage.locator(".vatra-profile-locked-description-001").textContent()).includes(
   language==="en"?"restricted your access":"обмежив вам доступ"));
  await profilePage.goto(base+"id789012?block-test=me",{waitUntil:"domcontentloaded"});
  await profilePage.locator("#profile-app").waitFor({state:"visible",timeout:14000});
  await profilePage.waitForFunction(()=>document.body.dataset.authReady==="true"&&document.body.dataset.profileLocked==="true",null,{timeout:14000});
  assert.equal(await profilePage.locator("#profile-block-toggle").getAttribute("data-blocked"),"true");
  assert.equal(await profilePage.locator(".profile-locked-notice[data-lock-reason='block']").isVisible(),true);
  assert.equal(await profilePage.locator("#profile-last-seen").isVisible(),false);
  assert.equal(await profilePage.locator(".vatra-profile-locked-description-001").count(),0);
  assert.equal(await profilePage.locator("#profile-unblock-direct").isVisible(),true);
  await profilePage.locator("#profile-unblock-direct").click();
  assert.equal(await profilePage.locator("#profile-confirm-dialog").isVisible(),true);
  await profilePage.locator("#profile-confirm-cancel").click();
  await profilePage.locator("#profile-more-trigger").click();
  assert.equal(await profilePage.locator("#profile-block-toggle").evaluate(el=>getComputedStyle(el).color),"rgb(36, 94, 189)");
  await profilePage.locator("#profile-more-trigger").click();
  // Test a genuinely private route after the public visitor geometry checks.
  await profilePage.goto(base+"id789012?locked-test=1&photo=avatar",{waitUntil:"domcontentloaded"});
  await profilePage.locator("#profile-app").waitFor({state:"visible",timeout:14000});
  assert.equal(await profilePage.locator(".profile-locked-notice").isVisible(),true,
   "The locked mock profile must show its privacy notice");
  // Private profiles still show their portrait and cover, but all fullscreen
  // viewer, story and avatar action entry points are blocked in the UI.
  await profilePage.locator("#profile-cover-photo").waitFor({state:"visible",timeout:14000});
  assert.equal(await profilePage.locator("#profile-cover-image").evaluate(el=>el.classList.contains("has-photo")),true);
  assert.equal(await profilePage.locator("#profile-avatar").evaluate(el=>el.classList.contains("has-photo")),true,
   "A locked profile still displays its public avatar alongside its cover");
  assert.equal(await profilePage.locator("#profile-cover-view").isVisible(),false,
   "Private cover remains visible without a clickable full-screen target");
  assert.equal(await profilePage.locator("#profile-avatar-trigger").isDisabled(),true,
   "Private portrait must not open a viewer or active-story menu");
  assert.equal(await profilePage.locator("#profile-avatar-trigger").evaluate(el=>getComputedStyle(el).opacity),"1",
   "A private profile's disabled avatar button must never fade the uploaded portrait");
  assert.equal(await profilePage.locator("#profile-avatar-menu").isVisible(),false);
  await profilePage.evaluate(()=>window.VATRA_OPEN_PROFILE_AVATAR?.());
  assert.equal(await profilePage.locator("#profile-media-viewer").evaluate(el=>el.open),false);
  assert.equal(await profilePage.locator("#profile-story-viewer").evaluate(el=>el.open),false,
   "Locked portrait cannot open a story");
  assert.equal(await profilePage.locator(".profile-panels").isVisible(),false,
   "Locked members' posts and personal information remain private");
  await profilePage.goto(base+"id999999",{waitUntil:"domcontentloaded"});
  await profilePage.locator("#profile-app").waitFor({state:"visible",timeout:14000});
  assert.equal((await profilePage.locator("#profile-heading").textContent()).trim(),
   language==="en"?"User not found":"Користувача не знайдено");
  assert.equal(await profilePage.locator(".profile-hero").isVisible(),true);
  assert.equal(await profilePage.locator("#profile-cover-image").isVisible(),true);
  const systemCover=await profilePage.locator("#profile-cover-system").evaluate(el=>({
   tag:el.tagName.toLowerCase(),
   image:getComputedStyle(el).backgroundImage,
   expected:window.VATRA_AVATAR?.coverAsset?.(el.dataset.vatraCoverState)
  }));
  assert.equal(systemCover.tag,"span","The default cover must not be an image request");
  assert.ok(systemCover.expected?.startsWith("data:image/svg+xml,")&&
   systemCover.image.includes(systemCover.expected),
   "The missing member's cover is rendered by CSS SVG, not a separate file");
  assert.equal(systemCover.expected,await profilePage.evaluate(()=>window.VATRA_AVATAR.coverAsset("default")),
   "Missing users must use the same fallback cover as ordinary profiles");
  assert.equal(await profilePage.locator("#profile-avatar").isVisible(),true);
  assert.equal(await profilePage.locator("body").getAttribute("data-vatra-profile-unavailable"),"not-found");
  const missingAlignment=await profilePage.evaluate(()=>{
   const avatar=document.querySelector("#profile-avatar").getBoundingClientRect();
   const title=document.querySelector("#profile-heading").getBoundingClientRect();
   return Math.abs((avatar.top+avatar.bottom)/2-(title.top+title.bottom)/2);
  });
  assert.ok(missingAlignment<14,
   "Unavailable avatar and title must share a visually centered baseline: "+missingAlignment);
  const fallbackStyle=await profilePage.locator("#profile-avatar").evaluate(el=>{
   const style=getComputedStyle(el),head=getComputedStyle(el,"::before");
   const width=el.getBoundingClientRect().width;
   return {image:style.backgroundImage,head:head.content,
    headCenter:(parseFloat(head.left)+parseFloat(head.width)/2)/width};
  });
  assert.ok(fallbackStyle.image.includes("/VATRA/assets/vatryk/vatryk-not-found.webp"),
   "A non-existent member must display its own Vatryk WebP");
  assert.equal(fallbackStyle.head,"none",
   "The old CSS silhouette must not cover the neutral SVG image");
  const avatarRim=await profilePage.locator("#profile-avatar-wrap").evaluate(wrap=>{
   const avatar=wrap.querySelector("#profile-avatar");
   const rim=()=>getComputedStyle(wrap,"::before");
   const before=rim().backgroundColor;
   wrap.classList.add("has-active-story");
   const duringStory=rim().backgroundImage;
   wrap.classList.remove("has-active-story");
   return {
    state:wrap.dataset.vatraRingKind,
    disabledOpacity:getComputedStyle(wrap.querySelector("#profile-avatar-trigger")).opacity,
    avatarOpacity:getComputedStyle(avatar).opacity,
    rimBackground:before,
    storyBackground:duringStory,
    avatarBorder:getComputedStyle(avatar).borderTopColor
   };
  });
  assert.equal(avatarRim.disabledOpacity,"1",
   "Noninteractive system portraits must remain fully opaque");
  assert.equal(avatarRim.avatarOpacity,"1");
  assert.equal(avatarRim.state,"not-found");
  assert.equal(avatarRim.rimBackground,"rgb(255, 255, 255)",
   "A neutral avatar has a white ring by default");
  assert.ok(avatarRim.storyBackground.includes("conic-gradient"),
   "An active story must use the VATRA gradient ring, including system portraits");
  assert.equal(avatarRim.avatarBorder,"rgb(255, 255, 255)",
   "The image is separated from its colored ring by a white border");

  assert.equal(await profilePage.locator(".profile-actions").count(),0);
  assert.equal(await profilePage.locator(".profile-panels").count(),0);
  assert.equal(await profilePage.locator(".social-profile-tabs").count(),0,
   "Missing profile keeps default cover and avatar without fake actions");
  await profilePage.waitForFunction(()=>document.querySelector("#feed-header-avatar")?.classList.contains("has-photo"));
  assert.equal(await profilePage.locator("#feed-header-avatar").evaluate(el=>el.classList.contains("has-photo")),true,
   "Own header photo must persist on a missing VATRA ID");
  for(const [state,title] of [
   ["deleted",language==="en"?"User deleted":"Користувача видалено"],
   ["blocked",language==="en"?"User blocked":"Користувача заблоковано"]
  ]){
   await profilePage.goto(base+"id999999?state-test="+state,{waitUntil:"domcontentloaded"});
   await profilePage.locator("#profile-app").waitFor({state:"visible",timeout:14000});
   assert.equal((await profilePage.locator("#profile-heading").textContent()).trim(),title);
   assert.equal(await profilePage.locator("#profile-avatar").getAttribute("data-vatra-avatar-state"),state);
   assert.equal(await profilePage.locator("#profile-avatar-wrap").getAttribute("data-vatra-ring-kind"),state);
   assert.equal(await profilePage.locator("body").getAttribute("data-vatra-profile-unavailable"),state);
   const gap=await profilePage.evaluate(()=>{
    const portrait=document.querySelector("#profile-avatar").getBoundingClientRect();
    const heading=document.querySelector("#profile-heading").getBoundingClientRect();
    return Math.abs((portrait.top+portrait.bottom)/2-(heading.top+heading.bottom)/2);
   });
   assert.ok(gap<14,"System profile avatar/title must align for "+state+": "+gap);
   const neutralArt=await profilePage.locator("#profile-avatar").evaluate(el=>({
    actualAvatar:window.VATRA_AVATAR.asset(el.dataset.vatraAvatarState),
    sharedAvatar:window.VATRA_AVATAR.asset("default"),
    actualCover:window.VATRA_AVATAR.coverAsset(el.dataset.vatraAvatarState),
    sharedCover:window.VATRA_AVATAR.coverAsset("default")
   }));
   assert.ok(neutralArt.actualAvatar?.endsWith("/VATRA/assets/vatryk/vatryk-"+state+".webp")&&
    neutralArt.actualAvatar!==neutralArt.sharedAvatar,
    "Deleted and blocked members must use their own Vatryk WebP");
   assert.equal(neutralArt.actualCover,neutralArt.sharedCover,
    "Unavailable members must use the same neutral gradient as ordinary profiles without a cover");
   const neutralSvg=decodeURIComponent(neutralArt.actualCover);
   assert.ok(neutralSvg.includes('stop-color="#f3f5f8"')&&neutralSvg.includes('stop-color="#dce4ef"'),
    "Unavailable profiles retain the approved light blue-gray gradient");
   const renderedCover=await profilePage.locator("#profile-cover-system").evaluate(el=>getComputedStyle(el).backgroundImage);
   assert.ok(renderedCover.includes(neutralArt.sharedCover),"Unavailable profile actually renders the shared cover");
   const rim=await profilePage.locator("#profile-avatar-wrap").evaluate(el=>({
    background:getComputedStyle(el,"::before").backgroundColor,
    image:getComputedStyle(el,"::before").backgroundImage,
    avatarBorder:getComputedStyle(el.querySelector("#profile-avatar")).borderTopColor,
    active:el.classList.contains("has-active-story")
   }));
   assert.equal(rim.background,"rgb(255, 255, 255)",
    "All default/system portraits have the same white ring");
   assert.equal(rim.image,"none","System avatar without a story must have no gradient");
   assert.equal(rim.avatarBorder,"rgb(255, 255, 255)",
    "All system avatars keep one white photo border");
   assert.equal(rim.active,false,"Suspended and deleted accounts cannot have active stories");
   assert.equal(await profilePage.locator("#profile-avatar-trigger").isDisabled(),true);
   assert.equal(await profilePage.locator("#profile-media-viewer").evaluate(el=>el.open),false);
   const stateSvg=await profilePage.locator("#profile-avatar").evaluate(el=>({
    rendered:getComputedStyle(el).backgroundImage,
    expected:window.VATRA_AVATAR?.asset?.(el.dataset.vatraAvatarState)
   }));
   assert.ok(stateSvg.expected?.endsWith("/VATRA/assets/vatryk/vatryk-"+state+".webp")&&
    stateSvg.rendered.includes(stateSvg.expected),
    "System portrait must render the matching Vatryk WebP for "+state);
  }
  await profilePage.goto(base+"id789012?no-avatar-test=1",{waitUntil:"domcontentloaded"});
  await profilePage.locator("#profile-app").waitFor({state:"visible",timeout:14000});
  assert.equal(await profilePage.locator("#profile-avatar").getAttribute("data-vatra-avatar-state"),"default");
  assert.equal(await profilePage.locator("#profile-avatar-wrap").getAttribute("data-vatra-ring-kind"),"default");
  // A no-photo avatar always has a real white image border, even if its
  // decorative ::before ring is suppressed. Story ring colors are tested above
  // on an actual active story and on a representative system portrait.
  const unifiedEmptyIcons=await profilePage.evaluate(()=>{
   const about=document.querySelector("#profile-about-empty");
   const friends=document.querySelector("#profile-friends-preview-empty");
   if(!about||!friends)return null;
   const a=about.hidden,f=friends.hidden;
   about.hidden=false;friends.hidden=false;
   const aboutIcon=getComputedStyle(about.querySelector("svg"));
   const friendsIcon=getComputedStyle(friends,"::before");
   const sizes={
    about:[parseFloat(aboutIcon.width),parseFloat(aboutIcon.height)],
    friends:[parseFloat(friendsIcon.width),parseFloat(friendsIcon.height)]
   };
   about.hidden=a;friends.hidden=f;
   return sizes;
  });
  assert.deepEqual(unifiedEmptyIcons,{about:[52,52],friends:[52,52]},
   "Empty About and Friends blocks must use identical 52px icon containers");
  const selectedTab=profilePage.locator(".social-profile-tab-active").first();
  const tabStyle=await selectedTab.evaluate(el=>{
   const style=getComputedStyle(el),line=getComputedStyle(el,"::after");
   return {color:style.color,background:style.backgroundColor,
    lineColor:line.backgroundColor,lineHeight:parseFloat(line.height)};
  });
  assert.deepEqual(tabStyle,{color:"rgb(36, 100, 215)",
   background:"rgba(0, 0, 0, 0)",lineColor:"rgb(36, 100, 215)",lineHeight:3},
   "Profile tab must show blue text plus a 3px line without fill");
  await selectedTab.hover();
  assert.equal(await selectedTab.evaluate(el=>getComputedStyle(el).backgroundColor),
   "rgba(0, 0, 0, 0)","Selected tab hover must remain transparent");
  const defaultBorder=await profilePage.locator("#profile-avatar").evaluate(el=>
   getComputedStyle(el).borderTopColor);
  assert.equal(defaultBorder,"rgb(255, 255, 255)",
   "Default avatar must retain a visible white circular frame");
  assert.equal(await profilePage.locator("#profile-avatar-photo").isVisible(),false,"No photo menu action without an uploaded photo");
  const defaultSvg=await profilePage.locator("#profile-avatar").evaluate(el=>({
   rendered:getComputedStyle(el).backgroundImage,
   expected:window.VATRA_AVATAR?.asset?.("default")
  }));
  assert.ok(defaultSvg.expected?.startsWith("data:image/svg+xml,")&&
   defaultSvg.rendered.includes(defaultSvg.expected),
   "Default profile portrait is a CSS-embedded SVG");
  await profilePage.close();
 }
 await feedContext.close();
 console.log("VATRA Feed and Profile: UK/EN publishing, secured profile and mobile layout: OK");

 // Communities use a separate immutable sequence and canonical /clubN URLs.
 // Mock Supabase only: never create real communities during CI.
 const clubContext=await browser.newContext({locale:"uk-UA",serviceWorkers:"block"});
 await clubContext.route(url=>url.pathname.endsWith("/assets/js/host.js"),route=>route.fulfill({
  status:200,contentType:"text/javascript",body:"window.VATRA_HOST_ALLOWED=true;"
 }));
 await clubContext.route("**/cdn.jsdelivr.net/**",route=>route.fulfill({
  status:200,contentType:"text/javascript",body:`
  window.supabase={createClient:()=>({
   auth:{
    getUser:async()=>({data:{user:{id:"club-mock-user",
     email_confirmed_at:"2026-11-09T00:00:00Z",
     user_metadata:{first_name:"Тест",last_name:"VATRA"}}},error:null}),
    signOut:async()=>({error:null})
   },
   functions:{
    invoke:async(name,options)=>{
     window.__clubCacheInvocations=(window.__clubCacheInvocations||[]).concat([{
      name,method:options?.method
     }]);
     if(localStorage.getItem("vatra-test-cache-mode")==="hit")
      return {data:{data:[{club_id:77,category:"music",name:"Кешована спільнота",
       description:"Кеш Redis",created_at:"2026-11-13T00:00:00Z"}]},error:null};
     return {data:null,error:{message:"mock Edge unavailable"}};
    }
   },
   from:table=>table==="community_posts"?
    {select:()=>({
     eq(){return this;},order(){return this;},
     range:async(first,last)=>{
      window.__clubPostRanges=(window.__clubPostRanges||[]).concat([[first,last]]);
      return {data:JSON.parse(localStorage.getItem("vatra-test-club-posts")||"[]").slice(first,last+1),error:null};
     }
    })}:
    table==="community_follows"?
    {select:()=>({eq(){return this;},maybeSingle:async()=>({data:{club_id:1},error:null}),then(resolve,reject){return Promise.resolve({data:[],error:null}).then(resolve,reject);}})}:
    table==="public_profiles"?
    {select:()=>({in:async()=>({data:[],error:null})})}:
    table==="accounts"?
    {select:()=>({eq:()=>({maybeSingle:async()=>({data:{vatra_id:654321},error:null})})})}:
    {
     select:fields=>{
      const isDirectory=table==="communities"&&fields==="club_id,name,description,created_at,category";
      return {
       term:"",searchField:"name",filters:[],ids:null,
       eq(field,id){this.filters.push([field,String(id)]);return this;},
       in(field,ids){this.ids=[field,ids.map(String)];return this;},
       ilike(field,pattern){this.searchField=field;this.term=String(pattern).replace(/^%|%$/g,"").toLocaleLowerCase();return this;},
       order(){return this;},
       rows(){if(table!=="communities")return [];return JSON.parse(localStorage.getItem("vatra-test-clubs")||"[]")
        .filter(club=>this.filters.every(([field,id])=>String(club[field])===id)&&
         (!this.ids||this.ids[1].includes(String(club[this.ids[0]])))&&
         (!this.term||String(club[this.searchField]||"").toLocaleLowerCase().includes(this.term)));},
       async maybeSingle(){await new Promise(resolve=>setTimeout(resolve,270));return {data:this.rows()[0]||null,error:null};},
       async limit(n){if(isDirectory&&!this.ids)window.__clubDirectQueries=(window.__clubDirectQueries||0)+1;await new Promise(resolve=>setTimeout(resolve,270));return {data:this.rows().slice(0,n),error:null};},
       then(resolve,reject){return Promise.resolve({data:this.rows(),error:null}).then(resolve,reject);}
      };
     },
     insert:data=>({select:()=>({single:async()=>{
      const all=JSON.parse(localStorage.getItem("vatra-test-clubs")||"[]");
      const club={club_id:all.length+1,owner_id:"club-mock-user",...data,created_at:new Date().toISOString()};
      all.push(club);localStorage.setItem("vatra-test-clubs",JSON.stringify(all));
      return {data:{club_id:club.club_id},error:null};
     }})})
    }
  })};
  `
 }));
 for(const language of ["uk","en"]){
  await clubContext.addCookies([{name:"vatra-language",value:language,url:base}]);
  const page=await clubContext.newPage();
  if(language==="uk")await page.setViewportSize({width:1366,height:844});
  await page.addInitScript(lang=>{
   localStorage.setItem("vatra-language",lang);
  },language);
  const pageErrors=[];
  page.on("pageerror",err=>pageErrors.push(err.message));
  await page.goto(base+"communities",{waitUntil:"domcontentloaded"});
  assert.equal(await page.locator("#community-loading").isVisible(),true,
   "Communities loader must wait for the first directory query");
  await page.locator("#community-app").waitFor({state:"visible",timeout:15000});
  await page.waitForFunction(()=>document.body.dataset.authReady==="true",null,{timeout:15000});
  if(language==="uk")assertStableHeader(await navCenters(page),"Communities");
  assert.equal((await page.locator(".vatra-community-discovery-title-001").textContent()).trim(),
   language==="en"?"Communities":"Спільноти");
  const hero=page.locator("#community-discovery-banner");
  const heroImage=hero.locator(".ui-community-banner-art-001");
  await heroImage.waitFor({state:"visible"});
  assert.equal(await hero.locator("img").count(),0,"The directory panorama must be decorative");
  const dimensions=await heroImage.evaluate(async el=>{
   const url=getComputedStyle(el).backgroundImage.slice(4,-1).replace(/^["']|["']$/g,"");
   const img=new Image();img.src=url;await img.decode();
   return {width:img.naturalWidth,height:img.naturalHeight,filename:new URL(url).pathname.split("/").pop()};
  });
  assert.ok(dimensions.filename==="communities.webp"&&
   dimensions.width>=2000&&dimensions.height>=580&&
   dimensions.width/dimensions.height>=2.8,
   "The community banner must retain its high-resolution panoramic WebP source: "+JSON.stringify(dimensions));
  assert.equal(await hero.evaluate(el=>el.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true}))),false);
  assert.equal(await hero.locator("h2").textContent(),language==="en"?"Find your people":"Знайдіть своїх людей");
  const savedViewport=page.viewportSize();
  for(const size of [{width:1366,height:844},{width:390,height:844}]){
   await page.setViewportSize(size);
   const banner=await hero.evaluate(el=>{
    const img=el.querySelector(".ui-community-banner-art-001"),title=el.querySelector("h2"),copy=el.querySelector(".ui-community-banner-copy-001");
    const r=el.getBoundingClientRect(),i=img.getBoundingClientRect(),c=copy.getBoundingClientRect(),t=title.getBoundingClientRect(),header=document.querySelector(".feed-header").getBoundingClientRect();
    const sidebar=document.querySelector(".ui-community-discovery-sidebar-001").getBoundingClientRect(), workspace=el.parentElement.getBoundingClientRect();return {width:r.width,height:r.height,imageFills:Math.abs(i.width-r.width)<=1&&Math.abs(i.height-r.height)<=1&&getComputedStyle(img).backgroundSize==="cover",within:r.left>=0&&r.right<=innerWidth+1,copyInside:c.bottom<=r.bottom+1&&c.top>=r.top-1&&t.left>=r.left&&t.right<=r.right,inlineStart:r.left-(innerWidth>950?sidebar.right:workspace.left),inlineEnd:workspace.right-r.right,headerGap:r.top-header.bottom};
   });
   assert.ok(banner.width>0&&banner.within&&banner.copyInside&&banner.imageFills,"Cover image and copy must fill the banner: "+JSON.stringify(banner));
   assert.equal(Math.round(banner.height),size.width<=600?185:290,"Cover height must match profile");
   assert.ok(Math.abs(banner.inlineStart)<=2&&Math.abs(banner.inlineEnd)<=2,"Cover must span the complete content column: "+JSON.stringify(banner));
   assert.ok(Math.abs(banner.headerGap)<=2,"Cover must touch the header like the profile cover: "+JSON.stringify(banner));
  }
  if(savedViewport)await page.setViewportSize(savedViewport);
  assert.equal(await page.locator(".feed-sidebar").count(),0,
   "Communities has only the actual header navigation");
  assert.equal(await page.locator(".social-top-nav").isVisible(),true);
  assert.equal(await page.locator(".feed-header .feed-search-form").isVisible(),true,
   "Communities must share the same header search");
  assert.equal(await page.locator(".feed-nav-pending").count(),0);
  assert.equal(await page.locator("footer").count(),0);
  await page.evaluate(()=>{
   localStorage.removeItem("vatra-test-clubs");
   localStorage.removeItem("vatra-test-club-posts");
  });
  assert.equal(await page.locator("#community-create-panel").isVisible(),false,
   "Community creation must be collapsed until explicitly requested");
  await page.locator("#community-create-toggle").click();
  assert.equal(await page.locator("#community-create-toggle").getAttribute("aria-expanded"),"true");
  assert.equal(await page.locator("#community-create-panel").isVisible(),true);
  assert.equal(await page.locator("#community-business-enabled").count(),0,"Retired business option must not appear");
  await page.locator("#community-name").fill("Спільнота тесту");
  await page.locator("#community-description").fill("Опис перевірки");
  const categoryInput=page.locator("#community-category");
  assert.equal(await categoryInput.locator("option").count(),41,"Forty categories plus placeholder");
  assert.equal(await categoryInput.evaluate(el=>el.validity.valueMissing),true);
  await page.locator("#community-create-submit").click();
  assert.ok(new URL(page.url()).pathname.endsWith("/communities"),"Category must be selected before creating");
  await categoryInput.selectOption("music");
  const clubNavigations=[];
  const clubNavigationErrors=[];
  page.on("framenavigated",frame=>{
   if(frame===page.mainFrame())clubNavigations.push(new URL(frame.url()).pathname);
  });
  page.on("response",response=>{
   if(response.request().isNavigationRequest()&&response.status()===404)
    clubNavigationErrors.push(new URL(response.url()).pathname);
  });
  await page.locator("#community-create-submit").click();
  await page.waitForURL("**/club1",{timeout:16000});
  await page.locator("#club-heading").waitFor({state:"visible",timeout:16000});
  if(language==="uk")assertStableHeader(await navCenters(page),"Club");
  assert.equal((await page.locator("#club-heading").textContent()).trim(),"Спільнота тесту");
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("vatra-test-clubs"))[0].category),"music","Chosen category must be persisted");
  assert.equal((await page.locator("#club-public-id").textContent()).trim(),"Club ID 1");
  assert.equal(await page.evaluate(()=>"business_enabled" in JSON.parse(localStorage.getItem("vatra-test-clubs"))[0]),false,"Community creation no longer stores business flags");
  assert.equal((await page.locator("#club-description").textContent()).trim(),"Опис перевірки");
  const clubViewport=page.viewportSize();
  for(const size of [{width:1440,height:900},{width:390,height:844}]){
   await page.setViewportSize(size);
   const geometry=await page.evaluate(()=>{
    const rect=s=>document.querySelector(s).getBoundingClientRect();
    const cover=rect(".ui-club-cover-001"),head=rect(".feed-header"),summary=rect(".ui-club-summary-001"),posts=rect(".club-posts-section"),about=rect(".ui-club-side-001");
    return {height:cover.height,gap:cover.top-head.bottom,below:posts.top>=summary.bottom-1&&about.top>=summary.bottom-1,columns:innerWidth>760?posts.right<=about.left+1:about.bottom<=posts.top+1,overflow:document.documentElement.scrollWidth-innerWidth};
   });
   assert.ok(Math.abs(geometry.gap)<=2&&geometry.height===(size.width>600?230:160)&&geometry.below&&geometry.columns&&geometry.overflow<=3,"Club profile layout: "+JSON.stringify(geometry));
  }
  if(clubViewport)await page.setViewportSize(clubViewport);
  assert.ok(clubNavigationErrors.length===0&&
   clubNavigations.every(path=>path.startsWith("/VATRA/"))&&
   new URL(page.url()).pathname==="/VATRA/club1",
   "Creating a community must avoid HTTP 404 and finish at /clubN: "+
   JSON.stringify({clubNavigations,clubNavigationErrors}));
  await page.evaluate(()=>{
   window.__clubPostRanges=[];
   const rows=Array.from({length:25},(_,i)=>({
    id:"00000000-0000-4000-8000-"+String(i+101).padStart(12,"0"),
    author_vatra_id:654321,body:i===0?("VATRA community text ".repeat(30)+"#VATRA"):"VATRA community page "+(i+1),
    created_at:new Date(Date.now()-i*60000).toISOString(),media_items:[]
   }));
   localStorage.setItem("vatra-test-club-posts",JSON.stringify(rows));
  });
  await page.reload({waitUntil:"domcontentloaded"});
  await page.locator("#community-app").waitFor({state:"visible",timeout:15000});
  await page.waitForFunction(()=>document.querySelectorAll("#club-posts .feed-post-card").length>=12);
  assert.equal(await page.locator("#club-posts .feed-post-card").count(),12,
   "Community must mount only the first 12 posts, not all 25");
  const communityBody=page.locator("#club-posts .feed-post-body").first();
  const communityMore=communityBody.locator(".vatra-feed-post-read-more-001");
  assert.equal(await communityMore.getAttribute("aria-expanded"),"false");
  await communityMore.click();
  assert.equal(await communityBody.locator(".vatra-feed-post-hashtag-001").textContent(),"#VATRA");
  assert.equal(await communityBody.evaluate(el=>getComputedStyle(el).fontSize),"14.5px");
  await communityMore.click();
  assert.equal(await communityMore.getAttribute("aria-expanded"),"false");
  assert.deepEqual(await page.evaluate(()=>window.__clubPostRanges[0]),[0,11],
   "Community initial DB page must be bounded to twelve rows");
  await page.locator("#club-posts-more").click();
  await page.waitForFunction(()=>document.querySelectorAll("#club-posts .feed-post-card").length>=24);
  // Auto-paging may fetch the last row as the button scrolls into view.
  // A separate isVisible() + click() can race with the observer hiding it.
  // Wait until the final page is here OR a manual load is possible, then
  // check and dispatch in one browser task (the first click above remains real).
  await page.waitForFunction(()=>{
   const count=document.querySelectorAll("#club-posts .feed-post-card").length;
   const button=document.querySelector("#club-posts-more");
   return count>=25||(button&&!button.hidden&&!button.disabled);
  });
  await page.evaluate(()=>{
   if(document.querySelectorAll("#club-posts .feed-post-card").length>=25)return;
   const button=document.querySelector("#club-posts-more");
   if(button&&!button.hidden&&!button.disabled)button.click();
  });
  await page.waitForFunction(()=>document.querySelectorAll("#club-posts .feed-post-card").length>=25);
  assert.equal(await page.locator("#club-posts .feed-post-card").count(),25);
  assert.equal(await page.locator("#club-posts-more").isVisible(),false,
   "After the last page, the load-more control must disappear");
  assert.deepEqual(await page.evaluate(()=>window.__clubPostRanges),[[0,11],[12,23],[24,35]],
   "Exactly three bounded DB pages must load twenty-five posts");
  await page.goto(base+"club999",{waitUntil:"domcontentloaded"});
  await page.locator("#community-app").waitFor({state:"visible",timeout:15000});
  await page.waitForFunction(()=>document.body.dataset.authReady==="true",null,{timeout:15000});
  assert.equal((await page.locator("#club-heading").textContent()).trim(),
   language==="en"?"Community not found":"Спільноту не знайдено");
  await page.goto(base+"communities",{waitUntil:"domcontentloaded"});
  await page.locator("#community-app").waitFor({state:"visible",timeout:15000});
  await page.waitForFunction(()=>document.body.dataset.authReady==="true",null,{timeout:15000});
  assert.equal(await page.locator(".ui-community-card-001").count(),1);
  assert.equal(await page.locator(".ui-community-discovery-sidebar-001").count(),1);
  assert.equal(await page.locator(".vatra-discovery-workspace > .vatra-discovery-sidebar").count(),1);
  assert.equal(await page.locator(".vatra-discovery-tabs .vatra-discovery-nav-icon").count(),3);
  assert.equal(await page.locator(".ui-community-topic-001").count(),40,"All topics are reachable from the horizontal strip");
  assert.ok(await page.locator("#community-topics").evaluate(el=>{
   const list=document.querySelector(".ui-community-list-section-001");
   const banner=document.querySelector("#community-discovery-banner");
   return banner.getBoundingClientRect().bottom<=el.getBoundingClientRect().top+1&&el.getBoundingClientRect().bottom<=list.getBoundingClientRect().top+1;
  }),"Topic discovery must appear below the cover and above new communities");
  const topicCards=page.locator(".ui-community-topic-001");
  const topicPhotos=topicCards.locator(".ui-community-topic-photo-001");
  assert.equal(await topicCards.locator("img,a").count(),0,"Topic artwork must not be a native image or link");
  assert.deepEqual((await topicPhotos.evaluateAll(images=>images.map(el=>el.dataset.topicCover))).slice(0,6),["music","sport","travel","technology","education","art"]);
  const topicStrip=page.locator("#community-topic-grid"),nextTopic=page.locator(".ui-community-topic-arrow-right-001"),previousTopic=page.locator(".ui-community-topic-arrow-left-001");
  const topicViewport=page.viewportSize();
  await page.setViewportSize({width:1440,height:900});
  await topicStrip.scrollIntoViewIfNeeded();
  assert.ok(await topicStrip.evaluate(el=>el.scrollWidth>el.clientWidth&&getComputedStyle(el).overflowX==="auto"));
  const assertTopicGeometry=async(minWidth,expanded=false)=>{
   const geometry=await topicStrip.evaluate(el=>({
    width:el.clientWidth,
    cards:[...el.querySelectorAll(".ui-community-topic-001")].map(card=>{
     const r=card.getBoundingClientRect();return {width:r.width,height:r.height,ratio:r.width/r.height};
    })
   }));
   assert.ok(geometry.cards.every(card=>Math.abs(card.ratio-1.65)<.06&&(expanded||card.width>=minWidth)),
    "Topic cards must preserve their original 1.65:1 proportions without shrinking: "+JSON.stringify(geometry.cards.slice(0,6)));
  };
  await assertTopicGeometry(179);

  await page.waitForFunction(()=>document.querySelector(".ui-community-topic-arrow-left-001").disabled&&!document.querySelector(".ui-community-topic-arrow-right-001").disabled);
  const expectedTopicScroll=await topicStrip.evaluate(el=>{
   const step=el.firstElementChild.getBoundingClientRect().width+(parseFloat(getComputedStyle(el).columnGap)||0);
   return Math.min(el.scrollWidth-el.clientWidth,step*Math.max(1,Math.floor(el.clientWidth/step)-1));
  });
  await nextTopic.click();
  await page.waitForFunction(target=>Math.abs(document.querySelector("#community-topic-grid").scrollLeft-target)<=2,expectedTopicScroll);
  await page.waitForFunction(()=>!document.querySelector(".ui-community-topic-arrow-left-001").disabled);
  await previousTopic.click();
  await page.waitForFunction(()=>document.querySelector("#community-topic-grid").scrollLeft<=1);
  assert.equal(await topicStrip.evaluate(el=>el.dispatchEvent(new WheelEvent("wheel",{deltaY:-120,bubbles:true,cancelable:true}))),true,"At the first topic the page can still scroll up");
  await topicStrip.hover();
  await page.mouse.wheel(0,400);
  await page.waitForFunction(()=>document.querySelector("#community-topic-grid").scrollLeft>30);
  await page.mouse.wheel(0,-1200);
  await page.waitForFunction(()=>document.querySelector("#community-topic-grid").scrollLeft<=1);
  await page.setViewportSize({width:390,height:844});
  const mobileTopics=await topicStrip.evaluate(el=>({strip:el.clientWidth,scroll:el.scrollWidth,touch:getComputedStyle(el).touchAction,overflow:document.documentElement.scrollWidth-innerWidth}));
  assert.ok(mobileTopics.scroll>mobileTopics.strip&&(mobileTopics.touch.includes("pan-x")||mobileTopics.touch==="manipulation")&&mobileTopics.overflow<=3,"Mobile topics remain horizontally swipeable without page overflow: "+JSON.stringify(mobileTopics));
  await assertTopicGeometry(179);
  if(topicViewport)await page.setViewportSize(topicViewport);
  for(const photo of (await topicPhotos.all()).slice(0,6)){
   await photo.scrollIntoViewIfNeeded();
   await page.waitForFunction(()=>[...document.querySelectorAll(".ui-community-topic-photo-001")].some(el=>el.style.backgroundImage));
   const filename=await photo.getAttribute("data-topic-cover");
   await page.waitForFunction(name=>!!document.querySelector('[data-topic-cover="'+name+'"]')?.style.backgroundImage,filename);
   assert.ok(await photo.evaluate(async el=>{const url=getComputedStyle(el).backgroundImage.slice(4,-1).replace(/^["']|["']$/g,"");const img=new Image();img.src=url;await img.decode();return img.naturalWidth>0&&img.naturalHeight>0;}));
  }
  assert.equal(await topicCards.first().evaluate(el=>el.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true}))),false);
  assert.equal(await topicCards.first().evaluate(el=>el.dispatchEvent(new Event("dragstart",{bubbles:true,cancelable:true}))),false);
  assert.equal(await page.locator(".vatra-community-card-open-001").count(),1);
  assert.ok((await page.locator(".ui-community-card-cover-001").getAttribute("href")).endsWith("/VATRA/club1"));
  await page.locator('[data-community-category="music"]').click();
  await page.waitForFunction(()=>document.querySelector("#community-list")?.getAttribute("aria-busy")==="false");
  assert.equal(await page.locator(".ui-community-card-001").count(),1,"Category matches independently of post name or description");
  assert.equal(await page.locator('[data-community-category="music"]').getAttribute("aria-pressed"),"true");
  const expandTopics=page.locator(".vatra-community-all-topics-001");
  await expandTopics.click();
  assert.equal(await expandTopics.getAttribute("aria-expanded"),"true");
  assert.equal(await topicCards.count(),40,"All topics expand as the same photo cards");
  assert.ok(await topicStrip.evaluate(el=>el.classList.contains("is-expanded")&&el.scrollWidth<=el.clientWidth+2));
  assert.equal(await nextTopic.isVisible(),false);
  await assertTopicGeometry(0,true);
  assert.equal(await topicCards.evaluateAll(cards=>new Set(cards.map(c=>c.dataset.communityCategory)).size),40);
  assert.equal(await page.locator("#community-topics select").count(),0,"No dropdown in discovery");
  assert.deepEqual(await topicPhotos.evaluateAll(nodes=>Object.fromEntries(nodes.map(el=>[el.closest("button").dataset.communityCategory,el.dataset.topicCover]))),{"music":"music","sport":"sport","travel":"travel","technology":"technology","education":"education","art":"art","gaming":"videogames","business":"business","news":"news","cooking":"food","transport":"transport","cinema":"movies","animals":"animals","photography":"photo-video","regions":"cities","fashion":"fashion","charity":"charity","science":"science","nature":"nature","books":"books","health":"health","fitness":"fitness","family":"family","home":"home","culture":"culture","history":"history","humor":"humor","shopping":"shopping","finance":"finance","crafts":"hobbies","beauty":"beauty","career":"career","events":"events","psychology":"psychology","politics":"politics","military":"military","spirituality":"religion","ai":"ai","social":"dating","other":"other"});
  assert.equal(await topicPhotos.count(),40,"All forty topics have individual WebP artwork");
  for(const id of ["nature","crafts","spirituality","social","other"]){
   const photo=page.locator('[data-community-category="'+id+'"] .ui-community-topic-photo-001');
   await photo.scrollIntoViewIfNeeded();
   await page.waitForFunction(category=>!!document.querySelector('[data-community-category="'+category+'"] .ui-community-topic-photo-001')?.style.backgroundImage,id);
   assert.ok(await photo.evaluate(async el=>{const url=getComputedStyle(el).backgroundImage.slice(4,-1).replace(/^["']|["']$/g,"");const img=new Image();img.src=url;await img.decode();return img.naturalWidth>0&&img.naturalHeight>0;}),"Uploaded cover must decode: "+id);
  }
  await page.locator('[data-community-category="business"]').click();
  await page.waitForFunction(()=>document.querySelector("#community-list")?.getAttribute("aria-busy")==="false");
  assert.equal(await page.locator(".ui-community-card-001").count(),0);
  assert.equal(await page.locator('[data-community-category="business"]').getAttribute("aria-pressed"),"true");
  await expandTopics.click();
  assert.equal(await expandTopics.getAttribute("aria-expanded"),"false");
  assert.equal(await topicCards.count(),40);
  assert.ok(await topicStrip.evaluate(el=>!el.classList.contains("is-expanded")&&el.scrollWidth>el.clientWidth));
  assert.equal(await page.locator(".vatra-community-clear-topic-001").isVisible(),true,"Collapsed category remains clearable");
  await page.locator(".vatra-community-clear-topic-001").click();
  await page.waitForFunction(()=>document.querySelector("#community-list")?.getAttribute("aria-busy")==="false");
  assert.equal(await page.locator(".ui-community-card-001").count(),1);
  await expandTopics.click();
  assert.equal(await topicCards.count(),40,"Reopening must not duplicate cards");
  await expandTopics.click();
  await page.goto(base+"communities?q="+encodeURIComponent("Спільнота"),{waitUntil:"domcontentloaded"});
  await page.locator("#community-app").waitFor({state:"visible",timeout:15000});
  await page.waitForFunction(()=>document.body.dataset.authReady==="true",null,{timeout:15000});
  assert.equal(await page.locator(".ui-community-card-001").count(),1,
   "Searching VATRA communities must filter the directory by name");
  assert.equal(await page.locator("#feed-search-input").inputValue(),"Спільнота");
  assert.equal(await page.locator("#community-discovery-banner").isVisible(),false,"Search should prioritize results, not the discovery banner");
  await page.goto(base+"communities?q="+encodeURIComponent("Неіснуючий"),{waitUntil:"domcontentloaded"});
  await page.locator("#community-app").waitFor({state:"visible",timeout:15000});
  await page.waitForFunction(()=>document.body.dataset.authReady==="true",null,{timeout:15000});
  assert.equal(await page.locator(".ui-community-card-001").count(),0,
   "Unknown search term must not show unrelated communities");
  assert.deepEqual(pageErrors,[],"Community JavaScript errors: "+language);
  await page.close();
 }
 // Verify the optional Redis-backed Edge path separately. Never use a real
 // Supabase or Redis database in CI, and never change existing club tests.
 const cachePage=await clubContext.newPage();
 await cachePage.addInitScript(()=>{
  window.VATRA_COMMUNITY_EDGE_ENABLED=true;
  localStorage.setItem("vatra-test-cache-mode","hit");
  localStorage.setItem("vatra-test-clubs",JSON.stringify([{
   club_id:88,category:"business",name:"Пошукова спільнота",description:"Прямий SQL",
   created_at:"2026-11-13T00:00:00Z"
  }]));
 });
 await cachePage.goto(base+"communities",{waitUntil:"domcontentloaded"});
 await cachePage.locator("#community-app").waitFor({state:"visible",timeout:15000});
 assert.equal((await cachePage.locator(".ui-community-card-001").textContent()).includes("Кешована спільнота"),true,
  "Public community listing must render Edge-cached results");
 assert.deepEqual(await cachePage.evaluate(()=>window.__clubCacheInvocations),[
  {name:"public-community-directory",method:"GET"}
 ],"Public directory must call exactly one authenticated Edge GET");
 assert.equal(await cachePage.evaluate(()=>window.__clubDirectQueries||0),0,
  "Successful Edge cache lookup must avoid a duplicate PostgREST listing query");
 await cachePage.goto(base+"communities?q="+encodeURIComponent("Пошукова"),{waitUntil:"domcontentloaded"});
 await cachePage.locator("#community-app").waitFor({state:"visible",timeout:15000});
 assert.equal((await cachePage.locator(".ui-community-card-001").textContent()).includes("Пошукова спільнота"),true,
  "Search still reads the uncached source of truth");
 assert.equal(await cachePage.evaluate(()=>(window.__clubCacheInvocations||[]).length),0,
  "Search must always bypass the shared Redis cache");
 assert.equal(await cachePage.evaluate(()=>window.__clubDirectQueries||0),2,
  "Search must query both name and description directly, then deduplicate results");
 await cachePage.close();
 await clubContext.close();
 console.log("VATRA Communities: UK/EN creation, cached public directory, direct search and fallback: OK");


 // A cross-device confirmation must not depend on the PKCE state of the
 // browser where registration started. It also must not leak the token in URL.
 const phoneContext=await browser.newContext({locale:"uk-UA",serviceWorkers:"block",
  viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 await phoneContext.route(url=>url.pathname.endsWith("/assets/js/host.js"),route=>route.fulfill({
  status:200,contentType:"text/javascript",body:"window.VATRA_HOST_ALLOWED=true;"
 }));
 await phoneContext.route("**/cdn.jsdelivr.net/**",route=>route.fulfill({
  status:200,contentType:"text/javascript",
  body:`window.supabase={createClient:()=>({
   auth:{
    verifyOtp:async({token_hash,type})=>{
     sessionStorage.setItem("verifiedTokenType",type);
     if(token_hash!=="valid-other-device-token")return {data:{},error:{code:"otp_expired"}};
     sessionStorage.setItem("emailVerified","1");
     return {data:{user:{id:"mobile-user"}},error:null};
    },
    getUser:async()=>({data:{user:sessionStorage.getItem("emailVerified")==="1"?{
     id:"mobile-user",email:"mobile@vatra.test",email_confirmed_at:"2026-11-09T00:00:00Z",
     user_metadata:{first_name:"Мобільний"}}:null},error:null})
   },
   from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{vatra_id:778899},error:null})})})})
  })};`
 }));
 const phonePage=await phoneContext.newPage();
 await phonePage.goto(base+"verify?token_hash=valid-other-device-token&type=email",
  {waitUntil:"domcontentloaded"});
 await phonePage.waitForURL(/\/feed$/,{timeout:12000});
 await waitReady(phonePage);
 assert.equal(new URL(phonePage.url()).search,"");
 assert.equal(await phonePage.evaluate(()=>sessionStorage.getItem("verifiedTokenType")),"email");
 assert.equal((await phonePage.locator("#feed-menu-name").textContent()).trim(),"Мобільний");
 assert.equal(JSON.parse(await phonePage.evaluate(()=>localStorage.getItem("vatra-remembered-account"))).email,
  "mobile@vatra.test");
 await phonePage.goto(base+"verify?token_hash=expired&type=email",{waitUntil:"domcontentloaded"});
 await waitReady(phonePage);
 assert.ok((await phonePage.locator("#account-title").textContent()).includes("не завершено"));
 assert.equal(await phonePage.locator("#logout").isVisible(),false);
 assert.equal(new URL(phonePage.url()).search,"");
 await phoneContext.close();
 console.log("VATRA cross-device email token: verified, scrubbed from URL, invalid link denied: OK");
 await mkdir("audit-screenshots",{recursive:true});
 const screenSpecs=[
  {width:320,height:700,id:"small"},
  {width:390,height:844,id:"phone"},
  {width:768,height:1024,id:"tablet"},
  {width:1280,height:800,id:"laptop"},
  {width:1920,height:1080,id:"wide"}
 ];
 const routes=[
  {path:"",id:"home"},
  {path:"create-account.html",id:"signup"},
  {path:"forgot.html",id:"recovery"},
  {path:"reset.html",id:"reset"}
 ];
 for(const [engine,kind] of [["chromium",chromium],["firefox",firefox],["webkit",webkit]]){
  const auditBrowser=await kind.launch({headless:true});
  try{
   const auditContext=await auditBrowser.newContext({
    locale:"uk-UA",serviceWorkers:"block",deviceScaleFactor:2,
    reducedMotion:"reduce"
   });
   await auditContext.route(url=>url.pathname.endsWith("/assets/js/host.js"),route=>route.fulfill({
    status:200,contentType:"text/javascript",body:"window.VATRA_HOST_ALLOWED=true;"
   }));
   await auditContext.route("**/cdn.jsdelivr.net/**",route=>route.fulfill({
    status:200,contentType:"text/javascript",
    body:'window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:null},error:null})}})};'
   }));
   for(const viewport of screenSpecs){
    for(const target of routes){
     const view=await auditContext.newPage();
     const errors=[];
     view.on("pageerror",error=>errors.push(error.message));
     await view.setViewportSize({width:viewport.width,height:viewport.height});
     await view.goto(base+target.path,{waitUntil:"domcontentloaded",timeout:20000});
     await waitReady(view);
     await view.evaluate(()=>document.fonts.ready);
     // Check the birthday list in each browser engine, not only Chromium.
     if(target.id==="signup"&&viewport.id==="laptop"){
      await view.locator(".vatra-select-trigger-birth-month").click();
      const list=view.locator(".ui-select-options-birth-month");
      await list.waitFor({state:"visible"});
      const scrollArea=list.locator(".vatra-select-scroll-area");
      await scrollArea.hover();
      await view.waitForFunction(()=>document.querySelector(
       ".ui-select-scroll-birth-month")?.classList.contains("vatra-form-scroll-active"));
      await view.waitForFunction(()=>document.querySelector(
       ".ui-select-rail-birth-month")?.classList.contains("is-visible"));
      const style=await scrollArea.evaluate(node=>{
       const native=getComputedStyle(node);
       const vendor=getComputedStyle(node,"::-webkit-scrollbar");
       const rail=node.parentElement.querySelector(".vatra-select-scroll-rail");
       return {
        overflow:node.scrollHeight>node.clientHeight,
        nativeHidden:native.scrollbarWidth==="none"||vendor.display==="none",
        inset:node.parentElement.getBoundingClientRect().right-rail.getBoundingClientRect().right,
        visible:rail.classList.contains("is-visible"),
        shade:getComputedStyle(rail.querySelector(".vatra-select-scroll-thumb")).backgroundColor,
        background:getComputedStyle(rail).backgroundColor
       };
      });
      assert.equal(style.overflow,true,engine+" birthday list must scroll");
      assert.equal(style.nativeHidden,true,engine+" native arrow controls must be absent");
      assert.ok(style.inset>=3,engine+" custom thumb must stay inside rounded popup");
      assert.equal(style.visible,true,engine+" custom rail must show on pointer enter");
      assert.equal(style.shade,"rgb(69, 75, 84)",engine+" thumb should be graphite");
      assert.equal(style.background,"rgba(0, 0, 0, 0)",engine+" track background must be transparent");
      await view.waitForTimeout(250);
      assert.equal(await list.locator(".vatra-select-scroll-rail").evaluate(
       el=>el.classList.contains("is-visible")),
       true,engine+" thumb stays visible while pointer is inside");
      await view.mouse.move(3,3);
      await view.waitForFunction(()=>!document.querySelector(
       ".ui-select-rail-birth-month")?.classList.contains("is-visible"));
      await view.keyboard.press("Escape");
     }
     const measurements=await view.evaluate(()=>{
      const viewportWidth=innerWidth;
      const controls=[...document.querySelectorAll("form input,form button,form select,form textarea")];
      const badlyPositioned=controls.filter(element=>{
       const style=getComputedStyle(element);
       if(style.display==="none"||style.visibility==="hidden")return false;
       const bounds=element.getBoundingClientRect();
       return bounds.width>0&&(bounds.left< -3||bounds.right>viewportWidth+3);
      }).slice(0,4).map(el=>({id:el.id,tag:el.tagName}));
      const labelFonts=[...document.querySelectorAll("form input,form button,form select")]
       .filter(el=>getComputedStyle(el).display!=="none")
       .slice(0,16).map(el=>({id:el.id,font:getComputedStyle(el).fontFamily}));
      return {
       overflow:document.documentElement.scrollWidth-viewportWidth,
       controlsOutside:badlyPositioned,
       typefaces:labelFonts,
       title:document.title,
       ready:document.body.dataset.authReady,
       lang:document.documentElement.lang
      };
     });
     assert.equal(measurements.ready,"true");
     assert.ok(measurements.title.length>0);
     assert.ok(measurements.overflow<=3,
      engine+" "+viewport.id+" "+target.id+" horizontal overflow: "+JSON.stringify(measurements));
     assert.deepEqual(measurements.controlsOutside,[],
      engine+" "+viewport.id+" "+target.id+" control outside viewport");
     assert.ok(measurements.typefaces.every(x=>x.font.includes("Onest")),
      engine+" "+viewport.id+" "+target.id+" inconsistent input typography: "+JSON.stringify(measurements.typefaces));
     assert.deepEqual(errors,[],
      engine+" "+viewport.id+" "+target.id+" uncaught JavaScript errors");
     assert.equal(await view.locator(".vatra-error-toast").count(),0,
      engine+" "+viewport.id+" "+target.id+" must not show test-harness warnings over the form");
     if(["phone","tablet","laptop"].includes(viewport.id))
      await view.screenshot({path:"audit-screenshots/"+engine+"-"+viewport.id+"-"+target.id+".png",fullPage:true});
     await view.close();
    }
   }
   // Check 404, the document hub and all four readers on mobile and desktop in both languages.
   for(const language of ["uk","en"]){
    await auditContext.addCookies([{name:"vatra-language",value:language,url:base}]);
    for(const viewport of [{width:320,height:700},{width:390,height:844},
     {width:844,height:390},{width:768,height:1024},{width:1440,height:900}]){
     for(const route of ["404.html","documents.html","terms.html","privacy.html","cookies.html","commerce.html","rules.html","verification.html"]){
      const legal=await auditContext.newPage();
      try{
       const errors=[];
       legal.on("pageerror",error=>errors.push(error.message));
       await legal.setViewportSize(viewport);
       await legal.addInitScript(lang=>{localStorage.setItem("vatra-language",lang);},language);
       await legal.goto(base+route,{waitUntil:"domcontentloaded",timeout:20000});
       await legal.waitForFunction(lang=>document.documentElement.lang===lang&&
        !document.documentElement.classList.contains("i18n-pending"),language,{timeout:15000});
       const layout=await legal.evaluate(()=>{
        const missing=document.body.classList.contains("error-page");
        const hub=document.body.classList.contains("vatra-documents-home-001");
        const selectors=missing?[".error-main"]:hub?
         [".vatra-documents-main-001",".vatra-documents-footer-001"]:
         [".policy-main",".vatra-document-top-001",".vatra-document-footer-001"];
        const outside=selectors.filter(sel=>{
         const r=document.querySelector(sel)?.getBoundingClientRect();
         return r&&r.width>0&&(r.left< -3||r.right>innerWidth+3);
        });
        return {overflow:document.documentElement.scrollWidth-innerWidth,outside,
         documentLang:document.documentElement.lang,
         headerHeight:document.querySelector(".vatra-document-top-001,.vatra-documents-intro-001")?.getBoundingClientRect().height,
         footerHeight:document.querySelector(".vatra-document-footer-001,.vatra-documents-footer-001")?.getBoundingClientRect().height};
       });
       assert.ok(layout.overflow<=3&&layout.outside.length===0&&
        (route==="404.html"?layout.headerHeight===undefined&&layout.footerHeight===undefined:layout.headerHeight>30&&layout.footerHeight>40)&&layout.documentLang===language,
        engine+" "+language+" "+viewport.width+"x"+viewport.height+" "+route+
        ": document/404 responsive geometry invalid "+JSON.stringify(layout));
       assert.deepEqual(errors,[],engine+" "+language+" "+route+" JavaScript errors");
      }finally{await legal.close();}
     }
    }
   }
   console.log("VATRA "+engine+" documents/404 bilingual viewport matrix passed");
   await auditContext.close();
   if(engine!=="chromium"){
    // Verify actual translated entrance events in other rendering engines too.
    await runLocaleAnimationAudit(engine,auditBrowser,localeAnimationPages,[{width:390,height:844}]);
   }
  }finally{await auditBrowser.close();}
  console.log("VATRA "+engine+" responsive matrix: 5 widths x 4 auth pages, UI and fonts OK");
 }
 await reopened.close();
 await context.close();
}finally{
 if(browser)await browser.close();
 await new Promise(resolve=>server.close(resolve));
}
console.log("VATRA browser smoke checks passed.");
