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
 assert.equal(await page.locator(".vatra-article-block-text-001").inputValue(),"Оригінал\n  без втрат");
 assert.equal(await page.locator(".vatra-article-audience-001").inputValue(),"friends");
 assert.equal(await page.locator(".vatra-article-comments-checkbox-001").isChecked(),false);
 await page.locator(".vatra-article-editor-title-001").fill("Стаття");
 await page.locator(".vatra-article-add-block-001").click();
 await page.locator(".vatra-article-block-text-001").nth(1).fill("Другий блок");
 await page.locator(".vatra-article-block-kind-001").nth(1).selectOption("quote");
 await page.locator(".vatra-article-block-up-001").nth(1).click();
 assert.equal(await page.locator(".vatra-article-block-text-001").first().inputValue(),"Другий блок");
 await page.locator(".vatra-article-save-draft-001").click();
 await page.waitForFunction(()=>saved.length>0);
 assert.equal(await page.evaluate(()=>saved.at(-1).blocks[1].text),"Оригінал\n  без втрат");
 await page.locator(".vatra-article-publish-001").click();
 await page.waitForFunction(()=>done!==null);
 assert.equal(await page.evaluate(()=>published[0].visibility),"friends");
 assert.equal(await page.evaluate(()=>published[0].comments_enabled),false);
 await page.evaluate(id=>{
  editor.dispose();window.mounted=0;
  window.destroy=VATRA_ARTICLE_UI.mountReader(document.querySelector("#app"),{owner:"42",postId:id,root:"https://example.com/VATRA/",article:{title:"<img src=x onerror=alert(1)>",blocks:[{type:"paragraph",text:"<script>bad</script>"},{type:"list",text:"One\nTwo"}],cover:null,visibility:"public",comments_enabled:true},mountComments:async panel=>{mounted++;panel.textContent="Comment";}});
 },id);
 assert.equal(await page.locator(".vatra-article-reader-title-001").textContent(),"<img src=x onerror=alert(1)>");
 assert.equal(await page.locator("#app img,#app script").count(),0);
 assert.equal(await page.locator(".vatra-article-reader-list-item-001").count(),2);
 assert.equal(await page.evaluate(()=>mounted),0);
 await page.locator(".vatra-article-comments-toggle-001").click();
 await page.waitForFunction(()=>mounted===1);
 await page.locator(".vatra-article-comments-toggle-001").click();
 await page.locator(".vatra-article-comments-toggle-001").click();
 assert.equal(await page.evaluate(()=>mounted),1);
 await page.evaluate(id=>{destroy();VATRA_ARTICLE_UI.mountPreview(document.querySelector("#app"),{id,root:"https://example.com/VATRA/",title:"Title",excerpt:"Excerpt"});},id);
 assert.equal(await page.locator(".vatra-article-preview-001").getAttribute("href"),"https://example.com/VATRA/article?id="+id);
 assert.equal(await page.locator("#app button").count(),0);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 console.log("VATRA article UI: editor, draft adapter, order, privacy, safe reader, lazy comments and permalink card passed.");
}finally{await browser.close();}
