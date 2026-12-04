(()=>{
 "use strict";
 if(window.VATRA_HOST_ALLOWED===false)return;
 const PROJECT_URL="https://cxrcycxrlkufozomsxcs.supabase.co";
 const PUBLIC_KEY="sb_publishable_oKypZDxi8PP1oxSylfh5wQ_H6HxeM-i";
 const q=selector=>document.querySelector(selector);
 const activeLocale=window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk";
 const english=activeLocale==="en";
 const dateLocales={uk:"uk-UA",en:"en-US",pl:"pl-PL",de:"de-DE",fr:"fr-FR",it:"it-IT",ka:"ka-GE",bg:"bg-BG"};
 const locale=dateLocales[activeLocale]||"uk-UA";
 const t=(uk,en)=>{
  if(activeLocale==="uk")return uk;
  const translated=window.VATRA_LANGUAGE?.translate?.(uk);
  return typeof translated==="string"&&translated!==uk?translated:(english?en:uk);
 };
 const PAGE_SIZE=12,POST_LIMIT=20000;
 const localizeSocial=()=>{
  for(const element of document.querySelectorAll("[data-social-uk]"))
   element.textContent=t(element.dataset.socialUk,element.dataset.socialEn);
  const brand=document.querySelector(".feed-header-brand");
  if(brand)brand.setAttribute("aria-label",t("VATRA — Стрічка","VATRA — Feed"));
  for(const input of document.querySelectorAll("[data-shell-placeholder-uk]")){
    input.placeholder=t(input.dataset.shellPlaceholderUk,input.dataset.shellPlaceholderEn);
   }
   for(const control of document.querySelectorAll("[data-shell-aria-uk]")){
    const title=t(control.dataset.shellAriaUk,control.dataset.shellAriaEn);
    control.setAttribute("aria-label",title);
    control.removeAttribute("title");
   }
   for(const pair of [
    [".ui-shell-header-notifications-001","Сповіщення — незабаром","Notifications — coming soon"],
    [".ui-shell-header-music-001","Музика — незабаром","Music — coming soon"]]){
    const control=document.querySelector(pair[0]);
    if(control){
     const title=t(pair[1],pair[2]);
     control.setAttribute("aria-label",title);
     control.removeAttribute("title");
    }
   }
   for(const link of document.querySelectorAll(".social-top-link")){
   const label=link.querySelector("[data-social-uk]");
   if(label){
   link.setAttribute("aria-label",label.textContent);
   link.removeAttribute("title");
  }
  }
 };

 let client=null,user=null,vatraId=null,displayName="",loading=false,refreshQueued=false,offset=0,searchTerm="",feedFilter="all";
 let feedRequestVersion=0;
 let feedMetadataController=new AbortController();
 let feedPager=null,feedAuthSubscription=null;
 const feedStartupController=new AbortController();
 function stopFeedStartup(){feedStartupController.abort();const subscription=feedAuthSubscription;feedAuthSubscription=null;subscription?.unsubscribe();}
 window.addEventListener("pagehide",event=>{
  if(!event.persisted){stopFeedStartup();feedRequestVersion++;refreshQueued=false;feedMetadataController.abort();feedPager?.dispose();cancelSubscriptions();clearFeedMetadata();cancelStoryRead();storyPreviewObserver?.disconnect();storyPreviewObserver=null;storyOpenTicket++;globalSearchTicket++;globalSearchController?.abort();}
 });
 let pendingDeleteFlush=Promise.resolve();
 let visibleFeed=[],friends=new Set(),hiddenPostAuthors=new Set(),publicNames=new Map(),followedClubs=new Map();
 const posts=q("#feed-posts"),status=q("#feed-status"),more=q("#feed-more");
 const filterSummary=q("#feed-filter-summary");
 let subscriptionsLoadedAt=0,subscriptionsInflight=null,subscriptionsRetryAt=0,subscriptionsController=null;
 const describeFilter=()=>{
  if(!filterSummary)return;
  filterSummary.textContent=feedFilter==="friends"?
   t("Дописи ваших друзів","Posts from your friends"):
   feedFilter==="communities"?t("Дописи ваших спільнот","Posts from your communities"):
   t("Усі доступні публікації","All accessible posts");
 };
 const deleteDialog=q("#feed-delete-dialog"),deleteConfirm=q("#feed-delete-confirm");
 let pendingDelete=null;
 const validId=x=>/^[1-9][0-9]{0,18}$/.test(String(x));
 const home=new URL("./",location.href);
 function node(tag,cls,value){
  const item=document.createElement(tag);
  if(cls)item.className=cls;
  if(value!==undefined)item.textContent=value;
  return item;
 }
 function message(value,kind="error"){
  status.textContent=value;status.dataset.kind=kind;status.hidden=false;
 }
 function clearMessage(){status.hidden=true;status.textContent="";status.removeAttribute("data-kind");}
 function showErrorAtGate(text){
  const loader=q("#feed-loading");
  if(!loader)return;
  loader.hidden=false;loader.dataset.loadingError="true";loader.setAttribute("role","alert");
  const label=loader.querySelector(".vatra-auth-loading-caption");
  if(label)label.textContent=text;
  if(loader.querySelector(".vatra-auth-loading-retry"))return;
  const retry=node("button","vatra-auth-loading-retry vatra-feed-gate-retry-001",t("Повторити","Retry"));
  retry.type="button";retry.addEventListener("click",()=>location.reload());
  loader.querySelector(".vatra-auth-loading-content")?.append(retry);
 }
 function initials(name){
  const words=String(name||"").split(/\s+/).filter(Boolean);
  return (words.length>1?Array.from(words[0])[0]+Array.from(words[words.length-1])[0]:
   Array.from(words[0]||"V")[0]||"V").toLocaleUpperCase(locale);
 }
 function postedTime(value){
  const date=new Date(value);
  if(Number.isNaN(date.getTime()))return "";
  return window.VATRA_PRESENCE?.relative?.(date,english)||
   new Intl.DateTimeFormat(locale,{day:"numeric",month:"short",year:"numeric"}).format(date);
 }
 const mediaAvatars=new Map(),avatarChecks=new Map(),avatarStates=new Map();
 let metadataEpoch=0,metadataInvalidated=false;
 function rememberFeedMetadata(cache,key,value,limit=512){
  cache.delete(key);cache.set(key,value);
  while(cache.size>limit)cache.delete(cache.keys().next().value);
 }
 function clearFeedMetadata(){
  metadataEpoch++;metadataInvalidated=true;
  publicNames.clear();mediaAvatars.clear();avatarChecks.clear();avatarStates.clear();
 }
 function checkFeedAvatar(url,{ImageClass=Image,startTimer=setTimeout,stopTimer=clearTimeout}={}){
  return new Promise(resolve=>{
   const image=new ImageClass();let timer,done=false;
   const finish=result=>{if(done)return;done=true;stopTimer(timer);image.onload=null;image.onerror=null;resolve(result);};
   image.onload=()=>finish(image.naturalWidth>0);
   image.onerror=()=>finish(false);
   timer=startTimer(()=>finish(null),8000);
   try{image.src=url;}catch(_){finish(false);}
  });
 }
 const avatarURL=id=>{
  const path=mediaAvatars.get(String(id));
  if(typeof path!=="string"||!path.startsWith(String(id)+"/avatar/"))return null;
  try{
   const value=client.storage.from("avatars").getPublicUrl(path)?.data?.publicUrl;
   if(!value)return null;
   const url=new URL(value);
   return url.protocol==="https:"&&url.hostname==="cxrcycxrlkufozomsxcs.supabase.co"?value:null;
  }catch(_){return null;}
 };
 const applyAvatar=(element,id)=>{
  if(!element||metadataInvalidated)return;
  const epoch=metadataEpoch,key=String(id),state=avatarStates.get(key),url=state?null:avatarURL(id);
  element.dataset.vatraAvatarUrl=url||"";
  if(!url){
   window.VATRA_AVATAR?.fallback(element,state||"default");
   return;
  }
  window.VATRA_AVATAR?.clearFallback(element);
  let check=avatarChecks.get(url);
  if(!check){
   check=checkFeedAvatar(url);
   rememberFeedMetadata(avatarChecks,url,check,256);
  }
  void check.then(valid=>{
   if(epoch!==metadataEpoch||metadataInvalidated)return;
   if(valid!==true&&avatarChecks.get(url)===check)avatarChecks.delete(url);
   if(!element.isConnected||element.dataset.vatraAvatarUrl!==url||avatarStates.has(key)||avatarURL(key)!==url)return;
   if(valid===null)return; // Slow transport is not proof of a missing avatar.
   if(!valid){
    if(avatarURL(key)===url){
     mediaAvatars.delete(key);
     window.VATRA_AVATAR?.invalidatePath?.(client,key);
    }
    window.VATRA_AVATAR?.fallback(element,"default");
    if(key===vatraId)window.VATRA_AVATAR?.cache(user?.email,null);
    return;
   }
   window.VATRA_AVATAR?.clearFallback(element);
   element.style.backgroundImage="url("+JSON.stringify(url)+")";
   element.classList.add("has-photo");
   element.textContent="";
  });
 };
 async function loadAvatars(ids){
  const lookup=[...new Set(ids.map(String).filter(validId))].slice(0,100);
  if(!lookup.length||metadataInvalidated)return;
  const epoch=metadataEpoch,allowed=new Set(lookup);
  try{
   const [stateResult,pathResult]=await Promise.allSettled([
    window.VATRA_AVATAR?.states(client,lookup,{strict:true})||Promise.reject(Error("Account state service unavailable")),
    window.VATRA_AVATAR?.paths?.(client,lookup)||
     window.COLUMN_CONTRACT.run(client,"profile_media",fields=>client.from("profile_media").select(fields.select("vatra_id,avatar_path")).in(fields.column("vatra_id"),lookup))
   ]);
   if(epoch!==metadataEpoch||metadataInvalidated)return;
   if(stateResult.status==="rejected")throw stateResult.reason;
   const states=stateResult.value;
   for(const id of lookup){
    avatarStates.delete(id);
    if(states.has(id)){
     rememberFeedMetadata(avatarStates,id,states.get(id));
     mediaAvatars.delete(id);publicNames.delete(id);
    }
   }
   if(pathResult.status==="rejected")throw pathResult.reason;
   const {data,error}=pathResult.value;
   if(error)throw error;
   for(const id of lookup)mediaAvatars.delete(id);
   for(const row of data||[])if(allowed.has(String(row.vatra_id))&&row.avatar_path&&!avatarStates.has(String(row.vatra_id)))
    rememberFeedMetadata(mediaAvatars,String(row.vatra_id),row.avatar_path);
   if(vatraId&&lookup.includes(vatraId)){
    const mine=(data||[]).find(row=>String(row.vatra_id)===vatraId);
    window.VATRA_AVATAR?.fromPath(client,user?.email,vatraId,avatarStates.has(vatraId)?null:mine?.avatar_path||null);
   }
   applyAvatar(q("#feed-header-avatar"),vatraId);
  }catch(_){ }
 }
 const memberName=id=>{
  const state=avatarStates.get(String(id));
  if(state==="deleted")return t("Акаунт видалено","Account deleted");
  if(state==="blocked")return t("Акаунт заблоковано","Account blocked");
  return publicNames.get(String(id))||
   (String(id)===vatraId?displayName:t("Користувач VATRA","VATRA user"));
 };
 async function loadPublicNames(ids){
  const needed=[...new Set(ids.map(String).filter(validId))].filter(id=>!avatarStates.has(id));
  if(!needed.length||metadataInvalidated)return;
  const epoch=metadataEpoch,allowed=new Set(needed.slice(0,100));
  try{
   const {data,error}=await (window.VATRA_PUBLIC_NAMES?.get(client,needed.slice(0,100))||
    window.COLUMN_CONTRACT.run(client,"public_profiles",fields=>client.from("public_profiles").select(fields.select("vatra_id,display_name")).in(fields.column("vatra_id"),needed.slice(0,100))));
   if(epoch!==metadataEpoch||metadataInvalidated)return;
   if(error)throw error;
   if(!Array.isArray(data))return;
   for(const id of allowed)publicNames.delete(id);
   for(const profile of data)if(allowed.has(String(profile?.vatra_id))&&!avatarStates.has(String(profile.vatra_id))&&typeof profile.display_name==="string")rememberFeedMetadata(publicNames,String(profile.vatra_id),profile.display_name);
  }catch(_){ }
 }
 async function loadSubscriptions(signal){
  const viewerId=vatraId,viewerClient=client;
  const isCurrent=()=>!signal?.aborted&&viewerId===vatraId&&viewerClient===client;
  if(!validId(viewerId)){
   friends=new Set();hiddenPostAuthors=new Set();followedClubs=new Map();
   return false;
  }
  if(!isCurrent())return false;
  if(!friends.size)friends.add(viewerId);
  const read=query=>signal&&typeof query?.abortSignal==="function"?query.abortSignal(signal):query;
  const hasRows=result=>result.status==="fulfilled"&&!result.value?.error&&Array.isArray(result.value?.data);
  const [connections,subscriptions]=await Promise.allSettled([
   (async()=>read(viewerClient.from("friendships").select("requester_id,recipient_id,status")
    .or("requester_id.eq."+viewerId+",recipient_id.eq."+viewerId).eq("status","accepted").limit(500)))(),
   (async()=>window.COLUMN_CONTRACT.run(viewerClient,"community_follows",fields=>read(viewerClient.from("community_follows")
    .select("club_id").eq(fields.column("member_vatra_id"),viewerId).limit(500)),{signal}))()
  ]);
  if(!isCurrent()||!hasRows(connections)||!hasRows(subscriptions))return false;
  const nextFriends=new Set([viewerId]),nextClubs=new Map(),nextHidden=new Set();
  for(const item of connections.value.data){
   const other=String(item.requester_id)===viewerId?String(item.recipient_id):String(item.requester_id);
   if(validId(other))nextFriends.add(other);
  }
  const ids=[...new Set(subscriptions.value.data.map(x=>String(x.club_id)).filter(validId))];
  const authors=[...nextFriends].filter(id=>id!==viewerId);
  const [groups,preferences]=await Promise.allSettled([
   (async()=>ids.length?read(viewerClient.from("communities").select("club_id,name").in("club_id",ids)):{data:[],error:null})(),
   (async()=>authors.length?read(viewerClient.from("member_content_preferences").select("author_vatra_id")
    .eq("viewer_vatra_id",viewerId).eq("hide_posts",true).in("author_vatra_id",authors).limit(500)):{data:[],error:null})()
  ]);
  if(!isCurrent()||!hasRows(groups)||!hasRows(preferences))return false;
  const allowedClubs=new Set(ids);
  for(const group of groups.value.data)if(allowedClubs.has(String(group.club_id)))nextClubs.set(String(group.club_id),group.name);
  for(const row of preferences.value.data){
   const id=String(row.author_vatra_id);if(nextFriends.has(id)&&id!==viewerId)nextHidden.add(id);
  }
  friends=nextFriends;followedClubs=nextClubs;hiddenPostAuthors=nextHidden;
  return true;
 }
 function cancelSubscriptions(){
  subscriptionsController?.abort();subscriptionsController=null;subscriptionsInflight=null;
  subscriptionsLoadedAt=0;subscriptionsRetryAt=0;
  friends=new Set();followedClubs=new Map();hiddenPostAuthors=new Set();
 }
 function ensureSubscriptions(){
  if(subscriptionsInflight)return subscriptionsInflight;
  if(!validId(vatraId)||Date.now()<subscriptionsRetryAt)return Promise.resolve();
  if(subscriptionsLoadedAt&&Date.now()-subscriptionsLoadedAt<60000)return Promise.resolve();
  const controller=new AbortController();
  subscriptionsController=controller;
  const request=feedDeadline(loadSubscriptions(controller.signal),12000,controller).catch(()=>false).then(success=>{
   if(subscriptionsController!==controller)return;
   if(success){subscriptionsLoadedAt=Date.now();subscriptionsRetryAt=0;}
   else subscriptionsRetryAt=Date.now()+15000;
  }).finally(()=>{
   if(subscriptionsController===controller)subscriptionsController=null;
   if(subscriptionsInflight===request)subscriptionsInflight=null;
  });
  subscriptionsInflight=request;
  return request;
 }
 function reportFeedFailure(stage,error){
  console.warn("[VATRA] Feed "+stage,{name:String(error?.name||"Error").slice(0,60),
   code:String(error?.code||"").replace(/[^a-zA-Z0-9_-]/g,"").slice(0,40),status:Number(error?.status)||0,
   message:error instanceof TypeError||error instanceof ReferenceError?String(error.message).slice(0,180):undefined});
 }
 function optionalFeedFeature(stage,run){
  try{const pending=run();if(pending?.catch)void pending.catch(error=>reportFeedFailure(stage,error));}
  catch(error){reportFeedFailure(stage,error);}
 }
 function card(post,engagement){
  const authorId=String(post.author_vatra_id);
  const mine=authorId===vatraId;
  const item=node("article","feed-post-card ui-feed-post-card-001");
  item.dataset.postId=post.id;
  item.dataset.postKind=post.kind;
  const head=node("div","feed-post-header ui-feed-post-header-001");
  const avatar=node("a","feed-avatar feed-post-avatar vatra-feed-post-avatar-001 feed-post-profile-avatar",initials(memberName(authorId)));
  avatar.href=new URL("id"+authorId,home).href;
  applyAvatar(avatar,authorId);
  avatar.dataset.vatraStoryAuthor=authorId;
  paintFeedStoryRing(avatar);
  avatar.setAttribute("aria-label",t("Відкрити профіль VATRA ID ","Open profile VATRA ID ")+authorId);
  const identity=node("div","feed-post-author ui-feed-post-author-001");
  const name=node("a","feed-post-name vatra-feed-post-name-001 feed-post-profile-link",memberName(authorId));
  name.href=new URL("id"+authorId,home).href;
  if(!avatarStates.get(String(authorId)))optionalFeedFeature("badge",()=>window.VATRA_VERIFIED?.attach(client,name,authorId));
  const stamp=node("time","feed-post-date vatra-feed-post-date-001",postedTime(post.created_at));
  stamp.dateTime=post.created_at;
  const meta=node("div","feed-post-meta-row ui-feed-post-meta-row-001");
  meta.append(stamp);optionalFeedFeature("audience",()=>window.VATRA_POST_INTERACTIONS?.appendAudience(meta,post.visibility,post.kind==="group"));
  const originLabel=post.post_origin==="profile_photo_female"?t("Поділилася фотографією профілю","Shared a profile photo"):post.post_origin==="profile_photo_male"?t("Поділився фотографією профілю","Shared a profile photo"):post.post_origin==="profile_photo"?t("Фото профілю","Profile photo"):"";
  if(post.kind==="person"&&originLabel)meta.append(node("span","feed-post-origin-label ui-feed-post-origin-label-001","· "+originLabel));
  identity.append(name,meta);
  if(post.kind==="group"){
   const group=node("a","feed-post-community vatra-feed-post-community-001",
    t("Спільнота: ","Community: ")+(followedClubs.get(String(post.club_id))||t("Спільнота VATRA","VATRA community")));
   group.href=new URL("club"+post.club_id,home).href;identity.append(group);
  }
  head.append(avatar,identity);
  if(mine){
   window.VATRA_POST_INTERACTIONS?.addOwnerMenu(head,{
    source:"feed",client,post,ownId:vatraId,onChange:()=>{invalidateFeedPages(client);void loadPosts(true);},
    onDelete:()=>{
     pendingDelete={id:post.id,kind:post.kind,media_kind:post.media_kind,media_path:post.media_path,media_items:post.media_items,card:item};
     deleteDialog?.showModal();q("#feed-delete-cancel")?.focus();
    },
    onArchive:post.kind==="person"?async()=>{
     const {data,error}=await window.COLUMN_CONTRACT.run(client,"feed_posts",fields=>client.from("feed_posts")
      .update({archived_at:new Date().toISOString(),pinned_at:null}).eq("id",post.id)
      .eq(fields.column("author_vatra_id"),vatraId).select("id").maybeSingle());
     if(error||!data){message(t("Не вдалося архівувати публікацію.","Could not archive post."));return;}
     invalidateFeedPages(client);void loadPosts(true);
    }:null
   });
  }
  item.append(head);
   const articleCard=window.VATRA_POST_INTERACTIONS?.appendArticlePreview?.(item,post,client);
   if(!articleCard&&post.body){
     const body=node("p","feed-post-body vatra-feed-post-body-001",post.body);
     optionalFeedFeature("hashtags",()=>window.VATRA_POST_MEDIA?.linkifyHashtags(body));
     item.append(body);
     optionalFeedFeature("post text",()=>window.VATRA_POST_MEDIA?.collapsibleBody(body));
     window.VATRA_FEATURES?.linkCard?.(item,post.body,location.href,post.link_preview);
    }
   if(!articleCard&&(post.media_items?.length||(post.media_kind&&post.media_path)))optionalFeedFeature("media",()=>window.VATRA_POST_MEDIA?.mount(client,post,item));
   if(post.shared_post_id)optionalFeedFeature("shared preview",()=>window.VATRA_POST_INTERACTIONS?.renderSharedPreview(client,post,item,{defer:true}));
   optionalFeedFeature("interactions",()=>window.VATRA_POST_INTERACTIONS?.mount(client,post,item,{
    ownId:vatraId,userId:user?.id,
    engagementPromise:engagement,
    onShared:()=>{invalidateFeedPages(client);void loadPosts(true);}
   }));
  window.VATRA_POST_INTERACTIONS?.paintPendingPostDelete(item);
  return item;
 }
 function recoverFeedCard(post,engagement){
  try{return card(post,engagement);}catch(error){
   reportFeedFailure("card",error);
   const item=node("article","feed-post-card ui-feed-post-card-001");
   item.dataset.postId=String(post.id);item.dataset.postKind=post.kind;
   const name=node("a","feed-post-name vatra-feed-post-name-001",memberName(String(post.author_vatra_id)));
   name.href=new URL("id"+String(post.author_vatra_id),home).href;item.append(name);
   const articleCard=window.VATRA_POST_INTERACTIONS?.appendArticlePreview?.(item,post,client);
   if(!articleCard&&post.body){
    const body=node("p","feed-post-body vatra-feed-post-body-001",String(post.body));item.append(body);
    optionalFeedFeature("recovered hashtags",()=>window.VATRA_POST_MEDIA?.linkifyHashtags(body));
    optionalFeedFeature("recovered post text",()=>window.VATRA_POST_MEDIA?.collapsibleBody(body));
    window.VATRA_FEATURES?.linkCard?.(item,post.body,location.href,post.link_preview);
   }
   if(!articleCard&&(post.media_items?.length||(post.media_kind&&post.media_path)))optionalFeedFeature("recovered media",()=>window.VATRA_POST_MEDIA?.mount(client,post,item));
   return item;
  }
 }
 const globalResults=node("section","vatra-global-search-results ui-vatra-global-search-results-001");
 globalResults.id="vatra-global-search-results";globalResults.hidden=true;
 globalResults.setAttribute("aria-label",t("Результати пошуку VATRA","VATRA search results"));
 const searchHeading=node("h2","vatra-global-search-heading-001",t("Знайдено у VATRA","Found on VATRA"));
 const searchGroups=node("div","vatra-global-search-groups ui-vatra-global-search-groups-001");
 globalResults.append(searchHeading,searchGroups);
 posts.parentElement?.insertBefore(globalResults,posts);
 let globalSearchTicket=0,globalSearchController=null,globalSearchPending=null,globalSearchPhrase=null;
 const drawGlobalGroup=(title,records,makeCard)=>{
  if(!records.length)return;
  const section=node("section","vatra-global-search-group ui-vatra-global-search-group-001");
  section.append(node("h3","vatra-global-search-section-title-001",title));
  const list=node("div","vatra-global-search-list ui-vatra-global-search-list-001");
  for(const record of records)list.append(makeCard(record));
  section.append(list);searchGroups.append(section);
 };
 async function loadGlobalResults(){
  if(typeof metadataInvalidated!=="undefined"&&metadataInvalidated)return;
  const phrase=searchTerm.trim();
  if(globalSearchPending&&globalSearchPhrase===phrase)return globalSearchPending;
  const ticket=++globalSearchTicket;
  globalSearchController?.abort();
  globalSearchController=null;globalSearchPending=null;globalSearchPhrase=phrase;
  if(!phrase){globalResults.hidden=true;searchGroups.replaceChildren();return;}
  const controller=new AbortController();
  globalSearchController=controller;
  const task=(async()=>{
  globalResults.hidden=false;searchGroups.replaceChildren();
  searchHeading.textContent=t("Пошук у VATRA","Search VATRA")+": "+phrase;
  const escaped=phrase.replace(/[\\%_]/g,character=>String.fromCharCode(92)+character);
  const exact=phrase.match(/^(?:(?:vatra *)?id *#? *)?([1-9][0-9]{0,18})$/i);
  const read=operation=>boundedFeedRead(operation,{signal:controller.signal,timeoutMs:12000});
  const profileRead=build=>read(signal=>window.COLUMN_CONTRACT.run(client,"public_profiles",fields=>{
   if(signal?.aborted)throw Error("Search read cancelled");
   return withFeedReadSignal(build(fields),signal);
  },{signal}));
  const queries=[
   profileRead(fields=>{
    const memberQuery=client.from("public_profiles").select(fields.select("vatra_id,display_name,status_text"));
    return (exact?memberQuery.eq(fields.column("vatra_id"),exact[1]):memberQuery.ilike("display_name","%"+escaped+"%")).limit(8);
   }),
   profileRead(fields=>client.from("public_profiles").select(fields.select("vatra_id,display_name,status_text"))
    .ilike("status_text","%"+escaped+"%").limit(8)),
   read(signal=>withFeedReadSignal(client.from("communities").select("club_id,name,description").ilike("name","%"+escaped+"%").limit(8),signal)),
   read(signal=>withFeedReadSignal(client.from("communities").select("club_id,name,description").ilike("description","%"+escaped+"%").limit(8),signal))
  ];
  if(typeof client.rpc==="function")queries.push(read(signal=>withFeedReadSignal(client.rpc("search_restricted-members",{search_term:phrase,result_limit:8}),signal)));
  const [membersByName,membersByStatus,clubsByName,clubsByDescription,restrictedMembers]=await Promise.allSettled(queries);
  if(controller.signal.aborted||ticket!==globalSearchTicket||!globalResults.isConnected)return;
  const successful=r=>r?.status==="fulfilled"&&!r.value?.error&&Array.isArray(r.value?.data)?r.value.data.slice(0,8):[];
  const restricted=restrictedMembers?successful(restrictedMembers).filter(p=>/^[1-9][0-9]{0,18}$/.test(String(p?.member_id))&&typeof p.display_name==="string"&&p.display_name.trim()).map(p=>({vatra_id:String(p.member_id),display_name:p.display_name.slice(0,100),state:"blocked"})):[];
  const people=[...new Map([...successful(membersByName),...successful(membersByStatus),...restricted]
   .filter(p=>/^[1-9][0-9]{0,18}$/.test(String(p?.vatra_id))).map(p=>[String(p.vatra_id),p])).values()].sort((a,b)=>Number(b.state==="blocked")-Number(a.state==="blocked")).slice(0,8);
  const clubs=[...new Map([...successful(clubsByName),...successful(clubsByDescription)]
   .filter(p=>/^[1-9][0-9]{0,18}$/.test(String(p?.club_id))).map(p=>[String(p.club_id),p])).values()].slice(0,8);
  await boundedFeedRead(()=>loadAvatars(people.map(p=>p.vatra_id)),{signal:controller.signal,timeoutMs:4000}).catch(()=>{});
  if(controller.signal.aborted||ticket!==globalSearchTicket||!globalResults.isConnected)return;
  searchGroups.replaceChildren();
  drawGlobalGroup(t("Люди","People"),people,person=>{
   const link=node("a","vatra-global-search-card ui-vatra-global-search-person-001");
   const id=String(person.vatra_id);link.href=new URL("id"+id,home).href;
   const avatar=node("span","vatra-global-search-avatar ui-vatra-global-search-avatar-001");
   applyAvatar(avatar,id);
   if(person.state==="blocked"){window.VATRA_AVATAR?.fallback(avatar,"blocked");const info=node("span","vatra-global-search-info ui-vatra-global-search-info-001");info.append(node("strong","vatra-global-search-name-001",person.display_name));link.append(avatar,info);return link;}
   if(avatarStates.get(id)==="blocked"){const tile=node("div","vatra-global-search-card ui-vatra-global-search-person-001");avatar.setAttribute("role","img");avatar.setAttribute("aria-label",t("Акаунт заблоковано","Account blocked"));tile.append(avatar);return tile;}
   const info=node("span","vatra-global-search-info ui-vatra-global-search-info-001");
   const resultName=node("strong","vatra-global-search-name-001",avatarStates.get(id)?memberName(id):person.display_name||t("Користувач VATRA","VATRA user"));
   info.append(resultName);
   if(!avatarStates.get(id))void window.VATRA_VERIFIED?.attach(client,resultName,id);
   info.append(node("small","vatra-global-search-description-001","VATRA ID "+id+(typeof person.status_text==="string"&&person.status_text?" · "+person.status_text.slice(0,100):"")));
   link.append(avatar,info);return link;
  });
  drawGlobalGroup(t("Спільноти","Communities"),clubs,club=>{
   const link=node("a","vatra-global-search-card ui-vatra-global-search-club-001");
   link.href=new URL("club"+club.club_id,home).href;
   const icon=node("span","vatra-global-search-community-avatar ui-vatra-global-search-community-icon-001");
   icon.setAttribute("aria-hidden","true");
   const symbol=document.createElementNS("http://www.w3.org/2000/svg","svg");
   symbol.setAttribute("viewBox","0 0 24 24");symbol.setAttribute("width","22");
   symbol.setAttribute("height","22");symbol.setAttribute("fill","none");
   symbol.setAttribute("stroke","currentColor");symbol.setAttribute("stroke-width","1.85");
   symbol.setAttribute("stroke-linecap","round");symbol.setAttribute("stroke-linejoin","round");
   const path=document.createElementNS("http://www.w3.org/2000/svg","path");
   path.setAttribute("d","M15.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM4 20v-1a8 8 0 0 1 16 0v1M5.5 7a2.5 2.5 0 0 0 0 5m13-5a2.5 2.5 0 0 1 0 5");
   symbol.append(path);icon.append(symbol);
   const info=node("span","vatra-global-search-info ui-vatra-global-search-club-info-001");
   info.append(node("strong","vatra-global-search-club-name-001",club.name));
   if(typeof club.description==="string"&&club.description)info.append(node("small","vatra-global-search-club-description-001",club.description.slice(0,100)));
   link.append(icon,info);return link;
  });
  if(!people.length&&!clubs.length)globalResults.hidden=true;
  })();
  globalSearchPending=task;
  try{await task;}
  finally{
   if(globalSearchPending===task){
    globalSearchPending=null;globalSearchController=null;
   }
  }
 }
 let sourceState=null,renderedIds=new Set(),lastFeedScope=null;
 const FEED_PAGE_TTL_MS=12_000,FEED_PAGE_MAX=16;
 const feedPageCaches=new WeakMap();
 function clearFeedPageState(state){
  state.generation++;state.entries.clear();
  const pending=[...state.pending.values()];
  state.pending.clear();
  for(const request of pending)request.cancel?.();
 }
 function feedPageState(client){
  let state=feedPageCaches.get(client);
  if(state)return state;
  state={entries:new Map(),pending:new Map(),generation:0,viewer:typeof user!=="undefined"?user?.id||null:null,token:null,seen:false};
  feedPageCaches.set(client,state);
  if(typeof client.auth?.onAuthStateChange==="function"){
   client.auth.onAuthStateChange((event,session)=>{
    const next=session?.user?.id||null,token=session?.access_token||null;
    const initial=!state.seen&&event==="INITIAL_SESSION"&&(!state.viewer||next===state.viewer);
    const same=state.seen&&next&&token&&next===state.viewer&&token===state.token;
    state.seen=true;state.viewer=next;state.token=token;
    if(initial||(same&&["INITIAL_SESSION","SIGNED_IN","TOKEN_REFRESHED"].includes(event)))return;
    clearFeedPageState(state);
   });
  }
  return state;
 }
 function invalidateFeedPages(client){
  const state=client&&feedPageCaches.get(client);
  if(state)clearFeedPageState(state);
 }
 async function readFeedPage(client,key,queryPage,{signal}={}){
  const cancelled=()=>Object.assign(Error("Feed read cancelled"),{code:"VATRA_FEED_CANCELLED"});
  if(signal?.aborted)return {data:null,error:cancelled()};
  const state=feedPageState(client),generation=state.generation;
  let shared=state.pending.get(key);
  if(shared?.cancelled){state.pending.delete(key);shared=null;}
  if(shared){
    try{
     const rows=await shared.promise;
     if(signal?.aborted||shared.cancelled)throw cancelled();
     if(state.generation!==generation)throw Error("Viewer changed");
     return {data:rows.map(row=>({...row})),error:null};
    }catch(error){return {data:null,error};}
  }
  const previous=state.entries.get(key);
  if(previous){
   if(previous.expires>Date.now()){
    state.entries.delete(key);state.entries.set(key,previous);
    return {data:previous.rows.map(row=>({...row})),error:null};
   }
   state.entries.delete(key);
  }
  const controller=typeof AbortController==="function"?new AbortController():null;
  let rejectCancellation;
  const request={promise:null,cancelled:false,cancel(){
   if(request.cancelled)return;
   request.cancelled=true;rejectCancellation(cancelled());controller?.abort();
  }};
  const cancellation=new Promise((_,reject)=>{rejectCancellation=reject;});
  const onAbort=()=>request.cancel();
  signal?.addEventListener("abort",onAbort,{once:true});
  if(signal?.aborted)request.cancel();
  const operation=(async()=>{
   if(request.cancelled)throw cancelled();
   const result=await queryPage(controller?.signal||signal),{data,error}=result;
   if(error)throw result.status?Object.assign(new Error(error.message),error,{status:result.status}):error;
   if(request.cancelled)throw cancelled();
   if(state.generation!==generation)throw Error("Viewer changed");
   if(!Array.isArray(data))throw Error("Invalid feed cursor response");
   return data;
  })();
  request.promise=Promise.race([operation,cancellation]);
  state.pending.set(key,request);
  try{
   const rows=await request.promise;
   if(request.cancelled||signal?.aborted)throw cancelled();
   if(state.generation!==generation)throw Error("Viewer changed");
   if(state.pending.get(key)===request){
    state.entries.delete(key);
    state.entries.set(key,{rows:rows.map(row=>({...row})),expires:Date.now()+FEED_PAGE_TTL_MS});
    while(state.entries.size>FEED_PAGE_MAX)state.entries.delete(state.entries.keys().next().value);
   }
   return {data:rows.map(row=>({...row})),error:null};
  }catch(error){
   return {data:null,error};
  }finally{
   signal?.removeEventListener("abort",onAbort);
   if(state.pending.get(key)===request)state.pending.delete(key);
  }
 }
 const makeSourceState=()=>({
  person:{kind:"person",offset:0,done:!searchTerm&&feedFilter==="communities",queue:[]},
  group:{kind:"group",offset:0,done:!searchTerm&&feedFilter==="friends",queue:[]}
 });
 const personFields="id,author_vatra_id,body,created_at,visibility,media_kind,media_path,media_items,poll,shared_post_kind,shared_post_id,is_clip,pinned_at,comments_enabled,post_origin";
 const clubFields="id,club_id,author_vatra_id,body,created_at,media_kind,media_path,media_items";
 const previewProjection=fields=>window.VATRA_FEATURES?.previewFields?.(fields)||fields;
 const comparePosts=(a,b)=>
  Date.parse(b.created_at)-Date.parse(a.created_at)||String(b.id).localeCompare(String(a.id));
 const displayEmpty=(outstanding=false)=>{
  q("#feed-empty").hidden=visibleFeed.length>0||outstanding;
  const title=q(".feed-empty-title"),detail=q(".feed-empty-subtitle");
  if(title)title.textContent=searchTerm?t("Нічого не знайдено","No matches"):
   feedFilter==="friends"?t("Друзі поки не публікували дописів","No posts from friends yet"):
   feedFilter==="communities"?t("У спільнотах поки немає дописів","No community posts yet"):
   t("Поки немає публікацій","No posts yet");
  if(detail)detail.textContent=searchTerm?t("Спробуйте інший пошуковий запит.","Try another search."):
   feedFilter==="friends"?t("Друзі ще не опублікували дописів.","Your friends have not posted yet."):
   feedFilter==="communities"?t("У ваших спільнотах поки немає дописів.","No posts from your communities yet."):
   t("Додайте друзів або підпишіться на спільноту. Тут будуть ваші публікації та їхні дописи.",
    "Add friends or follow a community to see their posts alongside yours.");
 };
 function withFeedReadSignal(query,signal){
  return signal&&typeof query?.abortSignal==="function"?query.abortSignal(signal):query;
 }
 function boundedFeedRead(operation,{signal,startTimer,stopTimer,timeoutMs=15000}={}){
  const cancelled=()=>Object.assign(Error("Feed read cancelled"),{code:"VATRA_FEED_CANCELLED"});
  if(signal?.aborted)return Promise.reject(cancelled());
  if(typeof AbortController!=="function"||(!startTimer&&typeof setTimeout!=="function")||(!stopTimer&&typeof clearTimeout!=="function"))
   return feedQueryDeadline(operation(signal),timeoutMs);
  const controller=new AbortController();
  const start=startTimer||setTimeout,stop=stopTimer||clearTimeout;
  let timer,onAbort;
  const deadline=new Promise((_,reject)=>{
   onAbort=()=>{reject(cancelled());controller.abort();};
   signal?.addEventListener("abort",onAbort,{once:true});
   timer=start(()=>{reject(Object.assign(Error("Feed request timed out"),{code:"VATRA_FEED_TIMEOUT"}));controller.abort();},timeoutMs);
  });
  const run=Promise.resolve().then(()=>{
   if(controller.signal.aborted)throw cancelled();
   return operation(controller.signal);
  });
  return Promise.race([deadline,run]).finally(()=>{stop(timer);signal?.removeEventListener("abort",onAbort);});
 }
 async function fillSource(source,isCurrent=()=>true,budget={reads:6},signal){
  while(isCurrent()&&!source.done&&!source.queue.length&&budget.reads>0){
   const isPerson=source.kind==="person";
   const personIds=isPerson?[...friends].filter(id=>(feedFilter!=="friends"||id!==vatraId)&&!hiddenPostAuthors.has(id)):[];
   if(isPerson&&!personIds.length&&!searchTerm){source.done=true;return;}
   if(!isPerson&&!followedClubs.size&&!searchTerm){source.done=true;return;}
   const clubIds=isPerson?[]:[...followedClubs.keys()];
   const sourceKey=JSON.stringify([source.kind,feedFilter,searchTerm,source.offset,
    [...personIds].sort(),[...clubIds].sort()]);
   const table=isPerson?"feed_posts":"community_posts";
   budget.reads--;
   const {data,error}=await readFeedPage(client,sourceKey,cacheSignal=>boundedFeedRead(readSignal=>(window.VATRA_POST_INTERACTIONS?.articleRead||window.COLUMN_CONTRACT.run)(client,table,(fields,includeArticle=true)=>{
    if(readSignal?.aborted)throw Error("Feed read cancelled");
    let query=client.from(table).select(isPerson?(window.VATRA_POST_INTERACTIONS?.articleProjection?.(fields,previewProjection(personFields),includeArticle)||fields.select(previewProjection(personFields))):fields.select(previewProjection(clubFields)));
    if(isPerson&&!searchTerm&&typeof query.in==="function"){
     query=query.in(fields.column("author_vatra_id"),personIds);
    }
    if(isPerson){query=query.eq("is_clip",false);if(typeof query.is==="function")query=query.is("archived_at",null);}
    if(!isPerson&&!searchTerm&&typeof query.in==="function")
     query=query.in("club_id",clubIds);
    if(searchTerm&&typeof query.ilike==="function")
     query=query.ilike("body","%"+searchTerm.replace(/[\\%_]/g,"\\$&")+"%");
    return withFeedReadSignal(query.order("created_at",{ascending:false})
     .order("id",{ascending:false}).range(source.offset,source.offset+PAGE_SIZE-1),readSignal);
   }),{signal:cacheSignal}),{signal});
   if(!isCurrent())return;
   if(error)throw error;
   const raw=data||[];
   source.offset+=raw.length;
   if(raw.length<PAGE_SIZE)source.done=true;
   const rows=raw.filter(post=>searchTerm?true:isPerson?
    personIds.includes(String(post.author_vatra_id)):
    followedClubs.has(String(post.club_id))
   ).filter(post=>!searchTerm||
    String(post.body||"").toLocaleLowerCase(locale).includes(searchTerm.toLocaleLowerCase(locale)))
    .map(post=>({...post,kind:source.kind}));
   source.queue.push(...rows);
  }
 }
 async function takePage({deferCommit=false,isCurrent=()=>true,signal}={}){
  const base=sourceState;
  const working={person:{...base.person,queue:[...base.person.queue]},group:{...base.group,queue:[...base.group.queue]}};
  const result=[],newIds=new Set(),budget={reads:6};
  let examined=0;
  while(result.length<PAGE_SIZE&&examined<PAGE_SIZE*4&&isCurrent()){
   const sources=[working.person,working.group].filter(source=>!source.done&&!source.queue.length);
   if(sources.length===2)await Promise.all(sources.map(source=>fillSource(source,isCurrent,budget,signal)));
   else if(sources.length===1)await fillSource(sources[0],isCurrent,budget,signal);
   if(!isCurrent())break;
   if([working.person,working.group].some(source=>!source.done&&!source.queue.length))break;
   const p=working.person.queue[0],g=working.group.queue[0];
   if(!p&&!g)break;
   const chosen=!p?working.group:!g?working.person:
    comparePosts(p,g)<=0?working.person:working.group;
   const next=chosen.queue.shift();examined++;
   const key=next.kind+":"+next.id;
   if(renderedIds.has(key)||newIds.has(key))continue;
   newIds.add(key);result.push(next);
  }
  const commit=()=>{
   if(!isCurrent()||sourceState!==base)return false;
   sourceState=working;for(const key of newIds)renderedIds.add(key);
   return true;
  };
  if(deferCommit)return {page:result,commit,budgetExhausted:budget.reads===0||examined>=PAGE_SIZE*4};
  commit();return result;
 }
 function scheduleFeedMetadata(cards,page,{signal,isCurrent,update,scheduler}){
  if(signal.aborted||!isCurrent())return Promise.resolve();
  const jobs=[];
  for(let index=0;index<cards.length;index++){
   const card=cards[index],post=page[index];
   if(!card||!post)continue;
   const task=()=>{
    if(signal.aborted||!isCurrent())return;
    if(!card.isConnected||card.dataset.postId!==String(post.id)||card.dataset.postKind!==post.kind)return;
    update(card,String(post.author_vatra_id));
   };
   if(scheduler?.postTask)jobs.push(scheduler.postTask(task,{priority:"user-visible",signal}));
   else {try{task();}catch(error){jobs.push(Promise.reject(error));}}
  }
  return Promise.allSettled(jobs);
 }
 function linkedFeedPostId(value){
  return typeof value==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)?value.toLowerCase():null;
 }
 function restrictLinkedPost(query){
  return query.is("archived_at",null);
 }
 function restrictedFeedAuthors(data,now=Date.now()){
  if(!Array.isArray(data))throw Error("Invalid feed account state response");
  return new Set(data.filter(row=>row?.state==="deleted"||(row?.state==="blocked"&&(!row.blocked_until||!Number.isFinite(Date.parse(row.blocked_until))||Date.parse(row.blocked_until)>now))).map(row=>String(row.vatra_id)));
 }
 async function loadPosts(reset=false){
  if(typeof metadataInvalidated!=="undefined"&&metadataInvalidated)return;
  if(reset){feedRequestVersion++;feedMetadataController.abort();feedMetadataController=new AbortController();feedPager?.resume();}
  if(loading){if(reset)refreshQueued=true;return;}
  const version=feedRequestVersion,metadataSignal=feedMetadataController.signal;
  loading=true;posts.setAttribute("aria-busy","true");more.disabled=true;more.setAttribute("aria-busy","true");
  const scope=JSON.stringify([feedFilter,searchTerm]);
  const keepExisting=reset&&scope===lastFeedScope;
  let previousFeed=keepExisting?[...visibleFeed]:null;
  const previousSource=keepExisting?sourceState:null;
  const previousMoreHidden=more.hidden;
  const previousItems=keepExisting?
   new Map([...posts.querySelectorAll(".feed-post-card[data-post-id]")]
    .map(item=>[item.dataset.postKind+":"+item.dataset.postId,item])):null;
  if(reset){
   if(!keepExisting){if(!posts.querySelector(".feed-post-placeholder")){posts.replaceChildren();for(let i=0;i<2;i++){const card=node("div","feed-post-placeholder ui-feed-post-placeholder-00"+(i+1));card.setAttribute("aria-hidden","true");card.append(node("span","feed-post-placeholder-head ui-feed-post-placeholder-head-00"+(i+1)),node("span","feed-post-placeholder-line ui-feed-post-placeholder-line-00"+(i+1)),node("span","feed-post-placeholder-line short ui-feed-post-placeholder-short-00"+(i+1)));posts.append(card);}}}
   visibleFeed=[];renderedIds=new Set();
   sourceState=makeSourceState();
   more.hidden=true;
  }
  let stage="subscriptions";
  try{
   await Promise.all([feedDeadline(ensureSubscriptions()),feedDeadline(pendingDeleteFlush)]);
   if(version!==feedRequestVersion)return;
   stage="posts";
   if(!sourceState)sourceState=makeSourceState();
   const {page,commit,budgetExhausted}=await takePage({deferCommit:true,isCurrent:()=>version===feedRequestVersion,signal:metadataSignal});
   if(version!==feedRequestVersion)return;
   const requested=reset?linkedFeedPostId(new URLSearchParams(location.search).get("post")):null;
   if(feedFilter==="all"&&requested&&!searchTerm&&
    !page.some(p=>p.id===requested)){
    const found=await Promise.allSettled([
     boundedFeedRead(readSignal=>(window.VATRA_POST_INTERACTIONS?.articleRead||window.COLUMN_CONTRACT.run)(client,"feed_posts",(fields,includeArticle=true)=>{if(readSignal?.aborted)throw Error("Feed read cancelled");return withFeedReadSignal(restrictLinkedPost(client.from("feed_posts").select(window.VATRA_POST_INTERACTIONS?.articleProjection?.(fields,previewProjection(personFields),includeArticle)||fields.select(previewProjection(personFields))).eq("id",requested)),readSignal).maybeSingle();}),{signal:metadataSignal}),
     boundedFeedRead(readSignal=>window.COLUMN_CONTRACT.run(client,"community_posts",fields=>{if(readSignal?.aborted)throw Error("Feed read cancelled");return withFeedReadSignal(client.from("community_posts").select(fields.select(previewProjection(clubFields))).eq("id",requested).maybeSingle(),readSignal);},{signal:readSignal}),{signal:metadataSignal})
    ]);
    if(version!==feedRequestVersion)return;
    const person=found[0].status==="fulfilled"&&!found[0].value.error?found[0].value.data:null;
    const group=found[1].status==="fulfilled"&&!found[1].value.error?found[1].value.data:null;
    if(person?.is_clip){location.replace(new URL("clips?clip="+encodeURIComponent(person.id),home).href);return;}
    const direct=person?{...person,kind:"person"}:group?{...group,kind:"group"}:null;
    if(direct){
     page.unshift(direct);
    }
   }
   stage="author-visibility";
   const authorIds=[...new Set(page.map(post=>String(post.author_vatra_id)).filter(validId))];
   if(authorIds.length){
    const {data,error}=await boundedFeedRead(readSignal=>window.COLUMN_CONTRACT.run(client,"account_states",fields=>{if(readSignal?.aborted)throw Error("Feed read cancelled");return withFeedReadSignal(client.from("account_states").select(fields.select("vatra_id,state,blocked_until")).in(fields.column("vatra_id"),authorIds),readSignal);},{signal:readSignal}),{signal:metadataSignal});
    if(error)throw error;
    if(version!==feedRequestVersion)return;
    const restricted=restrictedFeedAuthors(data);
    page.splice(0,page.length,...page.filter(post=>!restricted.has(String(post.author_vatra_id))));
    if(restricted.size){
     invalidateFeedPages(client);
     const affected=new Set([...visibleFeed,...(previousFeed||[])].filter(post=>restricted.has(String(post.author_vatra_id))).map(post=>post.kind+":"+post.id));
     visibleFeed=visibleFeed.filter(post=>!affected.has(post.kind+":"+post.id));
     if(previousFeed)previousFeed=previousFeed.filter(post=>!affected.has(post.kind+":"+post.id));
     for(const element of posts.querySelectorAll(".feed-post-card[data-post-id]")){
      const key=element.dataset.postKind+":"+element.dataset.postId;
      if(affected.has(key)){element.remove();previousItems?.delete(key);}
     }
    }
   }
   stage="metadata";
   const engagement=feedDeadline(Promise.resolve().then(()=>window.VATRA_POST_INTERACTIONS?.prefetchEngagement(client,page)||new Map()),4000).catch(error=>{reportFeedFailure("engagement",error);return new Map();});
   const metadata=Promise.allSettled([
    feedDeadline(loadPublicNames(page.map(p=>p.author_vatra_id)),4000),
    feedDeadline(loadAvatars(page.map(p=>p.author_vatra_id)),4000)
   ]);
   stage="render";
   if(version!==feedRequestVersion)return;
   const batch=document.createDocumentFragment();
   const oldById=new Map((previousFeed||[]).map(item=>[item.kind+":"+item.id,item]));
   for(const item of page){
    const key=item.kind+":"+item.id,old=oldById.get(key);
    const oldElement=previousItems?.get(key);
    const same=old&&JSON.stringify(old)===JSON.stringify(item);
    visibleFeed.push(item);
    batch.append(same&&oldElement?oldElement:recoverFeedCard(item,engagement));
   }
   const metadataCards=Array.from(batch.children);
   if(reset){posts.replaceChildren(batch);lastFeedScope=scope;}
   else posts.append(batch);
   commit();
   for(const item of page)renderedIds.add(item.kind+":"+item.id);
   void metadata.then(()=>scheduleFeedMetadata(metadataCards,page,{
    signal:metadataSignal,isCurrent:()=>version===feedRequestVersion,
    scheduler:window.VATRA_SCHEDULER,
    update:(card,id)=>{
     if(!posts.contains(card))return;
     const name=card.querySelector(".feed-post-name");if(name){const label=name.querySelector(".vatra-verified-name-text")||name;if(label.textContent!==memberName(id))label.textContent=memberName(id);}
     applyAvatar(card.querySelector(".feed-post-avatar"),id);
    }
   }));
   const outstanding=[sourceState.person,sourceState.group].some(x=>x.queue.length||!x.done);
   more.hidden=!outstanding;
   if(outstanding&&(!page.length||budgetExhausted))feedPager?.fail();else feedPager?.resume();
   displayEmpty(outstanding);
   if(requested){
    const target=[...posts.querySelectorAll("[data-post-id]")].find(el=>el.dataset.postId===requested);
    if(target){target.classList.add("is-linked-post");target.scrollIntoView({block:"center",behavior:"auto"});}
   }
  }catch(error){
   if(version===feedRequestVersion){
    feedPager?.fail();
    posts.querySelectorAll(".feed-post-placeholder").forEach(el=>el.remove());
    reportFeedFailure(stage,error);
    const retryFeed=()=>{invalidateFeedPages(client);subscriptionsLoadedAt=0;subscriptionsRetryAt=0;return loadPosts(reset);};
    const illustrated=window.VATRA_SERVICE_NOTICE?.report(error,{session:!["PGRST301","PGRST303","bad_jwt","refresh_token_already_used"].includes(error?.code),retry:retryFeed});
    if(reset){
     visibleFeed=previousFeed||[];
     renderedIds=new Set(visibleFeed.map(item=>item.kind+":"+item.id));
     if(keepExisting){sourceState=previousSource;more.hidden=previousMoreHidden;}
    }
    if(illustrated)clearMessage();
    else{
     message(t("Не вдалося завантажити стрічку. Спробуйте ще раз.",
      "Could not load your Feed. Please retry."));
     const retry=node("button","feed-more vatra-feed-more-001",t("Повторити","Retry"));
     retry.type="button";retry.addEventListener("click",()=>{retry.remove();clearMessage();void retryFeed();});
     posts.append(retry);
    }
   }
  }finally{
   loading=false;posts.setAttribute("aria-busy","false");more.disabled=false;more.removeAttribute("aria-busy");
   if(refreshQueued){refreshQueued=false;void loadPosts(true);}
   else if(version===feedRequestVersion)feedPager?.sync();
  }
 }
 const storyRail=q(".feed-stories"),storyTrack=q(".feed-stories-track"),storiesNext=q("#feed-stories-next");
 function updateStoryArrow(){
  if(!storyTrack||!storiesNext)return;
  const hidden=!!storyRail?.hidden||storyTrack.scrollWidth-storyTrack.clientWidth-storyTrack.scrollLeft<8;
  if(storiesNext.hidden!==hidden)storiesNext.hidden=hidden;
 }
 if(storyTrack&&storiesNext){
  storiesNext.addEventListener("click",()=>storyTrack.scrollBy({
   left:Math.max(120,storyTrack.clientWidth*.72),behavior:"smooth"
  }));
  let arrowFrame=null;
  const queueArrowUpdate=()=>{
   if(arrowFrame!==null)return;
   arrowFrame=requestAnimationFrame(()=>{arrowFrame=null;updateStoryArrow();});
  };
  storyTrack.addEventListener("scroll",queueArrowUpdate,{passive:true});
  window.addEventListener("resize",queueArrowUpdate,{passive:true});
  window.addEventListener("pagehide",()=>{if(arrowFrame!==null){cancelAnimationFrame(arrowFrame);arrowFrame=null;}});
  window.addEventListener("pageshow",event=>{if(event.persisted)queueArrowUpdate();});
 }
 let storyPreviewObserver=null,storyLoadGeneration=0,storySequence=[],viewSequence=[],viewIndex=-1;
 let storyReadController=null;
 function cancelStoryRead(){
  storyLoadGeneration++;
  storyReadController?.abort();storyReadController=null;
 }
 let storyRingExpirations=new Map(),storyRingTimer=null;
 function collectStoryRingExpirations(sequence,now=Date.now()){
  const authors=new Map();
  for(const story of sequence){
   const id=String(story.author_vatra_id||""),until=Date.parse(story.expires_at);
   if(!/^[1-9][0-9]{0,18}$/.test(id)||!(until>now))continue;
   authors.set(id,Math.max(authors.get(id)||0,until));
  }
  return authors;
 }
 function paintFeedStoryRing(avatar){
  avatar.classList.toggle("has-active-story",(storyRingExpirations.get(avatar.dataset.vatraStoryAuthor)||0)>Date.now());
 }
 function refreshFeedStoryRings(force=false){
  if(storyRingTimer!==null){clearTimeout(storyRingTimer);storyRingTimer=null;}
  const previous=storyRingExpirations,next=collectStoryRingExpirations(storySequence);
  const changed=new Set();
  for(const id of previous.keys())if(!next.has(id))changed.add(id);
  for(const id of next.keys())if(!previous.has(id))changed.add(id);
  storyRingExpirations=next;
  const root=q("#feed-posts");
  if(!root)return;
  if(force||changed.size){
   const roots=new Set([root,q(".vatra-post-comment-dialog")]);
   for(const surface of roots){
    if(!surface)continue;
    for(const avatar of surface.querySelectorAll(".feed-post-avatar[data-vatra-story-author]")){
     if(force||changed.has(avatar.dataset.vatraStoryAuthor))paintFeedStoryRing(avatar);
    }
   }
  }
  if(storyRingExpirations.size&&!(typeof document!=="undefined"&&document.hidden)){
   const expires=Math.min(...storyRingExpirations.values());
   storyRingTimer=setTimeout(refreshFeedStoryRings,Math.max(1,expires-Date.now()));
  }
 }
 let storyOpenTicket=0;
 const storyLive=story=>!!story&&Date.parse(story.expires_at)>Date.now();
 const storyWide=matchMedia("(min-width:900px)");
 const syncStoryNeighbors=()=>{
  for(const step of [-1,1]){
   const button=q(step<0?"#feed-story-neighbor-prev":"#feed-story-neighbor-next"),slot=button.querySelector(".ui-vatra-story-neighbor-media-001"),label=button.querySelector(".vatra-story-neighbor-name-001");
   window.VATRA_POST_MEDIA?.clearStory(slot);slot.hidden=true;label.textContent="";button.hidden=true;
   if(!storyWide.matches||!q("#feed-story-view").open)continue;
   let index=viewIndex+step;while(index>=0&&index<viewSequence.length&&!storyLive(viewSequence[index]))index+=step;
   const story=viewSequence[index];if(!storyLive(story))continue;
   button.dataset.theme=String(story.theme||0);label.textContent=memberName(String(story.author_vatra_id));
   button.setAttribute("aria-label",label.textContent);button.hidden=false;
   if(story.media_kind&&story.media_path)void window.VATRA_POST_MEDIA?.renderStory(client,story,slot,true);
   else{slot.hidden=false;slot.textContent=String(story.body||"");}
  }
 };
 const paintStoryIdentity=(dialog,story)=>{const id=String(story.author_vatra_id),name=memberName(id);q("#feed-story-view-heading").textContent=name;window.VATRA_STORY_PROGRESS?.decorate?.(dialog,{name,story,date:postedTime(story.created_at),avatar:element=>applyAvatar(element,id)});};
 const openStoryAt=(index,step=1)=>{
  while(index>=0&&index<viewSequence.length&&!storyLive(viewSequence[index]))index+=step;
  if(index<0||index>=viewSequence.length)return;
  const story=viewSequence[index],dialog=q("#feed-story-view"),text=q("#feed-story-view-body");viewIndex=index;
  q("#feed-story-view-heading").textContent=memberName(String(story.author_vatra_id));
  text.textContent=String(story.body||"").trim();text.hidden=!text.textContent;
  dialog.dataset.theme=String(story.theme||0);
  const actions=q("#feed-story-view-menu"),deleteAction=q("#feed-story-view-delete");
  actions.open=false;actions.hidden=deleteAction.hidden=String(story.author_vatra_id)!==vatraId||!story.id;
  q("#feed-story-view-position").textContent=(index+1)+" / "+viewSequence.length;
  q("#feed-story-view-prev").disabled=!viewSequence.slice(0,index).some(storyLive);
  q("#feed-story-view-next").disabled=!viewSequence.slice(index+1).some(storyLive);
  if(!dialog.open)dialog.showModal();
  const media=q("#feed-story-view-media");
  void window.VATRA_POST_MEDIA?.renderStory(client,story,media);
  window.VATRA_STORY_VIEWS?.start(dialog,client,story,vatraId);
  window.VATRA_STORY_REACTIONS?.start(dialog,client,story,vatraId);
  const authorStories=viewSequence.filter(item=>String(item.author_vatra_id)===String(story.author_vatra_id)&&storyLive(item));
  window.VATRA_STORY_PROGRESS?.start(dialog,media,story,()=>{
   if(!dialog.open||viewSequence[viewIndex]!==story)return;
   if(viewSequence.slice(viewIndex+1).some(storyLive))openStoryAt(viewIndex+1);
   else dialog.close();
  },()=>actions.open||!!q("#feed-story-delete-dialog")?.open||deleteAction.disabled||window.VATRA_STORY_VIEWS?.blocked(dialog)||window.VATRA_STORY_REACTIONS?.blocked(dialog),()=>window.VATRA_STORY_VIEWS?.viewed(dialog),{count:authorStories.length,index:authorStories.indexOf(story)});
  paintStoryIdentity(dialog,story);
  syncStoryNeighbors();
 };
 async function loadStories(){
  const holder=q("#feed-friend-stories"),storyRail=q(".feed-stories");
  if(!holder||!vatraId||(typeof metadataInvalidated!=="undefined"&&metadataInvalidated))return;
  cancelStoryRead();
  const generation=storyLoadGeneration,controller=new AbortController();storyReadController=controller;
  const current=()=>generation===storyLoadGeneration&&!controller.signal.aborted;
  storyPreviewObserver?.disconnect();storyPreviewObserver=null;
  holder.setAttribute("aria-busy","true");
  try{
   await feedDeadline(ensureSubscriptions());
   if(!current())return;
   const {data,error}=await boundedFeedRead(signal=>window.COLUMN_CONTRACT.run(client,"stories",fields=>{
    if(signal?.aborted)throw Error("Story read cancelled");
    return withFeedReadSignal(client.from("stories")
     .select(fields.select("id,author_vatra_id,body,theme,created_at,expires_at,media_kind,media_path,visibility"))
     .gt("expires_at",new Date().toISOString())
     .order("created_at",{ascending:false}).limit(60),signal);
   },{signal}),{signal:controller.signal,timeoutMs:12000});
   if(!current())return;
   if(error)throw error;
   if(!Array.isArray(data))throw Error("Invalid stories response");
   const items=[],seen=new Set(),groups=new Map(),seenStories=new Set();
   for(const story of data.slice(0,60)){
    const id=String(story?.author_vatra_id),storyId=String(story?.id||"");
    if(!validId(id)||!storyLive(story)||(id!==vatraId&&!friends.has(id)&&story.visibility!=="public"))continue;
    if(storyId){if(seenStories.has(storyId))continue;seenStories.add(storyId);}
    if(!groups.has(id))groups.set(id,[]);groups.get(id).push(story);
    if(seen.has(id))continue;items.push(story);seen.add(id);
   }
   items.sort((a,b)=>Number(String(b.author_vatra_id)===vatraId)-Number(String(a.author_vatra_id)===vatraId));
   const sequence=items.flatMap(item=>groups.get(String(item.author_vatra_id)).slice().reverse());
   const authorIds=items.map(x=>x.author_vatra_id);
   const metadata=Promise.allSettled([feedDeadline(loadPublicNames(authorIds),4000),feedDeadline(loadAvatars(authorIds),4000)]);
   holder.replaceChildren();storySequence=sequence;refreshFeedStoryRings();
   const renderedStories=[];
   const pendingPreviews=new Map();
   const observer=typeof IntersectionObserver==="function"?new IntersectionObserver(entries=>{
    if(generation!==storyLoadGeneration)return;
    for(const entry of entries){
     if(!entry.isIntersecting)continue;
     const preview=pendingPreviews.get(entry.target);
     if(!preview)continue;
     pendingPreviews.delete(entry.target);observer.unobserve(entry.target);
     if(holder.contains(entry.target)&&storyLive(preview.story))void window.VATRA_POST_MEDIA?.renderStory(client,preview.story,preview.cover,true);
    }
    if(!pendingPreviews.size){observer.disconnect();if(storyPreviewObserver===observer)storyPreviewObserver=null;}
   }):null;
   storyPreviewObserver=observer;
   if(storyRail){storyRail.hidden=items.length===0;storyRail.classList.toggle("is-empty",storyRail.hidden);}
   for(const story of items){
    const id=String(story.author_vatra_id);
    const button=node("button","feed-story-preview ui-feed-story-live-preview-001");
    button.type="button";button.dataset.theme=String(story.theme||0);
    button.setAttribute("aria-label",memberName(id));
    const storyAvatar=node("span","feed-story-author-avatar vatra-feed-story-author-avatar-001",initials(memberName(id)));
    storyAvatar.setAttribute("aria-hidden","true");
    applyAvatar(storyAvatar,id);
    button.append(storyAvatar);
    if(story.media_kind&&story.media_path){
     const cover=node("span","feed-story-cover ui-feed-story-cover-001");
     button.append(cover);
     holder.append(button);
     if(observer){pendingPreviews.set(button,{story,cover});observer.observe(button);}
     else void window.VATRA_POST_MEDIA?.renderStory(client,story,cover,true);
    }else holder.append(button);
    const body=String(story.body||"").trim();
    if(body&&!story.media_kind)button.append(node("span","vatra-feed-story-live-body-001",body));
    const label=node("span","vatra-feed-story-live-name-001",id===vatraId?t("Ваша історія","Your story"):memberName(id));
    button.append(label);renderedStories.push({id,button,storyAvatar,label});
    button.addEventListener("click",async()=>{
     const ticket=++storyOpenTicket;
     try{await window.VATRA_FEATURES.loadStoryViewer();}
     catch(_){if(ticket===storyOpenTicket)message(t("Не вдалося відкрити історію. Спробуйте ще раз.","Could not open story. Try again."));return;}
     if(ticket!==storyOpenTicket||generation!==storyLoadGeneration||!holder.contains(button))return;
     viewSequence=storySequence.filter(storyLive);const index=viewSequence.findIndex(item=>String(item.author_vatra_id)===id);if(index>=0)openStoryAt(index);
    });
   }
   if(observer&&!pendingPreviews.size){observer.disconnect();if(storyPreviewObserver===observer)storyPreviewObserver=null;}
   void metadata.then(()=>{
    if(generation!==storyLoadGeneration)return;
    for(const {id,button,storyAvatar,label} of renderedStories){
     if(!holder.contains(button))continue;
     const name=memberName(id);
     button.setAttribute("aria-label",name);
     if(id!==vatraId)label.textContent=name;
     if(!storyAvatar.classList?.contains("has-photo"))storyAvatar.textContent=initials(name);
     applyAvatar(storyAvatar,id);
    }
    const current=viewSequence[viewIndex],dialog=q("#feed-story-view");
    if(current&&dialog?.open)paintStoryIdentity(dialog,current);
   }).catch(error=>reportFeedFailure("story metadata",error));
  }catch(error){
   if(generation===storyLoadGeneration){storyPreviewObserver?.disconnect();storyPreviewObserver=null;reportFeedFailure("stories",error);holder.replaceChildren();storySequence=[];refreshFeedStoryRings();if(storyRail){storyRail.hidden=true;storyRail.classList.add("is-empty");}}
  }finally{
   if(storyReadController===controller)storyReadController=null;
   if(current()){holder.setAttribute("aria-busy","false");requestAnimationFrame(updateStoryArrow);}
  }
 }
 function bindCreateMenu(){
  for(const root of document.querySelectorAll("[data-create-menu]")){
   const trigger=root.querySelector("[data-create-toggle]"),panel=root.querySelector("[data-create-panel]");
   if(!trigger||!panel)continue;
   let timer=null,clicked=false,keyboard=false;
   const observer=new MutationObserver(()=>{if(!panel.hidden&&(!trigger.isConnected||!trigger.getClientRects().length||trigger.disabled))close();});
   const popover=typeof panel.showPopover==="function"&&typeof panel.hidePopover==="function";
   if(popover)panel.setAttribute("popover","manual");
   const cancel=()=>{clearTimeout(timer);timer=null;};
   const close=(focus=false)=>{cancel();observer.disconnect();if(popover&&panel.matches(":popover-open"))panel.hidePopover();panel.hidden=true;clicked=false;trigger.setAttribute("aria-expanded","false");if(focus)trigger.focus({preventScroll:true});};
   const position=()=>{
    if(panel.hidden)return;
    if(!trigger.isConnected||!trigger.getClientRects().length||trigger.disabled){close();return;}
    if(!popover)return;
    const anchor=trigger.getBoundingClientRect(),viewport=window.visualViewport;
    const left=viewport?.offsetLeft||0,top=viewport?.offsetTop||0,right=left+(viewport?.width||innerWidth),bottom=top+(viewport?.height||innerHeight);
    const headerBottom=Math.max(top,document.querySelector(".feed-header")?.getBoundingClientRect().bottom||0);
    if(anchor.bottom<=headerBottom||anchor.top>=bottom){close();return;}
    panel.style.setProperty("--create-menu-width",Math.max(0,Math.min(280,anchor.width,right-left-16))+"px");
    const width=panel.offsetWidth,height=panel.offsetHeight;
    const x=Math.max(left+8,Math.min(anchor.left+(anchor.width-width)/2,right-width-8));
    const preferred=anchor.bottom,above=anchor.top-height;
    const y=preferred+height<=bottom-8?preferred:above>=headerBottom+8?above:Math.max(headerBottom+8,Math.min(preferred,bottom-height-8));
    panel.style.setProperty("--create-menu-left",Math.round(x)+"px");
    panel.style.setProperty("--create-menu-top",Math.round(y)+"px");
   };
   const open=()=>{cancel();if(!trigger.getClientRects().length||trigger.disabled){close();return;}panel.hidden=false;if(popover&&!panel.matches(":popover-open"))panel.showPopover();position();if(!panel.hidden){for(let node=trigger;node;node=node.parentElement)observer.observe(node,{attributes:true,attributeFilter:["hidden","class","style","disabled","open"]});}trigger.setAttribute("aria-expanded",String(!panel.hidden));};
   const scheduleClose=()=>{cancel();timer=setTimeout(()=>{if(!root.matches(":hover")&&!panel.matches(":hover")&&!(keyboard&&panel.contains(document.activeElement)))close();},340);};
   const hoverOpen=event=>{if(event.pointerType==="mouse"||event.pointerType==="pen"){keyboard=false;open();}};
   const hoverClose=event=>{if(event.pointerType==="mouse"||event.pointerType==="pen")scheduleClose();};
   root.addEventListener("pointerenter",hoverOpen);
   root.addEventListener("pointerleave",hoverClose);
   panel.addEventListener("pointerenter",hoverOpen);
   panel.addEventListener("pointerleave",hoverClose);
   window.addEventListener("scroll",position,{passive:true});
   window.addEventListener("resize",position,{passive:true});
   window.visualViewport?.addEventListener("scroll",position,{passive:true});
   window.visualViewport?.addEventListener("resize",position,{passive:true});
   root.addEventListener("pointerdown",()=>{keyboard=false;});
   root.addEventListener("keydown",()=>{keyboard=true;});
   window.addEventListener("pagehide",()=>close());
   document.addEventListener("visibilitychange",()=>{if(document.hidden)close();});
   trigger.addEventListener("click",()=>{if(!panel.hidden&&clicked)close();else{clicked=true;open();}});
   trigger.addEventListener("keydown",event=>{if(event.key==="ArrowDown"){event.preventDefault();open();panel.querySelector("button")?.focus();}});
   panel.addEventListener("click",event=>{if(event.target.closest("button"))close(true);});
   root.addEventListener("focusout",event=>{if(event.relatedTarget&&!root.contains(event.relatedTarget))close();});
   document.addEventListener("pointerdown",event=>{if(!root.contains(event.target))close();});
   document.addEventListener("keydown",event=>{if(event.key==="Escape"&&!panel.hidden){event.preventDefault();close(true);}});
  }
 }
 function bindComposer(){
  const dialog=q("#feed-compose-dialog"),form=q("#feed-compose-form");
  const text=q("#feed-compose-text"),error=q("#feed-compose-error");
  const visibility=q("#feed-compose-visibility");
  const submit=q("#feed-compose-save");
  const showError=value=>{error.textContent=value;error.hidden=!value;};
  let composerUI=null,composerLoading=null;
  const picker=window.VATRA_POST_MEDIA?.bindGalleryPicker({
   input:"#feed-compose-media",choose:"#feed-compose-media-choose",
   clear:"#feed-compose-media-remove",preview:"#feed-compose-media-preview",
   onError:showError,onChange:()=>composerUI?.sync()
  });
  const open=async()=>{
   if(dialog.open)return true;
   if(!composerLoading){
    composerLoading=window.VATRA_FEATURES.load("composer").then(module=>{
     composerUI=module.bind({prefix:"feed",ownerId:vatraId,userId:user.id,client,getFile:()=>picker?.getFiles()?.length>0});
    }).catch(error=>{composerLoading=null;throw error;});
   }
   const trigger=q("#feed-compose-open");
   trigger.disabled=true;trigger.setAttribute("aria-busy","true");
   try{
    await composerLoading;
    showError("");dialog.showModal();composerUI?.open();
    return true;
   }catch(_){
    message(t("Не вдалося відкрити редактор публікацій.","Could not open post editor."),"error");
    return false;
   }finally{trigger.disabled=false;trigger.removeAttribute("aria-busy");}
  };
  q("#feed-compose-open").addEventListener("click",()=>void open());
  const articleTrigger=q("#feed-create-menu-article");
  if(articleTrigger){
   articleTrigger.hidden=window.VATRA_FEATURES?.articleWrite?.()!==true;
   articleTrigger.addEventListener("click",()=>{if(window.VATRA_FEATURES?.articleWrite?.()===true)location.assign(new URL("article",home).href);});
  }
  q("#feed-compose-cancel").addEventListener("click",()=>dialog.close());
  form.addEventListener("submit",async event=>{
   event.preventDefault();
   if(submit.disabled||!validId(vatraId))return;
   const body=text.value.trim(),files=picker?.getFiles()||[];
   const poll=composerUI?.getPoll?.()||null;
   const publishAt=composerUI?.getScheduledAt?.()||null;
   if((!body&&!files.length&&!poll)||body.length>POST_LIMIT||
     composerUI?.hasInvalidPoll?.()||composerUI?.hasInvalidSchedule?.()){
    showError(t("Перевірте текст, опитування та дату публікації.",
     "Check the text, poll and scheduled date."));return;
   }
   submit.disabled=true;showError("");
   try{
    await window.VATRA_COMPOSER_UI.publishNewPost(client,{userId:user.id,owner:vatraId,body,visibility:visibility?.value,files,poll,publishAt,linkPreview:await composerUI?.settleLinkPreview?.()||null});
   }catch(ex){
    showError(ex?.message||t("Не вдалося опублікувати допис.","Could not publish post."));
    submit.disabled=false;return;
   }
   submit.disabled=false;
   invalidateFeedPages(client);
   dialog.close();text.value="";picker?.reset();composerUI?.reset();
   message(publishAt?
    t("Публікацію заплановано. Вона з’явиться автоматично у вибраний час.",
      "Post scheduled. It will publish automatically at the selected time."):
    t("Публікацію додано.","Post published."),"success");
   if(!publishAt)void loadPosts(true);
  });
  const storyTrigger=q("#feed-create-menu-story");
  let storyLoading=false;
  async function firstStoryClick(){
   if(storyLoading)return;
   storyLoading=true;storyTrigger.disabled=true;storyTrigger.setAttribute("aria-busy","true");
   try{
    const editor=await window.VATRA_FEATURES.load("story");
    editor.mount({dialog:q("#feed-story-dialog"),trigger:storyTrigger,client,id:vatraId,
     prefix:"feed-story",onPublished:()=>{
      message(t("Історію опубліковано на 24 години.","Story posted for 24 hours."),"success");void loadStories();
     }});
    storyTrigger.removeEventListener("click",firstStoryClick);
    storyTrigger.disabled=false;storyTrigger.click();
   }catch(_){
    message(t("Не вдалося відкрити редактор історій.","Could not open story editor."),"error");
   }finally{storyLoading=false;storyTrigger.disabled=false;storyTrigger.removeAttribute("aria-busy");}
  }
  storyTrigger.addEventListener("click",firstStoryClick);
  const storyViewer=q("#feed-story-view"),storyDelete=q("#feed-story-view-delete"),storyConfirm=q("#feed-story-delete-dialog"),storyAccept=q("#feed-story-delete-confirm");
  const storyMenu=q("#feed-story-view-menu");
  let pendingStoryDelete=null;
  storyViewer.addEventListener("click",event=>{if(storyMenu.open&&!storyMenu.contains(event.target))storyMenu.open=false;});
  storyViewer.addEventListener("cancel",event=>{if(storyMenu.open){event.preventDefault();storyMenu.open=false;q("#feed-story-view-menu-toggle").focus();}});
  storyDelete.addEventListener("click",()=>{
   const story=viewSequence[viewIndex];
   if(!story?.id||String(story.author_vatra_id)!==vatraId||storyDelete.disabled||storyConfirm.open)return;
   storyMenu.open=false;pendingStoryDelete=story;storyConfirm.showModal();
  });
  q("#feed-story-delete-cancel").addEventListener("click",()=>storyConfirm.close());
  storyConfirm.addEventListener("close",()=>{if(!storyAccept.disabled)pendingStoryDelete=null;});
  storyAccept.addEventListener("click",async()=>{
   const story=pendingStoryDelete;if(!story?.id||String(story.author_vatra_id)!==vatraId||storyAccept.disabled)return;
   storyAccept.disabled=storyDelete.disabled=true;
   try{
    const result=await window.COLUMN_CONTRACT.run(client,"stories",fields=>client.from("stories").delete().eq("id",story.id).eq(fields.column("author_vatra_id"),vatraId).select("id"));
    if(result.error||!result.data?.some(row=>String(row.id)===String(story.id)))throw result.error||Error("Story not deleted");
    if(story.media_path)try{await window.VATRA_POST_MEDIA?.remove(client,story);}catch(_){}
    storyConfirm.close();if(storyViewer.open)storyViewer.close();
    storySequence=storySequence.filter(item=>item.id!==story.id);refreshFeedStoryRings();
    message(t("Історію видалено.","Story deleted."),"success");void loadStories();
   }catch(_){storyConfirm.close();if(storyViewer.open)storyViewer.close();message(t("Не вдалося видалити історію. Спробуйте ще раз.","Could not delete the story. Try again."));}
   finally{pendingStoryDelete=null;storyAccept.disabled=storyDelete.disabled=false;}
  });
  storyConfirm.addEventListener("cancel",event=>{if(storyAccept.disabled)event.preventDefault();});
  q("#feed-story-view-close").addEventListener("click",()=>storyViewer.close());
  q("#feed-story-view-prev").addEventListener("click",()=>openStoryAt(viewIndex-1,-1));
  q("#feed-story-view-next").addEventListener("click",()=>openStoryAt(viewIndex+1));
  q("#feed-story-neighbor-prev").addEventListener("click",()=>openStoryAt(viewIndex-1,-1));
  q("#feed-story-neighbor-next").addEventListener("click",()=>openStoryAt(viewIndex+1));
  storyWide.addEventListener("change",syncStoryNeighbors);
  storyViewer.addEventListener("keydown",event=>{if(event.target.closest("video,input,textarea,select,[contenteditable]"))return;if(event.key==="ArrowLeft"||event.key==="ArrowRight"){event.preventDefault();const step=event.key==="ArrowLeft"?-1:1;openStoryAt(viewIndex+step,step);}});
  storyViewer.addEventListener("close",()=>{
   if(!storyViewer.open){window.VATRA_STORY_PROGRESS?.stop(storyViewer);window.VATRA_STORY_VIEWS?.stop(storyViewer);window.VATRA_STORY_REACTIONS?.stop(storyViewer);storyMenu.open=false;viewSequence=[];viewIndex=-1;window.VATRA_POST_MEDIA?.clearStory(q("#feed-story-view-media"));syncStoryNeighbors();}
  });

 }
 async function deletePost(event){
  event.preventDefault();
  if(!pendingDelete)return;
  const toDelete=pendingDelete;deleteConfirm.disabled=true;
  const commit=async()=>{
   const table=toDelete.kind==="group"?"community_posts":"feed_posts";
   const {data,error}=await window.COLUMN_CONTRACT.run(client,table,fields=>client.from(table).delete().eq("id",toDelete.id)
    .eq(fields.column("author_vatra_id"),vatraId).select("id").maybeSingle());
   if(error||String(data?.id)!==String(toDelete.id))throw error||Error("Post not deleted");
   if(toDelete.media_path)void window.VATRA_POST_MEDIA?.remove(client,toDelete).catch(()=>{});
   if(toDelete.media_items?.length)void window.VATRA_POST_MEDIA?.removeGallery(client,toDelete.media_items);
   invalidateFeedPages(client);
   try{await loadPosts(true);}catch(_){}
   message(t("Публікацію видалено.","Post deleted."),"success");
  };
  const failed=()=>message(t("Не вдалося видалити.","Could not delete post."));
  deleteDialog.close();pendingDelete=null;deleteConfirm.disabled=false;
  if(toDelete.kind!=="group"&&window.VATRA_POST_INTERACTIONS?.deferPostDelete(toDelete.card,commit,failed,vatraId))return;
  try{await commit();}catch(_){failed();}
 }

 function feedDeadline(task,ms=15000,controller=null){
  let timer;
  return Promise.race([Promise.resolve(task),new Promise((_,reject)=>{
   timer=setTimeout(()=>{
    reject(Object.assign(Error("Feed request timed out"),{code:"VATRA_FEED_TIMEOUT"}));
    controller?.abort();
   },ms);
  })]).finally(()=>clearTimeout(timer));
 }
 function feedQueryDeadline(query,ms=15000){
  const controller=typeof query?.abortSignal==="function"&&typeof AbortController==="function"?new AbortController():null;
  return feedDeadline(controller?query.abortSignal(controller.signal):query,ms,controller);
 }
 async function init(){
  const startupSignal=feedStartupController.signal;
  try{
   const languageReady=boundedFeedRead(()=>window.VATRA_LANGUAGE?.ready,{signal:startupSignal,timeoutMs:5000});
   if(!window.supabase?.createClient){
    await languageReady;
    if(startupSignal.aborted)return;
    localizeSocial();
    showErrorAtGate(t("Не вдалося завантажити VATRA.","Could not load VATRA."));return;
   }
   client=window.supabase.createClient(PROJECT_URL,PUBLIC_KEY,{
    auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,flowType:"pkce"}
   });
   const [{data,error}]=await Promise.all([boundedFeedRead(()=>client.auth.getUser(),{signal:startupSignal}),languageReady]);
   if(startupSignal.aborted)return;
   localizeSocial();
   if(error||!data?.user?.id){
    if(error){
     const ended=error.name==="AuthSessionMissingError"||["session_expired","session_not_found","refresh_token_not_found","user_not_found"].includes(error.code);
     if(!ended){
      showErrorAtGate(t("Не вдалося перевірити сеанс VATRA. Спробуйте ще раз.","Could not verify your VATRA session. Please retry."));return;
     }
    }
    window.location.replace(new URL("./",location.href).href);return;
   }
   if(!data.user.email_confirmed_at){
    window.location.replace(new URL("./",location.href).href);return;
   }
   user=data.user;
   const subscription=client.auth.onAuthStateChange?.((event,session)=>{
    if(event==="SIGNED_OUT"||(session?.user?.id&&session.user.id!==user.id)){
     stopFeedStartup();cancelSubscriptions();vatraId=null;feedRequestVersion++;feedMetadataController.abort();feedPager?.dispose();clearFeedMetadata();
     cancelStoryRead();storyOpenTicket++;storyPreviewObserver?.disconnect();storyPreviewObserver=null;storySequence=[];refreshFeedStoryRings();
     globalSearchTicket++;globalSearchController?.abort();refreshQueued=false;visibleFeed=[];renderedIds.clear();sourceState=null;
     posts.replaceChildren();q("#feed-friend-stories")?.replaceChildren();q("#feed-story-view")?.close();
     q("#feed-app").hidden=true;
    }
   })?.data?.subscription;
   if(startupSignal.aborted){subscription?.unsubscribe();return;}
   feedAuthSubscription=subscription;
   window.addEventListener("pagehide",()=>{if(storyRingTimer!==null){clearTimeout(storyRingTimer);storyRingTimer=null;}});
   window.addEventListener("pageshow",event=>{if(event.persisted)refreshFeedStoryRings(true);});
   document.addEventListener("visibilitychange",()=>{if(document.hidden){if(storyRingTimer!==null){clearTimeout(storyRingTimer);storyRingTimer=null;}}else refreshFeedStoryRings(true);});
   const metadata=user.user_metadata||{};
   const parts=[metadata.first_name,metadata.last_name].filter(v=>typeof v==="string"&&v.trim()).map(v=>v.trim());
   displayName=parts.join(" ")||String(metadata.full_name||"").trim()||t("Мій акаунт","My account");
   displayName=Array.from(displayName).slice(0,80).join("");
   const profile=await boundedFeedRead(signal=>window.COLUMN_CONTRACT.run(client,"accounts",fields=>{if(signal?.aborted)throw Error("Feed read cancelled");return withFeedReadSignal(client.from("accounts").select(fields.select("vatra_id")).eq("user_id",user.id).maybeSingle(),signal);},{signal}),{signal:startupSignal});
   if(startupSignal.aborted||metadataInvalidated)return;
    if(profile.error||!validId(profile.data?.vatra_id))throw profile.error||Error("Account unavailable");
   vatraId=String(profile.data.vatra_id);
   pendingDeleteFlush=Promise.resolve().then(()=>window.VATRA_POST_INTERACTIONS?.flushPendingPostDeletes(client,vatraId));
   void pendingDeleteFlush.catch(()=>{});
   window.VATRA_PUBLIC_NAMES?.bindViewer?.(client,user.id);

   const headerName=Array.from((typeof metadata.first_name==="string"&&metadata.first_name.trim()?metadata.first_name.trim():displayName.trim().split(/\s+/)[0])||"VATRA").slice(0,28).join("");
   window.VATRA_AVATAR?.setHeader({client,email:user.email,name:headerName,fullName:displayName,initials:initials(displayName),id:vatraId});
   window.VATRA_AVATAR?.applyRemembered(q("#feed-header-avatar"),user.email);
    if(vatraId){
    void loadAvatars([vatraId]).catch(()=>{});
    try{void Promise.resolve(window.VATRA_PRESENCE?.start(client,vatraId,metadata.gender)).catch(()=>{});}catch(_){}
    try{window.VATRA_NOTIFICATIONS?.start(client,vatraId);}catch(_){}
   }
   if(vatraId){
    for(const link of document.querySelectorAll('a[href="profile"],a[href$="/profile"]')){
     link.href=new URL("id"+vatraId,new URL("./",location.href)).href;
    }
   }
   const searchForm=q("#feed-search-form"),searchInput=q("#feed-search-input");
   searchTerm=(new URLSearchParams(location.search).get("q")||"").trim().slice(0,120);
   if(searchInput)searchInput.value=searchTerm;
   searchForm?.addEventListener("submit",event=>{
    event.preventDefault();
    searchTerm=searchInput.value.trim().slice(0,120);
    invalidateFeedPages(client);
    clearMessage();
    void Promise.allSettled([loadGlobalResults(),loadPosts(true)]);
   });
   searchInput?.addEventListener("search",()=>{
    if(!searchInput.value&&searchTerm){
     searchTerm="";clearMessage();void Promise.allSettled([loadGlobalResults(),loadPosts(true)]);
    }
   });
   const accountMenu=q(".feed-account-menu");
   document.addEventListener("click",event=>{
    if(accountMenu?.open&&!accountMenu.contains(event.target))accountMenu.open=false;
   });
   document.addEventListener("keydown",event=>{
    if(event.key==="Escape"&&accountMenu?.open)accountMenu.open=false;
   });
   more.addEventListener("click",()=>{clearMessage();void loadPosts(false);});
   feedPager=window.VATRA_POST_INTERACTIONS?.bindPostPager?.(more,{canLoad:()=>!loading,load:()=>void loadPosts(false)});
   feedPager?.sync();
   describeFilter();
   for(const button of document.querySelectorAll("[data-feed-filter]")){
    button.addEventListener("click",()=>{
     const next=button.dataset.feedFilter;
     if(!["all","friends","communities"].includes(next)||next===feedFilter)return;
     feedFilter=next;
     describeFilter();
     for(const item of document.querySelectorAll("[data-feed-filter]"))
      item.setAttribute("aria-pressed",String(item.dataset.feedFilter===feedFilter));
     clearMessage();void loadPosts(true);
    });
   }
   bindCreateMenu();
   bindComposer();
   deleteDialog?.addEventListener("close",()=>{pendingDelete=null;});
   q("#feed-delete-cancel")?.addEventListener("click",()=>deleteDialog.close());
   deleteConfirm?.addEventListener("click",deletePost);
   q("#feed-logout")?.addEventListener("click",async()=>{
    const button=q("#feed-logout");button.disabled=true;
    const {error}=await client.auth.signOut({scope:"local"});
    if(error){button.disabled=false;message(t("Не вдалося вийти. Повторіть спробу.","Could not sign out. Please retry."));return;}
    feedMetadataController.abort();cancelStoryRead();storyOpenTicket++;globalSearchTicket++;globalSearchController?.abort();
    window.VATRA_ONBOARDING?.stop();
    try{sessionStorage.setItem("vatra-just-signed-out","1");}catch(_){}
    window.VATRA_AVATAR?.clearHeader();
    location.replace(new URL("./",location.href).href);
   });
   posts.replaceChildren();
   for(let i=0;i<2;i++){
    const card=node("div","feed-post-placeholder ui-feed-post-placeholder-00"+(i+1));
    card.setAttribute("aria-hidden","true");
    card.append(node("span","feed-post-placeholder-head ui-feed-post-placeholder-head-00"+(i+1)),
     node("span","feed-post-placeholder-line ui-feed-post-placeholder-line-00"+(i+1)),
     node("span","feed-post-placeholder-line short ui-feed-post-placeholder-short-00"+(i+1)));
    posts.append(card);
   }
   q("#feed-app").hidden=false;
   q("#feed-loading").hidden=true;
   document.body.dataset.feedReady="true";
   document.body.dataset.authReady="true";
   document.body.classList.remove("vatra-shell-pending");
   window.VATRA_ONBOARDING?.start({client,memberId:vatraId,authUserId:user.id,createdAt:user.created_at});
   void Promise.allSettled([loadPosts(true),loadStories(),loadGlobalResults()]);
  }catch(error){
   if(startupSignal.aborted||metadataInvalidated)return;
   if(document.body.dataset.authReady!=="true"){
    stopFeedStartup();
    showErrorAtGate(t("Не вдалося підключитися до VATRA.","Could not connect to VATRA."));
    return;
   }
   const illustrated=window.VATRA_SERVICE_NOTICE?.report(error,{session:true,retry:()=>location.reload()});
   if(illustrated)clearMessage();
   else message(t("Не вдалося завантажити стрічку. Оновіть сторінку.",
    "Could not load the feed. Refresh the page."));
  }
 }
 init();
})();
