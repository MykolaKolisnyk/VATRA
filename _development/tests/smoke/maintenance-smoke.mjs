import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
const read=path=>readFile(path,"utf8");
const host=await read("assets/js/shared/host.js");
const page=await read("maintenance.html");
const maintenanceScript=await read("assets/js/errors/maintenance.js");
assert.ok(page.includes("assets/vatryk/vatryk_technician(4).webp")&&
 page.includes('data-i18n="maintenance-heading"')&&page.includes('data-i18n="maintenance-copy"'));
assert.doesNotMatch(page,/<(?:header|footer|button|a|section)\b|data-language-trigger|maintenance-owner=1|maintenance-status/);
assert.doesNotMatch(host,/maintenance-owner|vatra_maintenance_access/);
async function simulate({enabled,path="/VATRA/feed",search="",failure=false,hidden=false}){
 const redirects=[],requests=[],events={},attributes=new Set();
 const location={protocol:"https:",hostname:"mykolakolisnyk.github.io",origin:"https://mykolakolisnyk.github.io",pathname:path,search,replace:url=>redirects.push(url)};
 const doc={readyState:"loading",visibilityState:hidden?"hidden":"visible",documentElement:{setAttribute:key=>attributes.add(key),removeAttribute:key=>attributes.delete(key)},head:{append(){}},createElement:()=>({remove(){}}),addEventListener:(name,fn)=>{events[name]=fn;}};
 const window={addEventListener:(name,fn)=>{events[name]=fn;}};
 let value=enabled;
 const timers=new Map();let id=0;
 const context={document:doc,window,location,URL,URLSearchParams,AbortController,
 fetch:async(url,options)=>{requests.push(url);assert.equal(options.cache,"no-store");if(failure)throw Error("offline");return {ok:true,json:async()=>[{enabled:value}]};},
 setTimeout:()=>++id,clearTimeout(){},setInterval:fn=>{timers.set(++id,fn);return id;},clearInterval(){}};
 runInNewContext(host,context);
 if(!path.includes("maintenance.html"))assert.ok(attributes.has("data-maintenance-check"),"Normal content hidden before first result");
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 await settle();
 return {redirects,requests,events,timers,attributes,setEnabled:v=>{value=v;},settle};
}
const normal=await simulate({enabled:false});
assert.equal(normal.redirects.length,0);assert.equal(normal.requests.length,1);assert.equal(normal.attributes.size,0);
normal.setEnabled(true);normal.events.storage({key:"unrelated"});await normal.settle();assert.equal(normal.redirects.length,0);
normal.events.storage({key:"vatra-maintenance-refresh"});await normal.settle();assert.match(normal.redirects[0],/maintenance\.html$/);
for(const path of ["/VATRA/","/VATRA/index.html","/VATRA/create-account.html","/VATRA/forgot.html","/VATRA/reset.html","/VATRA/verify.html","/VATRA/feed","/VATRA/id123","/VATRA/settings","/VATRA/marketplace","/VATRA/privacy.html","/VATRA/404.html"]){
 const active=await simulate({enabled:true,path});assert.match(active.redirects[0],/maintenance\.html$/);assert.equal(active.requests.length,1);assert.ok(active.attributes.has("data-maintenance-check"));
}
const hidden=await simulate({enabled:true,hidden:true});assert.equal(hidden.redirects.length,1);
const oldRecovery=await simulate({enabled:true,path:"/VATRA/",search:"?maintenance-owner=1"});assert.equal(oldRecovery.redirects.length,1);
const maintenance=await simulate({enabled:true,path:"/VATRA/maintenance.html"});assert.equal(maintenance.redirects.length,0);
const offline=await simulate({enabled:true,failure:true});assert.equal(offline.redirects.length,0);assert.equal(offline.attributes.size,0);
console.log("VATRA maintenance: initial paint gate, all entry routes, cross-tab update and network fallback verified.");
async function simulatePage({enabled,preview=false}){
 const redirects=[],events={},timers=[];let status=enabled,requests=0;
 const doc={currentScript:{src:"https://mykolakolisnyk.github.io/VATRA/assets/js/errors/maintenance.js"},visibilityState:"visible",addEventListener:(name,fn)=>{events[name]=fn;}};
 const window={VATRA_HOST_ALLOWED:true,VATRA_MAINTENANCE_STATUS:async()=>{requests++;if(status instanceof Error)throw status;return status;},addEventListener:(name,fn)=>{events[name]=fn;}};
 runInNewContext(maintenanceScript,{window,document:doc,location:{search:preview?"?preview=1":"",replace:url=>redirects.push(url)},URL,URLSearchParams,setInterval:fn=>{timers.push(fn);}});
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 await settle();
 return {redirects,events,timers,doc,getRequests:()=>requests,setStatus:v=>{status=v;},settle};
}
const activePage=await simulatePage({enabled:true});
assert.equal(activePage.redirects.length,0);
assert.equal(activePage.getRequests(),1);
activePage.setStatus(false);activePage.timers[0]();await activePage.settle();
assert.deepEqual(activePage.redirects,["https://mykolakolisnyk.github.io/VATRA/"]);
const remoteEnd=await simulatePage({enabled:true});remoteEnd.setStatus(false);remoteEnd.events.storage({key:"vatra-maintenance-refresh"});await remoteEnd.settle();assert.equal(remoteEnd.redirects.length,1);
const endedPage=await simulatePage({enabled:false});
assert.equal(endedPage.redirects.length,1);
const previewPage=await simulatePage({enabled:false,preview:true});
assert.equal(previewPage.redirects.length,0);assert.equal(previewPage.getRequests(),0);
const offlinePage=await simulatePage({enabled:new Error("offline")});
assert.equal(offlinePage.redirects.length,0);offlinePage.setStatus(false);
offlinePage.events.online();await offlinePage.settle();assert.equal(offlinePage.redirects.length,1);
console.log("VATRA maintenance display: minimal page, automatic recovery, preview and offline retry verified.");
