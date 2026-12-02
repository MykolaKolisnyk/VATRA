(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
const root=new URL("../../",document.currentScript?.src||location.href);
const release=Object.freeze({articleStorage:false,articleWrite:false,previewStorage:false,previewMetadata:false});
const articleStorage=()=>release.articleStorage===true;
const articleWrite=()=>articleStorage()&&release.articleWrite===true;
const previewStorage=()=>release.previewStorage===true;
const previewMetadata=()=>previewStorage()&&release.previewMetadata===true;
const features=Object.freeze({
 "link-preview":{css:"assets/css/link-preview.css?rev=d58e23c74608913734e1f174f7cd59a00f349989",js:"assets/js/link-preview.js?rev=aac05aa23e20753d273b9f3c7483998c9fe6992d",key:"VATRA_LINK_PREVIEW"},
 "article-model":{js:"assets/js/article-model.js?rev=6647d28c0e3c8ca78991f61634adffbd96cb222f",key:"ARTICLE_MODEL"},
 "article-persistence":{js:"assets/js/article-persistence.js?rev=0aa7f50a9cbb26c9827f2e2588e1ee4834f3d965",key:"ARTICLE_PERSISTENCE",requires:["article-model"]},
 article:{css:"assets/css/article.css?rev=6a41cf7025d3deb114b8fa1cd8d9bae9a3e0ab69",js:"assets/js/article-ui.js?rev=36d04a5d69ec861be829070fbafe5a66893fd563",key:"ARTICLE_UI",requires:["article-persistence"]},
 "column-contract":{js:"assets/js/column-contract.js?rev=1a2e227eadc993809be1169d0b978df33814c15e",key:"COLUMN_CONTRACT",columnSchema:"canonical"},
 "comment-avatars":{js:"assets/js/avatar.js?rev=5acae01f41e60cc75add691a67b8ead8be01de81",key:"VATRA_AVATAR",requires:["column-contract"]},
 "comment-names":{js:"assets/js/public-name-cache.js?rev=c388363843ef21363a81a78a1f254cd909d61e22",key:"VATRA_PUBLIC_NAMES",requires:["column-contract"]},
 "comment-media":{js:"assets/js/post-media.js?rev=50dc66040e93e965c95508fae4cb347e89e75cb2",key:"VATRA_POST_MEDIA",requires:["column-contract"]},
 "comment-badges":{js:"assets/js/verified.js?rev=ace47cb576bce1b5617155ec4b6a61859a43e3ec",key:"VATRA_VERIFIED",requires:["column-contract"]},
 "article-comments":{css:"assets/css/feed.css?rev=0537a524f3edc88449b3fdc3d4b0a01c80cbbaeb",js:"assets/js/post-interactions.js?rev=024fe2840a50fdb3d5c21b8206c089b443bac725",key:"VATRA_POST_INTERACTIONS",requires:["comment-avatars","comment-names","comment-media","comment-badges"]},
 report:{css:"assets/css/report.css?rev=4600e150d6c2239159c9d1ca60a52bdb4cfecaff",js:"assets/js/report.js?rev=8e30c13c9839646c169b73413fcca1c6aac63d76",key:"VATRA_REPORT"},
 "form-select":{css:"assets/css/form-select.css?rev=8efc6efbacbe4e3ec8c03b739d508f7985057d7d",js:"assets/js/form-select.js?rev=e6cb9b9e1fd30423ebb75888211ac95422c5bfd2",key:"VATRA_FORM_SELECT"},
 albums:{css:"assets/css/photo-albums.css?rev=c68e7271025a63c8b8085892ec4e0ef1082122ee",js:"assets/js/photo-albums.js?rev=73679c10b9764be5b39b3c126ec4d89f02d51d1b",key:"VATRA_ALBUMS"},
 story:{css:"assets/css/story-editor.css?rev=6fa962225a37a60b3c173718dd24ff04b1546e8f",js:"assets/js/story-editor.js?rev=1c1959021551ba57e9b7a42f5e89aad3443e24ce",key:"VATRA_STORY_EDITOR"},
 composer:{css:"assets/css/post-composer.css?rev=728146f1157d10c74c3bd65ba05cb19130e84b56",js:"assets/js/post-composer-ui.js?rev=4d0118b57c556b15bbc414d516500597508ca41a",key:"VATRA_COMPOSER_UI",requires:["form-select"]},
 gift:{css:"assets/css/gifts.css?rev=5cbaa0cab92f7723b587152a77bc85763a822e2a",js:"assets/js/gift-viewer.js?rev=a9252a6ee75ae9b880b0bec7bf179c3937a5c532",key:"VATRA_GIFT_VIEWER"},
 "profile-gallery":{js:"assets/js/profile-gallery.js?rev=65c4af58a9d0a5a1e375fe172ad1174d146b1c75",key:"VATRA_PROFILE_GALLERY"},
 "cover-editor":{js:"assets/js/profile-cover-editor.js?rev=2e235c801a28160a7cd594ef8a201fe1c26eebdf",key:"VATRA_PROFILE_COVER_EDITOR"},
 "avatar-editor":{js:"assets/js/profile-avatar-editor.js?rev=616e7c689a98a0f3c60e03e4383a54ba9d94b49c",key:"VATRA_PROFILE_AVATAR_EDITOR"},
 "photo-editor":{css:"assets/css/photo-editor.css?rev=73080d627798ab91f57bc37d7c561c9e3521c2d0",js:"assets/js/photo-editor.js?rev=6c4d77c695aa352d19e34ec1aa473d3659762c4c",key:"VATRA_PHOTO_EDITOR"},
 "cover-viewer":{js:"assets/js/profile-cover-viewer.js?rev=76c58fa2ec10543ad3e015b57a4b53b4037b78ca",key:"VATRA_PROFILE_COVER_VIEWER"},
 "story-views":{js:"assets/js/story-views.js?rev=1c37d8156a46293e43164806f2777362e3322ed3",key:"VATRA_STORY_VIEWS"},
 "story-progress":{js:"assets/js/story-view-progress.js?rev=084dec96b49541598f5b00f775020e72cf435ba0",key:"VATRA_STORY_PROGRESS"},
 "story-reactions":{js:"assets/js/story-reactions.js?rev=5c590b025d23feb76bd218d765f61d1f11e9ff22",key:"VATRA_STORY_REACTIONS"},
 "avatar-comment-row":{js:"assets/js/profile-avatar-comment-row.js?rev=5e7b5962058285d03968b91547c9aed818463c68",key:"VATRA_PROFILE_AVATAR_COMMENT_ROW"}
});
const pending=new Map();
const styleRequests=new Map();
function stylesheet(source){
 const href=new URL(source,root).href;
 if(styleRequests.has(href))return styleRequests.get(href);
 const existing=typeof document.querySelectorAll==="function"?
  [...document.querySelectorAll('link[rel="stylesheet"]')].find(link=>link.href===href):null;
 if(existing?.sheet)return Promise.resolve();
 const link=existing||document.createElement("link");
 const task=new Promise((resolve,reject)=>{
  let timer=null;
  const cleanup=()=>{
   clearTimeout(timer);
   if(existing){
    link.removeEventListener("load",ready);link.removeEventListener("error",failed);
   }else{link.onload=null;link.onerror=null;}
  };
  function ready(){cleanup();resolve();}
  function failed(){cleanup();link.remove();reject(new Error("VATRA stylesheet unavailable"));}
  timer=setTimeout(failed,15000);
  if(existing){
   link.addEventListener("load",ready,{once:true});
   link.addEventListener("error",failed,{once:true});
   if(link.sheet)ready();
  }else{
   link.rel="stylesheet";link.href=href;link.dataset.vatraLazyStylesheet=source;
   link.onload=ready;link.onerror=failed;
   document.head.append(link);
  }
 });
 const shared=task.catch(error=>{
  if(styleRequests.get(href)===shared)styleRequests.delete(href);
  throw error;
 });
 styleRequests.set(href,shared);
 return shared;
}
function script({js:source,key,columnSchema}){
 return new Promise((resolve,reject)=>{
  const element=document.createElement("script");
  element.src=new URL(source,root).href;
  element.async=true;element.dataset.vatraLazyScript=source;
  if(columnSchema)element.dataset.columnSchema=columnSchema;
  let settled=false,timer=null;
  function settle(error){
   if(settled)return;
   settled=true;clearTimeout(timer);element.onload=element.onerror=null;
   if(error){element.remove();reject(new Error(error));}
   else resolve();
  }
  element.onload=()=>settle(window[key]?null:"VATRA feature did not initialize");
  element.onerror=()=>settle("VATRA feature unavailable");
  timer=setTimeout(()=>settle("VATRA feature timed out"),15000);
  try{document.head.append(element);}catch(_){settle("VATRA feature unavailable");}
 });
}
function load(name){
 if(typeof name!=="string"||!Object.hasOwn(features,name))
  return Promise.reject(new Error("Unknown VATRA feature"));
 const definition=features[name];
 if(pending.has(name))return pending.get(name);
 const task=Promise.all([
  definition.css?stylesheet(definition.css):Promise.resolve(),
  ...(definition.requires||[]).map(load)
 ]).then(async()=>{
  if(!window[definition.key])await script(definition);
  if(!window[definition.key])throw new Error("VATRA feature did not initialize");
  return window[definition.key];
 }).catch(error=>{pending.delete(name);throw error;});
 pending.set(name,task);return task;
}
const loadStoryViewer=()=>Promise.all(["story-views","story-progress","story-reactions"].map(load));
function linkCard(container,body,base=location.href,preview=null){
 if(typeof body!=="string"||!/https:\/\//i.test(body))return;
 const slot=document.createElement("div");slot.className="ui-vatra-link-preview-slot";container.append(slot);
 void load("link-preview").then(module=>{
  if(!slot.parentNode)return;
  const selected=module.validateSelection(preview,body,base);
  if(selected?.dismissed===true){slot.remove();return;}
  if(!(selected&&module.mountPublished(slot,{preview:selected,body,base}))&&!module.renderLocal(slot,{body,base}))slot.remove();
 }).catch(()=>slot.remove());
}
function bindLinkComposer(container,{input,client,dialog,locale}){
 let view=null,pending=null,seed=null,seedBody=null,epoch=0,disposed=false;
 const pendingSelection=()=>{
  if(!seed||seedBody!==input.value||typeof seed.url!=="string"||seed.url.length>4096||!input.value.includes(seed.url)||!/^https:\/\//i.test(seed.url))return null;
  const module=window.VATRA_LINK_PREVIEW;
  if(typeof module?.validateSelection==="function")return module.validateSelection(seed,input.value,location.href);
  let url;try{url=new URL(seed.url);}catch{return null;}
  const checked=window.VATRA_EXTERNAL_LINKS?.inspect?.(seed.url,location.href);
  if(url.protocol!=="https:"||url.origin===new URL(location.href).origin||url.username||url.password||url.port||!checked||checked.suspicious||!url.hostname||url.hostname.length>253)return null;
  if(seed.dismissed===true)return {url:seed.url,dismissed:true};
  if(typeof seed.title!=="string"||typeof seed.description!=="string"||seed.title.length>400||seed.description.length>640||Array.from(seed.title).length>200||Array.from(seed.description).length>320||!(seed.title.trim()||seed.description.trim()))return null;
  const image=typeof seed.thumbnail==="string"&&seed.thumbnail.length>=60&&seed.thumbnail.length<=10924&&seed.thumbnail.length%4===0&&/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(seed.thumbnail)&&(seed.thumbnail.length<10924||seed.thumbnail.endsWith("="))?seed.thumbnail:null;
  return {url:seed.url,domain:url.hostname,title:seed.title,description:seed.description,...(image?{thumbnail:image}:{})};
 };
 const clearSeed=()=>{seed=null;seedBody=null;};
 const remote=()=>previewMetadata()&&typeof client?.functions?.invoke==="function";
 const refresh=()=>{
  if(disposed)return;
  if(view){view.refresh();return;}
  if(seedBody!==null&&seedBody!==input.value)clearSeed();
  if(pending||!dialog.open||!/https:\/\//i.test(input.value))return;
  const ticket=epoch;
  pending=load("link-preview").then(module=>{
   if(ticket!==epoch||!dialog.open||!container.isConnected)return;
   const enabled=remote();
   view=module.mount(container,{input,base:location.href,locale,guarded:true,remote:enabled,delay:enabled?350:0,initial:seed,
    resolve:async (url,{signal})=>{
     if(!remote()||signal.aborted)return null;
     const result=await client.functions.invoke("link-preview",{body:{url},signal});
     if(signal.aborted||result.error)return null;
     return module.normalizeImage(result.data?.preview,signal);
    }});
   clearSeed();
  }).catch(()=>{}).finally(()=>{if(ticket===epoch)pending=null;});
 };
 input.addEventListener("input",refresh);
 const close=()=>{if(dialog.open&&!disposed)return;epoch++;if(view){seed=view.getSelection();seedBody=seed?input.value:null;}else if(seedBody!==input.value)clearSeed();view?.dispose();view=null;pending=null;};
 dialog.addEventListener("close",close);
 return Object.freeze({refresh,restore(value){if(disposed)return;seed=value||null;seedBody=seed?input.value:null;if(view){view.restore(seed);clearSeed();}else refresh();},getSelection(){return disposed?null:view?view.getSelection():pendingSelection();},async settleSelection(){const body=input.value,ticket=epoch;const immediate=disposed?null:view?view.getSelection():pendingSelection();if(immediate)return immediate;if(seed&&!view&&!window.VATRA_LINK_PREVIEW)await refresh();return !disposed&&epoch===ticket&&input.value===body?(view?view.getSelection():pendingSelection()):null;},reset(){clearSeed();if(view)view.reset();else{epoch++;pending=null;}},dispose(){if(disposed)return;disposed=true;close();clearSeed();input.removeEventListener("input",refresh);dialog.removeEventListener("close",close);}});
}
const previewFields=fields=>previewStorage()?fields+",link_preview":fields;
window.VATRA_FEATURES=Object.freeze({load,loadStoryViewer,linkCard,bindLinkComposer,articleStorage,articleWrite,previewStorage,previewMetadata,previewFields});
})();