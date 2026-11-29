import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
const source=await readFile("assets/js/shared/network.js","utf8");
class Node{
 constructor(tag){this.tag=tag;this.dataset={};this.children=[];this.listeners={};this.isConnected=false;this.open=false;this.disabled=false;}
 addEventListener(name,fn){this.listeners[name]=fn;}
 setAttribute(){}
 append(...nodes){this.children.push(...nodes);}
 remove(){this.isConnected=false;}
 close(){this.open=false;this.listeners.close?.();}
 showModal(){this.open=true;}
}
const window={},body=new Node("body"),document={currentScript:{src:"https://example.com/VATRA/assets/js/shared/network.js"},baseURI:"https://example.com/VATRA/",documentElement:{lang:"uk"},body,createElement:tag=>new Node(tag),addEventListener(){}};
body.append=function(...nodes){this.children.push(...nodes);for(const n of nodes)n.isConnected=true;};
runInNewContext(source,{window,document,URL});
const api=window.VATRA_SERVICE_NOTICE,action=p=>p.children.at(-1).children.at(-1);
for(const code of ["constructor","__proto__","toString",null,{},404])assert.equal(api.show(code),null);
let calls=0;
const older=api.show("500",{retry:async()=>{calls++;}});
const current=api.show("503");
await action(older).listeners.click();assert.equal(calls,0);
current.close();assert.equal(current.isConnected,false);
let reject;
const retryPanel=api.show("500",{retry:()=>new Promise((_,r)=>{reject=r;})});
const pending=action(retryPanel).listeners.click();
const newest=api.show("429");newest.close();reject(Error("late"));await pending;
assert.equal(body.children.filter(p=>p.isConnected).length,0,"An older retry cannot resurrect a superseded notice");
let fail;
const recover=api.show("500",{retry:()=>new Promise((_,r)=>{fail=r;})});
const inFlight=action(recover).listeners.click();fail(Error("network"));await inFlight;
assert.equal(body.children.filter(p=>p.isConnected).length,1,"Current retry failure must still show a notice");
const locked=api.show("blocked");
assert.equal(api.show("500"),null);assert.equal(locked.isConnected,true);
assert.equal(api.classify({status:429}),"429");
assert.equal(api.classify({code:"42501"}),"403");
assert.equal(api.classify({code:"42501"},{access:false}),null);
const css=await readFile("assets/css/shared/base.css","utf8");
assert.ok(css.includes("align-content:center;align-content:safe center;"),"Overflowing dialog must keep the start of its content reachable in supporting browsers");
console.log("VATRA service notices: allowed types, detached actions, retry isolation, cleanup and accessible overflow passed.");
