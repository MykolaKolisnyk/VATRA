(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
const POST_LIMIT=20000,ARTICLE_LIMIT=200000,TITLE_LIMIT=200,BLOCK_LIMIT=1000,PREVIEW_LIMIT=280;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const member=/^[1-9][0-9]{0,18}$/;
function validMember(value){
 if(typeof value!=="string"&&!Number.isSafeInteger(value))return false;
 const id=String(value);return member.test(id)&&(id.length<19||id<="9223372036854775807");
}
const audiences=new Set(["public","friends","only_me"]);
const textTypes=new Set(["paragraph","heading","quote","list"]);
const count=value=>{let n=0;for(const _ of value)n++;return n;};
function text(value,max){
 if(typeof value!=="string"||value.length>max*2||count(value)>max)throw Error("article-text-limit");
 if(/\u0000|[\uD800-\uDFFF]/u.test(value))throw Error("article-text-encoding");
 return value;
}
function media(item,owner){
 if(!item||!validMember(owner)||!["image","video"].includes(item.media_kind))throw Error("article-media");
 const path=item.media_path;
 if(typeof path!=="string")throw Error("article-media-path");
 const parts=path.split("/"),file=parts[2]?.split(".")||[];
 if(parts.length!==3||parts[0]!==String(owner)||parts[1]!=="posts"||file.length!==2||!uuid.test(file[0]))throw Error("article-media-path");
 const extensions=item.media_kind==="image"?["jpg","png","webp"]:["mp4","webm"];
 if(!extensions.includes(file[1])||file[0]!==file[0].toLowerCase())throw Error("article-media-kind");
 const normalized={media_kind:item.media_kind,media_path:path};
 if(Object.hasOwn(item,"preview_path")){
  const preview=item.preview_path;
  if(item.media_kind!=="image"||typeof preview!=="string"||preview===path||!new RegExp("^"+owner+"/posts/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]webp$").test(preview))throw Error("article-preview-path");
  normalized.preview_path=preview;
 }
 return normalized;
}
function gallery(blocks,cover){
 const items=[],paths=new Set(),byPath=new Map();let videos=0;
 for(const item of [cover,...blocks.filter(b=>b.type==="media").map(b=>b.media)].filter(Boolean)){
  const prior=byPath.get(item.media_path);
  if(prior){if(prior.media_kind!==item.media_kind||prior.preview_path!==item.preview_path)throw Error("article-media-conflict");continue;}
  if(paths.has(item.media_path)||(item.preview_path&&paths.has(item.preview_path)))throw Error("article-media-conflict");
  paths.add(item.media_path);if(item.preview_path)paths.add(item.preview_path);
  byPath.set(item.media_path,item);items.push(item);if(item.media_kind==="video")videos++;
  if(items.length>12||videos>4)throw Error("article-media-limit");
 }
 return items;
}
function normalize(article,owner,{publish=false}={}){
 if(!article||!validMember(owner)||!audiences.has(article.visibility)||typeof article.comments_enabled!=="boolean")throw Error("article-settings");
 const title=text(article.title,TITLE_LIMIT).trim();
 if(!Array.isArray(article.blocks)||article.blocks.length>BLOCK_LIMIT)throw Error("article-block-count");
 let total=0;
 const blocks=article.blocks.map(block=>{
  if(!block||typeof block!=="object")throw Error("article-block");
  if(textTypes.has(block.type)){
   const value=text(block.text,ARTICLE_LIMIT);total+=count(value);
   if(total>ARTICLE_LIMIT)throw Error("article-text-limit");
   return {type:block.type,text:value};
  }
  if(block.type==="media"){
   const caption=text(block.caption??"",TITLE_LIMIT);total+=count(caption);
   if(total>ARTICLE_LIMIT)throw Error("article-text-limit");
   return {type:"media",media:media(block.media,owner),caption};
  }
  throw Error("article-block-type");
 });
 const cover=article.cover==null?null:media(article.cover,owner);
 if(cover&&cover.media_kind!=="image")throw Error("article-cover");
 gallery(blocks,cover);
 if(publish&&(!title||!blocks.some(b=>b.type==="media"||b.text.trim())))throw Error("article-empty");
 return {title,blocks,cover,visibility:article.visibility,comments_enabled:article.comments_enabled};
}
function preview(article,owner){
 const valid=normalize(article,owner);
 const firstImage=valid.blocks.find(b=>b.type==="media"&&b.media.media_kind==="image")?.media||null;
 const chars=[];let gap=false;
 excerpt:for(const block of valid.blocks){
  if(!textTypes.has(block.type))continue;
  for(const char of block.text){
   if(/\s/u.test(char)){gap=chars.length>0;continue;}
   if(gap){chars.push(" ");gap=false;}
   chars.push(char);
   if(chars.length>PREVIEW_LIMIT)break excerpt;
  }
  gap=chars.length>0;
 }
 return {title:valid.title,image:valid.cover||firstImage,excerpt:chars.length>PREVIEW_LIMIT?chars.slice(0,PREVIEW_LIMIT-1).join("").trimEnd()+"…":chars.join("")};
}
function permalink(id,root){
 if(typeof id!=="string"||!uuid.test(id))throw Error("article-id");
 const base=new URL(root);
 if(base.protocol!=="https:"&&base.protocol!=="http:")throw Error("article-root");
 return new URL("article?id="+encodeURIComponent(id.toLowerCase()),base).href;
}
function fromPost(body,visibility="public",comments_enabled=true){
 if(!audiences.has(visibility)||typeof comments_enabled!=="boolean")throw Error("article-settings");
 return {title:"",blocks:[{type:"paragraph",text:text(body,ARTICLE_LIMIT)}],cover:null,visibility,comments_enabled};
}
window.ARTICLE_MODEL=Object.freeze({POST_LIMIT,ARTICLE_LIMIT,TITLE_LIMIT,BLOCK_LIMIT,PREVIEW_LIMIT,validMember,normalize,preview,permalink,fromPost});
})();
