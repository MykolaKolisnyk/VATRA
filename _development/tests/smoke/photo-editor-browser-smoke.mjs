import assert from "node:assert/strict";
import {chromium} from "playwright";
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage({viewport:{width:1000,height:800}});
 await page.setContent('<html lang="uk"><body></body></html>');
 await page.addScriptTag({path:"assets/js/profile/photo-editor.js"});
 await page.addStyleTag({path:"assets/css/profile/photo-editor.css"});
 await page.evaluate(async()=>{
  const c=document.createElement("canvas");c.width=120;c.height=80;const g=c.getContext("2d");g.fillStyle="#c06030";g.fillRect(0,0,120,80);
  const blob=await new Promise(resolve=>c.toBlob(resolve,"image/png"));
  window.source=new File([blob],"source.png",{type:"image/png"});
  window.result=undefined;VATRA_PHOTO_EDITOR.open(source).then(value=>window.result=value);
 });
 await page.locator(".vatra-photo-editor-001").waitFor();
 assert.equal(await page.locator(".vatra-photo-editor-tool-001").count(),5);
 const pixel=()=>page.locator(".vatra-photo-editor-canvas-001").evaluate(c=>Array.from(c.getContext("2d").getImageData(10,10,1,1).data));
 const original=await pixel();
 await page.locator(".vatra-photo-editor-select-001").selectOption("mono");
 await page.waitForFunction(()=>{const c=document.querySelector(".vatra-photo-editor-canvas-001");return c.getContext("2d").getImageData(10,10,1,1).data[0]<192;});
 const filtered=await pixel();assert.notDeepEqual(filtered,original);
 await page.locator(".vatra-photo-editor-undo-001").click();
 await page.waitForFunction(()=>document.querySelector(".vatra-photo-editor-canvas-001").getContext("2d").getImageData(10,10,1,1).data[0]===192);
 assert.deepEqual(await pixel(),original);
 await page.locator(".vatra-photo-editor-redo-001").click();
 await page.waitForFunction(()=>document.querySelector(".vatra-photo-editor-canvas-001").getContext("2d").getImageData(10,10,1,1).data[0]<192);
 await page.locator('[data-tool="text"].vatra-photo-editor-tool-001').click();
 await page.locator(".vatra-photo-editor-text-input-001").fill("VATRA");
 await page.locator(".vatra-photo-editor-add-text-001").click();
 await page.locator('[data-tool="brush"].vatra-photo-editor-tool-001').click();
 const rect=await page.locator(".vatra-photo-editor-canvas-001").boundingBox();
 await page.mouse.move(rect.x+rect.width*.25,rect.y+rect.height*.25);await page.mouse.down();await page.mouse.move(rect.x+rect.width*.75,rect.y+rect.height*.75,{steps:5});await page.mouse.up();
 await page.locator('[data-tool="blur"].vatra-photo-editor-tool-001').click();
 await page.locator(".vatra-photo-editor-range-001").first().fill("30");
 await page.locator(".vatra-photo-editor-done-001").click();
 await page.waitForFunction(()=>window.result instanceof File);
 const data=await page.evaluate(async()=>{const bitmap=await createImageBitmap(result);const c=document.createElement("canvas");c.width=bitmap.width;c.height=bitmap.height;const g=c.getContext("2d");g.drawImage(bitmap,0,0);const resultInfo={w:bitmap.width,h:bitmap.height,type:result.type,pixel:Array.from(g.getImageData(10,10,1,1).data)};bitmap.close();return resultInfo;});
 assert.equal(data.w,120);assert.equal(data.h,80);assert.equal(data.type,"image/png");assert.notDeepEqual(data.pixel,original);
 await page.evaluate(()=>{window.result=undefined;VATRA_PHOTO_EDITOR.open(source).then(v=>window.result=v);});
 await page.locator(".vatra-photo-editor-cancel-001").click();
 await page.waitForFunction(()=>window.result===null);
 assert.equal(await page.locator(".vatra-photo-editor-001").count(),0);
 // Use a high-frequency, partially transparent image to verify actual blur pixels.
 await page.evaluate(async()=>{
  const c=document.createElement("canvas");c.width=160;c.height=100;
  const g=c.getContext("2d");
  for(let x=8;x<160;x+=2){g.fillStyle=x%4===0?"#fff":"#000";g.fillRect(x,0,2,100);}
  const blob=await new Promise(resolve=>c.toBlob(resolve,"image/png"));
  window.result=undefined;
  VATRA_PHOTO_EDITOR.open(new File([blob],"pattern.png",{type:"image/png"})).then(v=>window.result=v);
 });
 await page.locator(".vatra-photo-editor-001").waitFor();
 await page.locator('[data-tool="blur"].vatra-photo-editor-tool-001').click();
 const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const pixels=()=>page.locator(".vatra-photo-editor-canvas-001").evaluate(c=>Array.from(c.getContext("2d").getImageData(0,0,c.width,c.height).data));
 const intensity=page.getByRole("slider",{name:"Інтенсивність",exact:true});
 const horizontal=page.getByRole("slider",{name:"Центр по горизонталі",exact:true});
 const vertical=page.getByRole("slider",{name:"Центр по вертикалі",exact:true});
 const unblurred=await pixels();
 await intensity.fill("80");await settle();const centered=await pixels();
 assert.notDeepEqual(centered,unblurred);
 await horizontal.fill("25");await vertical.fill("30");await settle();const moved=await pixels();
 assert.notDeepEqual(moved,centered);
 await page.locator(".vatra-photo-editor-undo-001").click();await settle();
 assert.equal(await vertical.inputValue(),"50");
 await page.locator(".vatra-photo-editor-redo-001").click();await settle();
 assert.deepEqual(await pixels(),moved);
 await page.locator(".vatra-photo-editor-select-001").selectOption("linear");await settle();
 const linear=await pixels();
 const angle=page.getByRole("slider",{name:"Кут",exact:true});
 await angle.fill("90");await settle();const rotated=await pixels();
 assert.notDeepEqual(rotated,linear);
 // The blurred layer must not extend the alpha coverage of the original.
 for(let i=3;i<rotated.length;i+=4)assert.equal(rotated[i],unblurred[i]);
 await page.locator(".vatra-photo-editor-cancel-001").click();
 await page.waitForFunction(()=>window.result===null);
 console.log("VATRA photo editor: adjustable blur focus, angle, history and alpha verified");
 console.log("VATRA photo editor: tools, history, text, brush, original-size export and cancel passed");
}finally{await browser.close();}
