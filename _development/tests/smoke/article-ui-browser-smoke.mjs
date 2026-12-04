import assert from "node:assert/strict";
import {chromium} from "playwright";
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 await page.setContent('<html lang="uk"><body><main id="app"></main></body></html>');
 await page.addScriptTag({path:"assets/js/article-model.js"});
 await page.addScriptTag({path:"assets/js/article-ui.js"});
 await page.addStyleTag({path:"assets/css/article.css"});
 const id="abc12345-1234-1234-1234-abcdef123456";
 await page.evaluate(id=>{
  window.saved=[];window.published=[];window.done=null;
  window.editor=ARTICLE_UI.mountEditor(document.querySelector("#app"),{owner:"42",initial:ARTICLE_MODEL.fromPost("Оригінал\n  без втрат","friends",false),saveDraft:async value=>{saved.push(value);},publish:async value=>{published.push(value);return id;},onPublished:value=>{done=value;}});
 },id);
 assert.equal(await page.locator(".vatra-article-block-text").inputValue(),"Оригінал\n  без втрат");
 assert.equal(await page.locator(".vatra-article-audience").inputValue(),"friends");
 assert.equal(await page.locator(".vatra-article-comments-checkbox").isChecked(),false);
 const counter=page.locator(".vatra-article-counter");
 assert.equal(await counter.textContent(),Array.from("Оригінал\n  без втрат").length+" / 200000");
 await page.locator(".vatra-article-block-text").first().fill("😀ї");
 assert.equal(await counter.textContent(),"2 / 200000");
 await page.locator(".vatra-article-block-text").first().fill("Оригінал\n  без втрат");
 const titleField=page.locator(".vatra-article-editor-title");
 await titleField.fill("😀".repeat(200));assert.equal(await page.locator("#vatra-article-title-count").textContent(),"200 / 200");assert.equal(await titleField.getAttribute("aria-invalid"),"false");
 await titleField.fill("ї".repeat(201));assert.equal(await titleField.getAttribute("aria-invalid"),"true");assert.equal(await page.locator("#vatra-article-title-count").getAttribute("data-over-limit"),"true");
 await titleField.fill("Стаття");assert.equal(await titleField.getAttribute("aria-invalid"),"false");
 await page.locator(".vatra-article-add-block").click();
 await page.locator(".vatra-article-block-text").nth(1).fill("Другий блок");
 assert.equal(await counter.textContent(),(Array.from("Оригінал\n  без втрат").length+Array.from("Другий блок").length)+" / 200000");
 await page.locator(".vatra-article-block-kind").nth(1).selectOption("quote");
 await page.locator(".vatra-article-block-up").nth(1).click();
 assert.equal(await page.locator(".vatra-article-block-text").first().evaluate(el=>el===document.activeElement),true,"Keep keyboard focus in the moved block at the top boundary");
 assert.equal(await page.locator(".vatra-article-block-text").first().inputValue(),"Другий блок");
 await page.locator(".vatra-article-draft-preview-toggle").click();
 await page.locator(".vatra-article-reader-title").waitFor({state:"visible"});
 assert.equal(await page.locator(".vatra-article-reader-title").textContent(),"Стаття");
 assert.equal(await page.locator(".vatra-article-reading-time").textContent(),"Приблизно 1 хв читання");
 assert.equal(await page.locator(".vatra-article-reader-quote").textContent(),"Другий блок");
 assert.equal(await page.locator(".vatra-article-reader-paragraph").textContent(),"Оригінал\n  без втрат");
 assert.equal(await page.locator(".vatra-article-editor-title").isVisible(),false);
 assert.equal(await page.locator(".vatra-article-comments-toggle").count(),0);assert.deepEqual(await page.evaluate(()=>published),[]);
 await page.locator(".vatra-article-draft-preview-close").click();
 assert.equal(await page.locator(".vatra-article-editor-title").inputValue(),"Стаття");
 assert.equal(await page.locator(".vatra-article-draft-preview-toggle").evaluate(el=>el===document.activeElement),true);
 assert.equal(await page.locator(".vatra-article-word-count").textContent(),"Слів: 5");
 await page.locator(".vatra-article-block-duplicate").first().click();
 assert.equal(await page.locator(".vatra-article-block-text").nth(1).inputValue(),"Другий блок");
 assert.equal(await page.locator(".vatra-article-word-count").textContent(),"Слів: 7");
 await page.locator(".vatra-article-block-insert").nth(1).click();
 assert.equal(await page.locator(".vatra-article-block-text").nth(2).inputValue(),"");
 assert.equal(await page.locator(".vatra-article-block-text").nth(2).evaluate(el=>el===document.activeElement),true);
 await page.locator(".vatra-article-block-remove").nth(2).click();
 await page.locator(".vatra-article-block-remove").nth(1).click();
 assert.equal(await page.locator(".vatra-article-word-count").textContent(),"Слів: 5");
 await page.locator(".vatra-article-block-text").first().press("Control+s");
 await page.waitForFunction(()=>saved.length>0);
 assert.equal(await page.evaluate(()=>saved.at(-1).blocks[1].text),"Оригінал\n  без втрат");
 await page.locator(".vatra-article-publish").click();
 await page.waitForFunction(()=>done!==null);
 assert.equal(await page.evaluate(()=>published[0].visibility),"friends");
 assert.equal(await page.evaluate(()=>published[0].comments_enabled),false);
 await page.evaluate(id=>{
  editor.dispose();window.mediaDrafts=[];window.mediaPublished=[];window.uploadCalls=[];window.releaseUpload=null;
  const cover={media_kind:"image",media_path:"42/posts/00000000-0000-4000-8000-000000000010.webp"};
  window.editor=ARTICLE_UI.mountEditor(document.querySelector("#app"),{owner:"42",initial:{...ARTICLE_MODEL.fromPost("Text","only_me",true),title:"Media",cover},saveDraft:async value=>mediaDrafts.push(value),publish:async value=>{mediaPublished.push(value);return id;},uploadMedia:async file=>{uploadCalls.push(file.type);return new Promise(resolve=>{window.releaseUpload=()=>resolve({media_kind:"video",media_path:"42/posts/00000000-0000-4000-8000-000000000011.mp4"});});}});
 },id);
 assert.equal(await page.evaluate(()=>editor.read().cover.media_path),"42/posts/00000000-0000-4000-8000-000000000010.webp");
 assert.match(await page.locator(".vatra-article-media-file").getAttribute("accept"),/video\/mp4/);
 await page.evaluate(()=>editor.setMediaSupport({MEDIA_ACCEPT:"image/jpeg,image/png,image/webp,video/*,.mov,.mkv",isVideoInput:file=>file.type==="video/quicktime"||file.type==="video/mp4"}));
 assert.match(await page.locator(".vatra-article-media-file").getAttribute("accept"),/\.mov/);
 await page.locator(".vatra-article-cover-file").setInputFiles({name:"video.mov",mimeType:"video/quicktime",buffer:Buffer.from("fixture")});
 assert.equal(await page.evaluate(()=>uploadCalls.length),0,"Video cannot be used as article cover");
 await page.locator(".vatra-article-media-file").setInputFiles({name:"video.mov",mimeType:"video/quicktime",buffer:Buffer.from("fixture")});
 await page.waitForFunction(()=>typeof releaseUpload==="function");
 assert.deepEqual(await page.evaluate(()=>uploadCalls),["video/quicktime"]);
 assert.equal(await page.evaluate(()=>editor.canLeave()),false);
 assert.equal(await page.locator(".vatra-article-publish").isDisabled(),true);
 await page.evaluate(()=>releaseUpload());
 const captionField=page.locator(".vatra-article-block-caption");
 await captionField.fill("ї".repeat(201));assert.equal(await captionField.getAttribute("aria-invalid"),"true");
 await captionField.fill("Video caption");assert.equal(await captionField.getAttribute("aria-invalid"),"false");
 assert.equal(await page.locator("[id^=vatra-article-caption-count-]").textContent(),"13 / 200");
 await page.locator(".vatra-article-block-up").last().click();
 assert.equal(await page.evaluate(()=>editor.read().blocks[0].caption),"Video caption");
 await page.locator(".vatra-article-cover-remove").click();
 assert.equal(await page.evaluate(()=>editor.read().cover),null);
 assert.equal(await page.evaluate(()=>editor.save()),true);
 assert.equal(await page.evaluate(()=>mediaDrafts.at(-1).blocks[0].media.media_kind),"video");
 await page.locator(".vatra-article-publish").click();
 await page.waitForFunction(()=>mediaPublished.length===1);
 assert.equal(await page.evaluate(()=>mediaPublished[0].blocks[0].caption),"Video caption");
 await page.evaluate(id=>{
  editor.dispose();window.discarded=[];window.cleanupSaveFails=true;window.cleanupUploads=0;
  const savedCover={media_kind:"image",media_path:"42/posts/00000000-0000-4000-8000-000000000021.webp"};
  window.editor=ARTICLE_UI.mountEditor(document.querySelector("#app"),{owner:"42",initial:{...ARTICLE_MODEL.fromPost("Text","only_me",true),title:"Cleanup",cover:savedCover},saveDraft:async()=>{if(cleanupSaveFails)throw Error("Unknown save result");},publish:async()=>id,uploadMedia:async()=>({media_kind:"image",media_path:"42/posts/00000000-0000-4000-8000-"+String(++cleanupUploads).padStart(12,"0")+".webp"}),discardMedia:async item=>discarded.push(item.media_path)});
 },id);
 await page.locator(".vatra-article-cover-file").setInputFiles({name:"cover.webp",mimeType:"image/webp",buffer:Buffer.from("fixture")});
 await page.waitForFunction(()=>editor.read().cover?.media_path.endsWith("000000000001.webp"));
 await page.evaluate(()=>document.querySelector(".vatra-article-cover-remove").click());
 await page.waitForFunction(()=>discarded.length===1);
 assert.deepEqual(await page.evaluate(()=>discarded),["42/posts/00000000-0000-4000-8000-000000000001.webp"],"Only the fresh uncommitted replacement may be removed");
 await page.locator(".vatra-article-cover-file").setInputFiles({name:"cover.webp",mimeType:"image/webp",buffer:Buffer.from("fixture")});
 await page.waitForFunction(()=>editor.read().cover?.media_path.endsWith("000000000002.webp"));
 assert.equal(await page.evaluate(()=>editor.save()),false);
 await page.evaluate(()=>document.querySelector(".vatra-article-cover-remove").click());
 assert.equal(await page.evaluate(()=>discarded.length),1,"An uncertain draft write must never trigger file deletion");
 await page.locator(".vatra-article-cover-file").setInputFiles({name:"cover.webp",mimeType:"image/webp",buffer:Buffer.from("fixture")});
 await page.waitForFunction(()=>editor.read().cover?.media_path.endsWith("000000000003.webp"));
 await page.evaluate(()=>editor.dispose());
 await page.waitForFunction(()=>discarded.length===2);
 assert.deepEqual(await page.evaluate(()=>discarded.map(path=>path.split("/").pop())),["00000000-0000-4000-8000-000000000001.webp","00000000-0000-4000-8000-000000000003.webp"],"Disposal removes only never-submitted media");
 await page.evaluate(id=>{
  window.lateDiscarded=[];window.finishLateUpload=null;
  window.editor=ARTICLE_UI.mountEditor(document.querySelector("#app"),{owner:"42",initial:ARTICLE_MODEL.fromPost("Text","friends",true),saveDraft:async()=>{throw Error("Unexpected save");},publish:async()=>id,uploadMedia:()=>new Promise(resolve=>{window.finishLateUpload=resolve;}),discardMedia:async item=>lateDiscarded.push(item.media_path)});
 },id);
 await page.locator(".vatra-article-cover-file").setInputFiles({name:"late.webp",mimeType:"image/webp",buffer:Buffer.from("fixture")});
 await page.waitForFunction(()=>typeof finishLateUpload==="function");
 await page.evaluate(()=>{editor.dispose();finishLateUpload({media_kind:"image",media_path:"42/posts/00000000-0000-4000-8000-000000000098.webp"});});
 await page.waitForFunction(()=>lateDiscarded.length===1);
 assert.equal(await page.evaluate(()=>lateDiscarded[0]),"42/posts/00000000-0000-4000-8000-000000000098.webp","Closed editor discards a late successful upload without saving a draft");
 await page.evaluate(id=>{
  window.uploadTimeoutCalls=0;window.timedOutDiscarded=[];window.timeoutDrafts=[];window.realUploadTimer=window.setTimeout;
  window.setTimeout=(fn,ms,...args)=>realUploadTimer(fn,ms===240000?30:ms,...args);
  window.editor=ARTICLE_UI.mountEditor(document.querySelector("#app"),{owner:"42",initial:ARTICLE_MODEL.fromPost("Text","friends",true),saveDraft:async value=>timeoutDrafts.push(value),publish:async()=>id,
   uploadMedia:(file,signal)=>{uploadTimeoutCalls++;window.uploadSignal=signal;return new Promise(resolve=>window.finishTimedUpload=resolve);},
   discardMedia:async item=>timedOutDiscarded.push(item.media_path)
  });
 },id);
 await page.locator(".vatra-article-cover-file").setInputFiles({name:"hung.webp",mimeType:"image/webp",buffer:Buffer.from("fixture")});
 await page.waitForFunction(()=>uploadTimeoutCalls===1&&uploadSignal.aborted);
 await page.waitForFunction(()=>!document.querySelector(".ui-vatra-article-editor-fields").disabled);
 assert.equal(await page.locator(".vatra-article-cover-choose").isDisabled(),true,"Pending physical upload prevents a duplicate");
 await page.locator(".vatra-article-editor-title").fill("Safe draft");
 await page.locator(".vatra-article-save-draft").click();
 await page.waitForFunction(()=>timeoutDrafts.length===1);
 assert.equal(await page.evaluate(()=>timeoutDrafts[0].title),"Safe draft");assert.equal(await page.evaluate(()=>timeoutDrafts[0].cover),null);
 await page.evaluate(()=>finishTimedUpload({media_kind:"image",media_path:"42/posts/00000000-0000-4000-8000-000000000091.webp"}));
 await page.waitForFunction(()=>timedOutDiscarded.length===1&&!document.querySelector(".vatra-article-cover-choose").disabled);
 assert.equal(await page.evaluate(()=>editor.read().cover),null);
 await page.evaluate(()=>{editor.dispose();window.setTimeout=realUploadTimer;});
 await page.evaluate(id=>{
  editor.dispose();window.unsavedFailure=false;
  window.leaveBlocked=()=>!window.dispatchEvent(new Event("beforeunload",{cancelable:true}));
  window.editor=ARTICLE_UI.mountEditor(document.querySelector("#app"),{owner:"42",initial:ARTICLE_MODEL.fromPost("Text","friends",true),saveDraft:async()=>{if(unsavedFailure)throw Error("Offline");},publish:async()=>id});
 },id);
 assert.equal(await page.evaluate(()=>leaveBlocked()),false,"Untouched draft must not block navigation");
 await page.locator(".vatra-article-editor-title").fill("Unsaved");
 assert.equal(await page.evaluate(()=>leaveBlocked()),true,"Unsaved input must block navigation");
 await page.evaluate(()=>{unsavedFailure=true;});
 assert.equal(await page.evaluate(()=>editor.save()),false);
 assert.equal(await page.evaluate(()=>leaveBlocked()),true,"Failed save must retain protection");
 await page.evaluate(()=>{unsavedFailure=false;});
 assert.equal(await page.evaluate(()=>editor.save()),true);
 assert.equal(await page.evaluate(()=>leaveBlocked()),false,"Successful save clears protection");
 await page.locator(".vatra-article-editor-title").fill("Changed again");
 assert.equal(await page.evaluate(()=>leaveBlocked()),true);
 await page.evaluate(()=>editor.dispose());
 assert.equal(await page.evaluate(()=>leaveBlocked()),false,"Disposal removes protection");
 await page.evaluate(id=>{
  window.raceWrites=[];window.rejectOlder=null;
  window.editor=ARTICLE_UI.mountEditor(document.querySelector("#app"),{owner:"42",initial:ARTICLE_MODEL.fromPost("Text","friends",true),saveDraft:async value=>{raceWrites.push(value);if(raceWrites.length===1)await new Promise((resolve,reject)=>{window.rejectOlder=reject;});},publish:async()=>id});
 },id);
 await page.locator(".vatra-article-editor-title").fill("Older edit");
 await page.evaluate(()=>{window.firstSave=editor.save();});
 await page.waitForFunction(()=>typeof rejectOlder==="function");
 await page.locator(".vatra-article-editor-title").fill("Newest edit");
 await page.evaluate(()=>{window.latestSave=editor.save();rejectOlder(Error("Older request failed"));});
 assert.equal(await page.evaluate(()=>firstSave),false);
 assert.equal(await page.evaluate(()=>latestSave),true);
 assert.deepEqual(await page.evaluate(()=>raceWrites.map(x=>x.title)),["Older edit","Newest edit"]);
 assert.equal(await page.evaluate(()=>leaveBlocked()),false);
 await page.locator(".vatra-article-editor-title").fill("Another edit");
 assert.equal(await page.locator(".vatra-article-editor-status").textContent(),"","Old saved indicator must not describe new edits");
 await page.evaluate(()=>editor.dispose());

 await page.evaluate(id=>{
  window.reconnectWrites=[];window.reconnectOffline=true;window.reconnectPublished=0;
  window.editor=ARTICLE_UI.mountEditor(document.querySelector("#app"),{owner:"42",initial:ARTICLE_MODEL.fromPost("Body","friends",true),saveDraft:async value=>{reconnectWrites.push(value.title);if(reconnectOffline)throw Error("Offline");},publish:async()=>{reconnectPublished++;throw Error("Uncertain publication");}});
 },id);
 await page.evaluate(()=>window.dispatchEvent(new Event("online")));
 assert.equal(await page.evaluate(()=>reconnectWrites.length),0,"Clean editor does not save on reconnect");
 await page.locator(".vatra-article-editor-title").fill("Retry after reconnect");
 assert.equal(await page.evaluate(()=>editor.save()),false);
 assert.equal(await page.evaluate(()=>leaveBlocked()),true);
 await page.evaluate(()=>{reconnectOffline=false;window.dispatchEvent(new Event("online"));window.dispatchEvent(new Event("online"));});
 await page.waitForFunction(()=>reconnectWrites.length===2&&!leaveBlocked());
 assert.deepEqual(await page.evaluate(()=>reconnectWrites),["Retry after reconnect","Retry after reconnect"]);
 await page.evaluate(()=>window.dispatchEvent(new Event("online")));
 assert.equal(await page.evaluate(()=>reconnectWrites.length),2,"Successful save removes reconnect listener");
 await page.locator(".vatra-article-editor-title").fill("Publish attempt");
 await page.evaluate(()=>{reconnectOffline=true;});
 assert.equal(await page.evaluate(()=>editor.save()),false);
 await page.locator(".vatra-article-publish").click();
 await page.waitForFunction(()=>reconnectPublished===1&&!document.querySelector(".ui-vatra-article-editor-fields").disabled);
 await page.evaluate(()=>{reconnectOffline=false;window.dispatchEvent(new Event("online"));});
 assert.equal(await page.evaluate(()=>reconnectWrites.length),3,"Uncertain publication must not trigger an automatic write");
 assert.equal(await page.evaluate(()=>reconnectPublished),1,"Reconnect must never publish");
 await page.locator(".vatra-article-editor-title").fill("Discard listener");
 await page.evaluate(()=>{reconnectOffline=true;});
 assert.equal(await page.evaluate(()=>editor.save()),false);
 await page.evaluate(()=>{editor.dispose();window.dispatchEvent(new Event("online"));});
 assert.equal(await page.evaluate(()=>reconnectWrites.length),4,"Disposed editor cannot retry");

 await page.evaluate(id=>{
  window.earlyReconnectWrites=[];window.earlyReconnectFinishes=[];
  window.editor=ARTICLE_UI.mountEditor(document.querySelector("#app"),{owner:"42",initial:ARTICLE_MODEL.fromPost("Body","friends",true),saveDraft:value=>new Promise((resolve,reject)=>{earlyReconnectWrites.push(value.title);earlyReconnectFinishes.push({resolve,reject});}),publish:async()=>id});
 },id);
 await page.locator(".vatra-article-editor-title").fill("First pending edit");
 await page.evaluate(()=>{window.earlySave=editor.save();});
 await page.waitForFunction(()=>earlyReconnectWrites.length===1);
 await page.evaluate(()=>{window.dispatchEvent(new Event("online"));window.dispatchEvent(new Event("online"));});
 await page.locator(".vatra-article-editor-title").fill("Newest pending edit");
 await page.evaluate(()=>earlyReconnectFinishes[0].reject(Error("Late failed response")));
 await page.waitForFunction(()=>earlyReconnectWrites.length===2);
 assert.deepEqual(await page.evaluate(()=>earlyReconnectWrites),["First pending edit","Newest pending edit"]);
 await page.evaluate(()=>earlyReconnectFinishes[1].resolve());
 assert.equal(await page.evaluate(()=>earlySave),true);
 assert.equal(await page.evaluate(()=>leaveBlocked()),false);
 await page.evaluate(()=>{window.dispatchEvent(new Event("online"));editor.dispose();});
 assert.equal(await page.evaluate(()=>earlyReconnectWrites.length),2);

 await page.evaluate(id=>{
  window.offlineWrites=[];window.offlineUploads=0;window.offlinePublishes=0;
  window.isOffline=true;Object.defineProperty(navigator,"onLine",{configurable:true,get:()=>!isOffline});
  window.editor=ARTICLE_UI.mountEditor(document.querySelector("#app"),{owner:"42",initial:ARTICLE_MODEL.fromPost("Body","friends",true),saveDraft:async value=>offlineWrites.push(value.title),publish:async()=>{offlinePublishes++;return id;},uploadMedia:async()=>{offlineUploads++;throw Error("Should not upload");}});
 },id);
 await page.locator(".vatra-article-editor-title").fill("Offline draft");
 await page.waitForTimeout(1100);
 assert.equal(await page.evaluate(()=>offlineWrites.length),0,"Offline autosave must not call persistence");
 assert.match(await page.locator(".vatra-article-editor-status").textContent(),/Немає інтернету/);
 assert.equal(await page.evaluate(()=>editor.save()),false);
 await page.locator(".vatra-article-cover-file").setInputFiles({name:"cover.webp",mimeType:"image/webp",buffer:Buffer.from("fixture")});
 await page.locator(".vatra-article-publish").click();
 assert.deepEqual(await page.evaluate(()=>[offlineWrites.length,offlineUploads,offlinePublishes]),[0,0,0]);
 await page.evaluate(()=>window.dispatchEvent(new Event("online")));
 assert.equal(await page.evaluate(()=>offlineWrites.length),0,"A spurious online event must not send while offline");
 await page.locator(".vatra-article-editor-title").fill("Latest offline text");
 await page.evaluate(()=>{isOffline=false;window.dispatchEvent(new Event("online"));});
 await page.waitForFunction(()=>offlineWrites.length===1&&!leaveBlocked());
 assert.deepEqual(await page.evaluate(()=>offlineWrites),["Latest offline text"]);
 assert.equal(await page.evaluate(()=>offlinePublishes),0);
 await page.evaluate(()=>{editor.dispose();delete navigator.onLine;});

 await page.evaluate(id=>{
  editor.dispose();window.mounted=0;window.commentDisposals=0;window.commentContext=null;window.commentVisibility=[];
  window.destroy=ARTICLE_UI.mountReader(document.querySelector("#app"),{owner:"42",postId:id,root:"https://example.com/VATRA/",article:{title:"<img src=x onerror=alert(1)>",blocks:[{type:"heading",text:"Розділ 1"},{type:"paragraph",text:"<script>bad</script>"},{type:"heading",text:"Розділ 2"},{type:"list",text:"One\nTwo"}],cover:null,visibility:"public",comments_enabled:true},mountComments:async (panel,postId,context)=>{mounted++;commentContext={postId,owner:context.owner,enabled:context.article.comments_enabled};panel.textContent="Comment";const dispose=()=>{commentDisposals++;};dispose.setVisible=value=>commentVisibility.push(value);return dispose;}});
 },id);
 assert.equal(await page.locator(".vatra-article-reader-title").textContent(),"<img src=x onerror=alert(1)>");
 assert.equal(await page.locator("#app img,#app script").count(),0);
 assert.equal(await page.locator(".vatra-article-reader-list-item").count(),2);
 assert.equal(await page.locator(".vatra-article-contents-link").count(),2);
 const readerURL=page.url();await page.locator(".vatra-article-contents-link").nth(1).click();
 assert.equal(await page.locator(".vatra-article-reader-heading").nth(1).evaluate(el=>el===document.activeElement),true);
 assert.equal(page.url(),readerURL,"Contents navigation must not modify the route");
 await page.evaluate(id=>{
  const host=document.createElement("div");host.id="large-list-fixture";document.body.append(host);
  const lines=Array.from({length:4000},(_,i)=>"Item "+i);
  window.largeListDispose=ARTICLE_UI.mountReader(host,{owner:"42",postId:id,root:location.href.startsWith("http")?location.href:"https://example.test/VATRA/",article:{title:"Large list",visibility:"public",comments_enabled:false,cover:null,blocks:[{type:"list",text:lines.join("\n")}]}});
  window.initialListCount=host.querySelectorAll("li").length;
 },id);
 assert.ok(await page.evaluate(()=>initialListCount<=256),"Mount must not construct thousands of list nodes synchronously");
 await page.waitForFunction(()=>document.querySelectorAll("#large-list-fixture li").length===4000);
 assert.equal(await page.locator("#large-list-fixture li").last().textContent(),"Item 3999");
 await page.evaluate(()=>{largeListDispose();document.querySelector("#large-list-fixture").remove();});

 assert.equal(await page.evaluate(()=>mounted),0);
 await page.locator(".vatra-article-comments-toggle").click();
 await page.waitForFunction(()=>mounted===1);
 assert.deepEqual(await page.evaluate(()=>commentContext),{postId:id,owner:"42",enabled:true});
 await page.locator(".vatra-article-comments-toggle").click();
 await page.locator(".vatra-article-comments-toggle").click();
 assert.equal(await page.evaluate(()=>mounted),1);
 assert.deepEqual(await page.evaluate(()=>commentVisibility),[true,false,true]);
 await page.evaluate(id=>{destroy();ARTICLE_UI.mountPreview(document.querySelector("#app"),{id,root:"https://example.com/VATRA/",title:"Title",excerpt:"Excerpt"});},id);
 assert.equal(await page.locator(".vatra-article-preview").getAttribute("href"),"https://example.com/VATRA/article?id="+id);
 assert.equal(await page.evaluate(()=>commentDisposals),1);
 assert.equal(await page.locator("#app button").count(),0);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.route("https://media.example.invalid/**",route=>route.fulfill({status:200,contentType:"image/png",body:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3ZkAAAAASUVORK5CYII=","base64")}));
 await page.evaluate(id=>{
  const image={media_kind:"image",media_path:"42/posts/00000000-0000-4000-8000-000000000010.webp"};
  const video={media_kind:"video",media_path:"42/posts/00000000-0000-4000-8000-000000000012.mp4"};
  window.mediaRequests=[];window.readerDisposer=ARTICLE_UI.mountReader(document.querySelector("#app"),{owner:"42",postId:id,root:"https://example.com/VATRA/",article:{title:"Media",blocks:[{type:"media",media:image,caption:"Photo caption"},{type:"media",media:video,caption:"Video caption"}],cover:image,visibility:"only_me",comments_enabled:false},resolveMedia:async item=>{mediaRequests.push(item.media_path);return item.media_kind==="image"?"https://media.example.invalid/photo.png":new Promise(resolve=>{window.resolveLateVideo=resolve;});}});
 },id);
 await page.locator(".vatra-article-cover img").waitFor();
 assert.equal(await page.locator(".vatra-article-media-caption").first().textContent(),"Photo caption");
 assert.equal(await page.locator(".vatra-article-cover img").getAttribute("alt"),"Media");
 await page.locator(".vatra-article-media").last().scrollIntoViewIfNeeded();
 await page.waitForFunction(()=>typeof resolveLateVideo==="function");
 await page.evaluate(()=>{readerDisposer();resolveLateVideo("https://media.example.invalid/late.mp4");});
 assert.equal(await page.locator("#app img,#app video").count(),0,"Disposed reader must reject late signed media");

 await page.route("https://media.example.invalid/broken.png",route=>route.fulfill({status:404,body:"missing"}));
 await page.evaluate(id=>{
  const image={media_kind:"image",media_path:"42/posts/00000000-0000-4000-8000-000000000010.webp"};
  window.retryMediaCalls=[];window.forgotMedia=[];window.failedElement=null;
  window.retryReader=ARTICLE_UI.mountReader(document.querySelector("#app"),{owner:"42",postId:id,root:"https://example.com/VATRA/",article:{title:"Retry media",blocks:[{type:"paragraph",text:"Body"}],cover:image,visibility:"only_me",comments_enabled:false},
   resolveMedia:async item=>{retryMediaCalls.push(item.media_path);return "https://media.example.invalid/"+(forgotMedia.length?"photo.png":"broken.png");},
   forgetMedia:async (item,url)=>{forgotMedia.push({path:item.media_path,url});}
  });
 },id);
 await page.locator(".vatra-article-media-retry").waitFor();
 assert.equal(await page.evaluate(()=>retryMediaCalls.length),1);
 await page.evaluate(()=>window.staleReaderRetry=document.querySelector(".vatra-article-media-retry"));
 await page.locator(".vatra-article-media-retry").click();
 await page.waitForFunction(()=>{const image=document.querySelector(".vatra-article-cover img");return image?.complete&&image.naturalWidth>0;});
 assert.equal(await page.evaluate(()=>retryMediaCalls.length),2);
 await page.evaluate(()=>staleReaderRetry.click());
 assert.equal(await page.evaluate(()=>retryMediaCalls.length),2,"A detached retry button must not restart a loaded article media request");
 assert.deepEqual(await page.evaluate(()=>forgotMedia),[{path:"42/posts/00000000-0000-4000-8000-000000000010.webp",url:"https://media.example.invalid/broken.png"}]);
 await page.evaluate(()=>{window.failedElement=document.querySelector(".vatra-article-cover img");retryReader();failedElement.dispatchEvent(new Event("error"));});
 assert.equal(await page.locator(".vatra-article-media-retry").count(),0);

 // A removed editor must never begin a deferred media lookup.
 await page.evaluate(id=>{
  const image={media_kind:"image",media_path:"42/posts/00000000-0000-4000-8000-000000000010.webp"};
  window.cancelledPreviewCalls=0;
  const editor=ARTICLE_UI.mountEditor(document.querySelector("#app"),{owner:"42",initial:{...ARTICLE_MODEL.fromPost("Body","friends",true),cover:image},saveDraft:async()=>{},publish:async()=>id,resolveMedia:async()=>{cancelledPreviewCalls++;return "https://media.example.invalid/photo.png";}});
  editor.dispose();
 },id);
 assert.equal(await page.evaluate(()=>cancelledPreviewCalls),0);
 await page.evaluate(id=>{
  const image={media_kind:"image",media_path:"42/posts/00000000-0000-4000-8000-000000000010.webp"};
  window.editorPreviewReads=0;window.editorPreviewForgot=[];
  window.retryEditor=ARTICLE_UI.mountEditor(document.querySelector("#app"),{owner:"42",initial:{...ARTICLE_MODEL.fromPost("Body","friends",true),cover:image},saveDraft:async()=>{},publish:async()=>id,
   resolveMedia:async()=>{editorPreviewReads++;return "https://media.example.invalid/"+(editorPreviewForgot.length?"photo.png":"broken.png");},
   forgetMedia:async(item,url,small)=>editorPreviewForgot.push({path:item.media_path,url,small})
  });
 },id);
 await page.locator(".vatra-article-media-retry").waitFor();
 await page.locator(".vatra-article-media-retry").click();
 await page.waitForFunction(()=>{const img=document.querySelector(".ui-vatra-article-cover-preview img");return img?.complete&&img.naturalWidth>0;});
 assert.equal(await page.evaluate(()=>editorPreviewReads),2);
 assert.deepEqual(await page.evaluate(()=>editorPreviewForgot),[{path:"42/posts/00000000-0000-4000-8000-000000000010.webp",url:"https://media.example.invalid/broken.png",small:true}]);
 await page.evaluate(()=>retryEditor.dispose());

 await page.evaluate(id=>{
  const image={media_kind:"image",media_path:"42/posts/00000000-0000-4000-8000-000000000010.webp"};
  window.realSetTimeout=window.setTimeout;window.setTimeout=(fn,ms,...args)=>realSetTimeout(fn,ms===15000?30:ms,...args);
  window.hungPreviewReads=0;window.hungPreview=ARTICLE_UI.mountReader(document.querySelector("#app"),{owner:"42",postId:id,root:"https://example.com/VATRA/",article:{title:"Timeout",blocks:[{type:"paragraph",text:"Body"}],cover:image,visibility:"only_me",comments_enabled:false},
   resolveMedia:()=>{hungPreviewReads++;return hungPreviewReads===1?new Promise(resolve=>window.finishHungPreview=resolve):Promise.resolve("https://media.example.invalid/photo.png");}
  });
 },id);
 await page.locator(".vatra-article-media-retry").waitFor();await page.locator(".vatra-article-media-retry").click();
 await page.waitForFunction(()=>{const img=document.querySelector(".vatra-article-cover img");return img?.complete&&img.naturalWidth>0;});
 await page.evaluate(()=>finishHungPreview("https://media.example.invalid/late.png"));
 assert.equal(await page.locator(".vatra-article-cover img").getAttribute("src"),"https://media.example.invalid/photo.png");
 assert.equal(await page.evaluate(()=>hungPreviewReads),2);
 await page.evaluate(()=>{hungPreview();window.setTimeout=realSetTimeout;});
 await page.evaluate(id=>{
  window.draftRetryIds=[];window.draftRetryDisposals=0;window.draftRetryLists=0;
  window.ARTICLE_PERSISTENCE={
   async list(){draftRetryLists++;return [];},
   create(client,options){draftRetryIds.push(options.draftId);return {
    async load(){if(draftRetryIds.length===1)throw Error("Temporary network failure");return {...ARTICLE_MODEL.fromPost("Restored body","friends",true),title:"Restored draft"};},
    async saveDraft(){},async publish(){return id;},dispose(){draftRetryDisposals++;}
   };}
  };
  window.workspace=ARTICLE_UI.mountWorkspace(document.querySelector("#app"),{client:{},userId:"user",owner:"42",draftId:id});
 },id);
 await page.locator(".vatra-article-draft-retry").waitFor({state:"visible"});
 assert.equal(await page.evaluate(()=>draftRetryDisposals),1);
 await page.locator(".vatra-article-draft-retry").click();
 await page.locator(".vatra-article-editor-title").waitFor();
 assert.equal(await page.locator(".vatra-article-editor-title").inputValue(),"Restored draft");
 assert.deepEqual(await page.evaluate(()=>draftRetryIds),[id,id]);
 assert.equal(await page.evaluate(()=>draftRetryLists),0,"Retry a direct draft instead of replacing it with the list");
 await page.evaluate(()=>workspace.dispose());

 await page.evaluate(()=>{
  window.pageRetryCursors=[];
  const rows=Array.from({length:31},(_,i)=>({id:String(i),title:"Draft "+i,updated_at:"2026-12-04T08:00:00.123456+00:00"}));
  window.ARTICLE_PERSISTENCE={async list(client,user,options){
   pageRetryCursors.push(options.before?.id??null);
   if(pageRetryCursors.length===2)throw Error("Page failed");
   const start=options.before?Number(options.before.id)+1:0;return rows.slice(start,start+options.limit);
  }};
  window.workspace=ARTICLE_UI.mountWorkspace(document.querySelector("#app"),{client:{},userId:"user",owner:"42"});
 });
 await page.locator(".vatra-article-draft-more").click();
 await page.locator(".vatra-article-draft-retry").waitFor({state:"visible"});
 assert.equal(await page.locator(".vatra-article-draft-item").count(),30);
 await page.locator(".vatra-article-draft-retry").click();
 await page.waitForFunction(()=>document.querySelectorAll(".vatra-article-draft-item").length===31);
 assert.deepEqual(await page.evaluate(()=>pageRetryCursors),[null,"29","29"]);
 await page.evaluate(()=>workspace.dispose());

 await page.evaluate(()=>{
  window.draftSearchCalls=[];
  window.ARTICLE_PERSISTENCE={async list(_client,_user,{search,before}){draftSearchCalls.push([search,before]);return search==="missing"?[]:search==="unique"?[{id:"31",title:"Unique result"}]:[{id:"1",title:"First draft"}];}};
  window.workspace=ARTICLE_UI.mountWorkspace(document.querySelector("#app"),{client:{},userId:"user",owner:"42"});
 });
 await page.locator(".vatra-article-draft-item").waitFor();
 await page.locator(".vatra-article-draft-search-input").fill("unique");
 await page.locator(".vatra-article-draft-search-input").press("Enter");
 await page.locator(".vatra-article-draft-item").filter({hasText:"Unique result"}).waitFor();
 await page.locator(".vatra-article-draft-search-input").fill("missing");
 await page.locator(".vatra-article-draft-search-submit").click();
 await page.waitForFunction(()=>/не знайдено|No drafts match/.test(document.querySelector(".vatra-article-workspace-status").textContent));
 assert.equal(await page.locator(".vatra-article-draft-item").count(),0);
 await page.locator(".vatra-article-draft-search-clear").click();
 await page.locator(".vatra-article-draft-item").filter({hasText:"First draft"}).waitFor();
 assert.deepEqual(await page.evaluate(()=>draftSearchCalls),[["",null],["unique",null],["missing",null],["",null]]);
 await page.evaluate(()=>workspace.dispose());


 await page.evaluate(()=>{
  window.pendingListSignal=null;window.finishPendingList=null;
  window.ARTICLE_PERSISTENCE={list(client,user,{signal}){pendingListSignal=signal;return new Promise(resolve=>{finishPendingList=resolve;});}};
  window.workspace=ARTICLE_UI.mountWorkspace(document.querySelector("#app"),{client:{},userId:"user",owner:"42"});
 });
 await page.waitForFunction(()=>pendingListSignal&&finishPendingList);
 await page.evaluate(()=>workspace.dispose());
 assert.equal(await page.evaluate(()=>pendingListSignal.aborted),true,"Disposing a workspace cancels its pending list read");
 await page.evaluate(()=>finishPendingList([{id:"late",title:"Late draft"}]));
 assert.equal(await page.locator(".vatra-article-workspace").count(),0,"Late list results must not remount the workspace");


 await page.evaluate(id=>{
  window.workspaceRows=[{id,title:"Чернетка",visibility:"friends",updated_at:"2026-12-04T08:00:00.123456+00:00"}];window.workspaceWrites=[];window.failSave=false;window.openedIds=[];window.listCalls=[];
  window.ARTICLE_PERSISTENCE={
   async list(client,user,options){listCalls.push(options);return workspaceRows.slice(0,options.limit);},
   create(client,options){openedIds.push(options.draftId);return {
    async load(){return {...ARTICLE_MODEL.fromPost("Текст","friends",false),title:"Чернетка"};},
    async saveDraft(value){if(failSave)throw Error("Save failed");workspaceWrites.push(value);},
    async publish(){return id;},dispose(){}
   };}
  };
  window.workspace=ARTICLE_UI.mountWorkspace(document.querySelector("#app"),{client:{},userId:"user",owner:"42"});
 },id);
 assert.equal(await page.locator(".vatra-article-draft-audience").textContent(),"Друзі");
 assert.equal(await page.locator(".vatra-article-draft-updated").getAttribute("datetime"),"2026-12-04T08:00:00.123456+00:00");
 await page.locator(".vatra-article-draft-item").click();
 assert.equal(await page.locator(".vatra-article-editor-title").inputValue(),"Чернетка");
 assert.equal(await page.locator(".vatra-article-audience").inputValue(),"friends");
 await page.locator(".vatra-article-editor-title").fill("Оновлено");
 await page.evaluate(()=>{failSave=true;});
 await page.locator(".vatra-article-workspace-back").click();
 await page.waitForFunction(()=>document.querySelector(".vatra-article-workspace-status").textContent.includes("не вдалося"));
 assert.equal(await page.locator(".vatra-article-editor-title").inputValue(),"Оновлено");
 await page.evaluate(()=>{failSave=false;});
 await page.locator(".vatra-article-workspace-back").click();
 await page.locator(".vatra-article-draft-item").waitFor();
 assert.equal(await page.evaluate(()=>workspaceWrites.at(-1).title),"Оновлено");
 await page.evaluate(()=>{workspace.dispose();workspace=ARTICLE_UI.mountWorkspace(document.querySelector("#app"),{client:{},userId:"user",owner:"42",initial:ARTICLE_MODEL.fromPost("Перенесений допис","friends",false)});});
 await page.waitForFunction(()=>workspaceWrites.at(-1)?.blocks[0]?.text==="Перенесений допис");
 assert.equal(await page.evaluate(()=>workspaceWrites.at(-1).visibility),"friends","Converted post is saved immediately with original audience");
 assert.equal(await page.locator(".vatra-article-block-text").inputValue(),"Перенесений допис");
 await page.locator(".vatra-article-workspace-back").click();
 await page.locator(".vatra-article-draft-item").waitFor();
 assert.equal(await page.evaluate(()=>workspaceWrites.at(-1).blocks[0].text),"Перенесений допис");
 assert.equal(await page.evaluate(()=>workspaceWrites.at(-1).comments_enabled),false);
 await page.evaluate(()=>workspace.dispose());

 await page.evaluate(id=>{
  window.blankWrites=0;window.blankDisposals=0;window.blankRows=[];window.finishBlankSave=null;
  window.ARTICLE_PERSISTENCE={list:async()=>blankRows,create(){return {
   load:async()=>ARTICLE_MODEL.fromPost("","only_me",true),
   saveDraft:()=>{blankWrites++;return new Promise((resolve,reject)=>{window.finishBlankSave=ok=>{if(ok){blankRows=[{id,title:""}];resolve(id);}else reject(Error("Lost receipt"));};});},
   publish:async()=>id,dispose(){blankDisposals++;}
  };}};
  window.workspace=ARTICLE_UI.mountWorkspace(document.querySelector("#app"),{client:{},userId:"user",owner:"42"});
 },id);
 await page.locator(".vatra-article-workspace-create").click();
 await page.locator(".vatra-article-save-draft").click();
 await page.waitForFunction(()=>blankWrites===1);
 await page.locator(".vatra-article-workspace-back").click();
 assert.equal(await page.locator(".vatra-article-workspace-back").isDisabled(),true);
 assert.equal(await page.evaluate(()=>blankDisposals),0,"Do not dispose a pristine editor while an explicitly requested save is pending");
 await page.evaluate(()=>finishBlankSave(false));
 await page.waitForFunction(()=>document.querySelector(".vatra-article-workspace-status").textContent.includes("не вдалося"));
 assert.equal(await page.locator(".vatra-article-editor-title").isVisible(),true);
 assert.equal(await page.evaluate(()=>blankDisposals),0,"Failed save must preserve the pristine editor");
 await page.locator(".vatra-article-workspace-back").click();
 await page.waitForFunction(()=>blankWrites===2);
 await page.evaluate(()=>finishBlankSave(true));
 await page.locator(".vatra-article-draft-item").waitFor();
 assert.equal(await page.evaluate(()=>blankDisposals),1);
 assert.equal(await page.evaluate(()=>blankWrites),2,"Back must await the current receipt without duplicate writes");
 await page.evaluate(()=>workspace.dispose());
 console.log("Article workspace: manual pristine draft save survives Back, ambiguous failure and retry.");
 await page.evaluate(id=>{
  window.deleteRows=[{id,title:"Delete me",revision:3}];window.deleteCalls=[];window.deleteFail=false;
  window.ARTICLE_PERSISTENCE={list:async()=>deleteRows,async removeDraft(client,userId,draftId,revision){deleteCalls.push({userId,draftId,revision});if(deleteFail)throw Error("Conflict");deleteRows=[];}};
  window.workspace=ARTICLE_UI.mountWorkspace(document.querySelector("#app"),{client:{},userId:"user",owner:"42"});
 },id);
 await page.locator(".vatra-article-draft-delete").click();
 assert.equal(await page.locator(".vatra-article-draft-confirm").isVisible(),true);
 await page.locator(".vatra-article-draft-cancel").click();
 assert.equal(await page.evaluate(()=>deleteCalls.length),0);
 await page.evaluate(()=>{deleteFail=true;});
 await page.locator(".vatra-article-draft-delete").click();
 await page.locator(".vatra-article-draft-confirm").click();
 await page.waitForFunction(()=>document.querySelector(".vatra-article-workspace-status").textContent.includes("не вдалося")||document.querySelector(".vatra-article-workspace-status").textContent.includes("Не вдалося"));
 assert.equal(await page.locator(".vatra-article-draft-item").count(),1);
 await page.evaluate(()=>{deleteFail=false;deleteRows=[{...deleteRows[0],title:"Updated in another tab",revision:4}];});
 await page.locator(".vatra-article-draft-retry").click();
 await page.locator(".vatra-article-draft-item").filter({hasText:"Updated in another tab"}).waitFor();
 assert.equal(await page.evaluate(()=>deleteCalls.length),1,"Refreshing the list must never retry a delete");
 assert.equal(await page.locator(".vatra-article-draft-confirm").isVisible(),false);
 await page.locator(".vatra-article-draft-delete").click();
 await page.locator(".vatra-article-draft-confirm").click();
 await page.waitForFunction(()=>document.querySelectorAll(".vatra-article-draft-item").length===0);
 assert.deepEqual(await page.evaluate(()=>deleteCalls.at(-1)),{userId:"user",draftId:id,revision:4});
 await page.evaluate(()=>workspace.dispose());
 assert.equal(await page.locator(".vatra-article-workspace").count(),0);
 await page.evaluate(id=>{
  window.readerRequests=0;window.readerSignal=null;window.readerResolve=null;window.nameResolve=null;window.nameBindings=[];
  window.VATRA_FEATURES={load(name){if(name!=="comment-names")throw Error("Unexpected module");return Promise.resolve({
   bindViewer(client,viewer){nameBindings.push(viewer);},get(client,ids){if(ids.join(",")!=="42")throw Error("Unexpected author");return new Promise(resolve=>nameResolve=resolve);}
  });}};
  window.ARTICLE_PERSISTENCE={loadPublished(client,postId,{signal}){readerRequests++;readerSignal=signal;if(readerRequests===1)return Promise.reject(Error("Offline"));return new Promise(resolve=>{readerResolve=resolve;});}};
  window.closeReader=ARTICLE_UI.mountPublished(document.querySelector("#app"),{client:{},userId:"reader",postId:id,root:"https://example.com/VATRA/"});
 },id);
 await page.locator(".vatra-article-draft-retry").waitFor({state:"visible"});
 await page.locator(".vatra-article-draft-retry").click();
 await page.waitForFunction(()=>readerRequests===2&&readerResolve!==null);
 await page.evaluate(id=>readerResolve({postId:id,owner:"42",createdAt:"2026-12-02T12:00:00Z",article:{title:"Published article",blocks:[{type:"paragraph",text:"Full article body"}],cover:null,visibility:"friends",comments_enabled:false}}),id);
 await page.locator(".vatra-article-reader-title").waitFor();
 assert.equal(await page.locator(".vatra-article-reader-title").textContent(),"Published article");
 assert.equal(await page.locator(".vatra-article-reader-paragraph").textContent(),"Full article body");
 await page.waitForFunction(()=>nameResolve!==null);
 const dateText=await page.locator(".vatra-article-reader-byline").textContent();
 assert.ok(dateText.includes("2026"));assert.deepEqual(await page.evaluate(()=>nameBindings),["reader"]);
 await page.evaluate(()=>nameResolve({data:[{vatra_id:42,display_name:"Автор VATRA"}],error:null}));
 await page.waitForFunction(()=>document.querySelector(".vatra-article-reader-byline").textContent.startsWith("Автор VATRA · "));
 assert.equal(await page.locator(".vatra-article-reader-byline").textContent(),"Автор VATRA · "+dateText);
 assert.equal(await page.locator(".vatra-article-comments-toggle").count(),0);
 await page.evaluate(id=>{closeReader();closeReader=ARTICLE_UI.mountPublished(document.querySelector("#app"),{client:{},postId:id,root:"https://example.com/VATRA/"});},id);
 await page.waitForFunction(()=>readerRequests===3);
 await page.evaluate(()=>{closeReader();readerResolve(null);});
 assert.equal(await page.evaluate(()=>readerSignal.aborted),true);
 assert.equal(await page.locator("#app > *").count(),0);
 await page.evaluate(id=>{
  const root="https://example.com/VATRA/",app=document.querySelector("#app"),options={client:{},root};
  for(const url of ["https://evil.example/VATRA/article","feed","article?id=invalid","article?id="+id+"&id="+id,"article?draft=invalid","article?id="+id+"&draft="+id]){
   let rejected=false;try{ARTICLE_UI.mountRoute(app,{...options,url});}catch(_){rejected=true;}
   if(!rejected)throw Error("Invalid route accepted");
  }
  window.routeDispose=ARTICLE_UI.mountRoute(app,{...options,url:"article?id="+id});
 },id);
 await page.waitForFunction(()=>readerRequests===4);
 await page.evaluate(id=>readerResolve({postId:id,owner:"42",article:{title:"Route article",blocks:[{type:"paragraph",text:"Route content"}],cover:null,visibility:"public",comments_enabled:false}}),id);
 await page.locator(".vatra-article-reader-title").waitFor();
 assert.equal(await page.locator(".vatra-article-reader-title").textContent(),"Route article");
 await page.evaluate(()=>routeDispose());
 assert.equal(await page.locator("#app > *").count(),0);
 const routePage=await browser.newPage();
 try{
  await routePage.route("https://example.com/VATRA/article**",route=>route.fulfill({contentType:"text/html",body:'<html lang="uk"><body><a id="vatra-article-home"></a><p id="vatra-article-status"></p><main id="vatra-article-app"></main></body></html>'}));
  await routePage.goto("https://example.com/VATRA/article?id="+id);
  await routePage.evaluate(()=>{
   window.VATRA_HOST_ALLOWED=true;window.routeMounts=[];window.blocked=false;window.accountCalls=[];
   window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:"abc12345-1234-1234-1234-abcdef123456",email_confirmed_at:"2026-11-01"}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},from(table){accountCalls.push(table);return {select(){return this;},eq(){return this;},async maybeSingle(){return {data:table==="accounts"?{member_id:42}:{state:blocked?"blocked":"active"}};}};}})};
   window.featureLoads=[];window.commentMounts=[];
   window.articleStorageEnabled=false;window.articleWriteEnabled=false;
   window.VATRA_FEATURES={articleStorage:()=>articleStorageEnabled,articleWrite:()=>articleWriteEnabled,load:async name=>{
    featureLoads.push(name);
    if(name==="article-comments")return {mount(client,post,panel,settings){commentMounts.push({post,settings});panel.textContent="Comments ready";return ()=>panel.replaceChildren();}};
    return {mountRoute(app,options){routeMounts.push({name,owner:options.owner,url:options.url});window.routeComments=options.mountComments;app.textContent="Ready";return ()=>app.replaceChildren();}};
   }};
  });
  await routePage.addScriptTag({path:"assets/js/article-route.js"});
  await routePage.waitForFunction(()=>document.querySelector("#vatra-article-status").textContent.includes("недоступні"));
  assert.deepEqual(await routePage.evaluate(()=>accountCalls),[],"Disabled storage must stop before account lookup");
  assert.deepEqual(await routePage.evaluate(()=>featureLoads),[],"Disabled storage must stop before lazy loading");
  await routePage.evaluate(()=>{articleStorageEnabled=true;history.replaceState(null,"","article?draft="+new URL(location.href).searchParams.get("id"));document.querySelector("#vatra-article-status").textContent="";});
  await routePage.addScriptTag({path:"assets/js/article-route.js"});
  await routePage.waitForFunction(()=>document.querySelector("#vatra-article-status").textContent.includes("недоступні"));
  assert.deepEqual(await routePage.evaluate(()=>accountCalls),[],"Disabled writes must stop before account lookup");
  await routePage.evaluate(()=>{history.replaceState(null,"","article?id="+new URL(location.href).searchParams.get("draft"));});
  await routePage.addScriptTag({path:"assets/js/article-route.js"});
  await routePage.waitForFunction(()=>document.querySelector("#vatra-article-status").hidden);
  assert.equal(await routePage.locator("#vatra-article-app").textContent(),"Ready");
  assert.deepEqual(await routePage.evaluate(()=>accountCalls),["accounts","account_states"]);
  assert.deepEqual(await routePage.evaluate(()=>routeMounts),[{name:"article",owner:"42",url:"https://example.com/VATRA/article?id="+id}]);
  assert.deepEqual(await routePage.evaluate(()=>featureLoads),["article"],"Comments must remain lazy");
  await routePage.evaluate(async id=>{const panel=document.createElement("section");document.body.append(panel);const cleanup=await routeComments(panel,id,{owner:"77",article:{title:"Title",comments_enabled:true}});cleanup();panel.remove();},id);
  assert.deepEqual(await routePage.evaluate(()=>featureLoads),["article","article-comments"]);
  assert.deepEqual(await routePage.evaluate(()=>commentMounts),[{post:{id,kind:"person",author_vatra_id:"77",article:{title:"Title"},comments_enabled:true},settings:{ownId:"42",userId:id,inlineComments:true,commentsOnly:true}}]);
  await routePage.evaluate(()=>{blocked=true;document.querySelector("#vatra-article-status").hidden=false;document.querySelector("#vatra-article-app").replaceChildren();});
  await routePage.addScriptTag({path:"assets/js/article-route.js"});
  await routePage.waitForFunction(()=>document.querySelector("#vatra-article-status").textContent.includes("недоступні"));
  assert.equal(await routePage.evaluate(()=>routeMounts.length),1,"Blocked accounts must never mount articles");
 }finally{await routePage.close();}
 const commentsPage=await browser.newPage();
 try{
  await commentsPage.route("https://example.com/VATRA/article**",route=>route.fulfill({contentType:"text/html",body:'<html lang="uk"><body><main id="app"></main></body></html>'}));
  await commentsPage.goto("https://example.com/VATRA/article?id="+id);
  await commentsPage.addScriptTag({path:"assets/js/post-interactions.js"});
  await commentsPage.evaluate(id=>{
   window.commentCalls=[];
   const client={rpc:async(name,params)=>{commentCalls.push({name,params});return {data:[],error:null};}};
   window.closeComments=VATRA_POST_INTERACTIONS.mount(client,{id,kind:"person",author_vatra_id:"77",comments_enabled:true,article:{title:"Title"}},document.querySelector("#app"),{ownId:"42",userId:id,inlineComments:true,commentsOnly:true});
  },id);
  await commentsPage.locator(".vatra-post-comments-empty-001").waitFor();
  assert.equal(await commentsPage.locator("#app .vatra-post-action-row").count(),0);
  assert.equal(await commentsPage.locator(".vatra-post-share-dialog").count(),0);
  assert.deepEqual(await commentsPage.evaluate(()=>commentCalls.map(c=>c.name)),["comment_thread-page"]);
  assert.equal(await commentsPage.evaluate(()=>commentCalls[0].params.p_post_id),id);
  await commentsPage.evaluate(()=>closeComments.setVisible(false));
  assert.equal(await commentsPage.locator(".vatra-post-comments-empty-001").isVisible(),false);
  await commentsPage.evaluate(()=>closeComments.setVisible(true));
  assert.equal(await commentsPage.locator(".vatra-post-comments-empty-001").isVisible(),true);
  assert.equal(await commentsPage.evaluate(()=>commentCalls.length),1,"Reopening does not refetch the first page");
  await commentsPage.evaluate(()=>closeComments());
  assert.equal(await commentsPage.locator("#app > *").count(),0);
 }finally{await commentsPage.close();}

 await page.evaluate(id=>{
  const image={media_kind:"image",media_path:"42/posts/00000000-0000-4000-8000-000000000010.webp"};
  window.delayedMediaTimer=window.setTimeout;
  window.setTimeout=(fn,ms,...args)=>delayedMediaTimer(fn,ms===15000?30:ms,...args);
  window.mediaSignCalls=[];window.mediaFeatureLoads=0;
  const feature=new Promise(resolve=>window.finishMediaFeature=resolve);
  window.VATRA_FEATURES={load(name){if(name!=="comment-media")throw Error("Unexpected feature");mediaFeatureLoads++;return feature;}};
  window.ARTICLE_PERSISTENCE={loadPublished:async()=>({postId:id,owner:"42",article:{title:"Delayed media",blocks:[{type:"paragraph",text:"Text"}],cover:image,visibility:"friends",comments_enabled:false}})};
  window.closeDelayedMedia=ARTICLE_UI.mountPublished(document.querySelector("#app"),{client:{},postId:id,root:"https://example.com/VATRA/"});
 },id);
 await page.locator(".vatra-article-media-retry").waitFor({state:"visible"});
 await page.evaluate(async()=>{
  finishMediaFeature({signed(client,kind,path){mediaSignCalls.push(path);return "https://media.example.invalid/photo.png";}});
  await new Promise(resolve=>delayedMediaTimer(resolve,0));
 });
 assert.deepEqual(await page.evaluate(()=>mediaSignCalls),[],"An expired lazy feature load cannot sign media");
 await page.locator(".vatra-article-media-retry").click();
 await page.waitForFunction(()=>{const img=document.querySelector(".vatra-article-cover img");return img?.complete&&img.naturalWidth>0;});
 assert.equal(await page.evaluate(()=>mediaFeatureLoads),2);
 assert.equal(await page.evaluate(()=>mediaSignCalls.length),1);
 await page.evaluate(()=>{closeDelayedMedia();window.setTimeout=delayedMediaTimer;delete window.VATRA_FEATURES;});
 console.log("Article UI: timed-out lazy media adapter does not dispatch stale signing; retry works.");

 await page.evaluate(id=>{
  window.directDraftChanges=[];window.directDraftReads=0;
  window.ARTICLE_PERSISTENCE={create(){return {async load(){throw Error("Missing draft");},dispose(){}};},async list(){directDraftReads++;return [{id,title:"Another draft"}];}};
  window.directWorkspace=ARTICLE_UI.mountWorkspace(document.querySelector("#app"),{client:{},userId:"user",owner:"42",draftId:id,onDraftChange:value=>directDraftChanges.push(value)});
 },id);
 await page.locator(".vatra-article-draft-retry").waitFor({state:"visible"});
 await page.locator(".vatra-article-workspace-back").click();
 await page.locator(".vatra-article-draft-item").waitFor({state:"visible"});
 assert.deepEqual(await page.evaluate(()=>directDraftChanges),[null]);
 assert.equal(await page.evaluate(()=>directDraftReads),1);
 await page.locator(".vatra-article-workspace-refresh").click();
 await page.waitForFunction(()=>directDraftReads===2);
 await page.locator(".vatra-article-draft-item").waitFor({state:"visible"});
 await page.evaluate(()=>directWorkspace.dispose());
 await page.evaluate(id=>{
  const copyId="00000000-0000-4000-8000-000000000029";
  window.copyWrites=[];window.copyChanges=[];
  window.ARTICLE_PERSISTENCE={create(_client,{draftId}){return {async load(){return {title:"Original",blocks:[{type:"paragraph",text:"Text"}],cover:null,visibility:"friends",comments_enabled:true};},async saveDraft(value){if(draftId)throw Error("article-draft-conflict");copyWrites.push(value);return copyId;},dispose(){}};},async list(){return [];}};
  window.copyWorkspace=ARTICLE_UI.mountWorkspace(document.querySelector("#app"),{client:{},userId:"user",owner:"42",draftId:id,onDraftChange:value=>copyChanges.push(value)});
 },id);
 await page.locator(".vatra-article-save-copy").waitFor({state:"attached"});
 await page.locator(".vatra-article-editor-title").fill("My changes");
 await page.locator(".vatra-article-save-draft").click();
 await page.locator(".vatra-article-save-copy").waitFor({state:"visible"});
 assert.equal(await page.locator(".vatra-article-save-draft").isEnabled(),false);
 await page.locator(".vatra-article-save-copy").click();
 await page.locator(".vatra-article-save-copy").waitFor({state:"hidden"});
 assert.equal(await page.locator(".vatra-article-save-draft").isEnabled(),true);
 assert.deepEqual(await page.evaluate(()=>copyChanges),[id,"00000000-0000-4000-8000-000000000029"]);
 assert.equal(await page.evaluate(()=>copyWrites[0].title),"My changes");
 await page.evaluate(()=>copyWorkspace.dispose());
 console.log("Article UI: conflicted draft can be saved under a new route without overwriting original.");
 console.log("Article UI: workspace, drafts, reader comments, lazy loading, conversion and disposal passed.");
}finally{await browser.close();}
