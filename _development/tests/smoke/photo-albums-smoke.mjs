import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext,Script} from "node:vm";

const [script,css,html,profile,commentRow,sql,indexes,summarySql,redisPolicy,featureLoader]=await Promise.all([
 "assets/js/photo-albums.js","assets/css/photo-albums.css","profile.html",
 "assets/js/profile.js","assets/js/profile-avatar-comment-row.js",
 "_development/supabase/migrations/20261122122000_photo_albums_private_storage.sql",
 "_development/supabase/migrations/20261122123500_album_foreign_key_indexes.sql",
 "_development/supabase/migrations/20261122134500_photo_album_summary_view.sql",
 "_development/docs/redis-cache-policy.md","assets/js/feature-loader.js"
].map(path=>readFile(path,"utf8")));
assert.doesNotThrow(()=>new Script(script),"Album script must parse as JavaScript");
const window={};
runInNewContext(script,{window});
assert.equal(typeof window.VATRA_ALBUMS?.mount,"function","Album module must export a single mount API");

assert.ok(
 !html.includes('src="assets/js/photo-albums.js?rev=')&&
 !html.includes('href="assets/css/photo-albums.css?rev=')&&
 html.includes('assets/js/feature-loader.js?rev=')&&
 featureLoader.includes('assets/js/photo-albums.js?rev=')&&
 featureLoader.includes('assets/css/photo-albums.css?rev=')&&
 profile.includes('setupLazyProfileAlbums(client,ownId,targetId,user.id,isMine)')&&
 profile.includes('window.VATRA_FEATURES.load("albums")')&&
 script.includes('section.dataset.vatraAlbumsReady="true"'),
 "Photo albums must initialize once using existing authenticated profile state"
);
assert.ok(html.includes('data-profile-archive="archive-photos"')&&html.includes('data-profile-panel="archive-photos"')&&
 script.includes("tabs.append(postTab,albumTab)")&&!script.includes("const archiveTab=")&&
 script.includes("archiveSection.append(archivePane)")&&script.includes("archiveSection.prepend(bulk)")&&
 profile.includes('["saved","archive-stories","archive-posts","archive-photos"].includes(name)'),
 "Photo archive must be a separate owner-only profile archive section with existing bulk actions");
for(const marker of [
 'photo_albums").insert','photo_albums").update','photo_albums").delete',
 'album_photos").insert','album_photos").delete','photo_album-comments").insert',
 'photo_album-comments").delete','show_in_photos','visibility','comments_mode',
 'createSignedUrl(path,120)','upload(path,file,','remove([row.media_path])',
 'window.VATRA_OPEN_PROFILE_AVATAR',
 'const requested=photoParams.get("album")'
]){
 assert.ok(script.includes(marker),"Album implementation missing core function: "+marker);
}
assert.ok(
 sql.includes("alter table public.photo_albums enable row level security")&&
 sql.includes("alter table public.album_photos enable row level security")&&
 sql.includes("alter table public.photo_album_comments enable row level security")&&
 sql.includes("revoke all on public.photo_albums,public.album_photos,public.photo_album_comments from anon")&&
 sql.includes("create policy vatra_albums_reader")&&
 sql.includes("create policy vatra_album_storage_read")&&
 sql.includes("bucket_id='album-photos'")&&
 sql.includes("values('album-photos','album-photos',false,31457280")&&
 sql.includes("create policy vatra_album_storage_owner_upload")&&
 sql.includes("create policy vatra_album_storage_owner_delete")&&
 sql.includes("vatra_admin_private.allowed()"),
 "Albums must persist with owner-only writes, scoped reads and private Storage RLS"
);
assert.ok(
 !sql.includes("security definer")&&
 !sql.includes("service_role")&&
 !script.includes(".getPublicUrl(path)")&&
 !script.includes('storage.from("album-photos").getPublicUrl')&&
 !script.includes("REDIS_URL"),
 "Album access must not rely on elevated keys, public storage URLs or shared Redis"
);
assert.ok(indexes.includes("album_photos_owner_vatra_id_idx")&&
 indexes.includes("photo_album_comments_author_id_idx")&&
 indexes.includes("photo_album_comments_author_vatra_id_idx"),
 "New album foreign keys must be indexed"
);
assert.ok(
 summarySql.includes("security_invoker = true")&&
 summarySql.includes("revoke all on public.photo_album_summaries from public, anon")&&
 summarySql.includes("grant select on public.photo_album_summaries to authenticated")&&
 summarySql.includes("where p.album_id=a.id order by p.created_at desc")&&
 summarySql.includes("count(*)::integer"),
 "Album summary must obey viewer RLS and return indexed covers with exact counts"
);
assert.ok(
 script.includes('client.from("photo_album-summaries")')&&
 script.includes('loadFeaturedPage(true)')&&
 script.includes('loadAvatarPage(true)')&&
 script.includes("const PAGE_SIZE=18,FEATURED_LIMIT=12")&&
 script.includes(".range(offset,offset+PAGE_SIZE)")&&
 script.includes("state.photoHasMore")&&
 script.includes("state.photosBusy")&&
 script.includes("new IntersectionObserver(records=>")&&script.includes("observer.observe(entry.tile)")&&script.includes("const limit=constrained()?2:4")&&
 script.includes("pendingSignatures.has(path)")&&
 script.includes('client.auth?.onAuthStateChange?.((event,session)=>')&&
 script.includes('viewer===signatureViewer)return')&&
 script.includes('signatureGeneration++;signed.clear();pendingSignatures.clear()')&&
 script.includes('bucket.createSignedUrls(batch.map(([path])=>path),120)')&&
 !script.includes('.in("album_id",ids)\n     .order("created_at",{ascending:false}).limit(1000)')&&
 css.includes(".vatra-albums-more-photos-001{"),
 "Album photos must be bounded, progressively paged, lazily signed and invalidated after auth"
);
assert.ok(
 css.includes("body.profile-page .ui-vatra-albums-grid-001{")&&
 css.includes("body.profile-page .ui-vatra-albums-dialog-001{")&&
 css.includes("body.profile-page .ui-vatra-album-viewer-001{")&&
 css.includes("@media(max-width:440px)")&&
 script.includes("formDialog.showModal()")&&
 script.includes("photoDialog.showModal()")&&
 script.includes('photoClose.setAttribute("aria-label"'),
 "Album UI must be VATRA-scoped, responsive and keyboard-dismissable"
);
assert.ok(
 redisPolicy.includes("never")&&
 redisPolicy.includes("Search requests and")&&
 !script.includes("redis"),
 "Album privacy cannot be implemented by a shared public Redis cache"
);

const photoSchema=await readFile("_development/supabase/migrations/20261122140000_photo_per_image_comments_personal_album.sql","utf8");
const media=await readFile("assets/js/post-media.js","utf8");
const gallery=await readFile("assets/js/profile-gallery.js","utf8");
assert.ok(
 script.includes('t("Фотографії","Photos")')&&
 !script.includes('t("Знімки","Photos")')&&
 script.includes('state.uploadMode="personal"')&&
 script.includes("ensurePersonalAlbum()")&&
 script.includes("is_personal:true")&&
 script.includes("const visibleAlbums=state.albums.filter(album=>!album.is_personal)")&&
 script.includes("state.albums.find(a=>a.id===state.selected&&!a.is_personal)")&&
 script.includes("async function addExistingPhotos(album)")&&
 script.includes("ranks[album.visibility]<=ranks[a.visibility]")&&
 script.includes('caption:row.caption||""')&&
 script.includes('photo_id:photo?.id||null')&&
 script.includes('client.from("album_photo-likes")')&&
 script.includes('commentsList.prepend(pending)')&&
 script.includes('commentsList.prepend(commentRow')===false&&
 script.includes('const PAGE_SIZE=18,FEATURED_LIMIT=12')&&
 gallery.includes("openPostPhoto(client,post,item,{ownId,userId,items:photoEntries,removePost:post=>document.dispatchEvent")&&
 gallery.includes('new CustomEvent("vatra:delete-whole-photo-post",{detail:{post_id:post.id}})')&&
 gallery.includes("hasMore:()=>hasMore,loadMore:()=>load(true)")&&
 media.includes("mediaFooterDelete.onclick=()=>settings.removePost(post)")&&
 script.includes('document.addEventListener("vatra:delete-whole-photo-post"')&&
 script.includes('if(isMine)void deleteWholePhotoPost(event.detail?.post_id)')&&
 script.includes('client.from("feed_posts").delete().eq("id",id).eq(fields.column("author_vatra_id"),ownId)')&&
 profile.includes("window.VATRA_OPEN_PROFILE_AVATAR=path=>")&&
 media.includes("openPostPhoto,photoNavigation,photoMenuIcon,bindPhotoTileMenu,renderStory"),
 "Source-aware photographs, direct uploads, per-photo interactions and incremental loading must remain intact"
);
assert.ok(
 photoSchema.includes("add column if not exists is_personal")&&
 photoSchema.includes("add column if not exists photo_id uuid references public.album_photos(id) on delete cascade")&&
 photoSchema.includes("vatra_album_comment_photo_matches_album")&&
 photoSchema.includes("create table if not exists public.album_photo_likes")&&
 photoSchema.includes("alter table public.album_photo_likes enable row level security")&&
 photoSchema.includes("security_invoker = true")&&
 !photoSchema.includes("security definer"),
 "Photo source metadata, per-photo comment relationship and like RLS migration must be present"
);

const actionsMigration=await readFile("_development/supabase/migrations/20261122154500_photo_actions_pin_owner_update.sql","utf8");
assert.ok(
 script.includes('vatra-post-media-viewer ui-vatra-album-viewer-001')&&
 script.includes('ui-vatra-post-media-side-001 ui-vatra-album-photo-side-001')&&
 script.includes("photoSide.append(commentsBox)")&&
 script.includes('t("Завантажити","Download")')&&
 script.includes('t("Вибрати","Select")')&&
 script.includes('t("Архівувати","Archive")')&&
 script.includes('t("Видалити","Delete")')&&
 script.includes('ui-vatra-album-tile-menu-001')&&
 script.includes('photoActionButtons(photo,album)')&&
 script.includes('client.storage.from(BUCKET).download(row.media_path)')&&
 script.includes('state.pendingPhotoId')&&
 script.includes('photo_album-comments")')&&
 css.includes('.ui-vatra-album-photo-side-001')&&
 css.includes('.ui-vatra-album-tile-menu-items-001'),
 "Standalone photos must use consistent photo viewer layout with VK-style photo actions on tiles and in full screen"
);
assert.ok(
 script.includes("uploadBar.value=done+failed")&&
 script.includes('status.textContent=t("Завантажується…","Uploading…")')&&
 script.includes('uploadGrid.replaceChildren()')&&
 script.includes('photoLoading.hidden=false')&&
 script.includes('uploadPreviewUrls=[]'),
 "Photo upload and image-loading progress must be real and clean up previews"
);
assert.ok(
 actionsMigration.includes("pinned_at")&&
 actionsMigration.includes("vatra_album_photos_owner_update")&&
 actionsMigration.includes("vatra_album_photo_preserve_source")&&
 actionsMigration.includes("raise exception 'Photo source is immutable'")&&
 !actionsMigration.includes("security definer"),
 "Pinned photos must retain source identity and owner-only RLS updates"
);
assert.ok(!profile.includes("updateAvatarProgress")&&!html.includes('id="profile-avatar-upload-progress"'),"A single avatar must not display a file count");
assert.ok(commentRow.includes('client.from("avatar_comments").delete()')&&
 commentRow.includes('.eq("id",item.id).eq("author_id",userId).select("id").maybeSingle()')&&
 profile.includes('rows.length?await window.VATRA_FEATURES.load("avatar-comment-row"):null')&&
 profile.includes('avatarCommentPages.clear()')&&
 !html.includes('id="profile-photo-download"')&&!html.includes('id="profile-photo-open-album"'),
 "Avatar viewer must not include album/download actions");
assert.ok(
 media.includes('function mediaDescription({kind,limit,translate=tr,onSave,onError})')&&
 media.includes('if(post&&kind==="image"&&attachmentCount===1)')&&
 media.includes('description.paint(post.body,mine)')&&
 media.includes('client.from("feed_posts").update({body}).eq("id",post.id).eq(fields.column("author_vatra_id"),ownerId)')&&
 script.includes('VATRA_POST_MEDIA.mediaDescription({kind:"album-photo"')&&
 script.includes('photoCaptionEditor.paint(state.currentPhoto?.caption,isMine)')&&
 script.includes('client.from("album_photos").update({caption}).eq("id",row.id).eq(fields.column("owner_vatra_id"),ownId)')&&
 script.includes('photoCaptionEditor.reset()')&&
 !profile.includes('VATRA_POST_MEDIA.mediaDescription({kind:"avatar-photo"')&&
 !profile.includes("loadAvatarDescription")&&
 !profile.includes('from("avatar_photo_descriptions").upsert')&&!profile.includes('from("avatar_photo-descriptions").upsert')&&
 profile.includes("VATRA_USE_PHOTO_AS_AVATAR"),
 "Only single-post and ordinary album photos may have descriptions; preserve owner-scoped writes and avatar selection"
);

const feedCss=await readFile("assets/css/feed.css","utf8");
assert.ok(
 script.includes('const portrait=make("a","vatra-album-comment-avatar-001")')&&
 script.includes('void paintAvatars(portraits,ticket)')&&
 script.includes('window.VATRA_AVATAR.paths(client,ids)')&&
 script.includes('const commentsAvatar=make("span","vatra-album-comment-composer-avatar-001")')&&
 script.includes('void paintComposerAvatar()')&&
 script.includes('photoAuthorImage.classList.toggle("has-photo"')&&
 css.includes(".vatra-album-comment-avatar-001")&&
 css.includes(".vatra-album-comment-composer-avatar-001")&&
 css.includes(".ui-vatra-album-photo-author-001")&&
 media.includes('header.append(avatar,author);host.append(header)')&&
 media.includes('const head=container?.querySelector(".feed-post-header")||postCard?.querySelector(".feed-post-header")')&&
 feedCss.includes(".vatra-post-comment-send-001:disabled{opacity:.42;cursor:not-allowed}")&&
 !feedCss.includes(".vatra-post-comment-send-001:disabled{display:none!important}"),
 "All photo viewer contexts must preserve author portraits, composer controls and visible send buttons"
);
assert.ok(
 script.includes('commentsForm.append(commentsComposer,emojiPanel)')&&
 script.includes('commentsInput.addEventListener("input"')&&
 script.includes('commentsSend.disabled=!commentsInput.value.trim()')&&
 css.includes("body.profile-page .ui-vatra-album-comments-dialog-001 .vatra-album-comments-composer-001{")&&
 css.includes("body.profile-page .ui-vatra-album-comments-dialog-001 .vatra-media-send-unified-001:disabled{")&&
 css.includes("body.profile-page .ui-vatra-album-comments-dialog-001 .vatra-album-comments-emoji-panel-001[hidden]"),
 "Standalone album comment modal must retain a compact, accessible composer after photo-viewer unification"
);
console.log("VATRA albums: syntax, navigation, CRUD, private Storage, RLS, responsive UI and cache isolation passed.");

assert.ok(!profile.includes('from("avatar_photo_descriptions").select')&&!profile.includes('from("avatar_photo-descriptions").select')&&!profile.includes('from("avatar_photo_descriptions").upsert')&&!profile.includes('from("avatar_photo-descriptions").upsert'),"Avatar viewer must not read or edit descriptions");
assert.ok(script.includes("selectedPhotos=new Map()")&&script.includes("selectPhoto(photo)")&&script.includes("bulkDelete"),"Album multi-selection must manage actual photo rows");

const photoActions=await readFile("_development/supabase/migrations/20261124065500_avatar_photo_descriptions.sql","utf8");
assert.ok(photoActions.includes("on update cascade on delete cascade")&&photoActions.includes("Moving a photo must not expand its audience")&&photoActions.includes("vatra_album_photos_archive_visibility"),"Logical moves preserve discussion and never widen the audience; archive is owner-only");
assert.ok(script.includes("loadArchive")&&script.includes('client.from("album_photos").update({archived_at:restore?null:new Date().toISOString()})'),"Photo archive retains owner-scoped writes");

assert.ok(gallery.includes("vatra:select-post-photo")&&script.includes('source:"avatar"')&&script.includes("downloadSource(row)")&&script.includes("bulkMenu.append(bulkDownload,bulkDelete)")&&script.includes("deleteSelected"),"Mixed source selection must allow safe source-specific deletion");

assert.ok(media.includes("photoNavigation")&&gallery.includes("items:photoEntries")&&gallery.includes("loadMore:()=>load(true)")&&script.includes("photoNavigation(photoContent"),"All photo viewers must navigate their source gallery");
assert.ok(script.includes("if(!await window.VATRA_POST_MEDIA.removeGallery(")&&script.includes("if(removed.error)throw removed.error;"),"Photo deletion must report Storage cleanup failures instead of false success");


// Profile gallery retry buttons must remain actionable; quick tab returns reuse
// the existing authenticated page, while a media mutation forces a fresh read.
{
 let requests=0,opened=0,observer,change;
 const el=()=>({attrs:new Map(),children:[],listeners:{},hidden:false,
  setAttribute(k,v){this.attrs.set(k,v)},getAttribute(k){return this.attrs.get(k)},
  append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.children=nodes},
  addEventListener(k,fn){this.listeners[k]=fn},dispatchEvent(){},closest(){return null}
 });
 const tab=el(),list=el(),empty=el(),more=el();
 tab.setAttribute("aria-selected","true");
 const elements={"#profile-tab-photos":tab,"#profile-photo-gallery":list,"#profile-photos-empty":empty,"#profile-photos-more":more};
 const mockWindow={VATRA_POST_MEDIA:{mount:async()=>{},openPostPhoto:()=>{opened++}},
  addEventListener(k,fn){if(k==="vatra:profile-media-changed")change=fn}};
 class Observer{constructor(fn){observer=fn}observe(){}}
 const post={id:"p",author_vatra_id:2,media_kind:"image",media_path:"2/posts/photo.jpg"};
 const client={from(){requests++;const chain={};for(const k of ["select","eq","or","is","order"])chain[k]=()=>chain;
  chain.range=async()=>({data:[post],error:null});return chain}};
 const galleryEnv={window:mockWindow,MutationObserver:Observer,CustomEvent:class{constructor(type){this.type=type}}};
 runInNewContext(await readFile("assets/js/column-contract.js","utf8"),galleryEnv);
 runInNewContext(gallery,galleryEnv);
 mockWindow.VATRA_PROFILE_GALLERY.mount({client,targetId:2,ownId:1,userId:"u",q:id=>elements[id],node:el,t:(uk,en)=>en,home:"https://example.test/"});
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 await settle();
 assert.equal(requests,1);
 assert.equal(list.children.length,1);
 const click=list.children[0].listeners.click;
 function hit(classes,busy=false,image=false){
  let stopped=false;
  const trigger={classList:{contains:c=>classes.includes(c)},getAttribute:()=>busy?"true":null,querySelector:()=>image?{}:null};
  click({target:{closest:()=>trigger},preventDefault(){stopped=true},stopPropagation(){},stopImmediatePropagation(){}});
  return stopped;
 }
 assert.equal(hit(["vatra-post-gallery-tile","is-gallery-unavailable"]),false);
 assert.equal(hit(["vatra-post-gallery-tile","is-gallery-ready"],true),false);
 assert.equal(hit(["vatra-feed-post-media-open-001"]),false);
 assert.equal(opened,0);
 assert.equal(hit(["vatra-post-gallery-tile","is-gallery-ready"]),true);
 assert.equal(hit(["vatra-feed-post-media-open-001"],false,true),true);
 assert.equal(opened,2);
 tab.setAttribute("aria-selected","false");observer();
 tab.setAttribute("aria-selected","true");observer();
 await settle();assert.equal(requests,1,"Quick tab return must not repeat the page query");
 change();await settle();assert.equal(requests,2,"Media change must invalidate gallery reuse");
 tab.setAttribute("aria-selected","false");change();await settle();assert.equal(requests,2,"Hidden tab must not fetch");
 tab.setAttribute("aria-selected","true");observer();await settle();assert.equal(requests,3,"Reopened invalidated gallery must refresh");
}
console.log("VATRA profile gallery: retry routing, quick tab reuse and mutation invalidation passed.");

{
 const profile=await readFile("assets/js/profile.js","utf8");
 const html=await readFile("profile.html","utf8");
 const css=await readFile("assets/css/photo-albums.css","utf8");
 const login=await readFile("assets/css/log-in.css","utf8");
 assert.ok(gallery.includes('action("Вибрати","Select",selectPhoto)')&&gallery.includes('action("Архівувати","Archive",()=>archiveFromPhoto(post))')&&gallery.includes('action("Видалити","Delete"')&&!gallery.includes('action("Перейти до публікації"'),"Post photo tile menu contains only Select, Archive and Delete");
 assert.ok(profile.includes('if(focusPost)query=query.eq("id",focusPost)')&&profile.includes('?.("posts")'),"Profile deep link must select the publication tab and fetch the exact post");
 for(const id of ["messenger","gift","hide-news","post-notice","story-notice","remove-friend"])assert.ok(html.includes('id="profile-'+id+'"'));
 assert.ok(profile.includes("friendAction.hidden=accepted;messenger.hidden=false;gift.hidden=!accepted;"));
 assert.ok(css.includes(".vatra-album-select-photo-001[aria-pressed=true]::before"));
 assert.ok(gallery.includes('bindPhotoTileMenu?.(details,trigger)')&&
  script.split('bindPhotoTileMenu(menu,trigger)').length===3&&
  media.includes('timer=setTimeout(close,180)')&&media.includes('event.key!=="Escape"'),
  "All three photo tile sources must share delayed mouse dismissal and keyboard Escape");
 assert.ok(login.includes("margin-block-start:clamp(7px,1.2vh,16px)"));
}
console.log("VATRA profile: deep-linked photos, selection marks, contact actions and responsive login copy verified.");

// Hidden images must retain a layout box so IntersectionObserver can reveal them.
for(const selector of ["ui-vatra-albums-cover-image-001","ui-vatra-album-photo-image-001"]){
 const rule=css.match(new RegExp(selector+"\\:not\\(\\[src\\]\\)[^{}]*\\{([^}]+)\\}"))?.[1];
 assert.ok(rule&&rule.includes("visibility:hidden")&&!rule.includes("display:none"),selector+" must intersect before receiving a URL");
}
assert.ok(css.includes(".vatra-album-photo-loading-001{position:absolute")&&script.includes('photoLoadController?.abort()')&&script.includes('photoLoadError(row,album)'));
{
 const source=script.slice(script.indexOf("  function discardSignature("),script.indexOf("  async function revealImage("));
 const signed=new Map(),urls=["https://example.test/expired","https://example.test/fresh"];let calls=0;
 const env={signed,signatureGeneration:0,signedUrl:async path=>{const url=urls[calls++];signed.set(path,{url});return url;},setTimeout,clearTimeout};
 runInNewContext(source+";globalThis.load=loadAlbumImage;",env);
 const events=new Map(),image={complete:false,naturalWidth:0,addEventListener(k,fn){events.set(k,fn);},removeEventListener(k){events.delete(k);},set src(url){queueMicrotask(()=>{if(url.endsWith("fresh")){this.naturalWidth=10;events.get("load")?.();}else events.get("error")?.();});}};
 assert.equal(await env.load(image,"owner/albums/photo.jpg",()=>true),true);assert.equal(calls,2);assert.equal(signed.get("owner/albums/photo.jpg").url,urls[1]);
}
console.log("VATRA album preview visibility, expired signature recovery and viewer overlay checked.");

// Photo actions must have an accessible name, never a visible Like label.
assert.ok(script.includes('button("vatra-album-viewer-like-001","",')&&script.includes('photoLike.setAttribute("aria-label",photoLiked?')&&script.includes('photoLike.append(photoLikeNumber)'));
assert.ok(script.includes('icon.setAttribute("width","46");icon.setAttribute("height","46")'));
assert.ok(css.includes('.ui-vatra-album-comments-dialog-001 .vatra-media-empty-icon-unified-001{display:block;flex:none;width:46px;height:46px')&&css.includes('.ui-vatra-album-comments-dialog-001 .vatra-media-empty-unified-001{display:flex;flex-direction:column;align-items:center;justify-content:center'));
console.log("VATRA album viewer: icon-only like and standalone empty comments sizing verified.");

{
 const albumList=script.slice(script.indexOf("  function renderAlbumPane(){"),script.indexOf("  async function loadAlbumPage("));
 assert.ok(!albumList.includes("const virtual=")&&!albumList.includes("VATRA_OPEN_PROFILE_AVATAR")&&!albumList.includes("state.avatarList"),"Profile photos must not be listed as an album");
 assert.ok(albumList.includes('const visibleAlbums=state.albums.filter(album=>!album.is_personal)')&&albumList.includes('album.cover_path?{media_path:album.cover_path}:null'),"Only real albums use their own summary cover");
 assert.ok(script.includes("observer.observe(entry.tile)")&&script.includes("const tile=image.parentElement;"),"Observe the laid-out tile instead of the not-yet-loaded image");
 assert.ok(photoActions.includes("p.album_id=a.id and p.archived_at is null\n  order by p.created_at desc,p.id desc limit 1) as cover_path"),"The latest active photo from the same album must be its cover regardless of pin order");
 assert.ok(script.includes("async function refreshPhotoLists(){\n   endSelection();await loadAlbums();"),"Media mutations must refresh album summaries");
}
console.log("VATRA albums: no virtual avatar album, latest active album cover and stable lazy target verified.");

assert.ok(!script.includes('state.uploadMode="personal-edit"')&&!script.includes('state.uploadMode="album-edit"')&&script.includes('await storeAlbumPhoto(file,album,active)')&&script.includes('generation===signatureGeneration')&&!css.includes('.vatra-albums-edit-upload'),"One upload action; existing editor remains available in viewer");

{
 const start=script.indexOf("  function renderPhotoViewerMenu("),end=script.indexOf("  function comparePhotos(",start);
 assert.ok(start>=0&&end>start);
 const menu=script.slice(start,end);
 assert.ok(menu.includes('photoMoreItems.replaceChildren(edit,avatar,original)')&&menu.includes('if(!isMine){photoMoreItems.replaceChildren();return;}')&&!menu.includes('photoActionButtons('),"Viewer must expose editor, profile photo and original; tile actions remain separate");
 assert.ok(script.includes('const photoDelete=button(')&&script.includes('await storeAlbumPhoto(edited,album,active)')&&script.includes('continueLabel:t("Зберегти копію","Save copy")'),"Plain footer delete and explicit non-destructive edited copy");
}

{
 const start=script.indexOf("  let settle=null;"),end=script.indexOf("  const photoDialog=",start);
 assert.ok(start>=0&&end>start);
 const handlers={},buttons={},dialog={open:false,isConnected:true,showModal(){this.open=true;},close(){this.open=false;},addEventListener(type,fn){handlers[type]=fn;}};
 const env={confirmDialog:dialog,confirmTitle:{},confirmNote:{},confirmCancel:{addEventListener(type,fn){buttons.cancel=fn;}},confirmDelete:{addEventListener(type,fn){buttons.delete=fn;}},section:{isConnected:true},signatureGeneration:0,signatureViewer:"viewer",userId:"viewer",cancelDeleteConfirmation:()=>{}};
 runInNewContext(script.slice(start,end)+"\nglobalThis.ask=askDelete;",env);
 const first=env.ask("Delete photo","Confirm");assert.ok(dialog.open);
 assert.equal(await env.ask("Duplicate","Ignored"),false);
 buttons.delete();assert.equal(await first,true);
 const old=env.ask("Delete photo","Confirm");env.signatureGeneration++;env.signatureViewer="other";env.cancelDeleteConfirmation();
 assert.equal(await old,false);assert.equal(dialog.open,false);assert.equal(await env.ask("Delete photo","Confirm"),false);
 env.signatureViewer="viewer";
 const closed=env.ask("Delete photo","Confirm");dialog.close();handlers.close();assert.equal(await closed,false);
 const stale=env.ask("Delete photo","Confirm");env.signatureGeneration++;buttons.delete();assert.equal(await stale,false);
 const fresh=env.ask("Delete photo","Confirm");buttons.cancel();assert.equal(await fresh,false);
 env.section.isConnected=false;assert.equal(await env.ask("Delete photo","Confirm"),false);
}
console.log("VATRA album confirmations: duplicate rejection, external close, account switch and detached section passed.");

{
 const start=script.indexOf("  function bindViewerMenu("),end=script.indexOf("  bindViewerMenu(photoDialog",start);
 assert.ok(start>=0&&end>start);
 const handlers={},inside={},outside={},menu={open:true,contains:target=>target===inside},trigger={focus(){this.focused=true;}};
 const dialog={addEventListener(type,fn){handlers[type]=fn;}};
 const env={};runInNewContext(script.slice(start,end)+"\nglobalThis.bind=bindViewerMenu;",env);
 env.bind(dialog,menu,trigger);
 handlers.pointerdown({target:inside});assert.equal(menu.open,true);
 handlers.pointerdown({target:outside});assert.equal(menu.open,false);
 menu.open=true;let prevented=false;handlers.cancel({preventDefault(){prevented=true;}});assert.equal(menu.open,false);assert.ok(prevented&&trigger.focused);
 prevented=false;handlers.cancel({preventDefault(){prevented=true;}});assert.equal(prevented,false,"Second Escape closes native dialog");
 menu.open=true;handlers.close();assert.equal(menu.open,false);
}
{
 const start=script.indexOf("  async function readViewerQuery("),end=script.indexOf("  async function loadPhotoLikes(",start);
 const env={signatureDeadline:async()=>{throw Error("timeout");}};
 runInNewContext(script.slice(start,end)+"\nglobalThis.read=readViewerQuery;",env);
 const controller=new AbortController();let signal;
 await assert.rejects(env.read({abortSignal(value){signal=value;return this;}},controller),/timeout/);
 assert.equal(signal,controller.signal);assert.equal(controller.signal.aborted,true);
}
console.log("VATRA album viewer: outside click, Escape, close and timed query cancellation passed.");

{
 const start=gallery.indexOf("async function archivePhotoPost("),end=gallery.indexOf("function mount(",start);
 assert.ok(start>=0&&end>start);
 const env={window:{}};runInNewContext(await readFile("assets/js/column-contract.js","utf8"),env);runInNewContext(gallery.slice(start,end)+"\nglobalThis.archive=archivePhotoPost;",env);
 const calls=[];const id="00000000-0000-4000-8000-000000000001";
 const query={update(value){calls.push(["update",value]);return this;},eq(...args){calls.push(["eq",...args]);return this;},is(...args){calls.push(["is",...args]);return this;},select(...args){calls.push(["select",...args]);return this;},async maybeSingle(){return {data:{id},error:null};}};
 const client={from(table){calls.push(["from",table]);return query;}};
 assert.equal(await env.archive(client,{id,author_vatra_id:2},1),false);
 assert.equal(calls.length,0,"Never archive another user's post");
 assert.equal(await env.archive(client,{id:"invalid",author_vatra_id:1},1),false);
 assert.equal(await env.archive(client,{id,author_vatra_id:1},1),true);
 assert.equal(calls[0][1],"feed_posts");assert.equal(calls[1][1].pinned_at,null);assert.ok(Number.isFinite(Date.parse(calls[1][1].archived_at)));
 assert.deepEqual(calls.slice(2),[["eq","id",id],["eq","author_vatra_id",1],["is","archived_at",null],["select","id"]]);
 assert.ok(gallery.includes('action("Архівувати","Archive",()=>archiveFromPhoto(post))')&&script.includes('client.from("album_photos").update({archived_at:restore?null:new Date().toISOString()})'),"Post photo archives its source post; album photo uses photo archive");
}

assert.ok(!script.includes('Фотографії користувача й альбомів')&&!script.includes('ui-vatra-albums-source-group-001')&&css.includes('display:contents')&&script.includes('albumsById.get(photo.album_id)'),"One visual gallery with indexed album lookup");

{
 const start=script.indexOf("  function photoActionButtons("),end=script.indexOf("  async function makeAlbumPhotoAvatar(",start);
 const menu=script.slice(start,end);
 assert.ok(start>=0&&end>start&&menu.includes('t("Вибрати","Select")')&&menu.includes('t("Архівувати","Archive")')&&menu.includes('t("Видалити","Delete")')&&!menu.includes('t("Поділитися","Share")')&&!menu.includes('t("Перемістити","Move")'),"Owner tile menu is limited to requested three actions");
 assert.ok(script.includes('await window.VATRA_USE_PHOTO_AS_AVATAR(data)')&&script.includes('bulkMenu.append(bulkDownload,bulkDelete)')&&!script.includes('const bulkMove=')&&!script.includes('const bulkArchive='),"Use existing avatar editor; bulk only downloads and deletes");
}

assert.ok(!script.includes('showInPhotos')&&!script.includes('Показувати фотографії у вкладці')&&script.includes('const personalAlbums=albums=>albums.filter(album=>album.is_personal===true)')&&script.includes('const ids=personalAlbums(state.albums).map(album=>album.id)')&&script.includes('const selected=personalAlbums(state.albums)')&&script.includes('show_in_photos:false,updated_at:')&&script.includes('feature.wireSelects([visibility,comments])')&&script.includes('show_in_photos:true'),"Only personal-album photos appear in ordinary photos; regular albums are separate");

{
 const helper=script.split("\n").find(line=>line.includes("const personalAlbums=albums=>"));
 const start=script.indexOf("  async function loadFeaturedPage("),end=script.indexOf("  async function loadAvatarPage(",start);
 assert.ok(helper&&start>=0&&end>start);
 const state={albums:[{id:"personal",is_personal:true},{id:"named",is_personal:false}],previews:[],featuredOffset:0,featuredBusy:false,featuredHasMore:false,tab:"photos"};
 const requests=[];let rows=[{id:"own",album_id:"personal"},{id:"other",album_id:"named"}];
 const client={from(table){const query={select(){return this;},in(field,ids){requests.push([table,field,Array.from(ids)]);return this;},is(){return this;},order(){return this;},async range(from,to){requests.push([from,to]);return {data:rows,error:null};}};return query;}};
 const env={state,client,FEATURED_LIMIT:12,renderFeatured(){}};
 runInNewContext(helper+"\n"+script.slice(start,end)+"\nglobalThis.load=loadFeaturedPage;",env);
 await env.load();
 assert.deepEqual(requests[0],["album_photos","album_id",["personal"]],"Do not fetch named-album photos in ordinary gallery");
 assert.deepEqual(Array.from(state.previews,row=>row.id),["own"],"Unexpected named-album rows cannot reach ordinary viewer");
 assert.equal(state.featuredOffset,2,"Pagination advances by server rows, not filtered rows");
 rows=[{id:"next",album_id:"personal"}];await env.load(true);
 assert.deepEqual(requests[3],[2,14]);
 assert.deepEqual(Array.from(state.previews,row=>row.id),["own","next"]);
 state.albums=[{id:"named",is_personal:false}];const before=requests.length;await env.load();
 assert.equal(requests.length,before,"No album photo request without a personal album");
 assert.equal(state.previews.length,0);assert.equal(state.featuredOffset,0);assert.equal(state.featuredHasMore,false);
 assert.ok(script.includes('state.photos.filter(item=>item.album_id===album.id)'),"Named album viewer must not step into a different album");
}
