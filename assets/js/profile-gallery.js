(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
async function archivePhotoPost(client,post,ownId){
 const owner=String(ownId||"");
 if(!/^[1-9][0-9]{0,18}$/.test(owner)||String(post?.author_vatra_id)!==owner||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(post?.id||"")))return false;
 const {data,error}=await window.VATRA_COLUMN_CONTRACT.run(client,"feed_posts",fields=>client.from("feed_posts").update({archived_at:new Date().toISOString(),pinned_at:null})
  .eq("id",post.id).eq(fields.column("author_vatra_id"),ownId).is("archived_at",null).select("id").maybeSingle());
 return !error&&data?.id===post.id;
}
function mount({client,targetId,ownId,userId,q,node,t,home}){
 const archivingPosts=new Set();
 async function archiveFromPhoto(post){
  if(String(targetId)!==String(ownId)||archivingPosts.has(post.id))return;
  archivingPosts.add(post.id);
  try{
   if(!await archivePhotoPost(client,post,ownId))throw Error("Archive failed");
   window.dispatchEvent(new Event("vatra:profile-media-changed"));
  }catch(_){window.VATRA_TOAST?.show?.(t("Не вдалося архівувати публікацію.","Could not archive post."),"error");}
  finally{archivingPosts.delete(post.id);}
 }
 for(const settings of [
  {kind:"image",tab:"#profile-tab-photos",list:"#profile-photo-gallery",empty:"#profile-photos-empty",more:"#profile-photos-more"},
  {kind:"video",tab:"#profile-tab-videos",list:"#profile-video-gallery",empty:"#profile-videos-empty",more:"#profile-videos-more"},
  {kind:"video",clip:true,tab:"#profile-tab-clips",list:"#profile-clips-gallery",empty:"#profile-clips-empty",more:"#profile-clips-more"}
 ]){
  const tab=q(settings.tab),list=q(settings.list),empty=q(settings.empty),more=q(settings.more);
  if(!tab||!list||!empty||!more)continue;
  let busy=false,offset=0,photoEntries=[],hasMore=false,refreshedAt=0,refreshQueued=false;
  const REUSE_MS=20000;
  const batchSize=settings.kind==="image"?6:12;
  const load=async(append=false)=>{
   if(busy)return;
   busy=true;list.setAttribute("aria-busy","true");more.disabled=true;
   if(!append){
    offset=0;photoEntries=[];hasMore=false;refreshedAt=0;
    const placeholders=Array.from({length:3},(_,i)=>{
     const tile=node("div","profile-media-placeholder ui-profile-media-placeholder-"+settings.kind+"-"+i);
     tile.setAttribute("aria-hidden","true");return tile;
    });
    list.replaceChildren(...placeholders);
   }
   empty.hidden=true;
   try{
    const contains=JSON.stringify([{media_kind:settings.kind}]);
    const {data,error}=await window.VATRA_COLUMN_CONTRACT.run(client,"feed_posts",fields=>{
    let query=client.from("feed_posts")
     .select(fields.select("id,author_vatra_id,body,visibility,comments_enabled,created_at,media_kind,media_path,media_items"))
     .eq(fields.column("author_vatra_id"),targetId).eq("is_clip",!!settings.clip)
     .or("media_kind.eq."+settings.kind+",media_items.cs."+contains);
    if(typeof query.is==="function")query=query.is("archived_at",null);
    return query.order("created_at",{ascending:false}).order("id",{ascending:false})
     .range(offset,offset+batchSize-1);});
    if(error)throw error;
    if(!append)list.replaceChildren();
    for(const post of data||[]){
     const items=Array.isArray(post.media_items)?post.media_items.filter(item=>
      item?.media_kind===settings.kind&&typeof item.media_path==="string"&&!!item.media_path):[];
     if(!items.length&&post.media_kind===settings.kind&&typeof post.media_path==="string"&&post.media_path)
      items.push({media_kind:post.media_kind,media_path:post.media_path});
     for(const item of settings.clip?items.slice(0,1):items){
      const tile=node("article","profile-media-tile ui-profile-media-tile-001");
      tile.setAttribute("aria-label",settings.clip?t("Кліп","Clip"):settings.kind==="image"?t("Фото","Photo"):t("Відео","Video"));
      list.append(tile);
      const selected=Array.isArray(post.media_items)&&post.media_items.length?
       {...post,media_items:[item]}:post;
      if(settings.kind==="image"){
       photoEntries.push({post,item});
       const removePhoto=(post,item)=>document.dispatchEvent(new CustomEvent("vatra:delete-post-photo",{detail:{id:"post:"+post.id+":"+item.media_path,source:"post",post_id:post.id,media_path:item.media_path}}));
       if(String(ownId)===String(targetId)){
        const selectionRow={id:"post:"+post.id+":"+item.media_path,source:"post",post_id:post.id,media_path:item.media_path};
        const selectPhoto=()=>tile.dispatchEvent(new CustomEvent("vatra:select-post-photo",{bubbles:true,detail:selectionRow}));
        const mark=node("button","vatra-album-select-photo-001");mark.type="button";mark.dataset.vatraSelectPhoto=selectionRow.id;mark.hidden=true;mark.setAttribute("aria-label",t("Вибрати фотографію","Select photo"));mark.addEventListener("click",selectPhoto);tile.append(mark);
        const details=node("details","ui-vatra-album-tile-menu-001"),trigger=node("summary","vatra-album-tile-menu-trigger-001","•••"),menu=node("div","ui-vatra-album-tile-menu-items-001");
        trigger.setAttribute("aria-label",t("Дії з фотографією","Photo actions"));
        const dots=window.VATRA_POST_MEDIA?.photoMenuIcon("dots");if(dots)trigger.replaceChildren(dots);
        const action=(uk,en,handler)=>{const key={"Download":"download","Go to post":"post","Make profile photo":"avatar","Select":"select","Archive":"archive","Delete":"trash"}[en];const button=node("button",key==="trash"?"vatra-album-photo-menu-danger-001":"vatra-album-photo-menu-item-001");button.type="button";const label=node("span","vatra-photo-menu-label-001",t(uk,en));const icon=window.VATRA_POST_MEDIA?.photoMenuIcon(key);if(icon)button.append(icon);button.append(label);button.onclick=()=>{details.open=false;void handler();};menu.append(button);};
        action("Вибрати","Select",selectPhoto);
        action("Архівувати","Archive",()=>archiveFromPhoto(post));
        action("Видалити","Delete",()=>removePhoto(post,item));
        details.append(trigger,menu);tile.append(details);
        window.VATRA_POST_MEDIA?.bindPhotoTileMenu?.(details,trigger);
       }
       tile.addEventListener("click",event=>{
        const trigger=event.target?.closest?.(".vatra-post-gallery-tile,.vatra-feed-post-media-open-001");
        if(!trigger)return;
        if(trigger.classList.contains("vatra-post-gallery-tile")&&
         (!trigger.classList.contains("is-gallery-ready")||trigger.getAttribute("aria-busy")==="true"))return;
        if(trigger.classList.contains("vatra-feed-post-media-open-001")&&!trigger.querySelector("img"))return;
        event.preventDefault();event.stopPropagation();event.stopImmediatePropagation();
        if(tile.closest(".vatra-album-selection-active-001")){tile.querySelector("[data-vatra-select-photo]")?.click();return;}
        void window.VATRA_POST_MEDIA?.openPostPhoto(client,post,item,{ownId,userId,items:photoEntries,removePost:post=>document.dispatchEvent(new CustomEvent("vatra:delete-whole-photo-post",{detail:{post_id:post.id}})),hasMore:()=>hasMore,loadMore:()=>load(true)});
       },true);
      }
      if(settings.clip){
       const open=node("a","vatra-profile-clip-open-001",t("Відкрити кліп","Open clip"));
       open.href=new URL("clips?clip="+encodeURIComponent(post.id),home).href;
       void window.VATRA_POST_MEDIA?.mount(client,selected,tile).then(()=>{if(tile.isConnected)tile.append(open);});
      }else void window.VATRA_POST_MEDIA?.mount(client,selected,tile);
     }
    }
    if(settings.kind==="image")list.dispatchEvent(new CustomEvent("vatra:photo-tiles-rendered",{bubbles:true}));
    offset+=(data||[]).length;
    hasMore=(data||[]).length===batchSize;more.hidden=!hasMore;
    if(!append&&!refreshQueued)refreshedAt=Date.now();
    if(!list.children.length){
     empty.textContent=settings.clip?t("Кліпів поки немає.","No clips yet."):settings.kind==="image"?t("Фотографій поки немає.","No photos yet."):
      t("Відео поки немає.","No videos yet.");
     empty.hidden=false;
    }
   }catch(_){
    if(!append)list.replaceChildren();
    empty.textContent=t("Не вдалося завантажити медіа.","Could not load media.");
    empty.hidden=false;
   }finally{
    busy=false;list.setAttribute("aria-busy","false");more.disabled=false;
    if(refreshQueued){refreshQueued=false;if(tab.getAttribute("aria-selected")==="true")void load();}
   }
  };
  const activate=()=>{
   if(tab.getAttribute("aria-selected")==="true"&&(!refreshedAt||Date.now()-refreshedAt>=REUSE_MS))void load();
  };
  new MutationObserver(activate).observe(tab,{attributes:true,attributeFilter:["aria-selected"]});
  window.addEventListener("vatra:profile-media-changed",()=>{
   refreshedAt=0;
   if(busy){refreshQueued=true;return;}
   activate();
  });
  activate();
  more.addEventListener("click",()=>void load(true));
 }
}
window.VATRA_PROFILE_GALLERY=Object.freeze({mount});
})();
