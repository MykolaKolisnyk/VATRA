// VATRA social screens should reuse the authenticated caches without truncation.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
import {stripTypeScriptTypes} from "node:module";

const friends=await readFile("assets/js/friends.js","utf8");
const columnContract=await readFile("assets/js/column-contract.js","utf8");
const helperStart=friends.indexOf("async function restrictedNames(client,ids){"),helperEnd=friends.indexOf("function stateFor(",helperStart);
assert.ok(helperStart>=0&&helperEnd>helperStart);
const friendStart=friends.indexOf("async function data(){");
const friendEnd=friends.indexOf("function actionButton(",friendStart);
assert.ok(friendStart>=0&&friendEnd>friendStart,"Find real friends data loader");
const notification=await readFile("assets/js/notifications.js","utf8");
const actorStart=notification.indexOf("async function authorNames(rows){");
const actorEnd=notification.indexOf("async function unreadCount(){",actorStart);
const restrictedStart=notification.indexOf("async function restrictedNames(viewer,ids){"),restrictedEnd=notification.indexOf("async function recentPeople(ids){",restrictedStart);
assert.ok(restrictedStart>=0&&restrictedEnd>restrictedStart);
assert.ok(actorStart>=0&&actorEnd>actorStart,"Find real notification author loader");

const avatarUrl=path=>"https://cxrcycxrlkufozomsxcs.supabase.co/storage/v1/object/public/avatars/"+path;
const friendIds=Array.from({length:205},(_,i)=>String(1201+i));
const namesCalls=[],pathsCalls=[],statesCalls=[];
const cached={
 VATRA_PUBLIC_NAMES:{get:async(_client,ids)=>{
  namesCalls.push(Array.from(ids));
  return {data:ids.map(id=>({vatra_id:id,display_name:"Member "+id})),error:null};
 }},
 VATRA_AVATAR:{
  paths:async(_client,ids)=>{
   pathsCalls.push(Array.from(ids));
   return {data:ids.map(id=>({vatra_id:id,avatar_path:id+"/avatar/"+id+".webp"})),error:null};
  },
  states:async(_client,ids)=>{
   statesCalls.push(Array.from(ids));
   return new Map(ids.includes("1405")?[["1405","deleted"]]:[]);
  }
 }
};
const friendRows=friendIds.map((id,i)=>({
 id:i+1,requester_id:"999",recipient_id:id,status:"accepted"
}));
const friendQuery={
 select(){return friendQuery;},or(){return friendQuery;},order(){return friendQuery;},
 limit:async n=>{assert.equal(n,350);return {data:friendRows,error:null};}
};
const client={
 from(table){
  assert.equal(table,"friendships","Repeated profile/media reads should use shared caches");
  return friendQuery;
 },
 storage:{from(bucket){
  assert.equal(bucket,"avatars");
  return {getPublicUrl:path=>({data:{publicUrl:avatarUrl(path)}})};
 }}
};
const context={
 client,window:cached,URL,Promise,Map,Set,String,
 rows:[],targetId:"999",ownId:"999",me:true,ownRelations:new Map(),names:new Map(),photos:new Map(),accountStates:new Map(),blockedNames:new Map(),
 counterpart:item=>String(item.recipient_id),
 validId:id=>/^[1-9][0-9]{0,18}$/.test(String(id))
};
runInNewContext(friends.slice(helperStart,helperEnd)+friends.slice(friendStart,friendEnd)+"\nglobalThis.loadFriendsData=data;",context);
await context.loadFriendsData();
assert.equal(namesCalls.length,3);
assert.equal(pathsCalls.length,3);
assert.equal(statesCalls.length,3);
assert.deepEqual(namesCalls.map(ids=>ids.length),[100,100,5]);
assert.deepEqual(pathsCalls.map(ids=>ids.length),[100,100,5]);
assert.deepEqual(statesCalls.map(ids=>ids.length),[100,100,5]);
assert.equal(context.names.size,205,"No member should be dropped by the 100-ID cache limit");
assert.equal(context.names.get("1405"),"Member 1405");
assert.equal(context.accountStates.get("1405"),"deleted");
assert.equal(context.photos.has("1405"),false,"Deleted account must not show a cached portrait");
assert.equal(context.photos.size,204);

// A visitor reads only accepted relationships for the selected member, while their own relations stay separate.
const visitorFilters=[];
const visitorClient={...client,from(table){assert.equal(table,"friendships");let owner="",status=null;const q={select(){return q;},or(value){owner=value;return q;},eq(key,value){assert.equal(key,"status");status=value;return q;},order(){return q;},async limit(n){assert.equal(n,350);visitorFilters.push({owner,status});return {data:owner.includes("eq.999")?[{requester_id:"999",recipient_id:"1201",status:"pending"}]:[{requester_id:"777",recipient_id:"1201",status:"accepted"}],error:null};}};return q;}};
const visitorContext={...context,client:visitorClient,me:false,targetId:"777",ownId:"999",rows:[],ownRelations:new Map(),names:new Map(),photos:new Map(),accountStates:new Map(),blockedNames:new Map()};
const savedCalls=[namesCalls.length,pathsCalls.length,statesCalls.length];
runInNewContext(friends.slice(helperStart,helperEnd)+friends.slice(friendStart,friendEnd)+"\nglobalThis.loadFriendsData=data;",visitorContext);
await visitorContext.loadFriendsData();
assert.equal(visitorFilters.length,2);
assert.equal(visitorFilters[0].status,"accepted");
assert.match(visitorFilters[0].owner,/eq\.777/);
assert.match(visitorFilters[1].owner,/eq\.999/);
assert.equal(visitorFilters[1].status,null);
assert.equal(visitorContext.rows.length,1);
assert.equal(visitorContext.ownRelations.get("1201"),"pending");
assert.equal(visitorContext.names.get("1201"),"Member 1201");
namesCalls.length=savedCalls[0];pathsCalls.length=savedCalls[1];statesCalls.length=savedCalls[2];

// Notifications must use the same path cache as the friends list and Feed.
const notifyContext={
 client,window:cached,URL,Promise,Map,Set,String,
 validId:id=>/^[1-9][0-9]{0,18}$/.test(String(id))
};
runInNewContext(columnContract,notifyContext);
runInNewContext(notification.slice(restrictedStart,restrictedEnd)+notification.slice(actorStart,actorEnd)+
 "\nglobalThis.loadAuthors=authorNames;",notifyContext);
const result=await notifyContext.loadAuthors([
 {actor_vatra_id:"1201"},{actor_vatra_id:"1405"}
]);
assert.equal(result.names.get("1201"),"Member 1201");
assert.equal(result.states.get("1405"),"deleted","Notification state uses verified data");
assert.equal(result.avatars.has("1405"),false,"Deleted account must not expose its portrait");
assert.equal(result.avatars.size,1);
assert.equal(pathsCalls.length,4,"Notification authors should use the shared cache");
assert.equal(pathsCalls[3].length,2);

// Without the shared helpers, legacy direct PostgREST RLS lookups must still work.
const fallbackRows=[{id:1,requester_id:"999",recipient_id:"222",status:"accepted"}];
const directTables=[];
const direct={
 from(table){
  directTables.push(table);
  if(table==="friendships"){
   const query={select(){return query;},or(){return query;},order(){return query;},
    limit:async()=>({data:fallbackRows,error:null})};
   return query;
  }
  return {select(){
   return {in:async(_field,ids)=>({
    data:table==="public_profiles"?ids.map(id=>({vatra_id:id,display_name:"Fallback member"})):
     ids.map(id=>({vatra_id:id,avatar_path:id+"/avatar/fallback.webp"})),error:null
   })};
  }};
 },
 storage:client.storage
};
const fallbackContext={
 ...context,client:direct,window:{VATRA_AVATAR:{}},
 rows:[],names:new Map(),photos:new Map(),accountStates:new Map(),blockedNames:new Map()
};
runInNewContext(columnContract,fallbackContext);
runInNewContext(friends.slice(helperStart,helperEnd)+friends.slice(friendStart,friendEnd)+
 "\nglobalThis.loadFriendsData=data;",fallbackContext);
await fallbackContext.loadFriendsData();
assert.equal(fallbackContext.names.get("222"),"Fallback member");
assert.equal(fallbackContext.photos.has("222"),true);
assert.deepEqual(directTables,["friendships","public_profiles","profile_media"]);
console.log("VATRA shared social cache: 205 friends, RLS fallbacks, notification avatars and account states passed.");


// Redis must never block the optional cache path indefinitely.
{
 const {redisDeadline}=await import("../../supabase/functions/_shared/redis-deadline.ts");
 let retired=0;
 const retire=()=>{retired++;};
 assert.equal(await redisDeadline(()=>Promise.resolve("hit"),retire,30),"hit");
 assert.equal(retired,0);
 await assert.rejects(redisDeadline(()=>Promise.reject(Error("network")),retire,30),/network/);
 assert.equal(retired,0);
 await assert.rejects(redisDeadline(()=>new Promise(()=>{}),retire,5),/Redis deadline exceeded/);
 assert.equal(retired,1);
 let complete;
 const late=redisDeadline(()=>new Promise(resolve=>{complete=resolve;}),retire,5);
 await assert.rejects(late,/Redis deadline exceeded/);
 complete("late");
 await Promise.resolve();
 assert.equal(retired,2);
 for(const name of ["public-profile-names","public-community-directory"]){
  const edge=await readFile("_development/supabase/functions/"+name+"/index.ts","utf8");
  assert.ok(edge.includes("await redisDeadline(() => client.connect(), () => client.destroy())"));
  assert.ok(edge.includes("connection?.isReady"));
  assert.ok(!/await (?:cache\.(?:mGet|get|set)|writes\.exec)\(/.test(edge));
 }
 const names=await readFile("_development/supabase/functions/public-profile-names/index.ts","utf8");
 assert.ok(names.includes("const readIdentity = async")&&names.includes("if (error || badgeError)")&&names.includes("await Promise.all([\n      readIdentity("));
}
console.log("VATRA Redis: bounded connection/read/write operations, stalled socket retirement and parallel profile reads verified.");

{
 const source=await readFile("_development/supabase/functions/public-profile-names/index.ts","utf8");
 const executable=stripTypeScriptTypes(source.replace(/^import .*;\r?$/gm,""));
 async function exercise({canonical=[],failures={},authorized=true}={}){
  const reads=[],writes=[];let handler,authChecks=0,cacheReads=0;
  const client={
   auth:{async getUser(){authChecks++;return authorized?{data:{user:{id:"synthetic-user"}},error:null}:{data:null,error:{code:"401"}};}},
   from(table){assert.ok(["public_profiles","verified_accounts"].includes(table));return {
    select(projection){return {async in(key,ids){
     reads.push({table,projection,key,ids:Array.from(ids)});
     if(failures[table])return {data:null,error:failures[table]};
     const expected=canonical.includes(table)?"member_id":"vatra_id";
     if(key!==expected)return {data:null,error:{code:"42703",message:"column "+table+"."+key+" does not exist"}};
     assert.equal(projection,table==="public_profiles"?(key==="member_id"?"vatra_id:member_id,display_name":"vatra_id,display_name"):(key==="member_id"?"vatra_id:member_id":"vatra_id"));
     return {data:table==="public_profiles"?[{vatra_id:5,display_name:"Member Five"},{vatra_id:999,display_name:"Unrequested"}]:[{vatra_id:5}],error:null};
    }};}
   };}
  };
  const cache={isReady:true,on(){},async connect(){},destroy(){},async mGet(keys){cacheReads++;return keys.map(()=>null);},multi(){return {set(key,value,options){writes.push({key,value:JSON.parse(value),ttl:options.EX});return this;},async exec(){return [];}};}};
  const env={URL,Response,Request,Deno:{env:{get(name){return {SUPABASE_URL:"https://example.invalid",SUPABASE_ANON_KEY:"synthetic-key",REDIS_ENABLED:"true",REDIS_URL:"redis://example.invalid"}[name];}},serve(fn){handler=fn;}},
   createSupabaseClient(_url,_key,options){assert.equal(options.global.headers.Authorization,"Bearer synthetic-token");assert.equal(options.auth.persistSession,false);return client;},
   createRedisClient(){return cache;},redisDeadline:task=>task()};
  runInNewContext(executable,env);
  const response=await handler(new Request("https://example.invalid/public-profile-names",{method:"POST",headers:{Authorization:"Bearer synthetic-token","Content-Type":"application/json"},body:JSON.stringify({ids:[5]})}));
  return {status:response.status,body:await response.json(),reads,writes,authChecks,cacheReads};
 }
 const legacy=await exercise();
 assert.equal(legacy.status,200);assert.equal(legacy.reads.length,4);
 assert.deepEqual(legacy.body,{data:[{vatra_id:5,display_name:"Member Five",verified:true}]});
 assert.equal(legacy.writes.length,1);assert.equal(legacy.writes[0].ttl,120);
 assert.equal(legacy.writes[0].key,"vatra:public:profile-name:5");
 const migrated=await exercise({canonical:["public_profiles","verified_accounts"]});
 assert.equal(migrated.status,200);assert.equal(migrated.reads.length,2);assert.deepEqual(migrated.body,legacy.body);
 const mixed=await exercise({canonical:["verified_accounts"]});
 assert.equal(mixed.status,200);assert.equal(mixed.reads.length,3);assert.deepEqual(mixed.body,legacy.body);
 for(const failure of [{code:"42501",message:"permission denied"},{code:"42703",message:"column unrelated does not exist"},{code:"42703",message:"unexpected member_id error"}]){
  const denied=await exercise({canonical:["public_profiles","verified_accounts"],failures:{verified_accounts:failure}});
  assert.equal(denied.status,503);assert.equal(denied.reads.length,2);assert.equal(denied.writes.length,0);
 }
 const unauthorized=await exercise({authorized:false});
 assert.equal(unauthorized.status,401);assert.equal(unauthorized.authChecks,1);assert.equal(unauthorized.cacheReads,0);assert.equal(unauthorized.reads.length,0);
}
console.log("VATRA profile-name Edge handler: legacy/canonical/mixed schema reads, JWT gate and fail-closed errors verified.");

// Friends presence should not read blocked/deleted/pending profiles, redraw an
// unchanged list, or leave polling alive while hidden or in BFCache.
{
 const source=friends.slice(friends.indexOf("function presenceIds(){"),friends.indexOf("function online(id)"));
 const win=new EventTarget(),doc=new EventTarget(),timers=new Map(),calls=[];
 let serial=0,auth,unsubscribed=false;
 doc.hidden=false;win.navigator={onLine:true};
 win.VATRA_PRESENCE={format(row){return row?{online:row.last_seen_at==="online",text:row.last_seen_at,date:true}:{online:false,text:"",date:false};}};
 win.COLUMN_CONTRACT={async run(client,table,operation,options){assert.equal(table,"profile_presence");assert.equal(options.timeoutMs,12000);return operation({column:x=>x,select:x=>x},options.signal);}};
 const client={auth:{onAuthStateChange(fn){auth=fn;return {data:{subscription:{unsubscribe(){unsubscribed=true;}}}};}},from(){return {select(){return {in(_,ids){return {abortSignal(signal){calls.push({ids:Array.from(ids),signal});return Promise.resolve({data:ids.map(id=>({vatra_id:id,last_seen_at:"online",device_type:"desktop"})),error:null});}};}};}};}};
 const rows=[{id:"1",status:"accepted"},{id:"2",status:"accepted"},{id:"3",status:"accepted"},{id:"4",status:"pending"}];
 const env={window:win,document:doc,client,rows,accountStates:new Map([["2","blocked"],["3","deleted"]]),stateFor:item=>item.status,counterpart:item=>item.id,validId:()=>true,language:()=>"en",Map,Set,JSON,AbortController,
  setInterval(fn,ms){assert.equal(ms,90000);timers.set(++serial,fn);return serial;},clearInterval(id){timers.delete(id);},render(){env.renders++;},renders:0};
 runInNewContext("let presence=new Map(),presenceBusy=false,presenceAvailable=false,presenceController=null,presenceSignature=null,presenceStopped=false,presenceSuspended=false,syncFriendPresence=()=>{};const FRIEND_PRESENCE_INTERVAL=90000;"+source+"\nglobalThis.api={refreshPresence,bindFriendPresence};",env);
 const {refreshPresence,bindFriendPresence}=env.api;
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 bindFriendPresence("viewer");
 assert.equal(timers.size,1);assert.equal(await refreshPresence(),true);
 assert.deepEqual(calls[0].ids,["1"]);assert.equal(await refreshPresence(),false);
 [...timers.values()][0]();await flush();assert.equal(env.renders,0);
 doc.hidden=true;doc.dispatchEvent(new Event("visibilitychange"));assert.equal(timers.size,0);
 doc.hidden=false;doc.dispatchEvent(new Event("visibilitychange"));await flush();assert.equal(timers.size,1);
 win.navigator.onLine=false;win.dispatchEvent(new Event("offline"));assert.equal(timers.size,0);
 const prior=calls.length;assert.equal(await refreshPresence(),false);assert.equal(calls.length,prior);
 win.navigator.onLine=true;win.dispatchEvent(new Event("online"));await flush();assert.equal(timers.size,1);
 win.dispatchEvent(Object.assign(new Event("pagehide"),{persisted:true}));assert.equal(timers.size,0);
 win.dispatchEvent(new Event("online"));assert.equal(timers.size,0);
 win.dispatchEvent(Object.assign(new Event("pageshow"),{persisted:true}));await flush();assert.equal(timers.size,1);
 auth("TOKEN_REFRESHED",{user:{id:"other"}});assert.equal(timers.size,0);assert.equal(unsubscribed,true);
 const stopped=calls.length;win.dispatchEvent(new Event("online"));assert.equal(await refreshPresence(),false);assert.equal(calls.length,stopped);
}
console.log("VATRA friends presence: filtered reads, stable rendering, 90s polling, visibility, offline, BFCache and auth cleanup passed.");
