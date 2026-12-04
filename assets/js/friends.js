
(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
const root=new URL("../../",document.currentScript?.src||"assets/js/friends.js");
const q=s=>document.querySelector(s);
const language=()=>window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk";
const t=(uk,english)=>{
 const locale=language();
 if(locale==="uk")return uk;
 const translated=window.VATRA_LANGUAGE?.translate?.(uk);
 return typeof translated==="string"&&translated!==uk?translated:
  locale==="en"?english:uk;
};
const validId=id=>/^[1-9][0-9]{0,18}$/.test(String(id??""));
const make=(tag,cls,label)=>{
 const node=document.createElement(tag);node.className=cls;
 if(label!==undefined)node.textContent=label;return node;
};
let client=null,ownId=null,targetId=null,rows=[],names=new Map(),photos=new Map(),accountStates=new Map();
let current="accepted",search="",busy=false,me=true,targetName="",ownRelations=new Map();
let presence=new Map(),presenceBusy=false,presenceAvailable=false,listRestricted=false,blockedNames=new Map();
let presenceController=null,presenceSignature=null,presenceStopped=false,presenceSuspended=false,syncFriendPresence=()=>{};
const FRIEND_PRESENCE_INTERVAL=90000;
async function restrictedNames(client,ids){
 const keys=[...new Set(ids.map(String).filter(validId))],names=new Map();
 for(let i=0;i<keys.length;i+=100){
  const batch=keys.slice(i,i+100),allowed=new Set(batch);
  try{
   const {data,error}=await client.rpc("restricted_member-names",{member_ids:batch});
   if(!error&&Array.isArray(data))for(const row of data){
    const id=String(row.member_id),name=String(row.display_name||"").trim();
    if(allowed.has(id)&&name)names.set(id,name.slice(0,100));
   }
  }catch(_){}
 }
 return names;
}

function stateFor(item){
 if(item.status==="accepted")return "accepted";
 if(String(item.recipient_id)===String(targetId))return "incoming";
 return "outgoing";
}
function counterpart(item){
 return String(item.requester_id)===String(targetId)?
  String(item.recipient_id):String(item.requester_id);
}
async function data(){
 let query=client.from("friendships").select("id,requester_id,recipient_id,status,created_at").or("requester_id.eq."+targetId+",recipient_id.eq."+targetId);
 if(!me)query=query.eq("status","accepted");
 const [result,own]=await Promise.all([
  query.order("created_at",{ascending:false}).limit(350),
  me?Promise.resolve(null):client.from("friendships").select("requester_id,recipient_id,status").or("requester_id.eq."+ownId+",recipient_id.eq."+ownId).limit(350)
 ]);
 if(result.error)throw result.error;
 if(own?.error)throw own.error;
 rows=result.data||[];
 if(own)ownRelations=new Map((own.data||[]).map(x=>[String(String(x.requester_id)===ownId?x.recipient_id:x.requester_id),x.status]));
 const ids=[...new Set(rows.map(counterpart).filter(validId))];

 const batches=[];
 for(let i=0;i<ids.length;i+=100)batches.push(ids.slice(i,i+100));
 const [profiles,media,states]=await Promise.all([
  Promise.allSettled(batches.map(batch=>
   window.VATRA_PUBLIC_NAMES?.get?.(client,batch)||
   window.COLUMN_CONTRACT.run(client,"public_profiles",fields=>client.from("public_profiles").select(fields.select("vatra_id,display_name")).in(fields.column("vatra_id"),batch)))),
  Promise.allSettled(batches.map(batch=>
   window.VATRA_AVATAR?.paths?.(client,batch)||
   window.COLUMN_CONTRACT.run(client,"profile_media",fields=>client.from("profile_media").select(fields.select("vatra_id,avatar_path")).in(fields.column("vatra_id"),batch)))),
  Promise.allSettled(batches.map(batch=>
   window.VATRA_AVATAR?.states?.(client,batch)||Promise.resolve(new Map())))
 ]);
 accountStates=new Map();names=new Map();photos=new Map();blockedNames=new Map();
 for(const result of states)if(result.status==="fulfilled")
  for(const [id,state] of result.value)accountStates.set(String(id),state);
 blockedNames=await restrictedNames(client,ids.filter(id=>accountStates.get(id)==="blocked"));
 for(const result of profiles)if(result.status==="fulfilled"&&!result.value.error)
  for(const profile of result.value.data||[])
   names.set(String(profile.vatra_id),String(profile.display_name||"").trim().slice(0,100));
 for(const result of media)if(result.status==="fulfilled"&&!result.value.error)
  for(const entry of result.value.data||[]){
   const id=String(entry.vatra_id),path=entry.avatar_path;
   if(accountStates.has(id)||typeof path!=="string"||!path.startsWith(id+"/avatar/"))continue;
   try{
    const url=client.storage.from("avatars").getPublicUrl(path)?.data?.publicUrl;
    const parsed=new URL(url);
    if(parsed.protocol==="https:"&&parsed.hostname==="cxrcycxrlkufozomsxcs.supabase.co")
     photos.set(id,parsed.href);
   }catch(_){}
  }
}
function presenceIds(){
 return [...new Set(rows.filter(item=>stateFor(item)==="accepted").map(counterpart).filter(id=>validId(id)&&!accountStates.has(id)))];
}
function presenceReadable(){
 return !presenceStopped&&!presenceSuspended&&!document.hidden&&window.navigator?.onLine!==false;
}
function presenceDisplayKey(records,available,ids){
 const format=window.VATRA_PRESENCE?.format;
 return JSON.stringify([available,ids.map(id=>{
  const row=records.get(id),view=format?.(row,language()==="en");
  return [id,!!view?.online,view?.text||"",view?.date?row?.device_type||null:null];
 })]);
}
function publishPresence(next,available,ids){
 const signature=presenceDisplayKey(next,available,ids),changed=signature!==presenceSignature;
 presence=next;presenceAvailable=available;presenceSignature=signature;
 return changed;
}
async function refreshPresence(){
 if(presenceBusy||!client||!presenceReadable())return false;
 presenceBusy=true;
 const controller=new AbortController(),signal=controller.signal;
 presenceController=controller;
 const ids=presenceIds(),next=new Map();
 try{
  for(let i=0;i<ids.length;i+=100){
   if(signal.aborted||!presenceReadable())return false;
   const batch=ids.slice(i,i+100),allowed=new Set(batch);
   const {data,error}=await window.COLUMN_CONTRACT.run(client,"profile_presence",(fields,requestSignal)=>{
    const request=client.from("profile_presence").select(fields.select("vatra_id,last_seen_at,form,device_type")).in(fields.column("vatra_id"),batch);
    return requestSignal&&typeof request.abortSignal==="function"?request.abortSignal(requestSignal):request;
   },{signal,timeoutMs:12000});
   if(signal.aborted||!presenceReadable())return false;
   if(error)throw error;
   for(const entry of data||[])if(allowed.has(String(entry.vatra_id)))next.set(String(entry.vatra_id),entry);
  }
  if(signal.aborted||!presenceReadable())return false;
  return publishPresence(next,true,ids);
 }catch(_){
  if(signal.aborted||!presenceReadable())return false;
  return publishPresence(new Map(),false,ids);
 }finally{
  if(presenceController===controller){presenceController=null;presenceBusy=false;}
 }
}
function bindFriendPresence(viewerId){
 const lifecycle=new AbortController(),signal=lifecycle.signal;
 let timer=null,authSubscription=null;
 const pause=()=>{
  if(timer!==null){clearInterval(timer);timer=null;}
  presenceController?.abort();
 };
 const refresh=async()=>{if(await refreshPresence()&&presenceReadable())render();};
 const resume=()=>{
  if(!presenceReadable()||timer!==null)return;
  if(presenceIds().length)timer=setInterval(()=>void refresh(),FRIEND_PRESENCE_INTERVAL);
  void refresh();
 };
 const stop=()=>{
  if(presenceStopped)return;
  presenceStopped=true;pause();lifecycle.abort();
  try{authSubscription?.unsubscribe?.();}catch(_){}
  presence=new Map();presenceAvailable=false;presenceSignature=null;
 };
 document.addEventListener("visibilitychange",()=>{if(presenceReadable())resume();else pause();},{signal});
 window.addEventListener("offline",pause,{signal});
 window.addEventListener("online",resume,{signal});
 window.addEventListener("pagehide",event=>{
  presenceSuspended=true;pause();if(!event.persisted)stop();
 },{signal});
 window.addEventListener("pageshow",()=>{presenceSuspended=false;resume();},{signal});
 try{
  authSubscription=client.auth?.onAuthStateChange?.((event,session)=>{
   if(event==="SIGNED_OUT"||(session?.user?.id&&session.user.id!==viewerId))stop();
  })?.data?.subscription||null;
 }catch(_){}
 if(presenceStopped){try{authSubscription?.unsubscribe?.();}catch(_){}return;}
 syncFriendPresence=()=>{
  if(!presenceReadable()||!presenceIds().length){pause();return;}
  if(timer===null)timer=setInterval(()=>void refresh(),FRIEND_PRESENCE_INTERVAL);
 };
 syncFriendPresence();
}
function online(id){return !accountStates.has(id)&&Boolean(window.VATRA_PRESENCE?.format(presence.get(id)).online);}
function actionButton(label,cls,callback){
 const button=make("button",cls,label);button.type="button";
 button.addEventListener("click",async()=>{
  if(busy)return;busy=true;button.disabled=true;
  let persisted=false;
  try{
   await callback();persisted=true;
   await data();await refreshPresence();render();syncFriendPresence();
  }catch(_){
   const empty=q("#friends-empty");

   empty.textContent=persisted?
    t("Дію виконано, але список не оновився. Оновіть сторінку.",
     "Action completed, but the list could not refresh. Reload the page."):
    t("Не вдалося виконати дію.","Could not complete the action.");
   empty.hidden=false;
  }finally{busy=false;button.disabled=false;}
 });
 return button;
}
async function removeRow(item){
 if(!me)return;
 const {data,error}=await client.from("friendships").delete()
  .eq("id",item.id).or("requester_id.eq."+ownId+",recipient_id.eq."+ownId)
  .select("id").maybeSingle();

 if(error||String(data?.id)!==String(item.id))
  throw error||Error("Friendship was not removed");
}
async function accept(item){
 if(!me||String(item.recipient_id)!==ownId)return;
 const {data,error}=await client.from("friendships")
  .update({status:"accepted"}).eq("id",item.id).eq("recipient_id",ownId)
  .eq("status","pending").select("id");
 if(error||!data?.length)throw error||Error("Request is no longer available");
}
function person(item,index){
 const id=counterpart(item),state=accountStates.get(id);
 const name=state==="deleted"?t("Акаунт видалено","Account deleted"):
  state==="blocked"?t("Акаунт заблоковано","Account blocked"):
  names.get(id)||t("Користувач VATRA","VATRA user");
 const article=make("article","vatra-friends-person ui-vatra-friends-person-"+index);
 if(state==="blocked"){
  const avatar=make("span","vatra-friends-portrait vatra-friends-portrait-"+index);
  avatar.setAttribute("role","img");avatar.setAttribute("aria-label",t("Акаунт заблоковано","Account blocked"));
  window.VATRA_AVATAR?.fallback(avatar,"blocked");article.append(avatar);
  const restrictedName=blockedNames.get(id);
  if(restrictedName){avatar.setAttribute("aria-hidden","true");const details=make("div","vatra-friends-details ui-restricted-friend-details-001"),link=make("a","vatra-friends-name-"+index,restrictedName);link.href=new URL("id"+id,root).href;details.append(link);article.append(details);}
  return article;
 }
 const avatar=make("a","vatra-friends-portrait vatra-friends-portrait-"+index);
 avatar.href=new URL("id"+id,root).href;avatar.setAttribute("aria-label",name);
 window.VATRA_AVATAR?.fallback(avatar,state||"default");
 if(!state)window.VATRA_AVATAR?.trackStory?.(client,avatar,id);
 const photo=state?null:photos.get(id);
 if(photo){
  const image=new Image();
  image.onload=()=>{
   if(!avatar.isConnected)return;
   window.VATRA_AVATAR?.clearFallback(avatar);
   avatar.style.backgroundImage="url("+JSON.stringify(photo)+")";avatar.classList.add("has-photo");
  };image.src=photo;
 }
 if(online(id)){const dot=make("span","ui-vatra-friends-online-dot-"+index);dot.setAttribute("aria-label",t("Онлайн","Online"));avatar.append(dot);}
 const details=make("div","vatra-friends-details ui-vatra-friends-details-"+index);
 const profile=make("a","vatra-friends-name-"+index,name);
 profile.href=new URL("id"+id,root).href;
 if(!state)void window.VATRA_VERIFIED?.attach(client,profile,id);
 const secondary=make("span","vatra-friends-subtitle-"+index,
  stateFor(item)==="accepted"?(online(id)?t("Онлайн","Online"):(window.VATRA_PRESENCE?.format(presence.get(id),language()==="en").text||t("Друг у VATRA","VATRA friend"))):
  stateFor(item)==="incoming"?t("Хоче додатися до друзів","Wants to add you"):
  t("Запит надіслано","Request sent"));
 if(!state&&presenceAvailable&&stateFor(item)==="accepted"&&window.VATRA_PRESENCE?.format(presence.get(id)).date)window.VATRA_PRESENCE.appendDevice(secondary,presence.get(id)?.device_type,language()==="en");
 details.append(profile,secondary);
 const actions=make("div","vatra-friends-person-actions ui-vatra-friends-person-actions-"+index);
 if(me&&stateFor(item)==="incoming"){
  actions.append(actionButton(t("Прийняти","Accept"),
   "vatra-friends-accept-"+index,()=>accept(item)));
 }
 if(!me&&!state&&id!==ownId){
  const relation=ownRelations.get(id);
  if(!relation)actions.append(actionButton(t("Додати в друзі","Add friend"),"vatra-friends-accept-"+index,async()=>{const r=await client.from("friendships").insert({requester_id:ownId,recipient_id:id}).select("id").maybeSingle();if(r.error||!r.data?.id)throw Error("Request failed");}));
  else actions.append(make("span","vatra-friends-relation-001",relation==="accepted"?t("У друзях","Friends"):t("Запит","Request")));
 }
 if(me){
  const label=stateFor(item)==="accepted"?t("Видалити з друзів","Remove friend"):
   stateFor(item)==="incoming"?t("Відхилити","Decline"):t("Скасувати запит","Cancel request");
  actions.append(actionButton(label,"vatra-friends-remove-"+index,()=>removeRow(item)));
 }
 article.append(avatar,details,actions);
 return article;
}
function switchTo(mode){
 if(listRestricted)return;
 if(!["accepted","online","incoming","outgoing"].includes(mode))return;
 if(!me&&!["accepted","online"].includes(mode))return;
 current=mode;
 for(const tab of document.querySelectorAll("[data-friends-tab]")){
  const active=tab.dataset.friendsTab===mode;
  tab.classList.toggle("is-active",active);tab.setAttribute("aria-pressed",String(active));
 }
 const searchBox=q("#friends-search");
 if(searchBox){searchBox.placeholder=mode==="incoming"?t("Пошук у вхідних запитах","Search received requests"):mode==="outgoing"?t("Пошук у вихідних запитах","Search sent requests"):t("Пошук серед друзів","Search friends");searchBox.setAttribute("aria-label",searchBox.placeholder);}
 render();
}
function render(){
 if(listRestricted)return;
 const list=q("#friends-list"),empty=q("#friends-empty");
 list.replaceChildren();empty.hidden=true;list.setAttribute("aria-busy","true");
 const visible=rows.filter(item=>current==="online"?stateFor(item)==="accepted"&&online(counterpart(item)):stateFor(item)===current).filter(item=>{
  const id=counterpart(item),name=names.get(id)||"";
  if(accountStates.get(id)==="blocked")return !search;
  return !search||id.includes(search)||name.toLocaleLowerCase().includes(search);
 });
 for(const item of visible)list.append(person(item,list.children.length+1));
 if(!visible.length){
  empty.textContent=search?t("За запитом нічого не знайдено.","No matches for your search."):
   current==="online"?(!presenceAvailable?t("Статус онлайн тимчасово недоступний.","Online status is temporarily unavailable."):t("Наразі немає друзів онлайн.","No friends online right now.")):
   current==="accepted"?t("Друзів поки немає.","No friends yet."):
   current==="incoming"?t("Немає нових запитів у друзі.","No new friend requests."):
   t("Немає надісланих запитів.","No sent requests.");
  empty.hidden=false;
 }
 const heading=q("#friends-heading");if(heading)
  heading.textContent=me?t("Друзі","Friends"):t("Друзі: ","Friends: ")+targetName;
 for(const tab of document.querySelectorAll("[data-friends-tab]")){
  const mode=tab.dataset.friendsTab;
  const count=rows.filter(item=>mode==="online"?stateFor(item)==="accepted"&&online(counterpart(item)):stateFor(item)===mode).length;
  const label=tab.querySelector(".vatra-friends-tab-label-"+mode),counter=tab.querySelector(".vatra-friends-tab-count-"+mode);
  if(label)label.textContent=t(label.dataset.socialUk,label.dataset.socialEn);
  if(counter)counter.textContent=mode==="online"&&!presenceAvailable?"—":String(count);
 }
 list.setAttribute("aria-busy","false");
}
async function boot(){
 if(document.body?.dataset.page!=="friends")return;
 if(!window.supabase?.createClient)return;
 client=window.supabase.createClient("https://cxrcycxrlkufozomsxcs.supabase.co",
  "sb_publishable_oKypZDxi8PP1oxSylfh5wQ_H6HxeM-i",
  {auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,flowType:"pkce"}});
 try{
  const [{data:auth,error:authError}]=await Promise.all([client.auth.getUser(),window.VATRA_LANGUAGE?.ready]);
  if(authError||!auth?.user?.id||!auth.user.email_confirmed_at){location.replace(root.href);return;}
  const user=auth.user;
  const account=await window.COLUMN_CONTRACT.run(client,"accounts",fields=>client.from("accounts").select(fields.select("vatra_id")).eq("user_id",user.id).maybeSingle());
  if(account.error||!validId(account.data?.vatra_id))throw Error("Missing member ID");
  ownId=String(account.data.vatra_id);
  window.VATRA_PUBLIC_NAMES?.bindViewer?.(client,user.id);
  const target=new URLSearchParams(location.search).get("member");
  targetId=validId(target)?target:ownId;
  me=targetId===ownId;
  const name=String(user.user_metadata?.first_name||user.user_metadata?.full_name||"VATRA").trim();
  window.VATRA_AVATAR?.setHeader({client,email:user.email,name:name.split(/\s+/)[0].slice(0,28),fullName:([user.user_metadata?.first_name,user.user_metadata?.last_name].filter(v=>typeof v==="string"&&v.trim()).map(v=>v.trim()).join(" ")||String(user.user_metadata?.full_name||"").trim()),
   initials:name.slice(0,1).toLocaleUpperCase(),id:ownId});
  window.VATRA_AVATAR?.applyRemembered(q("#feed-header-avatar"),user.email);
  for(const el of document.querySelectorAll("[data-social-uk]"))
   el.textContent=t(el.dataset.socialUk,el.dataset.socialEn);
  for(const a of document.querySelectorAll('a[href="profile"]'))
   a.href=new URL("id"+ownId,root).href;
  q("#feed-logout")?.addEventListener("click",async()=>{
   await client.auth.signOut({scope:"local"});
   window.VATRA_AVATAR?.clearHeader();location.replace(root.href);
  });
  q("#feed-search-form")?.addEventListener("submit",event=>{
   event.preventDefault();const term=q("#feed-search-input")?.value.trim()||"";
   location.assign(new URL("feed"+(term?"?q="+encodeURIComponent(term):""),root).href);
  });
  if(!me){
   for(const el of document.querySelectorAll("[data-friends-tab]"))el.hidden=["incoming","outgoing"].includes(el.dataset.friendsTab);
   const identity=await (window.VATRA_PUBLIC_NAMES?.get?.(client,[targetId])||window.COLUMN_CONTRACT.run(client,"public_profiles",fields=>client.from("public_profiles").select(fields.select("vatra_id,display_name")).eq(fields.column("vatra_id"),targetId)));
   targetName=identity.data?.[0]?.display_name||t("Користувач VATRA","VATRA user");
   const heading=q("#friends-heading");heading.removeAttribute("data-social-uk");heading.removeAttribute("data-social-en");heading.textContent=t("Друзі: ","Friends: ")+targetName;
   const back=make("a","vatra-friends-owner-link-001",t("До профілю","Back to profile"));back.href=new URL("id"+targetId,root).href;heading.after(back);
  }
  q("#feed-app").hidden=false;q("#feed-loading").hidden=true;
  document.body.dataset.authReady="true";document.body.classList.remove("vatra-shell-pending");
  window.VATRA_NOTIFICATIONS?.start(client,ownId);
  void window.VATRA_PRESENCE?.start(client,ownId,user.user_metadata?.gender);
  for(const btn of document.querySelectorAll("[data-friends-tab]"))
   btn.addEventListener("click",()=>switchTo(btn.dataset.friendsTab));

  q("#friends-search")?.addEventListener("input",event=>{
   search=String(event.target.value||"").trim().slice(0,100).toLocaleLowerCase();render();
  });
  const findPeople=event=>{
   const input=q("#feed-search-input");
   if(input){event.preventDefault();input.focus();input.select();}
  };
  q("#friends-find")?.addEventListener("click",findPeople);
  if(!me){
   const [pref,blocked]=await Promise.all([window.COLUMN_CONTRACT.run(client,"profile_preferences",fields=>client.from("profile_preferences").select("profile_visibility").eq(fields.column("vatra_id"),targetId).maybeSingle()),window.COLUMN_CONTRACT.run(client,"member_blocks",fields=>{const blocker=fields.column("blocker_vatra_id"),blocked=fields.column("blocked_vatra_id");return client.from("member_blocks").select(fields.select("blocker_vatra_id,blocked_vatra_id")).or("and("+blocker+".eq."+ownId+","+blocked+".eq."+targetId+"),and("+blocker+".eq."+targetId+","+blocked+".eq."+ownId+")").limit(2);})]);
   if(pref.error||blocked.error||(blocked.data||[]).length>0||pref.data?.profile_visibility==="friends"){
    listRestricted=true;
    for(const tab of document.querySelectorAll("[data-friends-tab]"))tab.disabled=true;
    const empty=q("#friends-empty");empty.textContent=t("Список друзів цього профілю закритий.","This profile's friends list is private.");empty.hidden=false;q("#friends-list").setAttribute("aria-busy","false");q("#friends-search").disabled=true;return;
   }
  }
  try{await data();render();bindFriendPresence(user.id);if(await refreshPresence()&&presenceReadable())render();
  }
  catch(_){
   const empty=q("#friends-empty");
   empty.textContent=t("Не вдалося завантажити друзів.","Could not load friends.");
   empty.hidden=false;q("#friends-list").setAttribute("aria-busy","false");
  }
 }catch(_){
  q("#feed-loading").textContent=t("Не вдалося відкрити друзів. Оновіть сторінку.","Could not open friends. Refresh.");
 }
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot,{once:true});else void boot();
})();
