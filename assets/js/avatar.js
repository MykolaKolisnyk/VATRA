(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
const KEY="vatra-remembered-account";
const HEADER_KEY="vatra-authenticated-header-v1";
const ORIGIN="https://cxrcycxrlkufozomsxcs.supabase.co";
const SYSTEM_STATES=new Set(["default","deleted","blocked","not-found"]);
function cssSvg(kind,state){
 const variant=SYSTEM_STATES.has(state)?state:"default";
 const value=getComputedStyle(document.documentElement)
  .getPropertyValue("--vatra-"+variant+"-"+kind).trim();
 const match=/^url\((["']?)(data:image\/svg\+xml,[^"'()]+)\1\)$/i.exec(value);
 if(match)return match[2];
 return variant!=="default"?cssSvg(kind,"default"):null;
}
const SYSTEM_VATRYK_ART=Object.freeze({
 blocked:"/VATRA/assets/vatryk/vatryk-blocked.webp",
 deleted:"/VATRA/assets/vatryk/vatryk-deleted.webp",
 "not-found":"/VATRA/assets/vatryk/vatryk-not-found.webp"
});
const asset=(state="default",size=1024)=>SYSTEM_VATRYK_ART[state]||cssSvg("avatar","default");
const coverAsset=(state="default")=>cssSvg("cover",state);
function fallback(element,state="default"){
 if(!element)return;
 const kind=SYSTEM_STATES.has(state)?state:"default";
 element.dataset.vatraAvatarState=kind;
 element.classList.remove("has-photo");
 element.classList.remove("vatra-avatar-story-ring");
 element.style.removeProperty("background-image");
 element.textContent="";
}
function clearFallback(element){
 if(element)element.removeAttribute("data-vatra-avatar-state");
}
const STATE_TTL_MS=10_000,STATE_CACHE_MAX=256;
const STATE_READ_TIMEOUT=12000,STATE_BACKOFF=15000,STATE_MAX_ACTIVE=6;
const stateLookupCaches=new WeakMap();
function stateForClient(client){
 let bucket=stateLookupCaches.get(client);
 if(bucket)return bucket;
 bucket={rows:new Map(),pending:new Map(),generation:0,active:0,retryAt:0,controllers:new Set()};
 stateLookupCaches.set(client,bucket);
 if(typeof client.auth?.onAuthStateChange==="function"){
  client.auth.onAuthStateChange((event,session)=>{
   const viewer=session?.user?.id||null;
   if(event==="INITIAL_SESSION"&&bucket.authViewer===undefined){bucket.authViewer=viewer;return;}
   if(event==="TOKEN_REFRESHED"&&!session)return;
   if(viewer&&viewer===bucket.authViewer&&["INITIAL_SESSION","SIGNED_IN","TOKEN_REFRESHED"].includes(event))return;
   bucket.authViewer=viewer;
   bucket.generation++;
   bucket.rows.clear();
   bucket.pending.clear();bucket.retryAt=0;
   for(const controller of bucket.controllers)controller.abort();
   bucket.controllers.clear();
  });
 }
 return bucket;
}
async function states(client,ids,{strict=false}={}){
 const valid=[...new Set((ids||[]).map(String)
  .filter(id=>/^[1-9][0-9]{0,18}$/.test(id)))].slice(0,100);
 const result=new Map();
 if(!valid.length||!client)return result;
 const bucket=stateForClient(client),generation=bucket.generation;
 const now=Date.now(),snapshot=new Map();
 const missing=valid.filter(id=>{
  const entry=bucket.rows.get(id);
  if(entry&&entry.expires>now){
   bucket.rows.delete(id);bucket.rows.set(id,entry);snapshot.set(id,entry);return false;
  }
  if(entry)bucket.rows.delete(id);
  return !bucket.pending.has(id);
 });
 const busy=bucket.active>=STATE_MAX_ACTIVE||Date.now()<bucket.retryAt;
 if(missing.length&&busy&&strict)throw Error("Account state reads busy");
 if(missing.length&&!busy){
  const controller=typeof AbortController==="function"?new AbortController():null;
  if(controller)bucket.controllers.add(controller);
  bucket.active++;
  const task=(async()=>{
   const {data,error}=await window.COLUMN_CONTRACT.run(client,"account_states",(fields,signal)=>{
    if(signal?.aborted)throw Error("Account state read cancelled");
    const query=client.from("account_states").select(fields.select("vatra_id,state,blocked_until")).in(fields.column("vatra_id"),missing);
    return signal&&typeof query.abortSignal==="function"?query.abortSignal(signal):query;
   },{signal:controller?.signal,timeoutMs:STATE_READ_TIMEOUT});
   if(error)throw error;
   if(bucket.generation!==generation)return;
   if(!Array.isArray(data))throw Error("Invalid account state response");
   const allowed=new Set(missing),found=new Map(data.filter(row=>allowed.has(String(row?.vatra_id))).map(row=>[String(row.vatra_id),row]));
   const expires=Date.now()+STATE_TTL_MS,results=new Map();
   for(const id of missing){
    const entry={record:found.get(id)||null,expires};
    results.set(id,entry);bucket.rows.delete(id);bucket.rows.set(id,entry);
   }
   while(bucket.rows.size>STATE_CACHE_MAX)
    bucket.rows.delete(bucket.rows.keys().next().value);
   return results;
  })();
  for(const id of missing)bucket.pending.set(id,task);
  void task.catch(error=>{if(bucket.generation===generation&&error?.code==="VATRA_READ_TIMEOUT")bucket.retryAt=Date.now()+STATE_BACKOFF;}).finally(()=>{
   bucket.active--;if(controller)bucket.controllers.delete(controller);
   for(const id of missing)
    if(bucket.pending.get(id)===task)bucket.pending.delete(id);
  }).catch(()=>{});
 }
 const waiting=[...new Set(valid.map(id=>bucket.pending.get(id)).filter(Boolean))];
 const responses=await Promise.allSettled(waiting);
 if(bucket.generation!==generation){if(strict)throw Error("Account state session changed");return new Map();}
 if(strict&&responses.some(response=>response.status==="rejected"))throw Error("Account state read failed");
 for(const response of responses)if(response.status==="fulfilled")
  for(const [id,entry] of response.value||[])snapshot.set(id,entry);
 for(const id of valid){
  const entry=snapshot.get(id);
  if(!entry||entry.expires<=Date.now()){if(strict)throw Error("Account state unavailable");continue;}
  const row=entry.record;
  if(row?.state==="deleted")result.set(id,"deleted");
  else if(row?.state==="blocked"&&(!row.blocked_until||
   Date.parse(row.blocked_until)>Date.now()))result.set(id,"blocked");
 }
 return result;
}
const PATH_TTL_MS=15_000,PATH_MISSING_TTL_MS=5_000,PATH_CACHE_MAX=256;
const PATH_MAX_ACTIVE=3,PATH_READ_TIMEOUT=12000,PATH_BACKOFF=15000,PATH_MAX_PENDING=1024;
const pathLookupCaches=new WeakMap();
function pathsFor(client){
 let state=pathLookupCaches.get(client);
 if(state)return state;
 state={rows:new Map(),pending:new Map(),queued:new Map(),scheduled:false,generation:0,active:0,retryAt:0,controllers:new Set()};
 pathLookupCaches.set(client,state);
 if(typeof client.auth?.onAuthStateChange==="function"){
  client.auth.onAuthStateChange((event,session)=>{
   const viewer=session?.user?.id||null;
   if(event==="INITIAL_SESSION"&&state.authViewer===undefined){state.authViewer=viewer;return;}
   if(event==="TOKEN_REFRESHED"&&!session)return;
   if(viewer&&viewer===state.authViewer&&["INITIAL_SESSION","SIGNED_IN","TOKEN_REFRESHED"].includes(event))return;
   state.authViewer=viewer;
   state.generation++;
   state.rows.clear();
   state.queued.clear();state.retryAt=0;
   for(const entry of state.pending.values())entry.reject(Error("Session changed while loading avatar paths"));
   state.pending.clear();
   for(const controller of state.controllers)controller.abort();
   state.controllers.clear();
  });
 }
 return state;
}
function cachedPath(state,id){
 const entry=state.rows.get(id);
 if(!entry)return undefined;
 if(entry.expires<=Date.now()){
  state.rows.delete(id);
  return undefined;
 }
 state.rows.delete(id);
 state.rows.set(id,entry);
 return entry.row;
}
function rememberPath(state,id,row){
 state.rows.delete(id);
 state.rows.set(id,{row,expires:Date.now()+(row?PATH_TTL_MS:PATH_MISSING_TTL_MS)});
 while(state.rows.size>PATH_CACHE_MAX)
  state.rows.delete(state.rows.keys().next().value);
}
function schedulePaths(client,state){
 if(state.scheduled||!state.queued.size||state.active>=PATH_MAX_ACTIVE||Date.now()<state.retryAt)return;
 state.scheduled=true;
 void Promise.resolve().then(()=>{
  state.scheduled=false;
  const generation=state.generation;
  while(state.active<PATH_MAX_ACTIVE&&state.queued.size&&Date.now()>=state.retryAt){
   const batch=[];
   for(const pair of state.queued){
    batch.push(pair);state.queued.delete(pair[0]);
    if(batch.length===100)break;
   }
   state.active++;
   const controller=typeof AbortController==="function"?new AbortController():null;
   if(controller)state.controllers.add(controller);
   void (async()=>{
     try{
      const needed=batch.map(([key])=>key);
      const {data,error}=await window.COLUMN_CONTRACT.run(client,"profile_media",(fields,signal)=>{
       if(signal?.aborted)throw Error("Avatar read cancelled");
       const query=client.from("profile_media").select(fields.select("vatra_id,avatar_path")).in(fields.column("vatra_id"),needed);
       return signal&&typeof query.abortSignal==="function"?query.abortSignal(signal):query;
      },{timeoutMs:PATH_READ_TIMEOUT,signal:controller?.signal});
      if(error)throw error;
      if(state.generation!==generation)return;
      const allowed=new Set(needed),found=new Map();
      if(!Array.isArray(data))throw Error("Invalid avatar path response");
      for(const row of data){
       const key=String(row?.vatra_id);
       if(allowed.has(key)&&typeof row.avatar_path==="string"&&row.avatar_path.startsWith(key+"/avatar/"))
        found.set(key,{vatra_id:row.vatra_id,avatar_path:row.avatar_path});
      }
      for(const [key,waiting] of batch){
       if(state.pending.get(key)!==waiting)continue;
       const row=found.get(key)||null;
       rememberPath(state,key,row);
       state.pending.delete(key);waiting.resolve(row);
      }
     }catch(error){
      if(state.generation===generation&&error?.code==="VATRA_READ_TIMEOUT"){
       state.retryAt=Date.now()+PATH_BACKOFF;
       for(const [key,waiting] of state.queued){state.pending.delete(key);waiting.reject(error);}
       state.queued.clear();
      }
      for(const [key,waiting] of batch){
       if(state.pending.get(key)!==waiting)continue;
       state.pending.delete(key);waiting.reject(error);
      }
     }finally{
      state.active--;if(controller)state.controllers.delete(controller);schedulePaths(client,state);
     }
    })();
   }
  });
}
function enqueuePath(client,state,id){
 const existing=state.pending.get(id);
 if(existing)return existing.promise;
 if(Date.now()<state.retryAt)return Promise.reject(Error("Avatar reads paused after timeout"));
 const entry={resolve:null,reject:null,promise:null};
 entry.promise=new Promise((resolve,reject)=>{entry.resolve=resolve;entry.reject=reject;});
 state.pending.set(id,entry);state.queued.set(id,entry);
 schedulePaths(client,state);
 return entry.promise;
}
async function paths(client,ids){
 const valid=[...new Set((ids||[]).map(String)
  .filter(id=>/^[1-9][0-9]{0,18}$/.test(id)))].slice(0,100);
 if(!valid.length)return {data:[],error:null};
 if(!client)return {data:[],error:Error("Missing Supabase client")};
 const state=pathsFor(client),generation=state.generation;
 try{
  const plan=valid.map(id=>[id,cachedPath(state,id)]);
  const fresh=plan.filter(([id,value])=>value===undefined&&!state.pending.has(id)).length;
  if(state.pending.size+fresh>PATH_MAX_PENDING)throw Object.assign(Error("Avatar read queue full"),{code:"VATRA_METADATA_BUSY"});
  const rows=await Promise.all(plan.map(([id,cached])=>cached===undefined?enqueuePath(client,state,id):cached));
  if(state.generation!==generation)throw Error("Session changed while loading avatar paths");
  return {data:rows.filter(Boolean).map(row=>({...row})),error:null};
 }catch(error){return {data:[],error};}
}
function invalidatePath(client,id){
 const state=pathLookupCaches.get(client),key=String(id);
 if(!state)return;
 state.rows.delete(key);state.queued.delete(key);
 const entry=state.pending.get(key);
 state.pending.delete(key);entry?.resolve(null);
}
const STORY_REFRESH_MS=30000,STORY_BATCH_SIZE=32;
const storyCaches=new WeakMap();
function storyState(client){
 let state=storyCaches.get(client);
 if(state)return state;
 state={nodes:new Map(),rows:new Map(),pending:new Set(),generation:0,scheduled:false,timer:null,viewer:null,suspended:false};
 storyCaches.set(client,state);
 const clear=()=>{
  state.generation++;clearTimeout(state.timer);state.timer=null;
  state.rows.clear();state.pending.clear();
  for(const node of state.nodes.keys())node.classList.remove("vatra-avatar-story-ring");
  state.nodes.clear();
 };
 client.auth.onAuthStateChange((event,session)=>{
  const viewer=String(session?.user?.id||"");
  if(state.viewer===null&&(event==="INITIAL_SESSION"||event==="SIGNED_IN")){state.viewer=viewer;if(!viewer)clear();else scheduleStories(client,state);return;}
  if(viewer&&viewer===state.viewer&&(event==="SIGNED_IN"||event==="TOKEN_REFRESHED"))return;
  state.viewer=viewer;clear();
 });
 document.addEventListener("visibilitychange",()=>{
  if(document.hidden){clearTimeout(state.timer);state.timer=null;}
  else scheduleStories(client,state);
 });
 window.addEventListener("pagehide",()=>{state.suspended=true;clearTimeout(state.timer);state.timer=null;state.generation++;state.pending.clear();state.rows.clear();for(const node of state.nodes.keys())node.classList.remove("vatra-avatar-story-ring");});
 window.addEventListener("pageshow",()=>{state.suspended=false;scheduleStories(client,state);});
 return state;
}
function paintStories(state,now){
 for(const [node,id] of state.nodes){
  if(!node.isConnected){node.classList.remove("vatra-avatar-story-ring");state.nodes.delete(node);continue;}
  const row=state.rows.get(id);
  const unavailable=["blocked","deleted","not-found"].includes(node.dataset.vatraAvatarState);
  node.classList.toggle("vatra-avatar-story-ring",!unavailable&&!!row&&row.until>now&&row.refresh>now);
 }
}
function scheduleStories(client,state){
 if(state.scheduled||state.suspended||document.hidden||!state.viewer)return;
 state.scheduled=true;
 queueMicrotask(()=>{state.scheduled=false;void refreshStories(client,state);});
}
async function refreshStories(client,state){
 if(state.suspended||document.hidden||!state.viewer)return;
 clearTimeout(state.timer);state.timer=null;
 const now=Date.now(),generation=state.generation;
 paintStories(state,now);
 const ids=[...new Set(state.nodes.values())],wanted=new Set(ids);
 for(const id of state.rows.keys())if(!wanted.has(id))state.rows.delete(id);
 const missing=ids.filter(id=>!state.pending.has(id)&&(!state.rows.has(id)||state.rows.get(id).refresh<=now));
 for(const id of missing)state.pending.add(id);
 const work=async batch=>{
  let deadline;
  try{
   const q=window.COLUMN_CONTRACT.run(client,"stories",fields=>client.from("stories").select(fields.select("author_vatra_id,expires_at")).in(fields.column("author_vatra_id"),batch).gt("expires_at",new Date().toISOString()).order("expires_at",{ascending:false}).limit(1000));
   const {data,error}=await Promise.race([q,new Promise((_,reject)=>{deadline=setTimeout(()=>reject(Error("Story lookup timed out")),10000);})]);
   if(error)throw error;
   if(state.generation!==generation)return;
   const found=new Map(),allowed=new Set(batch);
   for(const row of data||[]){
    const id=String(row.author_vatra_id),until=Date.parse(row.expires_at);
    if(allowed.has(id)&&until>Date.now())found.set(id,Math.max(found.get(id)||0,until));
   }
   for(const id of batch)state.rows.set(id,{until:found.get(id)||0,refresh:Date.now()+STORY_REFRESH_MS});
  }catch(_){
   if(state.generation===generation)for(const id of batch)state.rows.set(id,{until:0,refresh:Date.now()+STORY_REFRESH_MS});
  }finally{clearTimeout(deadline);if(state.generation===generation)for(const id of batch)state.pending.delete(id);}
 };
 for(let i=0;i<missing.length;i+=STORY_BATCH_SIZE){
  if(state.generation!==generation||state.suspended)break;
  if(document.hidden){for(const id of missing.slice(i))state.pending.delete(id);break;}
  await work(missing.slice(i,i+STORY_BATCH_SIZE));
 }
 if(state.generation!==generation||state.suspended||document.hidden)return;
 paintStories(state,Date.now());
 const active=new Set(state.nodes.values());let next=Infinity;
 for(const id of active){
  const row=state.rows.get(id);
  if(row){next=Math.min(next,row.refresh);if(row.until>Date.now())next=Math.min(next,row.until);}
 }
 if(Number.isFinite(next)){clearTimeout(state.timer);state.timer=setTimeout(()=>{state.timer=null;scheduleStories(client,state);},Math.max(1,next-Date.now()));}
}
function trackStory(client,node,id){
 const key=String(id||"");
 if(!node)return;
 if(!client?.auth?.onAuthStateChange||!/^[1-9][0-9]{0,18}$/.test(key)){
  node.classList.remove("vatra-avatar-story-ring");
  const previous=client&&storyCaches.get(client);
  if(previous){previous.nodes.delete(node);scheduleStories(client,previous);}
  return;
 }
 const state=storyState(client);
 state.nodes.set(node,key);
 node.classList.remove("vatra-avatar-story-ring");
 scheduleStories(client,state);
}
function safeUrl(input){
 if(typeof input!=="string")return null;
 try{
  const url=new URL(input);
  if(url.origin!==ORIGIN||url.search||url.hash)return null;
  if(!/^\/storage\/v1\/object\/public\/avatars\/[1-9][0-9]{0,18}\/avatar\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(url.pathname))return null;
  return url.href;
 }catch(_){return null;}
}
function read(){
 try{
  const value=JSON.parse(localStorage.getItem(KEY)||"null");
  return value?.v===1&&typeof value.email==="string"&&
   typeof value.name==="string"?value:null;
 }catch(_){return null;}
}
const emailKey=email=>String(email||"").trim().toLowerCase();
function getRemembered(email){
 const saved=read();
 return saved&&emailKey(saved.email)===emailKey(email)?safeUrl(saved.avatarUrl):null;
}
function cache(email,url){
 const saved=read();
 if(!saved||emailKey(saved.email)!==emailKey(email))return false;
 const safe=url?safeUrl(url):null;
 if(url&&!safe)return false;
 if(safe)saved.avatarUrl=safe;
 else delete saved.avatarUrl;
 try{
  localStorage.setItem(KEY,JSON.stringify(saved));
  const entry=headerRead();
  if(entry&&emailKey(entry.email)===emailKey(email)){
   entry.avatarUrl=safe||null;saveHeader(entry);
  }
  return true;
 }catch(_){return false;}
}
function fromPath(client,email,id,path){
 if(!/^[1-9][0-9]{0,18}$/.test(String(id||"")))return false;
 if(path!==null&&path!==undefined&&
  (typeof path!=="string"||!path.startsWith(String(id)+"/avatar/")))return false;
 if(!path){
  const entry=headerRead();
  if(entry&&emailKey(entry.email)===emailKey(email)){
   entry.avatarUrl=null;saveHeader(entry);
   const el=document.querySelector("#feed-header-avatar");
   if(el){el.dataset.vatraHeaderUrl="";el.classList.remove("has-photo");
    el.style.removeProperty("background-image");el.textContent=entry.initials||"V";}
  }
  return cache(email,null);
 }
 const url=client?.storage?.from("avatars")?.getPublicUrl(path)?.data?.publicUrl;
 const safe=safeUrl(url);
 if(!safe)return false;
 const photo=new Image();
 photo.onload=()=>{
  cache(email,safe);
  const entry=headerRead();
  if(entry&&emailKey(entry.email)===emailKey(email)){
   entry.avatarUrl=safe;saveHeader(entry);paintHeader(entry);
  }
 };
 photo.onerror=()=>{
  const entry=headerRead();
  if(entry&&emailKey(entry.email)===emailKey(email)&&entry.avatarUrl===safe){
   entry.avatarUrl=null;saveHeader(entry);
  }
 };
 photo.src=safe;
 return true;
}
function headerRead(){
 try{
  const entry=JSON.parse(sessionStorage.getItem(HEADER_KEY)||"null");
  if(!entry||entry.v!==1||!entry.email||typeof entry.name!=="string"||
   Date.now()-entry.at>12*60*60*1000)return null;
  return entry;
 }catch(_){return null;}
}
function saveHeader(entry){
 try{sessionStorage.setItem(HEADER_KEY,JSON.stringify(entry));}catch(_){}
}
function paintHeader(entry,validate=true){
 const face=document.querySelector("#feed-header-avatar");
 const label=document.querySelector("#feed-menu-name");
 const id=document.querySelector("#feed-header-id");
 if(label){label.textContent=entry.name;label.dataset.vatraAccountFullName=typeof entry.fullName==="string"?entry.fullName:entry.name;}
 if(id)id.textContent=entry.id?"VATRA ID "+entry.id:"";
 if(!face)return;
 if(!face.classList.contains("has-photo"))face.textContent=entry.initials||"V";
 const safe=safeUrl(entry.avatarUrl);
 if(!safe)return;
 if(face.dataset.vatraHeaderUrl===safe&&face.classList.contains("has-photo"))return;
 face.dataset.vatraHeaderUrl=safe;
 face.style.backgroundImage="url("+JSON.stringify(safe)+")";
 face.classList.add("has-photo");face.textContent="";
 const photo=new Image();
 photo.onload=()=>{
  if(!face.isConnected||face.dataset.vatraHeaderUrl!==safe)return;
  face.style.backgroundImage="url("+JSON.stringify(safe)+")";
  face.classList.add("has-photo");face.textContent="";
 };
 photo.onerror=()=>{
  if(!face.isConnected||face.dataset.vatraHeaderUrl!==safe)return;
  face.classList.remove("has-photo");face.style.removeProperty("background-image");
  face.textContent=entry.initials||"V";
  face.dataset.vatraHeaderUrl="";
  const latest=headerRead();
  if(latest&&latest.avatarUrl===safe){
   latest.avatarUrl=null;saveHeader(latest);
  }
  if(validate)cache(entry.email,null);
 };
 photo.src=safe;
}
function primeHeader(){
 const entry=headerRead();
 if(entry&&document.body?.classList.contains("feed-page"))paintHeader(entry,true);
}
const previousHeader=headerRead();
const cachedPhoto=safeUrl(previousHeader?.avatarUrl);
if(cachedPhoto&&document.head){
 const preload=document.createElement("link");
 preload.rel="preload";preload.as="image";preload.href=cachedPhoto;
 preload.className="ui-vatra-header-photo-preload-001";
 document.head.append(preload);
}
function setHeader({email,name,fullName,initials,id,client}){
 const safeFullName=Array.from(String(fullName||name||"VATRA")).slice(0,100).join("");
 if(client&&id){window.VATRA_ACCOUNT_CONTEXT={client,id:String(id)};window.VATRA_ACCOUNT_SESSION?.(client,String(id));trackStory(client,document.querySelector("#feed-header-avatar"),id); }
 if(!email){
  const label=document.querySelector("#feed-menu-name");
  const face=document.querySelector("#feed-header-avatar");
  const number=document.querySelector("#feed-header-id");
  if(label){label.textContent=String(name||"VATRA").slice(0,32);label.dataset.vatraAccountFullName=safeFullName;}
  if(face&&!face.classList.contains("has-photo"))face.textContent=String(initials||"V").slice(0,3);
  if(number)number.textContent=id?"VATRA ID "+id:"";
  return;
 }
 const current=headerRead();
 const matching=current&&emailKey(current.email)===emailKey(email);
 const entry={v:1,at:Date.now(),email:emailKey(email),
  name:String(name||"VATRA").slice(0,32),fullName:safeFullName,initials:String(initials||"V").slice(0,3),
  id:id?String(id):"",avatarUrl:matching?current.avatarUrl:null};
 const verified=getRemembered(email);
 if(verified&&!entry.avatarUrl)entry.avatarUrl=verified;
 saveHeader(entry);paintHeader(entry);
}
function clearHeader(activeEmail){
 const saved=headerRead();
 if(activeEmail&&saved&&emailKey(saved.email)===emailKey(activeEmail))return;
 try{sessionStorage.removeItem(HEADER_KEY);}catch(_){}
}
function applyRemembered(element,email){
 if(!element)return;
 const url=getRemembered(email);
 if(!url)return;
 const active=headerRead();
 if(element.id==="feed-header-avatar"&&active&&
  emailKey(active.email)===emailKey(email)&&safeUrl(active.avatarUrl)&&
  safeUrl(active.avatarUrl)!==url)return;
 if(element.dataset.vatraHeaderUrl===url&&element.classList.contains("has-photo"))return;
 const picture=new Image();
 picture.onload=()=>{
  if(!element.isConnected||getRemembered(email)!==url)return;
  if(element.dataset.vatraHeaderUrl&&element.dataset.vatraHeaderUrl!==url)return;
  element.style.backgroundImage="url("+JSON.stringify(url)+")";
  element.classList.add("has-photo");element.textContent="";
  if(element.id==="feed-header-avatar"){
   element.dataset.vatraHeaderUrl=url;
   const entry=headerRead();
   if(entry&&emailKey(entry.email)===emailKey(email)){
    entry.avatarUrl=url;saveHeader(entry);
   }
  }
 };
 picture.onerror=()=>{
  if(!element.isConnected||getRemembered(email)!==url)return;
  if(element.dataset.vatraHeaderUrl===url){
   element.classList.remove("has-photo");
   element.style.removeProperty("background-image");
   element.dataset.vatraHeaderUrl="";
  }
  cache(email,null);
 };
 picture.src=url;
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",primeHeader,{once:true});
else primeHeader();
window.VATRA_AVATAR={cache,getRemembered,fromPath,applyRemembered,setHeader,clearHeader,asset,coverAsset,fallback,clearFallback,states,paths,invalidatePath,trackStory};
})();