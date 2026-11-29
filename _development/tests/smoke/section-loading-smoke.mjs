import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const guard=await readFile("assets/js/shared/account-guard.js","utf8");
function harness(allowed,blocked=false){
 const menu=[],styles=[],imports=[],calls=[],open=[],events=[],placements=[];
 function element(tag){return {tag,children:[],dataset:{},disabled:false,open:false,
  append(...children){this.children.push(...children);},
  setAttribute(){},addEventListener(type,fn){this[type]=fn;},
  closest(){return {open:true};},showModal(){this.open=true;},close(){this.open=false;},
  remove(){const i=menu.indexOf(this);if(i>=0)menu.splice(i,1);}
 };}
 const support={closest(){return {open:true};},after(entry){placements.push("after-support");menu.push(entry);}};
 const logout={before(entry){placements.push("before-logout");menu.push(entry);}};
 const document={currentScript:{src:"https://example.com/VATRA/assets/js/shared/account-guard.js"},documentElement:{lang:"uk"},
  querySelector(sel){return sel===".feed-menu-support"?support:null;},
  getElementById(name){return name==="feed-logout"?logout:menu.find(x=>x.id===name);},
  createElement:element,createElementNS(ns,tag){return element(tag);},
  head:{append(style){styles.push(style);style.onload();}},
  body:{append(node){menu.push(node);}}
 };
 const client={auth:{onAuthStateChange(fn){events.push(fn);return {data:{subscription:{unsubscribe(){}}}};}},
  from(table){assert.equal(table,"account_states");calls.push(table);return {select(){return this;},eq(){return this;},async maybeSingle(){return {data:{state:blocked?"blocked":"active",blocked_until:null}};}};},
  async rpc(name){calls.push(name);assert.equal(name,"vatra_admin_access");return {data:allowed,error:null};}
 };
 const window={};
 const loadModule=async url=>{imports.push(url);return {openPanel(current,isCurrent){if(isCurrent())open.push(current.id);},clearPanel(){open.length=0;}};};
 const alerts=[];
 const source=guard.replace(/import\(new URL\("(assets\/js\/admin\.js\?rev=[a-f0-9]{40})",root\)\.href\)/,'loadModule(new URL("$1",root).href)');
 new Function("window","document","location","loadModule","alert","URL",source)(window,document,{replace(){}},loadModule,(x)=>alerts.push(x),URL);
 return {menu,styles,imports,calls,open,events,alerts,placements,window,client};
}
for(const [id,allowed,blocked] of [["2",true,false],["1",false,false],["1",true,true]]){
 const h=harness(allowed,blocked);await h.window.VATRA_ACCOUNT_SESSION(h.client,id);
 assert.equal(h.menu.some(x=>x.id==="vatra-admin-menu"),false);
 assert.equal(h.styles.length,0);assert.equal(h.imports.length,0);
 if(id!=="1"||blocked)assert.ok(!h.calls.includes("vatra_admin_access"));
}
const owner=harness(true);
await owner.window.VATRA_ACCOUNT_SESSION(owner.client,"1");
assert.equal(owner.menu.length,0);assert.deepEqual(owner.calls,["account_states"]);
assert.equal(owner.imports.length,0);assert.equal(owner.styles.length,0);
owner.events[0]("SIGNED_OUT");assert.equal(owner.menu.length,0);
for(const name of ["clips","marketplace","settings"]){
 const src=await readFile("assets/js/"+(name+"/"+name)+".js","utf8");
 let registered=0;new Function("window","document",src)({VATRA_SECTION_CORE:{start(init){assert.equal(typeof init,"function");registered++;}}},{body:{dataset:{page:name}}});
 assert.equal(registered,1,name+" registers only its own initializer");
 new Function("window",src)({VATRA_HOST_ALLOWED:false,VATRA_SECTION_CORE:{start(){throw Error("Forbidden host");}}});
}
for(const name of ["communities","club"]){
 const src=await readFile("assets/js/communities/"+name+".js","utf8");
 let registered=0;
 new Function("window",src)({VATRA_COMMUNITY_CORE:{start(init){assert.equal(typeof init,"function");registered++;}}});
 assert.equal(registered,1,name+" registers only its own initializer");
 new Function("window",src)({VATRA_HOST_ALLOWED:false,VATRA_COMMUNITY_CORE:{start(){throw Error("Forbidden host");}}});
}
console.log("VATRA lazy architecture: retired owner panel, account-state checks, sign-out cleanup and isolated page registration verified.");

// Execute the real lazy factories, not just a simulated dynamic import.
function element(tag,cls="",copy=""){
 const listeners=new Map();
 const el={tag,className:cls,textContent:copy,children:[],dataset:{},hidden:false,open:false,disabled:false,value:"",isConnected:true,parentElement:null,
  append(...nodes){for(const n of nodes){if(n.parentElement)n.parentElement.children=n.parentElement.children.filter(x=>x!==n);n.parentElement=this;this.children.push(n);}},
  prepend(...nodes){this.append(...nodes);this.children.unshift(...this.children.splice(-nodes.length));},
  replaceChildren(...nodes){this.children=[];this.value="";this.append(...nodes);},
  setAttribute(){},addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn);},
  async fire(type){for(const fn of listeners.get(type)||[])await fn({preventDefault(){},target:this});},
  showModal(){this.open=true;},close(){this.open=false;void this.fire("close");},remove(){this.isConnected=false;},
  reset(){},focus(){},scrollIntoView(){},checkValidity(){return true;},reportValidity(){return true;},
  querySelector(selector){return all(this).find(n=>n.tag===selector)||null;}
 };return el;
}
const all=node=>[node,...node.children.flatMap(all)];
const byClass=(node,cls)=>all(node).find(n=>n.className===cls);
const text=(uk,en)=>uk;
const make=(tag,cls,copy)=>element(tag,cls,copy);
const button=(cls,copy,fn)=>{const b=make("button",cls,copy);b.addEventListener("click",fn);return b;};
const btn=(label,cls,fn)=>button(cls,label,fn);
const field=(parent,key,label,type,max,required)=>{const outer=make("div","field-"+key),input=make("input","input-"+key);outer.append(make("label","label-"+key,label),input);parent.append(outer);return input;};
const doc={body:element("body"),documentElement:{lang:"uk"},createElement:element,createElementNS:(_,tag)=>element(tag)};
const market=await readFile("assets/js/marketplace/marketplace.js","utf8");
const editor=await readFile("assets/js/marketplace/marketplace-editor.js","utf8");
const signature=editor.match(/createMarketplaceEditor\(\{([^}]+)\}\)/)[1].split(",");
const supplied=market.match(/module\.createMarketplaceEditor\(\{([^}]+)\}\)/)[1].split(",");
assert.deepEqual(signature,supplied,"All editor dependencies must be passed by the actual caller");
const begin=market.indexOf("const categories="),end=market.indexOf("function marketCurrencySelect");
assert.ok(begin>=0&&end>begin);
const catalog=new Function("t",market.slice(begin,end)+"return {categories,marketTypes,marketTypeCategories,marketFields,marketFieldKeys,marketAmount,marketDetailsText,marketSubLabel};")(text);
const realEditor=new Function(editor.replace(/^export /gm,"")+"\nreturn createMarketplaceEditor;")();
const deps={...catalog,t:text,make,field,btn,marketLimit:10,marketConditions:[["new","Новий","New"]],
 marketScreen(){const d=element("dialog"),area=element("main");d.append(area);return {d,area};},
 marketCurrencySelect(parent,key){return field(parent,key,"currency");},
 marketMoneyField(parent,key,label){const input=field(parent,key,label);return {input,outer:input.parentElement,setCurrency(){},validate(){}};},
 priceText:row=>String(row.price),message(){},sectionIcon:()=>element("svg"),submit(form,label,fn){return btn(label,"publish",fn);},
 ownId:"1",client:{},nameOf:async()=>"Member",link:(label,url,cls)=>make("a",cls,label),onPublished:async()=>{}};
for(const key of signature)assert.ok(key in deps,"No mock for editor dependency "+key);
const listing=realEditor(deps);listing.showModal();assert.equal(listing.open,true);
const picker=byClass(listing,"ui-vatra-market-type-picker-001"),guidance=byClass(picker,"ui-vatra-market-create-guidance-001");
assert.ok(guidance&&byClass(guidance,"vatra-market-moderation-notice-001"),"Publication guidance belongs to the create-listing picker");
assert.ok(byClass(guidance,"vatra-market-rules-link-003"),"Standalone commerce rules must be available when creating a listing");
assert.ok(byClass(listing,"ui-vatra-market-accept-checkbox-001").required,"Rules acceptance remains mandatory");
assert.ok(!market.includes('toolbarNav.append(mode,action,moderationNotice)')&&!market.includes('vatra-market-rules-link-001'),"Routine guidance and rules link must not occupy the catalogue sidebar");
const commerce=await readFile("commerce.html","utf8");
assert.ok(!commerce.includes("policy-tabs-shell")&&commerce.includes('href="documents" class="vatra-document-back-001"'),"Commerce rules must return directly to documents without the old navigation");
const documents=await readFile("documents.html","utf8");
for(const page of ["terms","privacy","cookies","commerce"])assert.ok(documents.includes('href="'+page+'" aria-labelledby="vatra-documents-title-'+page+'-001"'),"Documents index must link "+page);
for(const [id] of catalog.marketTypes){
 const pick=byClass(listing,"vatra-market-type-"+id);assert.ok(pick,"Missing listing type "+id);await pick.fire("click");
 assert.equal(byClass(listing,"ui-vatra-market-editor-sidebar-001").hidden,false);
 const price=byClass(listing,"input-market-price");
 assert.equal(Boolean(price.readOnly),id==="free","Free listing price must be locked only for free listings");
}
console.log("VATRA lazy forms: marketplace controls and listing validation passed.");

// Authentication and localization are independent; neither should delay starting the other.
for(const name of ["feed/feed","profile/profile","shared/core","friends/friends","gifts/gifts","notifications/notifications"]){
 const source=await readFile("assets/js/"+name+".js","utf8");
 const auth=source.match(/Promise\.all\(\[[^\n]*\.auth\.getUser\(\)[^\n]*,(?:languageReady|window\.VATRA_LANGUAGE\?\.ready)\]\)/);
 assert.ok(auth,name+" must overlap server-verified authentication with language initialization");
}
console.log("VATRA startup: authentication and localization overlap across signed-in sections.");

{
 const store=()=>{const values=new Map();return {getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,value)};};
 const browser="00000000-0000-4000-8000-000000000001",other="00000000-0000-4000-8000-000000000002";
 const first="00000000-0000-4000-8000-000000000011",second="00000000-0000-4000-8000-000000000012";
 const calls=[];let sessionId=first,generated=0;
 const w={localStorage:store(),sessionStorage:store(),crypto:{randomUUID:()=>++generated===1?browser:other},atob};
 const c={auth:{getSession:async()=>({data:{session:{access_token:"x."+btoa(JSON.stringify({session_id:sessionId}))+".x"}},error:null})},
  rpc:async(name,args)=>{calls.push([name,args]);return {data:true,error:null};}};
 new Function("window","document","URL",guard)(w,{currentScript:{src:"https://example.com/VATRA/assets/js/shared/account-guard.js"},documentElement:{lang:"uk"}},URL);
 await Promise.all([w.VATRA_REGISTER_BROWSER_SESSION(c,"1"),w.VATRA_REGISTER_BROWSER_SESSION(c,"1")]);
 assert.equal(calls.length,1);
 assert.deepEqual(calls[0],["vatra_register_browser_session",{expected_session:first,browser_key:browser}]);
 await w.VATRA_REGISTER_BROWSER_SESSION(c,"1");assert.equal(calls.length,1);
 sessionId=second;await w.VATRA_REGISTER_BROWSER_SESSION(c,"1");
 assert.deepEqual(calls[1][1],{expected_session:second,browser_key:browser});
 await w.VATRA_REGISTER_BROWSER_SESSION(c,"2");assert.equal(calls[2][1].browser_key,other);
 const unavailable={...w,localStorage:{getItem(){throw Error("disabled");}}};
 new Function("window","document","URL",guard)(unavailable,{currentScript:{src:"https://example.com/VATRA/assets/js/shared/account-guard.js"},documentElement:{lang:"uk"}},URL);
 assert.equal(await unavailable.VATRA_REGISTER_BROWSER_SESSION(c,"1"),false);assert.equal(calls.length,3);
 const sql=await readFile("_development/supabase/vatra-browser-session-groups.sql","utf8");
 for(const requirement of ["s.id=expected_session and s.user_id=caller","coalesce(auth.jwt()->>'session_id','')<>expected_session::text","on conflict(session_id) do nothing","s.user_id=(select auth.uid())","else 'session:'||s.id::text","s.user_id=caller and s.id::text<>current_id","b.session_id::text=current_id and b.browser_key=target_key","enable row level security","on delete cascade"])assert.ok(sql.includes(requirement),requirement);
 console.log("VATRA browser sessions: repeat logins, account isolation, coalescing and safe storage fallback.");
}

{
 const w={},requests=[];let auth;
 const c={
  auth:{onAuthStateChange(fn){auth=fn;return {data:{subscription:{unsubscribe(){}}}};}},
  from(table){assert.equal(table,"account_states");return {select:()=>({eq:(key,id)=>{
   assert.equal(key,"vatra_id");assert.equal(id,"1");
   return {maybeSingle:()=>new Promise(resolve=>requests.push(resolve))};
  }})};}
 };
 new Function("window","document","URL",guard)(w,{currentScript:{src:"https://example.com/VATRA/assets/js/shared/account-guard.js"}},URL);
 const first=w.VATRA_ACCOUNT_SESSION(c,1);
 assert.strictEqual(w.VATRA_ACCOUNT_SESSION(c,"1"),first);
 await Promise.resolve();
 assert.equal(requests.length,1,"Concurrent account-state checks share one read");
 requests[0]({error:Error("offline")});
 assert.equal(await first,false);
 const retry=w.VATRA_ACCOUNT_SESSION(c,"1");await Promise.resolve();
 assert.equal(requests.length,2,"Transient failure cannot mark an account as checked");
 auth("SIGNED_OUT");requests[1]({data:{state:"blocked"},error:null});
 assert.equal(await retry,false,"Late response after sign-out must be ignored");
 const next=w.VATRA_ACCOUNT_SESSION(c,"1");await Promise.resolve();
 requests[2]({data:null,error:null});assert.equal(await next,true);
 assert.equal(await w.VATRA_ACCOUNT_SESSION(c,1),true);
 assert.equal(requests.length,3);
}
console.log("VATRA account guard: single-flight, transient retry, normalized account ID and stale session isolation passed.");

{
 const profile=await readFile("assets/js/profile/profile.js","utf8");
 const extract=(first,next)=>profile.slice(profile.indexOf("function "+first+"("),profile.indexOf("function "+next+"("));
 function fixture(name){
  const nodes=new Map(),observers=[],requests=[],mounts=[];
  const q=selector=>{
   if(!nodes.has(selector))nodes.set(selector,{
    dataset:{},hidden:true,attributes:new Map(),listeners:new Map(),
    getAttribute(key){return this.attributes.get(key)||null;},
    setAttribute(key,value){this.attributes.set(key,value);},
    removeAttribute(key){this.attributes.delete(key);},
    addEventListener(key,fn){this.listeners.set(key,fn);},
    removeEventListener(key,fn){if(this.listeners.get(key)===fn)this.listeners.delete(key);}
   });
   return nodes.get(selector);
  };
  class Observer{
   constructor(fn){this.fn=fn;this.targets=[];this.disconnected=false;observers.push(this);}
   observe(target){this.targets.push(target);}
   disconnect(){this.disconnected=true;}
  }
  const window={VATRA_FEATURES:{load(key){assert.equal(key,name);return new Promise((resolve,reject)=>requests.push({resolve,reject}));}},VATRA_TOAST:{show(){}}};
  const source=name==="profile-gallery"?extract("setupLazyProfileGallery","bindProfileStoryComposer"):extract("setupLazyProfileAlbums","bindPostComposer");
  const fn=new Function("window","q","MutationObserver","node","t","home","location","URLSearchParams",source+"return "+(name==="profile-gallery"?"setupLazyProfileGallery":"setupLazyProfileAlbums")+";")(window,q,Observer,()=>{},x=>x,"https://example.com/VATRA/",{search:""},URLSearchParams);
  const client={};
  if(name==="profile-gallery")fn(client,"2","1","viewer");
  else fn(client,"1","2","viewer",true);
  const finish=()=>({mount(args){mounts.push(args);if(name==="albums")q("#profile-photos-section").dataset.vatraAlbumsReady="true";}});
  return {q,observers,requests,mounts,finish};
 }
 for(const name of ["profile-gallery","albums"]){
  const f=fixture(name),tab=f.q("#profile-tab-photos");
  assert.equal(f.observers.length,1,"Only one bootstrap observer per feature");
  assert.equal(f.observers[0].targets.length,name==="profile-gallery"?3:2);
  assert.equal(f.requests.length,0,"Hidden feature must not load");
  tab.setAttribute("aria-selected","true");
  f.observers[0].fn();tab.listeners.get("click")();
  assert.equal(f.requests.length,1,"Selection and click share one load");
  f.requests[0].reject(Error("offline"));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.observers[0].disconnected,false,"Keep bootstrap triggers after failure");
  assert.equal(tab.getAttribute("aria-busy"),null);
  tab.listeners.get("click")();
  assert.equal(f.requests.length,2,"Explicit retry remains available");
  f.requests[1].resolve(f.finish());
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.mounts.length,1);
  assert.equal(f.observers[0].disconnected,true);
  assert.equal(tab.listeners.has("click"),false);
  assert.equal(tab.getAttribute("aria-busy"),null);
  if(name==="profile-gallery"){
   assert.equal(f.q("#profile-tab-videos").listeners.has("click"),false);
   assert.equal(f.q("#profile-tab-clips").listeners.has("click"),false);
  }
 }
}
console.log("VATRA profile lazy bootstrap: one observer, retry after failure and cleanup after mount passed.");

{
 const profile=await readFile("assets/js/profile/profile.js","utf8");
 const source=profile.slice(profile.indexOf("function setupProfilePresence("),profile.indexOf("function createAvatarGalleryLoader("));
 const win=new EventTarget(),doc=new EventTarget(),timers=new Map(),requests=[];
 doc.hidden=false;win.navigator={onLine:true};
 win.VATRA_PRESENCE={load(){return new Promise(resolve=>requests.push(resolve));},format(record){return record;},appendDevice(){}};
 const caption={textContent:"initial",hidden:true,dataset:{},removeAttribute(){}};
 let id=0;
 const setup=new Function("window","document","q","t","english","setInterval","clearInterval",source+"return setupProfilePresence;")(win,doc,()=>caption,x=>x,false,fn=>{timers.set(++id,fn);return id;},key=>timers.delete(key));
 const emit=(target,type,props={})=>target.dispatchEvent(Object.assign(new Event(type),props));
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 setup({},"2","1");
 assert.equal(timers.size,1);assert.equal(requests.length,1);
 [...timers.values()][0]();assert.equal(requests.length,1,"Pending refresh is single-flight");
 doc.hidden=true;emit(doc,"visibilitychange");assert.equal(timers.size,0);
 requests[0]({online:true});await flush();assert.equal(caption.textContent,"initial");
 doc.hidden=false;emit(doc,"visibilitychange");assert.equal(timers.size,1);assert.equal(requests.length,2);
 win.navigator.onLine=false;emit(win,"offline");assert.equal(timers.size,0);
 requests[1]({online:true});await flush();assert.equal(caption.textContent,"initial");
 win.navigator.onLine=true;emit(win,"online");assert.equal(timers.size,1);assert.equal(requests.length,3);
 emit(win,"online");assert.equal(timers.size,1);assert.equal(requests.length,3);
 requests[2]({online:true});await flush();assert.equal(caption.dataset.online,"true");
 emit(win,"pagehide",{persisted:true});assert.equal(timers.size,0);
 emit(win,"pageshow",{persisted:true});assert.equal(timers.size,1);assert.equal(requests.length,4);
 emit(win,"pagehide",{persisted:false});assert.equal(timers.size,0);
 requests[3]({online:false,text:"late"});await flush();assert.equal(caption.dataset.online,"true");
 emit(win,"pageshow");assert.equal(timers.size,0);
}
console.log("VATRA profile presence lifecycle: single-flight, hidden/offline pause, BFCache restore and unload cleanup passed.");
