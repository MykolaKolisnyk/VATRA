import assert from "node:assert/strict";
import {chromium} from "playwright";
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 await page.setContent('<html lang="uk"><body><main id="app"></main></body></html>');
 await page.addScriptTag({path:"assets/js/posts/article-model.js"});
 await page.addScriptTag({path:"assets/js/posts/article-ui.js"});
 await page.addStyleTag({path:"assets/css/posts/article.css"});
 const id="abc12345-1234-1234-1234-abcdef123456";
 await page.evaluate(id=>{
  window.saved=[];window.published=[];window.done=null;
  window.editor=VATRA_ARTICLE_UI.mountEditor(document.querySelector("#app"),{owner:"42",initial:VATRA_ARTICLE_MODEL.fromPost("Оригінал\n  без втрат","friends",false),saveDraft:async value=>{saved.push(value);},publish:async value=>{published.push(value);return id;},onPublished:value=>{done=value;}});
 },id);
 assert.equal(await page.locator(".vatra-article-block-text").inputValue(),"Оригінал\n  без втрат");
 assert.equal(await page.locator(".vatra-article-audience").inputValue(),"friends");
 assert.equal(await page.locator(".vatra-article-comments-checkbox").isChecked(),false);
 const counter=page.locator(".vatra-article-counter");
 assert.equal(await counter.textContent(),Array.from("Оригінал\n  без втрат").length+" / 200000");
 await page.locator(".vatra-article-block-text").first().fill("😀ї");
 assert.equal(await counter.textContent(),"2 / 200000");
 await page.locator(".vatra-article-block-text").first().fill("Оригінал\n  без втрат");
 await page.locator(".vatra-article-editor-title").fill("Стаття");
 await page.locator(".vatra-article-add-block").click();
 await page.locator(".vatra-article-block-text").nth(1).fill("Другий блок");
 assert.equal(await counter.textContent(),(Array.from("Оригінал\n  без втрат").length+Array.from("Другий блок").length)+" / 200000");
 await page.locator(".vatra-article-block-kind").nth(1).selectOption("quote");
 await page.locator(".vatra-article-block-up").nth(1).click();
 assert.equal(await page.locator(".vatra-article-block-text").first().inputValue(),"Другий блок");
 await page.locator(".vatra-article-save-draft").click();
 await page.waitForFunction(()=>saved.length>0);
 assert.equal(await page.evaluate(()=>saved.at(-1).blocks[1].text),"Оригінал\n  без втрат");
 await page.locator(".vatra-article-publish").click();
 await page.waitForFunction(()=>done!==null);
 assert.equal(await page.evaluate(()=>published[0].visibility),"friends");
 assert.equal(await page.evaluate(()=>published[0].comments_enabled),false);
 await page.evaluate(id=>{
  editor.dispose();window.unsavedFailure=false;
  window.leaveBlocked=()=>!window.dispatchEvent(new Event("beforeunload",{cancelable:true}));
  window.editor=VATRA_ARTICLE_UI.mountEditor(document.querySelector("#app"),{owner:"42",initial:VATRA_ARTICLE_MODEL.fromPost("Text","friends",true),saveDraft:async()=>{if(unsavedFailure)throw Error("Offline");},publish:async()=>id});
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
  window.editor=VATRA_ARTICLE_UI.mountEditor(document.querySelector("#app"),{owner:"42",initial:VATRA_ARTICLE_MODEL.fromPost("Text","friends",true),saveDraft:async value=>{raceWrites.push(value);if(raceWrites.length===1)await new Promise((resolve,reject)=>{window.rejectOlder=reject;});},publish:async()=>id});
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
  editor.dispose();window.mounted=0;
  window.destroy=VATRA_ARTICLE_UI.mountReader(document.querySelector("#app"),{owner:"42",postId:id,root:"https://example.com/VATRA/",article:{title:"<img src=x onerror=alert(1)>",blocks:[{type:"paragraph",text:"<script>bad</script>"},{type:"list",text:"One\nTwo"}],cover:null,visibility:"public",comments_enabled:true},mountComments:async panel=>{mounted++;panel.textContent="Comment";}});
 },id);
 assert.equal(await page.locator(".vatra-article-reader-title").textContent(),"<img src=x onerror=alert(1)>");
 assert.equal(await page.locator("#app img,#app script").count(),0);
 assert.equal(await page.locator(".vatra-article-reader-list-item").count(),2);
 assert.equal(await page.evaluate(()=>mounted),0);
 await page.locator(".vatra-article-comments-toggle").click();
 await page.waitForFunction(()=>mounted===1);
 await page.locator(".vatra-article-comments-toggle").click();
 await page.locator(".vatra-article-comments-toggle").click();
 assert.equal(await page.evaluate(()=>mounted),1);
 await page.evaluate(id=>{destroy();VATRA_ARTICLE_UI.mountPreview(document.querySelector("#app"),{id,root:"https://example.com/VATRA/",title:"Title",excerpt:"Excerpt"});},id);
 assert.equal(await page.locator(".vatra-article-preview").getAttribute("href"),"https://example.com/VATRA/article?id="+id);
 assert.equal(await page.locator("#app button").count(),0);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.evaluate(id=>{
  window.workspaceRows=[{id,title:"Чернетка"}];window.workspaceWrites=[];window.failSave=false;window.openedIds=[];window.listCalls=[];
  window.VATRA_ARTICLE_PERSISTENCE={
   async list(client,user,options){listCalls.push(options);return workspaceRows.slice(options.offset,options.offset+options.limit);},
   create(client,options){openedIds.push(options.draftId);return {
    async load(){return {...VATRA_ARTICLE_MODEL.fromPost("Текст","friends",false),title:"Чернетка"};},
    async saveDraft(value){if(failSave)throw Error("Save failed");workspaceWrites.push(value);},
    async publish(){return id;},dispose(){}
   };}
  };
  window.workspace=VATRA_ARTICLE_UI.mountWorkspace(document.querySelector("#app"),{client:{},userId:"user",owner:"42"});
 },id);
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
 await page.evaluate(()=>{workspace.dispose();workspace=VATRA_ARTICLE_UI.mountWorkspace(document.querySelector("#app"),{client:{},userId:"user",owner:"42",initial:VATRA_ARTICLE_MODEL.fromPost("Перенесений допис","friends",false)});});
 await page.waitForFunction(()=>workspaceWrites.at(-1)?.blocks[0]?.text==="Перенесений допис");
 assert.equal(await page.evaluate(()=>workspaceWrites.at(-1).visibility),"friends","Converted post is saved immediately with original audience");
 assert.equal(await page.locator(".vatra-article-block-text").inputValue(),"Перенесений допис");
 await page.locator(".vatra-article-workspace-back").click();
 await page.locator(".vatra-article-draft-item").waitFor();
 assert.equal(await page.evaluate(()=>workspaceWrites.at(-1).blocks[0].text),"Перенесений допис");
 assert.equal(await page.evaluate(()=>workspaceWrites.at(-1).comments_enabled),false);
 await page.evaluate(()=>workspace.dispose());
 await page.evaluate(id=>{
  window.deleteRows=[{id,title:"Delete me",revision:3}];window.deleteCalls=[];window.deleteFail=false;
  window.VATRA_ARTICLE_PERSISTENCE={list:async()=>deleteRows,async removeDraft(client,userId,draftId,revision){deleteCalls.push({userId,draftId,revision});if(deleteFail)throw Error("Conflict");deleteRows=[];}};
  window.workspace=VATRA_ARTICLE_UI.mountWorkspace(document.querySelector("#app"),{client:{},userId:"user",owner:"42"});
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
 await page.evaluate(()=>{deleteFail=false;});
 await page.locator(".vatra-article-draft-delete").click();
 await page.locator(".vatra-article-draft-confirm").click();
 await page.waitForFunction(()=>document.querySelectorAll(".vatra-article-draft-item").length===0);
 assert.deepEqual(await page.evaluate(()=>deleteCalls.at(-1)),{userId:"user",draftId:id,revision:3});
 await page.evaluate(()=>workspace.dispose());
 assert.equal(await page.locator(".vatra-article-workspace").count(),0);
 await page.evaluate(id=>{
  window.readerRequests=0;window.readerSignal=null;window.readerResolve=null;
  window.VATRA_ARTICLE_PERSISTENCE={loadPublished(client,postId,{signal}){readerRequests++;readerSignal=signal;if(readerRequests===1)return Promise.reject(Error("Offline"));return new Promise(resolve=>{readerResolve=resolve;});}};
  window.closeReader=VATRA_ARTICLE_UI.mountPublished(document.querySelector("#app"),{client:{},postId:id,root:"https://example.com/VATRA/"});
 },id);
 await page.locator(".vatra-article-draft-retry").waitFor({state:"visible"});
 await page.locator(".vatra-article-draft-retry").click();
 await page.waitForFunction(()=>readerRequests===2&&readerResolve!==null);
 await page.evaluate(id=>readerResolve({postId:id,owner:"42",article:{title:"Published article",blocks:[{type:"paragraph",text:"Full article body"}],cover:null,visibility:"friends",comments_enabled:false}}),id);
 await page.locator(".vatra-article-reader-title").waitFor();
 assert.equal(await page.locator(".vatra-article-reader-title").textContent(),"Published article");
 assert.equal(await page.locator(".vatra-article-reader-paragraph").textContent(),"Full article body");
 assert.equal(await page.locator(".vatra-article-comments-toggle").count(),0);
 await page.evaluate(id=>{closeReader();closeReader=VATRA_ARTICLE_UI.mountPublished(document.querySelector("#app"),{client:{},postId:id,root:"https://example.com/VATRA/"});},id);
 await page.waitForFunction(()=>readerRequests===3);
 await page.evaluate(()=>{closeReader();readerResolve(null);});
 assert.equal(await page.evaluate(()=>readerSignal.aborted),true);
 assert.equal(await page.locator("#app > *").count(),0);
 await page.evaluate(id=>{
  const root="https://example.com/VATRA/",app=document.querySelector("#app"),options={client:{},root};
  for(const url of ["https://evil.example/VATRA/article","feed","article?id=invalid","article?id="+id+"&id="+id,"article?draft=invalid","article?id="+id+"&draft="+id]){
   let rejected=false;try{VATRA_ARTICLE_UI.mountRoute(app,{...options,url});}catch(_){rejected=true;}
   if(!rejected)throw Error("Invalid route accepted");
  }
  window.routeDispose=VATRA_ARTICLE_UI.mountRoute(app,{...options,url:"article?id="+id});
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
   window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:"abc12345-1234-1234-1234-abcdef123456",email_confirmed_at:"2026-11-01"}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},from(table){accountCalls.push(table);return {select(){return this;},eq(){return this;},async maybeSingle(){return {data:table==="accounts"?{vatra_id:42}:{state:blocked?"blocked":"active"}};}};}})};
   window.VATRA_FEATURES={load:async name=>({mountRoute(app,options){routeMounts.push({name,owner:options.owner,url:options.url});app.textContent="Ready";return ()=>app.replaceChildren();}})};
  });
  await routePage.addScriptTag({path:"assets/js/posts/article-route.js"});
  await routePage.waitForFunction(()=>document.querySelector("#vatra-article-status").hidden);
  assert.equal(await routePage.locator("#vatra-article-app").textContent(),"Ready");
  assert.deepEqual(await routePage.evaluate(()=>accountCalls),["accounts","account_states"]);
  assert.deepEqual(await routePage.evaluate(()=>routeMounts),[{name:"article",owner:"42",url:"https://example.com/VATRA/article?id="+id}]);
  await routePage.evaluate(()=>{blocked=true;document.querySelector("#vatra-article-status").hidden=false;document.querySelector("#vatra-article-app").replaceChildren();});
  await routePage.addScriptTag({path:"assets/js/posts/article-route.js"});
  await routePage.waitForFunction(()=>document.querySelector("#vatra-article-status").textContent.includes("недоступні"));
  assert.equal(await routePage.evaluate(()=>routeMounts.length),1,"Blocked accounts must never mount articles");
 }finally{await routePage.close();}
 console.log("VATRA article UI: workspace, save-before-leave, failed save retention, conversion and disposal passed.");
}finally{await browser.close();}
