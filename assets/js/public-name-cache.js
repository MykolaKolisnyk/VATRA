(() => {
 "use strict";
 const caches=new WeakMap();
 const TTL=90_000,MISSING_TTL=15_000,MAX_ENTRIES=256,MAX_BATCH=48,MAX_ACTIVE_BATCHES=3;
 const READ_TIMEOUT=12000,READ_BACKOFF=15000,MAX_PENDING=768;
 const EDGE_COOLDOWN_KEY="vatra-public-names-edge-retry-at-v1";
 const TAB_KEY="vatra:public-names:tab:v1",TAB_TTL=30000;
 const viewerId=value=>typeof value==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)?value.toLowerCase():null;
 const readTab=()=>{try{return JSON.parse(sessionStorage.getItem(TAB_KEY)||"null");}catch(_){return null;}};
 const clearTab=viewer=>{try{if(readTab()?.viewer===viewer)sessionStorage.removeItem(TAB_KEY);}catch(_){}};
 const EDGE_CACHE_ENABLED=window.VATRA_NAME_CACHE_EDGE_ENABLED===true;
 const edgeRetryAt=()=>{
  try{
   const time=Number(sessionStorage.getItem(EDGE_COOLDOWN_KEY));
   return Number.isFinite(time)&&time>Date.now()&&time<Date.now()+600_000?time:0;
  }catch(_){return 0;}
 };
 const pauseEdge=state=>{
  state.retryRemoteAt=Date.now()+300_000;
  try{sessionStorage.setItem(EDGE_COOLDOWN_KEY,String(state.retryRemoteAt));}catch(_){}
 };
 const validId=value=>{
  const text=String(value??""),number=Number(text);
  return /^[1-9][0-9]{0,15}$/.test(text)&&Number.isSafeInteger(number)?String(number):null;
 };
 const validName=row=>row&&validId(row.vatra_id)&&
  typeof row.display_name==="string"&&row.display_name.length>0&&row.display_name.length<=160&&
  (row.verified===undefined||typeof row.verified==="boolean");
 const reset=state=>{
  state.generation++;
  state.rows.clear();
  state.queued.clear();
  state.retryAt=0;
  for(const entry of state.pending.values())entry.reject(Error("Session changed while loading public names"));
  state.pending.clear();
  for(const controller of state.controllers)controller.abort();
  state.controllers.clear();
  state.revision=state.persistedRevision=0;
 };
 const stateFor=client=>{
  let state=caches.get(client);
  if(state)return state;
  state={rows:new Map(),pending:new Map(),queued:new Map(),scheduled:false,active:0,generation:0,retryAt:0,controllers:new Set(),retryRemoteAt:edgeRetryAt(),viewer:null,revision:0,persistedRevision:0};
  caches.set(client,state);
  if(typeof client.auth?.onAuthStateChange==="function"){
   client.auth.onAuthStateChange((event,session)=>{
    const viewer=session?.user?.id||null;
    if(event==="INITIAL_SESSION"&&state.authViewer===undefined){state.authViewer=viewer;return;}
    if(event==="TOKEN_REFRESHED"&&!session)return;
    if(viewer&&viewer===state.authViewer&&["INITIAL_SESSION","SIGNED_IN","TOKEN_REFRESHED"].includes(event))return;
    state.authViewer=viewer;
    clearTab(state.viewer);state.viewer=null;
    reset(state);
    state.retryRemoteAt=edgeRetryAt();
   });
  }
  return state;
 };
 function bindViewer(client,verifiedUserId){
  const viewer=viewerId(verifiedUserId);
  if(!client||!viewer)return false;
  const state=stateFor(client);
  if(state.viewer===viewer)return true;
  reset(state);
  state.viewer=viewer;state.authViewer=viewer;
  const stored=readTab(),now=Date.now();
  if(stored?.viewer!==viewer){
   try{sessionStorage.removeItem(TAB_KEY);}catch(_){}
   return true;
  }
  if(!Array.isArray(stored.rows))return true;
  for(const entry of stored.rows.slice(0,MAX_ENTRIES)){
   if(!validName(entry?.row)||!Number.isFinite(entry.expires)||entry.expires<=now||entry.expires>now+TAB_TTL)continue;
   const id=validId(entry.row.vatra_id);
   state.rows.set(id,{row:{vatra_id:Number(id),display_name:entry.row.display_name},expires:entry.expires,tabExpiry:entry.expires});
  }
  return true;
 }
 function persistTab(state){
  if(!state.viewer||state.revision===state.persistedRevision)return;
  const now=Date.now(),rows=[];
  for(const entry of state.rows.values()){
   if(!validName(entry.row)||entry.expires<=now||entry.tabExpiry<=now)continue;
   rows.push({row:{vatra_id:entry.row.vatra_id,display_name:entry.row.display_name},
    expires:Math.min(entry.expires,entry.tabExpiry)});
  }
  try{
   sessionStorage.setItem(TAB_KEY,JSON.stringify({viewer:state.viewer,rows:rows.slice(-MAX_ENTRIES)}));
   state.persistedRevision=state.revision;
  }catch(_){}
 }
 const entryFor=(state,id)=>{
  const entry=state.rows.get(id);
  if(!entry)return undefined;
  if(entry.expires<=Date.now()){
   state.rows.delete(id);
   return undefined;
  }
  state.rows.delete(id);
  state.rows.set(id,entry);
  return entry;
 };
 const remember=(state,id,row)=>{
  state.rows.delete(id);
  const now=Date.now();
  state.rows.set(id,{row,expires:now+(row?TTL:MISSING_TTL),tabExpiry:now+TAB_TTL});
  state.revision++;
  while(state.rows.size>MAX_ENTRIES)state.rows.delete(state.rows.keys().next().value);
 };
 async function fetchMissing(client,ids,state,generation,parentSignal){
  if(EDGE_CACHE_ENABLED&&Date.now()>=state.retryRemoteAt&&typeof client?.functions?.invoke==="function"){
   try{
    const {data,error}=await client.functions.invoke("public-profile-names",{
     body:{ids:ids.map(Number)}
    });
    if(error||!data||!Array.isArray(data.data))throw error||Error("Invalid name cache response");
    const allowed=new Set(ids);
    return data.data.filter(validName).filter(row=>allowed.has(validId(row.vatra_id)));
   }catch(_){
    if(state.generation!==generation)throw Error("Session changed while loading public names");
    pauseEdge(state);
   }
  }
  if(state.generation!==generation||parentSignal?.aborted)throw Error("Session changed while loading public names");
  const {data,error}=await window.COLUMN_CONTRACT.run(client,"public_profiles",(fields,signal)=>{
   if(signal?.aborted)throw Error("Public name read cancelled");
   const query=client.from("public_profiles").select(fields.select("vatra_id,display_name")).in(fields.column("vatra_id"),ids);
   return signal&&typeof query.abortSignal==="function"?query.abortSignal(signal):query;
  },{timeoutMs:READ_TIMEOUT,signal:parentSignal});
  if(error)throw error;
  const allowed=new Set(ids);
  if(!Array.isArray(data))throw Error("Invalid public name response");
  return data.filter(validName).filter(row=>allowed.has(validId(row.vatra_id)));
 }
 function schedule(client,state){
  if(state.scheduled||!state.queued.size||state.active>=MAX_ACTIVE_BATCHES||Date.now()<state.retryAt)return;
  state.scheduled=true;
  void Promise.resolve().then(()=>{
   state.scheduled=false;
   const generation=state.generation;
   while(state.active<MAX_ACTIVE_BATCHES&&state.queued.size&&Date.now()>=state.retryAt){
    const batch=[];
    for(const pair of state.queued){
     batch.push(pair);state.queued.delete(pair[0]);
     if(batch.length===MAX_BATCH)break;
    }
    state.active++;
    const controller=typeof AbortController==="function"?new AbortController():null;
    if(controller)state.controllers.add(controller);
    void (async()=>{
     try{
      const data=await fetchMissing(client,batch.map(([id])=>id),state,generation,controller?.signal);
      if(state.generation!==generation)return;
      const found=new Map(data.map(row=>[validId(row.vatra_id),row]));
      for(const [key,waiting] of batch){
       if(state.pending.get(key)!==waiting)continue;
       const value=found.get(key);
       const row=value?{vatra_id:Number(key),display_name:value.display_name,
        ...(typeof value.verified==="boolean"?{verified:value.verified}:{})}:null;
       remember(state,key,row);
       state.pending.delete(key);waiting.resolve(row);
      }
     }catch(error){
      if(state.generation===generation&&error?.code==="VATRA_READ_TIMEOUT"){
       state.retryAt=Date.now()+READ_BACKOFF;
       for(const [key,waiting] of state.queued){state.pending.delete(key);waiting.reject(error);}
       state.queued.clear();
      }
      for(const [key,waiting] of batch){
       if(state.pending.get(key)!==waiting)continue;
       state.pending.delete(key);waiting.reject(error);
      }
     }finally{
      state.active--;if(controller)state.controllers.delete(controller);schedule(client,state);
     }
    })();
   }
  });
 }
 function enqueue(client,state,id){
  const existing=state.pending.get(id);
  if(existing)return existing.promise;
  if(Date.now()<state.retryAt)return Promise.reject(Error("Public name reads paused after timeout"));
  const entry={promise:null,resolve:null,reject:null};
  entry.promise=new Promise((resolve,reject)=>{entry.resolve=resolve;entry.reject=reject;});
  state.pending.set(id,entry);
  state.queued.set(id,entry);
  schedule(client,state);
  return entry.promise;
 }
 async function get(client,ids){
  const unique=[...new Set((Array.isArray(ids)?ids:[])
   .map(validId).filter(Boolean))].slice(0,120);
  if(!unique.length)return {data:[],error:null};
  if(!client)return {data:[],error:Error("Missing Supabase client")};
  const state=stateFor(client),generation=state.generation;
  try{
   const plan=unique.map(id=>[id,entryFor(state,id)]);
   const fresh=plan.filter(([id,value])=>value===undefined&&!state.pending.has(id)).length;
   if(state.pending.size+fresh>MAX_PENDING)throw Object.assign(Error("Public name read queue full"),{code:"VATRA_METADATA_BUSY"});
   const rows=await Promise.all(plan.map(([id,cached])=>cached===undefined?enqueue(client,state,id):cached.row));
   if(state.generation!==generation)throw Error("Session changed while loading public names");
   return {data:rows.filter(Boolean).map(row=>({...row})),error:null};
  }catch(error){return {data:[],error};}
  finally{if(state.generation===generation)persistTab(state);}
 }
 window.VATRA_PUBLIC_NAMES={get,bindViewer};
})();
