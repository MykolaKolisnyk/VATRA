// Offline regression for profile media request deduplication.
// Evaluates the live production function bodies against fake PostgREST clients.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

const profile=await readFile("assets/js/profile.js","utf8");
const avatar=await readFile("assets/js/avatar.js","utf8");
const start=profile.indexOf(" async function resolveFriendships(friendships){");
const end=profile.indexOf(" const showFriends=async()=>{",start);
assert.ok(start>0&&end>start,"Find profile friend-avatar resolver");
const ownStart=profile.indexOf("async function loadOwnHeaderAvatar(client,ownId,email){");
const ownEnd=profile.indexOf("async function start(){",ownStart);
assert.ok(ownStart>0&&ownEnd>ownStart,"Find profile header-avatar lookup");
assert.ok(profile.includes("const ownHeaderMedia=loadOwnHeaderAvatar(client,ownId,user.email);"));
assert.ok(!profile.includes('const findPublic=async(kind)=>{')&&
 profile.includes('if(response?.error)response=await request();'),
 "Missing profile_media rows must not trigger slow Storage LIST or redundant database retries");
assert.ok(profile.includes("const preloadedMedia=isMine?ownHeaderMedia:"),
 "The own profile must use the header response, not request the same row twice");
assert.ok(profile.includes("window.VATRA_AVATAR?.invalidatePath?.(client,ownId);"),
 "Successful avatar replacement must invalidate its cached path");

let fromCalls=0,sharedCalls=0,namesCalls=0,statesCalls=0;
const nameBatches=[],stateBatches=[],pathBatches=[];
const pathsStart=avatar.indexOf("const PATH_TTL_MS=15_000");
const pathsEnd=avatar.indexOf("function safeUrl(input){",pathsStart);
assert.ok(pathsStart>0&&pathsEnd>pathsStart,"Find real shared avatar path cache");
const cacheEnv={Date,Map,Set,WeakMap,Promise,String,Error};
cacheEnv.window={};
runInNewContext(await readFile("assets/js/column-contract.js","utf8"),cacheEnv);
runInNewContext(avatar.slice(pathsStart,pathsEnd)+
 "\nglobalThis.profileAvatarCache={paths,invalidatePath};",cacheEnv);
const cachedPaths=cacheEnv.profileAvatarCache;

const client={
 auth:{onAuthStateChange(){}},
 storage:{from(bucket){
  assert.equal(bucket,"avatars");
  return {getPublicUrl(path){return {data:{publicUrl:"https://test.invalid/"+path}};}};
 }},
 from(table){
  assert.equal(table,"profile_media");
  return {select(fields){
   assert.equal(fields,"vatra_id,avatar_path");
   return {in(column,ids){
    assert.equal(column,"vatra_id");
    fromCalls++;
    const rows=Array.from(ids).map(id=>({vatra_id:Number(id),
     avatar_path:id+"/avatar/portrait.webp"}));
    return Promise.resolve({data:rows,error:null});
   }};
  }};
 }
};
const context={
 Map,Set,Promise,String,Number,
 targetId:"1",client,
 validId:id=>/^[1-9][0-9]{0,18}$/.test(String(id)),
 t:uk=>uk,
 window:{
  VATRA_PUBLIC_NAMES:{get:async(_client,ids)=>{
   namesCalls++;nameBatches.push([...ids]);
   // Simulate the shared helper's bounded input to reveal any truncation.
   return {data:ids.slice(0,120).map(id=>({
    vatra_id:id,display_name:"Person "+id
   })),error:null};
  }},
  VATRA_AVATAR:{
   paths(...args){sharedCalls++;pathBatches.push([...args[1]]);return cachedPaths.paths(...args);},
   states:async(_client,ids)=>{
    statesCalls++;stateBatches.push([...ids]);
    const states=new Map([["4","deleted"],["213","deleted"],["214","blocked"]]);
    return new Map(ids.slice(0,100).filter(id=>states.has(String(id)))
     .map(id=>[String(id),states.get(String(id))]));
   }
  }
 }
};
const namesStart=profile.indexOf("async function restrictedNames(client,ids){"),namesEnd=profile.indexOf("function missingProfile(",namesStart);
assert.ok(namesStart>=0&&namesEnd>namesStart);
client.rpc=async(name,args)=>{assert.equal(name,"restricted_member-names");assert.deepEqual(Array.from(args.member_ids),["214"]);return {data:[{member_id:214,display_name:"Мар’яна Тестова"}],error:null};};
runInNewContext(profile.slice(namesStart,namesEnd)+profile.slice(start,end)+
 "\nglobalThis.resolveFriends=resolveFriendships;",context);
const short=[{requester_id:1,recipient_id:2},{requester_id:1,recipient_id:3},
 {requester_id:1,recipient_id:4}];
const first=await context.resolveFriends(short);
assert.equal(sharedCalls,1);
assert.equal(fromCalls,1,"Small friend previews must use one shared metadata batch");
assert.equal(first.length,3);
assert.equal(first[0].avatar,"https://test.invalid/2/avatar/portrait.webp");
assert.equal(first[2].avatar,null,"Deleted accounts must not display old portraits");
assert.equal(first[2].name,"Користувача видалено");
await context.resolveFriends(short);
assert.equal(sharedCalls,2);
assert.equal(fromCalls,1,"Full friend list must reuse recently cached avatar metadata");
// Three full batches ensure names and safety-critical account states reach
// members beyond the first 100, including the last five friend IDs.
const large=Array.from({length:205},(_,i)=>({requester_id:1,recipient_id:i+10}));
const all=await context.resolveFriends(large);
assert.equal(all.length,205,"Every friend must be returned");
assert.equal(fromCalls,4,"Use one shared avatar query per bounded batch");
assert.equal(sharedCalls,5,"Even a 205-person list must use the shared path cache");
assert.equal(namesCalls,5,"Public names use the same bounded batches");
assert.equal(statesCalls,5,"Account states must be loaded for every friend");
assert.deepEqual(nameBatches.slice(2).map(ids=>ids.length),[100,100,5]);
assert.deepEqual(stateBatches.slice(2).map(ids=>ids.length),[100,100,5]);
assert.deepEqual(pathBatches.slice(2).map(ids=>ids.length),[100,100,5]);
assert.equal(all[204].name,"Користувача заблоковано");
assert.equal(all[204].state,"blocked");
assert.equal(all[204].restrictedName,"Мар’яна Тестова");
assert.equal(all[204].avatar,null,"Blocked member at the end must not expose a portrait");
assert.equal(all[203].name,"Користувача видалено");
assert.equal(all[203].state,"deleted");
assert.equal(all[203].avatar,null,"Deleted member at the end must not expose a portrait");
assert.equal(all[202].name,"Person 212");
assert.equal(all[202].avatar,"https://test.invalid/212/avatar/portrait.webp");
cachedPaths.invalidatePath(client,"2");
await context.resolveFriends(short);
assert.equal(fromCalls,5,"Avatar replacements must re-fetch invalidated metadata");

let ownQueries=0,headerCalls=[];
const ownClient={from(table){
 assert.equal(table,"profile_media");
 return {select(fields){
  assert.equal(fields,"avatar_path,cover_path");
  return {eq(field,id){
   assert.equal(field,"vatra_id");assert.equal(id,"18");
   return {async maybeSingle(){
    ownQueries++;
    return {data:{avatar_path:"18/avatar/profile.webp",cover_path:"18/cover/banner.webp"},
     error:null};
   }};
  }};
 }};
}};
const ownEnv={
 Error,Promise,
 validId:id=>/^[1-9][0-9]{0,18}$/.test(String(id)),
 window:{VATRA_AVATAR:{fromPath(...args){headerCalls.push(args);}}}
};
runInNewContext(await readFile("assets/js/column-contract.js","utf8"),ownEnv);
runInNewContext(profile.slice(ownStart,ownEnd)+
 "\nglobalThis.loadOwnerMedia=loadOwnHeaderAvatar;",ownEnv);
const response=await ownEnv.loadOwnerMedia(ownClient,"18","owner@example.invalid");
assert.equal(ownQueries,1);
assert.equal(response.data.cover_path,"18/cover/banner.webp",
 "The same response must serve both cover and header/avatar");
assert.equal(headerCalls.length,1);
assert.equal(headerCalls[0][3],"18/avatar/profile.webp");
assert.ok((await ownEnv.loadOwnerMedia(ownClient,"bad","invalid@example.invalid")).error);
assert.equal(ownQueries,1,"Invalid IDs cannot hit the database");
console.log("VATRA profile media: bounded 205-friend batching, deleted/blocked avatar safety, owner reuse and cache invalidation passed.");


// The avatar history cache is local to a mounted profile. A deletion always
// obtains a fresh list, and stale responses after mutations cannot repopulate it.
{
 const begin=profile.indexOf("function createAvatarGalleryLoader(");
 const finish=profile.indexOf("async function setupProfileMedia(",begin);
 assert.ok(begin>=0&&finish>begin);
 const env={AbortController,setTimeout,clearTimeout};
 runInNewContext(profile.slice(begin,finish)+"\nglobalThis.makeLoader=createAvatarGalleryLoader;",env);
 let calls=0,clock=1000,resolveRead;
 const loader=env.makeLoader(()=>{calls++;return new Promise(resolve=>{resolveRead=resolve;});},()=>clock);
 const one=loader.get(),two=loader.get();
 await Promise.resolve();assert.equal(calls,1);
 resolveRead(["first"]);assert.deepEqual(Array.from(await one),["first"]);
 const second=await two;second.push("wrong");
 assert.deepEqual(Array.from(await loader.get()),["first"]);assert.equal(calls,1);
 clock+=15001;
 const expired=loader.get();await Promise.resolve();assert.equal(calls,2);
 resolveRead(["new"]);assert.deepEqual(Array.from(await expired),["new"]);
 const fresh=loader.get(true);await Promise.resolve();assert.equal(calls,3);
 resolveRead(["verified"]);assert.deepEqual(Array.from(await fresh),["verified"]);
 loader.invalidate();const old=loader.get();const rejected=assert.rejects(old,/Avatar gallery changed/);
 await Promise.resolve();const oldResolve=resolveRead;
 loader.invalidate();const current=loader.get();await Promise.resolve();
 oldResolve(["obsolete"]);await rejected;
 resolveRead(["current"]);assert.deepEqual(Array.from(await current),["current"]);
 assert.deepEqual(Array.from(await loader.get()),["current"]);assert.equal(calls,5);
 const other=env.makeLoader(async()=>["other"],()=>clock);
 assert.deepEqual(Array.from(await other.get()),["other"]);
 assert.deepEqual(Array.from(await loader.get()),["current"]);
 const fail=env.makeLoader(async()=>{throw Error("Network unavailable");});
 await assert.rejects(fail.get(),/Network unavailable/);
 await assert.rejects(fail.get(),/Network unavailable/);
 assert.ok(profile.includes("await listAvatarGallery(true)"),"Deletion must not use a cached file listing");
}
console.log("VATRA avatar history: single-flight, TTL, fresh mutation lookup and stale-response isolation passed.");

{
 const begin=profile.indexOf(" const avatarCommentPages=new Map()"),end=profile.indexOf(" const linkedPhotoSearch=",begin);
 assert.ok(begin>=0&&end>begin);
 const timers=new Map(),requests=[];let handler,sequence=0,now=1000;
 const context={AbortController,Date:{now:()=>now},setTimeout:(fn,ms)=>{assert.equal(ms,12000);timers.set(++sequence,fn);return sequence},clearTimeout:id=>timers.delete(id),userId:"viewer",targetId:"9",activityTicket:0,lastAvatarCommentKey:"old",photoCommentOffset:12,photoCommentHasMore:true,photoCommentLoading:true,photoCommentSentinel:{},commentList:{replaceChildren(){this.cleared=true},setAttribute(){}},client:{auth:{onAuthStateChange(fn){handler=fn}},rpc(name,args){assert.equal(name,"avatar_comment-page");assert.equal(args.p_limit,12);return {abortSignal(signal){return new Promise(resolve=>requests.push({signal,args,resolve}))}}}}};
 runInNewContext(profile.slice(begin,end)+"\nglobalThis.api={avatarCommentPage,clearAvatarCommentCache,cache:avatarCommentPages,pending:avatarCommentPending};",context);
 const {avatarCommentPage:read,clearAvatarCommentCache:clear}=context.api;
 const row=body=>({id:"one",body}),complete=(r,data,error=null)=>r.resolve({data,error});
 const session=(id,token)=>({user:{id},access_token:token});
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 const a=read("9/avatar/a.webp","newest",0),b=read("9/avatar/a.webp","newest",0);
 await tick();assert.equal(requests.length,1);
 handler("INITIAL_SESSION",session("viewer","a"));handler("TOKEN_REFRESHED",session("viewer","a"));
 complete(requests.shift(),[row("current")]);
 const first=await a,second=await b;first[0].body="changed";assert.equal(second[0].body,"current");
 assert.equal((await read("9/avatar/a.webp","newest",0))[0].body,"current");
 now+=12001;const expired=read("9/avatar/a.webp","newest",0);await tick();complete(requests.shift(),[row("fresh")]);assert.equal((await expired)[0].body,"fresh");
 const old=read("9/avatar/b.webp","newest",0),stale=assert.rejects(old,/invalidated/);await tick();const oldReq=requests.shift();
 clear();await stale;assert.equal(oldReq.signal.aborted,true);complete(oldReq,[row("old")]);await tick();
 const hung=read("9/avatar/b.webp","newest",0),timed=assert.rejects(hung,/timed out/);await tick();const hungReq=requests.shift();assert.equal(timers.size,1);[...timers.values()][0]();await timed;assert.equal(hungReq.signal.aborted,true);assert.equal(timers.size,0);
 const retry=read("9/avatar/b.webp","newest",0);await tick();complete(requests.shift(),[row("retry")]);assert.equal((await retry)[0].body,"retry");
 const reads=Array.from({length:12},(_,i)=>read("9/avatar/c.webp","newest",i));const settled=Promise.allSettled(reads);
 await tick();assert.equal(requests.length,12);await assert.rejects(read("9/avatar/c.webp","newest",99),/busy/);
 handler("INITIAL_SESSION",session("other","b"));const canceled=await settled;assert.ok(canceled.every(x=>x.status==="rejected"));assert.ok(requests.every(x=>x.signal.aborted));assert.equal(timers.size,0);
 await assert.rejects(read("9/avatar/a.webp","newest",0),/Session changed/);
 assert.equal(context.commentList.cleared,true);assert.equal(context.photoCommentLoading,false);assert.equal(context.photoCommentSentinel.hidden,true);
 requests.splice(0).forEach(r=>complete(r,[row("private")]));await tick();assert.equal(context.api.cache.size,0);
 handler("SIGNED_IN",session("viewer","c"));
 const fresh=read("9/avatar/a.webp","newest",0);await tick();complete(requests.shift(),[row("new")]);assert.equal((await fresh)[0].body,"new");
 assert.equal(timers.size,0);
 assert.ok(profile.includes("commentList.replaceChildren(...fresh);")&&!profile.includes("commentList.replaceChildren(...fresh,...older)"));
 assert.ok(profile.includes("const offset=append?photoCommentOffset:0")&&profile.includes("photoCommentOffset=offset+rows.length"));
 console.log("VATRA avatar comments: bounded read, single-flight, TTL, mutation and session cancellation, late initial-session and confirmed refresh passed.");
}

{
 const begin=profile.indexOf("function createAvatarGalleryLoader("),end=profile.indexOf("async function setupProfileMedia(",begin);
 const timers=new Map();let serial=0;
 const env={AbortController,setTimeout:(fn,ms)=>{assert.equal(ms,15000);timers.set(++serial,fn);return serial},clearTimeout:id=>timers.delete(id)};
 runInNewContext(profile.slice(begin,end)+"\nglobalThis.makeLoader=createAvatarGalleryLoader;",env);
 const requests=[],loader=env.makeLoader(signal=>new Promise(resolve=>requests.push({signal,resolve})));
 const a=loader.get(),b=loader.get(),settled=Promise.allSettled([a,b]);await Promise.resolve();assert.equal(requests.length,1);
 const old=requests.shift();loader.invalidate();const outcomes=await settled;assert.ok(outcomes.every(x=>x.status==="rejected"));assert.equal(old.signal.aborted,true);assert.equal(timers.size,0);
 const fresh=loader.get(),bad=assert.rejects(fresh,/timed out/);await Promise.resolve();const hung=requests.shift();[...timers.values()][0]();await bad;assert.equal(hung.signal.aborted,true);assert.equal(timers.size,0);
 const retry=loader.get();await Promise.resolve();requests.shift().resolve(["fresh"]);
 assert.deepEqual(Array.from(await retry),["fresh"]);old.resolve(["obsolete"]);hung.resolve(["late"]);await Promise.resolve();
 assert.deepEqual(Array.from(await loader.get()),["fresh"]);assert.equal(timers.size,0);
 const malformed=loader.get(true),invalid=assert.rejects(malformed,/unavailable/);await Promise.resolve();requests.shift().resolve(null);await invalid;
 const valid=loader.get();await Promise.resolve();requests.shift().resolve(["verified"]);assert.deepEqual(Array.from(await valid),["verified"]);
}
{
 const begin=profile.indexOf(" const readAvatarGallery=async(signal)=>"),end=profile.indexOf(" let storyOpenTicket=",begin);
 const date="2026-11-30T12:00:00.000Z",dates=new Map([["old","old-date"]]),requests=[];
 const scope={saved:{avatar_path:"9/avatar/current.webp"},targetId:"9",galleryDates:dates,getPublicPath:path=>path,client:{storage:{from(){return {list(_folder,options){return new Promise(resolve=>requests.push({offset:options.offset,resolve}))}}}}}};
 runInNewContext(profile.slice(begin,end)+"\nglobalThis.read=readAvatarGallery;",scope);
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 const controller=new AbortController(),read=scope.read(controller.signal),stale=assert.rejects(read,/changed/);
 assert.equal(requests.length,1);requests.shift().resolve({data:Array.from({length:100},(_,i)=>({name:i+".webp",created_at:date})),error:null});
 await tick();assert.equal(requests.length,1);assert.equal(requests[0].offset,100);controller.abort();requests.shift().resolve({data:[],error:null});await stale;
 assert.deepEqual([...dates],[["old","old-date"]],"Canceled partial listing must not write timestamps");
 const invalidRead=scope.read(new AbortController().signal),invalid=assert.rejects(invalidRead,/unavailable/);requests.shift().resolve({data:null,error:null});await invalid;assert.deepEqual([...dates],[["old","old-date"]]);
 const good=scope.read(new AbortController().signal);requests.shift().resolve({data:[{name:"a.webp",created_at:date},{name:"a-original.webp",created_at:date},{name:"bad.txt"},{name:"a.webp",created_at:date}],error:null});
 assert.deepEqual(Array.from(await good),["9/avatar/current.webp","9/avatar/a.webp"]);assert.deepEqual([...dates],[["9/avatar/a.webp",date]]);
}
console.log("VATRA avatar gallery: cancellation, timeout, stale-page suppression, malformed data and complete timestamp commit passed.");

{
 const begin=profile.indexOf("function setupProfileExtraSections("),end=profile.indexOf("function setupLazyProfileGallery(",begin);
 assert.ok(begin>=0&&end>begin);
 const elements=new Map(),requests=[],calls=[];let auth,confirm;
 const make=()=>({children:[],listeners:{},isConnected:true,hidden:false,style:{},dataset:{},classList:{toggle(){}},append(...nodes){this.children.push(...nodes)},replaceChildren(){this.children=[]},addEventListener(name,fn){this.listeners[name]=fn},setAttribute(){},querySelector(){return make()},querySelectorAll(){return []}});
 const q=selector=>{if(!elements.has(selector))elements.set(selector,make());return elements.get(selector)};
 const client={auth:{onAuthStateChange(fn){auth=fn}},from(table){calls.push(table);const chain={select(){return chain},eq(){return chain},lte(){return chain},not(){return chain},order(){return chain},in(){return chain},limit(){return new Promise(resolve=>requests.push({table,resolve}))},delete(){throw Error("Unexpected mutation")}};return chain;}};
 const window={COLUMN_CONTRACT:{run:(_client,_table,fn)=>fn({column:x=>x,select:x=>x})},VATRA_PROFILE_CONFIRM:()=>new Promise(resolve=>{confirm=resolve}),addEventListener(){}};
 const factory=new Function("window","document","q","node","t","profileDeadline","dateText","validId","home",profile.slice(begin,end)+"return setupProfileExtraSections;");
 factory(window,{body:{append(){}},addEventListener(){}},q,make,(_uk,en)=>en,task=>Promise.resolve(task),String,value=>/^\\d+$/.test(value),new URL("https://example.invalid/"))(client,"9","9","viewer",true);
 const dispatch=window.VATRA_PROFILE_EXTRA_TAB,tick=()=>new Promise(resolve=>setImmediate(resolve));
 const settle=(table,data)=>{const idx=requests.findIndex(r=>r.table===table);assert.ok(idx>=0);requests.splice(idx,1)[0].resolve({data,error:null})};
 dispatch("saved");assert.equal(calls.at(-1),"post_saves");
 dispatch("archive-stories");settle("post_saves",[{post_id:"stale",post_kind:"person"}]);await tick();
 assert.deepEqual(calls,["post_saves","stories"],"Leaving saved must prevent secondary post queries");
 settle("stories",[{id:"old-story",body:"private",created_at:"today"}]);await tick();
 const list=q("#profile-archive-stories-list"),row=list.children[0];assert.ok(row);
 const deleteButton=row.children.at(-1);const pending=deleteButton.listeners.click();await tick();assert.equal(typeof confirm,"function");
 auth("SIGNED_OUT",null);assert.equal(list.children.length,0);confirm(true);await pending;await tick();assert.deepEqual(calls,["post_saves","stories"],"Stale confirmation cannot dispatch a deletion");
 dispatch("saved");assert.equal(calls.length,2,"Signed-out view cannot dispatch private reads");
 auth("SIGNED_IN",{user:{id:"viewer"}});dispatch("saved");auth("INITIAL_SESSION",{user:{id:"other"}});settle("post_saves",[{post_id:"private",post_kind:"person"}]);await tick();assert.equal(calls.length,3);assert.equal(q("#profile-saved-list").children.length,0);
 console.log("VATRA private sections: stale tab responses, account isolation and deferred deletion confirmation guard passed.");
}

{
 const begin=profile.indexOf("function setupProfileExtraSections("),end=profile.indexOf("function setupLazyProfileGallery(",begin);
 const elements=new Map(),mutations=[],filters=[],toasts=[];let confirmation,confirmCount=0;
 const make=()=>({children:[],listeners:{},isConnected:true,hidden:false,disabled:false,style:{},dataset:{},classList:{toggle(){}},append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n)}},remove(){this.parent.children=this.parent.children.filter(x=>x!==this);this.isConnected=false},replaceChildren(){this.children=[]},addEventListener(name,fn){this.listeners[name]=fn},setAttribute(){},querySelectorAll(){return []}});
 const q=s=>{if(!elements.has(s))elements.set(s,make());return elements.get(s)};
 const item={id:"post",author_vatra_id:"9",body:"archived",created_at:"today"},client={auth:{onAuthStateChange(){}},from(table){
  assert.equal(table,"feed_posts");let operation;
  const chain={select(){if(operation)return new Promise((resolve,reject)=>mutations.push({operation,resolve,reject}));return chain},eq(){return chain},not(...args){filters.push(args);return chain},order(){return chain},limit(){return Promise.resolve({data:[item],error:null})},update(){operation="restore";return chain},delete(){operation="delete";return chain}};return chain;
 }};
 const window={COLUMN_CONTRACT:{run:(_c,_t,fn)=>fn({column:x=>x,select:x=>x})},VATRA_PUBLIC_NAMES:{get:async()=>({data:[]})},VATRA_PROFILE_CONFIRM:()=>{confirmCount++;return new Promise(resolve=>confirmation=resolve)},VATRA_TOAST:{show:(...args)=>toasts.push(args)},addEventListener(){}};
 new Function("window","document","q","node","t","profileDeadline","dateText","validId","home",profile.slice(begin,end)+"return setupProfileExtraSections;")(window,{body:{append(){}},addEventListener(){}},q,make,(_uk,en)=>en,task=>Promise.resolve(task),String,x=>/^\\d+$/.test(x),new URL("https://example.invalid/"))(client,"9","9","viewer",true);
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 window.VATRA_PROFILE_EXTRA_TAB("archive-posts");await tick();
 const row=q("#profile-archive-posts-list").children[0],restore=row.children.at(-2),remove=row.children.at(-1);
 remove.listeners.click();remove.listeners.click();restore.listeners.click();assert.equal(confirmCount,1);assert.equal(mutations.length,0);assert.equal(restore.disabled,true);
 confirmation(false);await tick();assert.equal(restore.disabled,false);assert.equal(remove.disabled,false);
 restore.listeners.click();remove.listeners.click();assert.equal(mutations.length,1);assert.equal(mutations[0].operation,"restore");
 mutations.shift().reject(Error("offline"));await tick();assert.equal(toasts.length,1);assert.equal(restore.disabled,false);assert.equal(remove.disabled,false);
 remove.listeners.click();confirmation(true);await tick();assert.equal(mutations[0].operation,"delete");assert.deepEqual(filters.at(-1),["archived_at","is",null]);
 mutations.shift().resolve({data:[],error:null});await tick();assert.equal(row.isConnected,true);assert.equal(toasts.length,2);assert.equal(remove.disabled,false);
 restore.listeners.click();mutations.shift().resolve({data:[{id:"post"}],error:null});await tick();assert.equal(row.isConnected,false);
 console.log("VATRA archived posts: mutually exclusive mutations, rejected request recovery, archived-only predicate and verified mutation receipt passed.");
}
