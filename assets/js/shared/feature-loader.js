(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
const root=new URL("../../../",document.currentScript?.src||location.href);
const features=Object.freeze({
 "article-model":{js:"assets/js/posts/article-model.js?rev=c3e87c4b6ad60478b8c221f06115a553e8e04eed",key:"VATRA_ARTICLE_MODEL"},
 "article-persistence":{js:"assets/js/posts/article-persistence.js?rev=eb189eb70b7e9afb71f81f6cfcfef5290c83c1a5",key:"VATRA_ARTICLE_PERSISTENCE",requires:["article-model"]},
 article:{css:"assets/css/posts/article.css?rev=be11994f5b34a5c2ac72c1829213c88c6696c0c1",js:"assets/js/posts/article-ui.js?rev=be211c439ad892128d9c50180abba7791a416f38",key:"VATRA_ARTICLE_UI",requires:["article-persistence"]},
 "form-select":{css:"assets/css/shared/form-select.css?rev=8efc6efbacbe4e3ec8c03b739d508f7985057d7d",js:"assets/js/shared/form-select.js?rev=e6cb9b9e1fd30423ebb75888211ac95422c5bfd2",key:"VATRA_FORM_SELECT"},
 albums:{css:"assets/css/albums/photo-albums.css?rev=a12c619be95de8affd558d7cfcb63cd12a5a7fcf",js:"assets/js/albums/photo-albums.js?rev=7fe21739d9259b1f0363f6cb1e1f787ea076b746",key:"VATRA_ALBUMS"},
 story:{css:"assets/css/stories/story-editor.css?rev=f60b09930c66318e1d19dfbef884331df1f57451",js:"assets/js/stories/story-editor.js?rev=e698389b58dcbfdb9ab9e0c78c6c225a380e8368",key:"VATRA_STORY_EDITOR"},
 composer:{css:"assets/css/posts/post-composer.css?rev=a1036096ca552c5ac0c7f51c0f58522441bdba94",js:"assets/js/posts/post-composer-ui.js?rev=f0d7d3846bb7804712992f96ec1e948dff5639c0",key:"VATRA_COMPOSER_UI",requires:["form-select"]},
 gift:{css:"assets/css/gifts/gifts.css?rev=5cbaa0cab92f7723b587152a77bc85763a822e2a",js:"assets/js/gifts/gift-viewer.js?rev=a9252a6ee75ae9b880b0bec7bf179c3937a5c532",key:"VATRA_GIFT_VIEWER"},
 "profile-gallery":{js:"assets/js/profile/profile-gallery.js?rev=fc8eb43544c574ce6a1e9b3b38d1ce6877fdb9f1",key:"VATRA_PROFILE_GALLERY"},
 "cover-editor":{js:"assets/js/profile/profile-cover-editor.js?rev=2e235c801a28160a7cd594ef8a201fe1c26eebdf",key:"VATRA_PROFILE_COVER_EDITOR"},
 "avatar-editor":{js:"assets/js/profile/profile-avatar-editor.js?rev=b87e84cf18cc7efc4b876ed2177825579afe723a",key:"VATRA_PROFILE_AVATAR_EDITOR"},
 "photo-editor":{css:"assets/css/profile/photo-editor.css?rev=73080d627798ab91f57bc37d7c561c9e3521c2d0",js:"assets/js/profile/photo-editor.js?rev=6c4d77c695aa352d19e34ec1aa473d3659762c4c",key:"VATRA_PHOTO_EDITOR"},
 "cover-viewer":{js:"assets/js/profile/profile-cover-viewer.js?rev=76c58fa2ec10543ad3e015b57a4b53b4037b78ca",key:"VATRA_PROFILE_COVER_VIEWER"},
 "story-views":{js:"assets/js/stories/story-views.js?rev=e74a77af06a8c4c1685ab1f570ab58f1da8feb46",key:"VATRA_STORY_VIEWS"},
 "story-progress":{js:"assets/js/stories/story-view-progress.js?rev=4eecaf29fe36b12c09594a23c07a5b724b05ee02",key:"VATRA_STORY_PROGRESS"},
 "story-reactions":{js:"assets/js/stories/story-reactions.js?rev=c6c9ab12002cf930857c22e1bcffcfcf766bf25a",key:"VATRA_STORY_REACTIONS"},
 "avatar-comment-row":{js:"assets/js/profile/profile-avatar-comment-row.js?rev=44af46d5f9ba80b6ffde68e7785b7e828e12d0f7",key:"VATRA_PROFILE_AVATAR_COMMENT_ROW"}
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
function script({js:source,key}){
 return new Promise((resolve,reject)=>{
  const element=document.createElement("script");
  element.src=new URL(source,root).href;
  element.async=true;element.dataset.vatraLazyScript=source;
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
window.VATRA_FEATURES=Object.freeze({load,loadStoryViewer});
})();