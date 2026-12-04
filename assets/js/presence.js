(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
const validId=x=>/^[1-9][0-9]{0,18}$/.test(String(x??""));
const grammar=gender=>gender==="male"?"masculine":gender==="female"?"feminine":"neutral";
const activeWindow=150000;
const HEARTBEAT_INTERVAL_MS=70000,RETRY_INTERVAL_MS=12000,RETRY_MAX_MS=60000;
let active=null;
function deviceType(nav=window.navigator){
 if(!nav)return null;
 const ua=nav.userAgent||"";
 if(/iPad|Tablet|PlayBook|Kindle|Silk|SM-T/i.test(ua)||(nav.platform==="MacIntel"&&nav.maxTouchPoints>1)||(/Android/i.test(ua)&&!/Mobile/i.test(ua)&&nav.userAgentData?.mobile!==true))return "tablet";
 if(nav.userAgentData?.mobile===true||/Android|iPhone|iPod|Mobile/i.test(ua))return "mobile";
 return nav.userAgentData?.mobile===false||nav.userAgent?"desktop":null;
}
function stop(){
 const state=active;
 if(!state)return;
 active=null;
 state.controller.abort();
 if(state.interval!==null)clearInterval(state.interval);
 try{state.authSubscription?.unsubscribe?.();}catch(_){}
}
function start(client,ownId,gender){
 if(!client||!validId(ownId))return Promise.resolve(false);
 const id=String(ownId);
 if(active?.client===client&&active.id===id)return active.promise;
 stop();
 const state={client,id,controller:new AbortController(),interval:null,
  authSubscription:null,updating:false,promise:null,lastSuccessAt:0,lastAttemptAt:0,failed:false,failures:0};
 active=state;
 const touchKey="vatra:presence-touch:"+id;
 const locks=window.navigator?.locks;
 const shared=typeof locks?.request==="function";
 const readTouch=()=>{
  const valid=value=>{const time=Number(value||0);return Number.isFinite(time)&&time>0&&time<=Date.now()?time:0;};
  let recent=0;
  try{recent=valid(sessionStorage.getItem(touchKey));}catch(_){}
  if(shared)try{recent=Math.max(recent,valid(localStorage.getItem(touchKey)));}catch(_){}
  return recent;
 };
 const rememberTouch=()=>{
  const value=String(Date.now());
  try{sessionStorage.setItem(touchKey,value);}catch(_){}
  if(shared)try{localStorage.setItem(touchKey,value);}catch(_){}
 };
 const clearTouch=()=>{
  try{sessionStorage.removeItem(touchKey);}catch(_){}
  if(shared)try{localStorage.removeItem(touchKey);}catch(_){}
 };
 state.lastSuccessAt=readTouch();
 let suspended=false,authViewer=null;
 const available=()=>!suspended&&document.visibilityState!=="hidden"&&window.navigator?.onLine!==false;
 const update=async()=>{
  if(active!==state||state.updating||!available())return false;
  state.updating=true;state.lastAttemptAt=Date.now();
  const send=async()=>{
   if(active!==state||state.controller.signal.aborted||!available())return false;
   const recent=readTouch();
   if(Date.now()-recent<HEARTBEAT_INTERVAL_MS){state.lastSuccessAt=recent;state.failed=false;state.failures=0;return true;}
   const controller=new AbortController();
   const cancel=()=>controller.abort();
   state.controller.signal.addEventListener("abort",cancel,{once:true});
   let timer;
   try{
    const query=window.COLUMN_CONTRACT.run(client,"profile_presence",fields=>{
     let request=client.from("profile_presence")
      .upsert(fields.payload({vatra_id:id,last_seen_at:new Date().toISOString(),form:grammar(gender),device_type:deviceType()}),
       {onConflict:fields.column("vatra_id")}).select(fields.select("vatra_id")).maybeSingle();
     if(typeof request.abortSignal==="function")request=request.abortSignal(controller.signal);
     return request;
    },{signal:controller.signal});
    const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error("Presence heartbeat timed out"));},12000);});
    const {data,error}=await Promise.race([query,timeout]);
    if(error||String(data?.vatra_id)!==id)throw error||Error("Presence heartbeat not confirmed");
    if(active!==state||controller.signal.aborted)return false;
    state.lastSuccessAt=Date.now();state.failed=false;state.failures=0;
    rememberTouch();
    return true;
   }finally{clearTimeout(timer);state.controller.signal.removeEventListener("abort",cancel);}
  };
  try{
   if(!shared)return await send();
   return await locks.request(touchKey,{mode:"exclusive",ifAvailable:true},async lock=>{
    if(!lock){state.failed=true;return false;}
    return await send();
   });
  }catch(_){
   if(active===state){state.failed=true;state.failures=Math.min(4,state.failures+1);state.lastAttemptAt=Date.now();}
   return false;
  }finally{state.updating=false;}
 };
 const pulse=(force=false)=>{
  if(active!==state||state.updating||!available())return;
  const now=Date.now();
  const due=now-state.lastSuccessAt>=HEARTBEAT_INTERVAL_MS;
  const attemptGap=state.failed?Math.min(RETRY_MAX_MS,RETRY_INTERVAL_MS*2**Math.max(0,state.failures-1)):Math.min(HEARTBEAT_INTERVAL_MS,force?5000:HEARTBEAT_INTERVAL_MS);
  if((!due&&!state.failed)||now-state.lastAttemptAt<attemptGap)return;
  void update();
 };
 try{
  state.authSubscription=client.auth?.onAuthStateChange?.((event,session)=>{
   if(active!==state)return;
   const next=session?.user?.id||null;
   if(event==="SIGNED_OUT"||(next&&authViewer&&next!==authViewer)){clearTouch();stop();return;}
   if(next)authViewer=next;
  })?.data?.subscription||null;
 }catch(_){}
 const pause=()=>{
  if(state.interval!==null){clearInterval(state.interval);state.interval=null;}
 };
 const resume=()=>{
  if(active!==state||!available())return;
  if(state.interval===null)state.interval=setInterval(()=>pulse(false),20000);
  pulse(true);
 };
 window.addEventListener("pagehide",event=>{
  if(active!==state)return;
  if(event?.persisted){suspended=true;pause();}else stop();
 },{signal:state.controller.signal});
 window.addEventListener("pageshow",()=>{suspended=false;resume();},{signal:state.controller.signal});
 window.addEventListener("focus",resume,{signal:state.controller.signal});
 window.addEventListener("offline",pause,{signal:state.controller.signal});
 window.addEventListener("online",resume,{signal:state.controller.signal});
 document.addEventListener("visibilitychange",()=>{
  if(!available())pause();else resume();
 },{passive:true,signal:state.controller.signal});
 if(available())state.interval=setInterval(()=>pulse(false),20000);
 state.promise=(async()=>{
  if(Date.now()-state.lastSuccessAt>=HEARTBEAT_INTERVAL_MS)return update();
  return true;
 })();
 return state.promise;
}


const PRESENCE_READ_TTL_MS=15_000,PRESENCE_MISSING_TTL_MS=5_000,PRESENCE_CACHE_MAX=64;
const presenceReadCaches=new WeakMap();
function presenceReadState(client){
 let state=presenceReadCaches.get(client);
 if(state)return state;
 state={entries:new Map(),generation:0,viewer:null};
 presenceReadCaches.set(client,state);
 if(typeof client.auth?.onAuthStateChange==="function"){
  client.auth.onAuthStateChange((event,session)=>{
   const viewer=session?.user?.id||null;
   if(event==="INITIAL_SESSION"&&!state.viewer){state.viewer=viewer;return;}
   if((event==="SIGNED_IN"||event==="TOKEN_REFRESHED"||event==="INITIAL_SESSION")&&viewer&&viewer===state.viewer)return;
   if(event==="TOKEN_REFRESHED"&&!session)return;
   state.viewer=viewer;
   state.generation++;
   for(const entry of state.entries.values())entry.controller?.abort();
   state.entries.clear();
  });
 }
 return state;
}
async function load(client,targetId){
 if(!client||!validId(targetId))return null;
 const key=String(targetId),state=presenceReadState(client);
 const previous=state.entries.get(key);
 if(previous){
  if(previous.pending){
   state.entries.delete(key);state.entries.set(key,previous);
   return previous.pending.then(value=>value?{...value}:null);
  }
  if(previous.expires>Date.now()){
   state.entries.delete(key);state.entries.set(key,previous);
   return previous.value?{...previous.value}:null;
  }
  state.entries.delete(key);
 }
 const generation=state.generation;
 const controller=new AbortController();
 const entry={pending:null,controller,expires:0,value:null};
 const request=(async()=>{
  try{
   const {data,error}=await window.COLUMN_CONTRACT.run(client,"profile_presence",fields=>{
    let query=client.from("profile_presence")
     .select(fields.select("last_seen_at,form,device_type")).eq(fields.column("vatra_id"),key).maybeSingle();
    if(typeof query.abortSignal==="function")query=query.abortSignal(controller.signal);
    return query;
   },{signal:controller.signal});
   if(controller.signal.aborted||state.generation!==generation||error)return null;
   const record=data?{last_seen_at:data.last_seen_at,form:data.form,device_type:["desktop","mobile","tablet"].includes(data.device_type)?data.device_type:null}:null;
   if(state.entries.get(key)===entry){
    state.entries.delete(key);
    state.entries.set(key,{value:record,expires:Date.now()+
     (record?PRESENCE_READ_TTL_MS:PRESENCE_MISSING_TTL_MS)});

   }
   return record?{...record}:null;
  }catch(_){return null;}
  finally{

   if(state.entries.get(key)===entry)state.entries.delete(key);
  }
 })();
 entry.pending=request;
 state.entries.set(key,entry);
 while(state.entries.size>PRESENCE_CACHE_MAX){
  const oldest=[...state.entries].find(([,candidate])=>!candidate.pending)?.[0]??state.entries.keys().next().value;
  const expired=state.entries.get(oldest);
  expired.controller?.abort();
  state.entries.delete(oldest);
 }
 return request;
}
function plural(n,one,few,many){
 const last=n%100,tail=n%10;
 return n+" "+(tail===1&&last!==11?one:tail>=2&&tail<=4&&(last<12||last>14)?few:many);
}
function relative(value,english=false,now=Date.now()){
 const date=value instanceof Date?value:new Date(value);
 if(!Number.isFinite(date.getTime()))return "";
 const ms=Math.max(0,now-date.getTime());
 if(ms<300000)return english?"just now":"щойно";
 const minutes=Math.floor(ms/300000)*5;
 if(ms<3600000)return english?minutes+" minutes ago":plural(minutes,"хвилину","хвилини","хвилин")+" тому";
 const hours=Math.floor(ms/3600000);
 if(ms<86400000)return english?hours+" hour"+(hours===1?"":"s")+" ago":plural(hours,"годину","години","годин")+" тому";
 const days=Math.floor(ms/86400000);
 if(ms<2592000000)return english?days+" day"+(days===1?"":"s")+" ago":plural(days,"день","дні","днів")+" тому";
 const months=Math.floor(ms/2592000000);
 if(ms<31536000000)return english?months+" month"+(months===1?"":"s")+" ago":plural(months,"місяць","місяці","місяців")+" тому";
 const years=Math.floor(ms/31536000000);
 return english?years+" year"+(years===1?"":"s")+" ago":plural(years,"рік","роки","років")+" тому";
}
function format(record,english=false){
 const date=record?.last_seen_at?new Date(record.last_seen_at):null;
 if(!date||!Number.isFinite(date.getTime()))return {online:false,text:"",date:null};
 const elapsed=Date.now()-date.getTime();
 const online=elapsed>=-30000&&elapsed<=activeWindow;
 if(online)return {online:true,text:"",date};
 const ago=relative(date,english);
 const verb=record.form==="masculine"?"Заходив":record.form==="feminine"?"Заходила":null;
 return {online:false,text:english?"Last seen "+ago:verb?verb+" "+ago:"Остання активність: "+ago,date};
}

function appendDevice(target,device,english=false){
 if(!target||!["desktop","mobile","tablet"].includes(device))return;
 const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");
 svg.setAttribute("class","vatra-presence-device-icon-001");svg.setAttribute("viewBox","0 0 24 24");
 svg.setAttribute("width","16");svg.setAttribute("height","16");svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.9");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");
 svg.setAttribute("role","img");
 const labels={desktop:["Комп’ютер","Computer"],mobile:["Мобільний пристрій","Mobile device"],tablet:["Планшет","Tablet"]};
 const [uk,en]=labels[device],locale=window.VATRA_LANGUAGE?.locale||document.documentElement.lang;
 const label=english||locale==="en"?en:locale==="uk"?uk:window.VATRA_LANGUAGE?.translate?.(uk)||uk;
 svg.style.verticalAlign="middle";svg.style.flexShrink="0";svg.style.display="inline-block";svg.style.marginInlineStart="8px";
 svg.setAttribute("aria-label",label);
 const tooltipText=()=>{const lang=window.VATRA_LANGUAGE?.locale||document.documentElement.lang;return lang==="en"?en:lang==="uk"?uk:window.VATRA_LANGUAGE?.translate?.(uk)||uk;};
 window.VATRA_TOOLTIP?.bind(svg,tooltipText);
 const rect=document.createElementNS(ns,"rect"),detail=document.createElementNS(ns,"path");
 const geometry={
  desktop:{x:2.5,y:3.5,width:19,height:13,rx:2,d:"M12 16.5v4m-4 0h8"},
  mobile:{x:6.5,y:2.5,width:11,height:19,rx:2.2,d:"M11 18h2"},
  tablet:{x:4,y:2.5,width:16,height:19,rx:2.2,d:"M11 18h2"}
 }[device];
 for(const key of ["x","y","width","height","rx"])rect.setAttribute(key,String(geometry[key]));
 detail.setAttribute("d",geometry.d);
 svg.append(rect,detail);
 target.append(svg);
}
window.VATRA_PRESENCE={start,load,format,grammar,relative,deviceType,appendDevice};
})();
