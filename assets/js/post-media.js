(()=>{
 "use strict";
 if(window.VATRA_HOST_ALLOWED===false)return;
 const language=()=>window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk";
 const tr=(uk,english)=>{
  const locale=language();
  if(locale==="uk")return uk;
  if(locale==="en")return english;
  const translated=window.VATRA_LANGUAGE?.translate?.(uk);
  return typeof translated==="string"&&translated!==uk?translated:uk;
 };
 const formats={
  "image/jpeg":{kind:"image",ext:"jpg",bucket:"post-images",limit:31457280},
  "image/png":{kind:"image",ext:"png",bucket:"post-images",limit:31457280},
  "image/webp":{kind:"image",ext:"webp",bucket:"post-images",limit:31457280},
  "video/mp4":{kind:"video",ext:"mp4",bucket:"videos",limit:52428800},
  "video/webm":{kind:"video",ext:"webm",bucket:"videos",limit:52428800}
 };
 const VIDEO_ACCEPT="video/*,.mov,.avi,.mkv,.m4v,.mpeg,.mpg,.3gp,.3g2,.mts,.m2ts,.wmv,.flv,.ogv,.ts,.vob,.asf,.f4v";
 const MEDIA_ACCEPT="image/jpeg,image/png,image/webp,"+VIDEO_ACCEPT;
 const isVideoInput=file=>!!file&&(/^video\//i.test(file.type||"")||((!file.type||["application/octet-stream","application/x-matroska","application/ogg","application/mp4"].includes(file.type))&&/\.(mp4|webm|mov|avi|mkv|m4v|mpeg|mpg|3gp|3g2|mts|m2ts|wmv|flv|ogv|ts|vob|asf|f4v)$/i.test(file.name||"")));
 const preparedVideos=new WeakSet();
 const sharedVideoTasks=new WeakMap(),liveVideoTasks=new Set();
 let videoSuspended=false,videoPageWatched=false,recentVideo=null;
 function watchVideoPage(){
  if(!videoPageWatched&&typeof window!=="undefined"){window.addEventListener?.("pagehide",cancelVideoTasks);videoPageWatched=true;}
 }
 function unwatchVideoPage(){
  if(videoPageWatched&&!liveVideoTasks.size&&!recentVideo){window.removeEventListener?.("pagehide",cancelVideoTasks);videoPageWatched=false;}
 }
 function clearRecentVideo(){
  if(recentVideo){clearTimeout(recentVideo.timer);recentVideo=null;}
  unwatchVideoPage();
 }
 function rememberVideo(file,result){
  if(typeof window==="undefined"||videoSuspended||recentVideo?.files.get(file)===result)return;
  clearRecentVideo();const record={files:new WeakMap([[file,result]]),expires:Date.now()+120000,timer:null};
  recentVideo=record;watchVideoPage();
  record.timer=setTimeout(()=>{if(recentVideo===record)clearRecentVideo();},120000);
 }
 function resumeVideoTasks(){videoSuspended=false;window.removeEventListener?.("pageshow",resumeVideoTasks);}
 function cancelVideoTasks(){
  if(!videoSuspended){videoSuspended=true;window.addEventListener?.("pageshow",resumeVideoTasks,{once:true});}
  clearRecentVideo();for(const entry of liveVideoTasks)entry.controller.abort();
 }
 const mediaScript=typeof document!=="undefined"?document.currentScript?.src:null;
 const videoQueue=[],VIDEO_QUEUE_LIMIT=12,VIDEO_QUEUE_TIMEOUT=180000;
 let videoRunning=false;
 function releaseVideoWait(job){
  clearTimeout(job.timer);job.signal?.removeEventListener("abort",job.abort);
 }
 function drainVideoQueue(){
  if(videoRunning)return;
  const job=videoQueue.shift();if(!job)return;
  releaseVideoWait(job);
  if(job.signal?.aborted||Date.now()>=job.expires){job.reject(Error(job.signal?.aborted?"cancelled":"queue timeout"));job.file=null;drainVideoQueue();return;}
  videoRunning=true;
  const file=job.file;job.file=null;
  void convertVideo(file,job.signal).then(job.resolve,job.reject).finally(()=>{videoRunning=false;drainVideoQueue();});
 }
 function enqueueVideo(file,signal){
  return new Promise((resolve,reject)=>{
   if(signal?.aborted){reject(Error("cancelled"));return;}
   if(videoQueue.length>=VIDEO_QUEUE_LIMIT){reject(Error("queue full"));return;}
   const job={file,signal,resolve,reject,abort:null,timer:null,expires:Date.now()+VIDEO_QUEUE_TIMEOUT};
   const remove=error=>{const i=videoQueue.indexOf(job);if(i<0)return;videoQueue.splice(i,1);job.file=null;releaseVideoWait(job);reject(error);};
   job.abort=()=>remove(Error("cancelled"));
   videoQueue.push(job);job.timer=setTimeout(()=>remove(Error("queue timeout")),VIDEO_QUEUE_TIMEOUT);
   signal?.addEventListener("abort",job.abort,{once:true});
   if(signal?.aborted)job.abort();else drainVideoQueue();
  });
 }
 function convertVideo(file,signal){
  return new Promise((resolve,reject)=>{
   if(signal?.aborted){reject(Error("cancelled"));return;}
   const expires=Date.now()+180000;
   const worker=new Worker(new URL("video-converter.js?rev=ba91057de53642c267cb787b26ff6989f412dcbe",mediaScript||new URL("assets/js/post-media.js",location.href)),{type:"module"});
   let done=false,timer;
   const finish=(error,value)=>{
    if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener("abort",abort);
    worker.onmessage=worker.onerror=worker.onmessageerror=null;
    try{worker.terminate();}catch(cleanupError){if(!error)error=cleanupError;}
    error?reject(error):resolve(value);
   };
   const abort=()=>finish(Error("cancelled"));
   timer=setTimeout(()=>finish(Error("timeout")),180000);
   signal?.addEventListener("abort",abort,{once:true});
   worker.onerror=worker.onmessageerror=()=>finish(Error("conversion failed"));
   worker.onmessage=({data})=>{
    if(done)return;
    if(signal?.aborted){abort();return;}
    if(Date.now()>=expires){finish(Error("timeout"));return;}
    try{
     if(!["remux","transcode"].includes(data?.mode)||data.error||!(data?.bytes instanceof ArrayBuffer)||!data.bytes.byteLength||data.bytes.byteLength>52428800)throw Error("conversion failed");
     const output=new File([data.bytes],(file.name||"video").replace(/\.[^.]+$/,"")+".mp4",{type:"video/mp4"});
     if(signal?.aborted){abort();return;}
     if(Date.now()>=expires){finish(Error("timeout"));return;}
     preparedVideos.add(output);finish(null,output);
    }catch(error){finish(error);}
   };
   if(signal?.aborted){abort();return;}
   if(Date.now()>=expires){finish(Error("timeout"));return;}
   try{worker.postMessage(file);}catch(error){finish(error);}
  });
 }
 function sharedVideoJob(file){
  let entry=sharedVideoTasks.get(file);
  if(entry&&!entry.controller.signal.aborted)return entry;
  const controller=new AbortController();
  entry={controller,task:null,consumers:0,settled:false};
  sharedVideoTasks.set(file,entry);
  liveVideoTasks.add(entry);watchVideoPage();
  entry.task=enqueueVideo(file,controller.signal);
  const clear=()=>{
   entry.settled=true;if(sharedVideoTasks.get(file)===entry)sharedVideoTasks.delete(file);
   liveVideoTasks.delete(entry);
   unwatchVideoPage();
  };
  void entry.task.then(clear,clear);
  return entry;
 }
 async function prepareVideo(file,signal){
  if(!isVideoInput(file)||!file.size||file.size>52428800)throw Error(tr("Виберіть відео до 50 МБ.","Choose a video up to 50 MB."));
  if(signal?.aborted||videoSuspended)throw Error("cancelled");
  if(preparedVideos.has(file))return file;
  if(recentVideo&&Date.now()>=recentVideo.expires)clearRecentVideo();
  const recent=recentVideo?.files.get(file);if(recent)return recent;
  const entry=sharedVideoJob(file);entry.consumers++;
  let abort;
  try{
   let result;
   if(!signal)result=await entry.task;
   else{
    const cancelled=new Promise((_,reject)=>{
     abort=()=>reject(Error("cancelled"));
     signal.addEventListener("abort",abort,{once:true});
     if(signal.aborted)abort();
    });
    result=await Promise.race([entry.task,cancelled]);
   }
   if(signal?.aborted||videoSuspended||entry.controller.signal.aborted)throw Error("cancelled");
   rememberVideo(file,result);return result;
  }catch(_){
   if(signal?.aborted||videoSuspended||entry.controller.signal.aborted)throw Error("cancelled");
   throw Error(tr("Не вдалося обробити відео. Спробуйте менший або інший файл.","Video processing failed. Try a smaller or different file."));
  }finally{
   if(abort)signal.removeEventListener("abort",abort);
   entry.consumers--;
   if(!entry.settled&&entry.consumers===0){
    if(sharedVideoTasks.get(file)===entry)sharedVideoTasks.delete(file);
    entry.controller.abort();
   }
  }
 }
 const validId=id=>/^[1-9][0-9]{0,18}$/.test(String(id||""));
 const formatFor=file=>{
  const info=isVideoInput(file)?formats["video/mp4"]:formats[file?.type];
  if(!info||!file?.size)throw Error(tr("Виберіть JPEG, PNG, WebP або відео.","Choose JPEG, PNG, WebP or video."));
  if(file.size>info.limit)throw Error(info.kind==="image"?
   tr("Фото має бути до 30 МБ.","Photo must be under 30 MB."):
   tr("Відео має бути до 50 МБ.","Video must be under 50 MB."));
  return info;
 };
 const clipPathValid=(path,id)=>validId(id)&&typeof path==="string"&&new RegExp("^"+id+"/clips/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](mp4|webm)$").test(path);
 const name=(path,kind,id)=>{
  if(kind==="video"&&clipPathValid(path,id))return true;
  const ext=kind==="image"?"(?:jpg|png|webp)":"(?:mp4|webm)";
  return validId(id)&&typeof path==="string"&&
   new RegExp("^"+id+"/posts/[a-f0-9-]{36}\\."+ext+"$").test(path);
 };
 const bucketFor=(kind,path)=>typeof path==="string"&&/^[1-9][0-9]{0,18}\/story-media\//.test(path)?"stories":kind==="image"?"post-images":clipPathValid(path,typeof path==="string"?path.split("/")[0]:"")?"clips":"videos";
 const storyPathValid=(path,kind,id)=>{
  if(!validId(id)||typeof path!=="string"||!["image","video"].includes(kind))return false;
  const extension=kind==="image"?"(?:jpg|png|webp)":"(?:mp4|webm)";
  return new RegExp("^"+id+"/(?:stories|story-media)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\."+extension+"$").test(path);
 };


 function linkifyHashtags(paragraph){
  if(!paragraph||typeof paragraph.textContent!=="string")return;
  const original=paragraph.textContent;
  const expression=/(https?:\/\/[^\s<>"']+)|(^|[^\p{L}\p{N}_])#([\p{L}\p{N}_]{1,64})/gu;
  const result=document.createDocumentFragment();
  const siteRoot=location.pathname.startsWith("/VATRA/")?"/VATRA/":"/";
  let offset=0,found=false,match;
  while((match=expression.exec(original))!==null){
   if(match[1]){
    const value=match[1].replace(/[.,!?;:]+$/u,"");
    let url;try{url=new URL(value);}catch(_){continue;}
    if(!["http:","https:"].includes(url.protocol))continue;
    result.append(document.createTextNode(original.slice(offset,match.index)));
    const link=document.createElement("a");link.className="vatra-external-post-link-001";
    link.href=url.href;link.textContent=value;link.target="_blank";link.rel="noopener noreferrer nofollow ugc";
    result.append(link);offset=match.index+value.length;found=true;continue;
   }
   const start=match.index+match[2].length;
   if(start<offset)continue;
   result.append(document.createTextNode(original.slice(offset,start)));
   const tag="#"+match[3];
   const link=document.createElement("a");
   link.className="vatra-feed-post-hashtag-001";
   link.href=siteRoot+"feed?q="+encodeURIComponent(tag);
   link.textContent=tag;
   link.setAttribute("aria-label",tr("Пошук дописів за хештегом ","Search posts with hashtag ")+tag);
   result.append(link);
   offset=start+tag.length;
   found=true;
  }
  if(found){
   result.append(document.createTextNode(original.slice(offset)));
   paragraph.replaceChildren(result);
  }
 }

 const videoPreviewWords={uk:"Перегляд недоступний. VATRA спробує обробити відео.",en:"Preview unavailable. VATRA will try to process the video.",pl:"Podgląd niedostępny. VATRA spróbuje przetworzyć film.",de:"Vorschau nicht verfügbar. VATRA versucht, das Video zu verarbeiten.",fr:"Aperçu indisponible. VATRA tentera de traiter la vidéo.",it:"Anteprima non disponibile. VATRA proverà a elaborare il video.",ka:"წინასწარი ნახვა მიუწვდომელია. VATRA ვიდეოს დამუშავებას შეეცდება.",bg:"Прегледът е недостъпен. VATRA ще опита да обработи видеото."};
 function markUnavailableVideoPreview(media,parent,active){
  let shown=false;
  media.addEventListener("error",()=>{
   if(shown||!active())return;shown=true;
   const notice=document.createElement("span");notice.className="vatra-video-preview-notice";notice.setAttribute("role","status");
   const locale=typeof language==="function"?language():"en";notice.textContent=videoPreviewWords[locale]||videoPreviewWords.uk;parent.append(notice);
  });
 }
 const GALLERY_LIMIT=12,VIDEO_LIMIT=4,TOTAL_LIMIT=160*1024*1024;
 function validateGallery(files){
  if(files.length>GALLERY_LIMIT)throw Error(tr("До 12 фото та відео в одному дописі.","Up to 12 media files per post."));
  if(files.filter(file=>formatFor(file).kind==="video").length>VIDEO_LIMIT)
   throw Error(tr("В одному дописі можна додати не більше 4 відео.","Up to 4 videos per post."));
  if(files.reduce((sum,file)=>sum+file.size,0)>TOTAL_LIMIT)
   throw Error(tr("Загальний розмір медіа має бути до 160 МБ.","Media total must be under 160 MB."));
  files.forEach(formatFor);
  return files;
 }
 function bindGalleryPicker(ids){
  const input=document.querySelector(ids.input),choose=document.querySelector(ids.choose);
  const clear=document.querySelector(ids.clear),preview=document.querySelector(ids.preview);
  const showError=typeof ids.onError==="function"?ids.onError:()=>{};
  const changed=typeof ids.onChange==="function"?ids.onChange:()=>{};
  if(!input||!choose||!clear||!preview)throw Error("Gallery picker markup is incomplete");
  input.multiple=true;input.accept=MEDIA_ACCEPT;
  let selected=[],urls=[],elements=[],generation=0;
  const release=()=>{
   for(const media of elements){
    if(media.tagName==="VIDEO"){media.pause();media.removeAttribute("src");media.load();}
    else media.removeAttribute("src");
   }
   elements=[];urls.forEach(url=>URL.revokeObjectURL(url));urls=[];
  };
  function display(){
   const current=++generation;release();preview.replaceChildren();
   clear.hidden=!selected.length;preview.hidden=!selected.length;
   if(selected.length){
    const count=document.createElement("p");count.className="vatra-gallery-selection-count-001";
    count.textContent=selected.length+" / "+GALLERY_LIMIT+" · "+
     selected.filter(file=>isVideoInput(file)).length+" "+tr("відео","videos");
    preview.append(count);
   }
   const grid=document.createElement("div");grid.className="vatra-gallery-picker-grid ui-vatra-gallery-picker-grid-001";
   selected.forEach((file,index)=>{
    const tile=document.createElement("div");tile.className="vatra-gallery-picker-tile ui-vatra-gallery-picker-tile-"+index;
    const url=URL.createObjectURL(file);urls.push(url);
    const media=document.createElement(isVideoInput(file)?"video":"img");
    media.className="ui-vatra-gallery-picker-media-"+index;elements.push(media);
    if(media.tagName==="VIDEO"){media.preload="metadata";media.muted=true;media.playsInline=true;markUnavailableVideoPreview(media,tile,()=>current===generation&&selected[index]===file);}
    else media.alt=tr("Фото для публікації","Selected post photo");
    const remove=document.createElement("button");remove.type="button";
    remove.className="vatra-gallery-picker-remove-"+index;
    remove.setAttribute("aria-label",tr("Прибрати файл ","Remove file ")+file.name);
    const icon=document.createElementNS("http://www.w3.org/2000/svg","svg");
    icon.setAttribute("class","ui-vatra-gallery-picker-remove-icon-"+index);
    icon.setAttribute("viewBox","0 0 24 24");icon.setAttribute("width","16");icon.setAttribute("height","16");
    icon.setAttribute("fill","none");icon.setAttribute("stroke","currentColor");
    icon.setAttribute("stroke-width","1.8");icon.setAttribute("aria-hidden","true");
    const iconPath=document.createElementNS("http://www.w3.org/2000/svg","path");
    iconPath.setAttribute("class","ui-vatra-gallery-picker-remove-path-"+index);
    iconPath.setAttribute("d","M6 6l12 12M18 6 6 18");
    icon.append(iconPath);remove.append(icon);
    remove.addEventListener("click",()=>{
     if(current!==generation||selected[index]!==file)return;
     selected.splice(index,1);display();changed();
    });
    const label=document.createElement("small");label.className="vatra-gallery-picker-name-"+index;
    label.textContent=file.name;
    tile.append(media,remove,label);grid.append(tile);media.src=url;
   });
   preview.append(grid);
  }
  const reset=()=>{selected=[];input.value="";display();changed();};
  choose.addEventListener("click",()=>input.click());
  input.addEventListener("change",()=>{
   try{
    const incoming=Array.from(input.files||[]);
    validateGallery([...selected,...incoming]);
    selected=[...selected,...incoming];showError("");display();changed();
   }catch(error){showError(error.message);}
   input.value="";
  });
  clear.addEventListener("click",reset);
  return {getFiles:()=>[...selected],getFile:()=>selected[0]||null,reset};
 }
 async function removeGallery(client,items){
  const imagePaths=[],videoPaths=[],clipPaths=[];
  for(const item of items||[]){
   if(!item||!["image","video"].includes(item.media_kind)||!item.media_path)continue;
   if(item.media_kind==="image"){
    imagePaths.push(item.media_path);

    if(typeof item.preview_path==="string"&&item.preview_path!==item.media_path)
     imagePaths.push(item.preview_path);
   }else (bucketFor(item.media_kind,item.media_path)==="clips"?clipPaths:videoPaths).push(item.media_path);
  }
  const results=await Promise.allSettled([
   imagePaths.length?Promise.resolve().then(()=>client.storage.from("post-images").remove([...new Set(imagePaths)])):Promise.resolve(),
   videoPaths.length?Promise.resolve().then(()=>client.storage.from("videos").remove([...new Set(videoPaths)])):Promise.resolve(),
   clipPaths.length?Promise.resolve().then(()=>client.storage.from("clips").remove([...new Set(clipPaths)])):Promise.resolve()
  ]);
  return results.every(result=>result.status==="fulfilled"&&!result.value?.error);
 }
 async function uploadGallery(client,id,files,{signal}={}){
  if(signal?.aborted)throw Error("cancelled");
  validateGallery(files);
  const uploaded=[],controller=new AbortController(),local=controller.signal;
  const cancel=()=>controller.abort();
  signal?.addEventListener("abort",cancel,{once:true});
  if(signal?.aborted)cancel();
  try{
   for(let offset=0;offset<files.length;offset+=2){
    if(local.aborted)throw Error("cancelled");
    const batch=files.slice(offset,offset+2);
    let failure=null;
    const results=await Promise.allSettled(batch.map(file=>upload(client,id,file,{signal:local}).catch(error=>{
     if(!failure)failure=error;
     controller.abort();throw error;
    })));
    for(const result of results)if(result.status==="fulfilled")uploaded.push(result.value);
    if(failure)throw failure;
    if(local.aborted)throw Error("cancelled");
   }
   return uploaded;
  }catch(error){
   await removeGallery(client,uploaded);
   throw error;
  }finally{signal?.removeEventListener("abort",cancel);}
 }
 function bindPicker(ids){
  const input=document.querySelector(ids.input),choose=document.querySelector(ids.choose);
  const clear=document.querySelector(ids.clear),preview=document.querySelector(ids.preview);
  const showError=typeof ids.onError==="function"?ids.onError:()=>{};
  const changed=typeof ids.onChange==="function"?ids.onChange:()=>{};
  if(!input||!choose||!clear||!preview)throw Error("VATRA media picker markup is incomplete");
  input.accept=MEDIA_ACCEPT;
  let selected=null,blob=null,mediaElement=null;
  const reset=()=>{
   selected=null;input.value="";
   if(mediaElement){if(mediaElement.tagName==="VIDEO"){mediaElement.pause();mediaElement.removeAttribute("src");mediaElement.load();}else mediaElement.removeAttribute("src");mediaElement=null;}
   if(blob){URL.revokeObjectURL(blob);blob=null;}
   preview.replaceChildren();preview.hidden=true;clear.hidden=true;changed();
  };
  const render=file=>{
   reset();if(!file)return;
   try{formatFor(file);}catch(error){showError(error.message);return;}
   selected=file;blob=URL.createObjectURL(file);
   const info=formatFor(file);
   const media=document.createElement(info.kind==="image"?"img":"video");mediaElement=media;
   media.className=info.kind==="image"?"vatra-compose-preview-image":"vatra-compose-preview-video";
   if(info.kind==="video"){media.controls=true;media.preload="metadata";markUnavailableVideoPreview(media,preview,()=>mediaElement===media&&selected===file);}
   else media.alt=tr("Попередній перегляд фото","Photo preview");
   const caption=document.createElement("span");caption.className="vatra-compose-preview-caption";
   caption.textContent=file.name;
   preview.append(media,caption);media.src=blob;preview.hidden=false;clear.hidden=false;changed();
  };
  choose.addEventListener("click",()=>input.click());
  input.addEventListener("change",()=>render(input.files?.[0]));
  clear.addEventListener("click",reset);
  return {getFile:()=>selected,reset};
 }



 function previewPhase(job,signal,disposeLate=()=>{}){
  if(!signal)return job;
  return new Promise((resolve,reject)=>{
   let stopped=false;
   const stop=()=>{stopped=true;signal.removeEventListener("abort",stop);resolve(null);};
   signal.addEventListener("abort",stop,{once:true});
   if(signal.aborted)stop();
   Promise.resolve(job).then(value=>{
    signal.removeEventListener("abort",stop);
    if(stopped){try{disposeLate(value);}catch(_){}}
    else resolve(value);
   },error=>{
    signal.removeEventListener("abort",stop);
    if(!stopped)reject(error);
   });
  });
 }
 async function makeImagePreview(file,signal,expires=Infinity){
  const stopped=()=>signal?.aborted||Date.now()>=expires;

  if(stopped()||!file||file.size<256*1024)return null;
  let image=null,canvas=null,release=()=>{};
  try{
   if(typeof createImageBitmap==="function"){
    try{
     image=await previewPhase(createImageBitmap(file),signal,bitmap=>bitmap?.close?.());
     if(!image?.width||!image?.height){image?.close?.();image=null;}
     else release=()=>image.close?.();
    }catch(_){ }
   }
   if(stopped())return null;
   if(!image){
    if(typeof Image!=="function"||typeof URL==="undefined"||
       typeof URL.createObjectURL!=="function")return null;
    const objectURL=URL.createObjectURL(file);
    let fallback=null;
    release=()=>{
     try{if(fallback){fallback.onload=fallback.onerror=null;fallback.removeAttribute?.("src");}}
     finally{URL.revokeObjectURL(objectURL);}
    };
    fallback=new Image();
    if(typeof fallback.decode==="function"){
     fallback.src=objectURL;
     await previewPhase(fallback.decode(),signal);
    }else{
     await previewPhase(new Promise((resolve,reject)=>{
      fallback.onload=resolve;fallback.onerror=reject;fallback.src=objectURL;
     }),signal);
    }
    image=fallback;
   }
   if(stopped())return null;
   const width=image.naturalWidth||image.width,height=image.naturalHeight||image.height;
   if(!width||!height)return null;


   canvas=document.createElement("canvas");
   for(const [longEdge,quality] of [[960,0.75],[768,0.66],[640,0.58],[480,0.5]]){
    if(stopped())return null;
    const scale=Math.min(1,longEdge/Math.max(width,height));
    canvas.width=Math.max(1,Math.round(width*scale));
    canvas.height=Math.max(1,Math.round(height*scale));
    const context=canvas.getContext("2d");
    if(!context)return null;
    context.drawImage(image,0,0,canvas.width,canvas.height);
    let blob;
    try{blob=await previewPhase(new Promise(resolve=>canvas.toBlob(resolve,"image/webp",quality)),signal);}
    catch(_){continue;}
    if(stopped())return null;
    if(blob?.type==="image/webp"&&blob.size<=400*1024&&blob.size<file.size*0.8)
     return blob;
   }
   return null;
  }catch(_){return null;}
  finally{
   try{if(canvas){canvas.width=0;canvas.height=0;}}finally{release();}
  }
 }
 async function upload(client,id,file,{signal}={}){
  if(signal?.aborted)throw Error("cancelled");
  if(!validId(id))throw Error(tr("VATRA ID недоступний.","VATRA ID unavailable."));
  const format=formatFor(file);
  if(format.kind==="video")file=await prepareVideo(file,signal);
  if(signal?.aborted)throw Error("cancelled");
  const path=id+"/posts/"+crypto.randomUUID()+"."+format.ext;


  const previewController=format.kind==="image"?new AbortController():null;
  const stopPreview=()=>previewController?.abort();
  if(previewController){
   signal?.addEventListener("abort",stopPreview,{once:true});
   if(signal?.aborted)stopPreview();
  }
  const previewExpires=Date.now()+10000;
  const previewJob=previewController?
   waitImagePreview(makeImagePreview(file,previewController.signal,previewExpires).catch(()=>null),previewController,previewExpires):Promise.resolve(null);
  try{
   const {error}=await client.storage.from(format.bucket).upload(path,file,{
    contentType:file.type,cacheControl:"3600",upsert:false
   });
   if(error)throw Error(tr("Не вдалося завантажити файл. Спробуйте знову.","Could not upload media. Try again."));
   const item={media_kind:format.kind,media_path:path};
   if(signal?.aborted)return item;
   const preview=await previewJob;
   if(preview&&!signal?.aborted){
    const previewPath=id+"/posts/"+crypto.randomUUID()+".webp";
    try{
     const {error:previewError}=await client.storage.from("post-images").upload(previewPath,preview,{
      contentType:"image/webp",cacheControl:"3600",upsert:false
     });
     if(!previewError)item.preview_path=previewPath;
    }catch(_){ }
   }
   return item;
  }finally{
   stopPreview();
   if(previewController)signal?.removeEventListener("abort",stopPreview);
  }
 }
 async function waitImagePreview(job,controller,expires=Date.now()+10000){
  const signal=controller.signal;
  if(Date.now()>=expires)controller.abort();
  if(signal.aborted)return null;
  let timer,cancel;
  const stopped=new Promise(resolve=>{
   cancel=()=>resolve(null);
   signal.addEventListener("abort",cancel,{once:true});
   if(signal.aborted)cancel();
   else timer=setTimeout(()=>controller.abort(),10000);
  });
  try{const result=await Promise.race([job,stopped]);if(Date.now()>=expires)controller.abort();return signal.aborted?null:result;}
  finally{clearTimeout(timer);signal.removeEventListener("abort",cancel);}
 }
 async function uploadClip(client,id,file,{signal}={}){
  if(signal?.aborted)throw Error("cancelled");
  if(!validId(id))throw Error(tr("VATRA ID недоступний.","VATRA ID unavailable."));
  const format=formatFor(file);
  if(format.kind==="video")file=await prepareVideo(file,signal);
  if(signal?.aborted)throw Error("cancelled");
  if(format.kind!=="video")throw Error(tr("Не вдалося завантажити файл. Спробуйте знову.","Could not upload media. Try again."));
  const path=String(id)+"/clips/"+crypto.randomUUID().toLowerCase()+"."+format.ext;
  if(!clipPathValid(path,id))throw Error("Invalid clip media path");
  const {error}=await client.storage.from("clips").upload(path,file,{
   contentType:file.type,cacheControl:"3600",upsert:false
  });
  if(error)throw Error(tr("Не вдалося завантажити файл. Спробуйте знову.","Could not upload media. Try again."));
  return {media_kind:"video",media_path:path};
 }
 async function uploadStory(client,id,file,{signal}={}){
  if(signal?.aborted)throw Error("cancelled");
  if(!validId(id))throw Error(tr("VATRA ID недоступний.","VATRA ID unavailable."));
  const format=formatFor(file);
  if(format.kind==="video")file=await prepareVideo(file,signal);
  if(signal?.aborted)throw Error("cancelled");
  const path=String(id)+"/story-media/"+crypto.randomUUID().toLowerCase()+"."+format.ext;
  if(!storyPathValid(path,format.kind,String(id)))throw Error("Invalid story media path");
  const {error}=await client.storage.from("stories").upload(path,file,{
   contentType:file.type,cacheControl:"300",upsert:false
  });
  if(error)throw Error(tr("Не вдалося завантажити медіа історії.","Could not upload story media."));
  return {media_kind:format.kind,media_path:path};
 }
 async function remove(client,attachment){
  if(!attachment?.media_kind||!attachment?.media_path)return;
  const bucket=bucketFor(attachment.media_kind,attachment.media_path);
  return client.storage.from(bucket).remove([attachment.media_path]);
 }

 const signedURLCaches=new WeakMap();


 function signedCacheFor(client){
  let state=signedURLCaches.get(client);
  if(state)return state;
  state={signedURLs:new Map(),singlePending:new Map(),bulkPending:new Map(),previewBatches:new Map(),version:0,active:0,activeCancels:new Set(),queue:[],viewer:null,token:null,authSeen:false};
  signedURLCaches.set(client,state);
  if(typeof client.auth?.onAuthStateChange==="function"){
   client.auth.onAuthStateChange((event,session)=>{
    const viewer=session?.user?.id||null,token=session?.access_token||null;
    const initial=!state.authSeen&&event==="INITIAL_SESSION";
    const same=state.authSeen&&viewer&&token&&viewer===state.viewer&&token===state.token;
    state.authSeen=true;state.viewer=viewer;state.token=token;
    if(initial||(same&&["INITIAL_SESSION","SIGNED_IN","TOKEN_REFRESHED"].includes(event)))return;
    state.version++;
    state.signedURLs.clear();
    state.singlePending.clear();
    state.bulkPending.clear();
    state.previewBatches.clear();
    for(const queued of state.queue.splice(0))queued.cancel();
    for(const cancel of state.activeCancels)cancel();
   });
  }
  return state;
 }

 const cachedSignedURL=(signedURLs,key)=>{
  const entry=signedURLs.get(key);
  if(!entry)return null;
  if(entry.expiry<=Date.now()){signedURLs.delete(key);return null;}
  signedURLs.delete(key);signedURLs.set(key,entry);
  return entry;
 };
 const trimSignedCache=signedURLs=>{
  const now=Date.now();
  for(const [key,entry] of signedURLs)
   if(entry.expiry<=now)signedURLs.delete(key);
  while(signedURLs.size>256)signedURLs.delete(signedURLs.keys().next().value);
 };
 let firstImages=0;
 const SIGN_LIMIT=4,SIGN_TIMEOUT=12000,SIGN_QUEUE_TIMEOUT=12000,SIGN_QUEUE_LIMIT=512;
 function scheduleSigning(state,version,task,priority=false){
  return new Promise((resolve,reject)=>{
   if(state.version!==version){reject(Error("Session changed while signing media"));return;}
   if(state.active>=SIGN_LIMIT&&state.queue.length>=(priority?SIGN_QUEUE_LIMIT:SIGN_QUEUE_LIMIT-32)){
    reject(Object.assign(Error("Media signing queue is full"),{code:"VATRA_MEDIA_QUEUE_FULL"}));return;
   }
   let queueTimer;
   const clearWait=()=>{clearTimeout(queueTimer);queueTimer=undefined;};
   const start=()=>{
    clearWait();
    if(state.version!==version){reject(Error("Session changed while signing media"));return;}
    state.active++;
    state.activeCancels.add(start.cancel);
    let timer;
    const deadline=new Promise((_,fail)=>{timer=setTimeout(()=>fail(Error("Media signing timed out")),SIGN_TIMEOUT);});
    Promise.race([Promise.resolve().then(()=>{if(state.version!==version)throw Error("Session changed while signing media");return task();}),deadline]).then(resolve,reject).finally(()=>{
     clearTimeout(timer);state.activeCancels.delete(start.cancel);state.active--;
     while(state.active<SIGN_LIMIT&&state.queue.length)state.queue.shift()();
    });
   };
   start.cancel=()=>{clearWait();reject(Error("Session changed while signing media"));};
   start.priority=priority;
   if(state.active<SIGN_LIMIT)start();
   else{
    if(priority){
     const position=state.queue.findIndex(job=>!job.priority);
     state.queue.splice(position<0?state.queue.length:position,0,start);
    }else state.queue.push(start);
    queueTimer=setTimeout(()=>{
     const index=state.queue.indexOf(start);
     if(index<0)return;
     state.queue.splice(index,1);clearWait();
     reject(Error("Media signing queue timed out"));
    },SIGN_QUEUE_TIMEOUT);
   }
  });
 }


 async function preSignGallery(client,items,ttl=3600){
  const state=signedCacheFor(client),signedURLs=state.signedURLs;
  const version=state.version,grouped=new Map(),waiting=new Set();
  for(const item of items||[]){
   const kind=item?.media_kind,path=item?.media_path;
   if(!["image","video"].includes(kind)||typeof path!=="string")continue;
   const key=ttl+":"+kind+":"+path;
   const cached=cachedSignedURL(signedURLs,key),pending=state.singlePending.get(key)||state.bulkPending.get(key);
   if(cached){waiting.add(cached.promise);continue;}
   if(pending){waiting.add(pending);continue;}
   const group=kind+":"+bucketFor(kind,path);
   if(!grouped.has(group))grouped.set(group,new Set());
   grouped.get(group).add(path);
  }
  for(const [group,pathSet] of grouped){
   const [kind,bucketId]=group.split(":");
   const allPaths=[...pathSet],bucket=client.storage.from(bucketId);
   if(typeof bucket.createSignedUrls!=="function")continue;
   for(let offset=0;offset<allPaths.length;offset+=100){
   const paths=allPaths.slice(offset,offset+100),keys=paths.map(path=>ttl+":"+kind+":"+path);
   const pending=(async()=>{
    const {data,error}=await scheduleSigning(state,version,()=>bucket.createSignedUrls(paths,ttl));
    if(error||!Array.isArray(data)||state.version!==version)return;
    for(let i=0;i<paths.length;i++){
     const item=data[i];
     if(!item?.signedUrl||item.error||(item.path&&item.path!==paths[i]))continue;
     try{
      const url=new URL(item.signedUrl,location.origin);
      if(url.protocol!=="https:"||url.hostname!=="cxrcycxrlkufozomsxcs.supabase.co")continue;
      signedURLs.set(keys[i],{expiry:Date.now()+Math.max(0,ttl-30)*1000,promise:Promise.resolve(url.href)});
     }catch(_){}
    }
    trimSignedCache(signedURLs);
   })();
   for(const key of keys)state.bulkPending.set(key,pending);
   waiting.add(pending);
   void pending.finally(()=>{
    for(const key of keys)if(state.bulkPending.get(key)===pending)state.bulkPending.delete(key);
   }).catch(()=>{});
   }
  }
  await Promise.allSettled([...waiting]);
  trimSignedCache(signedURLs);
 }
 function preSignVisible(client,items,ttl=3600){
  const state=signedCacheFor(client),version=state.version;
  let batch=state.previewBatches.get(ttl);
  if(!batch){
   batch={items:new Map(),promise:null};
   state.previewBatches.set(ttl,batch);
   batch.promise=Promise.resolve().then(async()=>{
    if(state.previewBatches.get(ttl)===batch)state.previewBatches.delete(ttl);
    if(state.version!==version)return false;
    const missing=[...batch.items.values()].filter(item=>{
     const key=ttl+":image:"+item.media_path;
     return !cachedSignedURL(state.signedURLs,key)&&!state.singlePending.has(key)&&!state.bulkPending.has(key);
    });
    if(missing.length>1)await preSignGallery(client,missing,ttl);
    return state.version===version;
   });
  }
  for(const item of items||[]){
   if(item?.media_kind==="image"&&typeof item.media_path==="string")
    batch.items.set(item.media_path,item);
  }
  return batch.promise;
 }
 async function signed(client,kind,path,ttl=3600,priority=false){
  const state=signedCacheFor(client),signedURLs=state.signedURLs;
  const version=state.version,key=ttl+":"+kind+":"+path;
  const bulk=state.bulkPending.get(key);
  if(bulk){await bulk.catch(()=>{});if(state.version!==version)throw Error("Session changed while signing media");}
  const entry=cachedSignedURL(signedURLs,key);
  if(entry)return entry.promise;
  const pending=state.singlePending.get(key);
  if(pending)return pending;
  const expiry=Date.now()+Math.max(0,ttl-30)*1000;
  const promise=scheduleSigning(state,version,()=>client.storage.from(bucketFor(kind,path)).createSignedUrl(path,ttl),priority).then(({data,error})=>{

   if(state.version!==version)throw Error("Session changed while signing media");
   if(error||!data?.signedUrl)throw error||new Error("Missing signed URL");
   const url=new URL(data.signedUrl);
   if(url.protocol!=="https:"||url.hostname!=="cxrcycxrlkufozomsxcs.supabase.co")
    throw Error("Unexpected signed asset URL");
   signedURLs.set(key,{expiry,promise:Promise.resolve(url.href)});
   trimSignedCache(signedURLs);
   return url.href;
  }).finally(()=>{
   if(state.singlePending.get(key)===promise)state.singlePending.delete(key);
  });
  state.singlePending.set(key,promise);
  return promise;
 }
 async function forgetFailedSignedURL(client,kind,path,failedURL,ttl=3600){
  const state=signedURLCaches.get(client),key=ttl+":"+kind+":"+path;
  const entry=state?.signedURLs.get(key);
  if(!entry)return;
  try{
   const url=await entry.promise;
   if(url===failedURL&&state.signedURLs.get(key)===entry)state.signedURLs.delete(key);
  }catch(_){}
 }
 const storyLoadCleanups=new WeakMap();
 function clearStory(slot){
  if(!slot)return;
  storyLoadCleanups.get(slot)?.();storyLoadCleanups.delete(slot);
  const request=String(Number(slot.dataset.storyRequest||"0")+1);
  slot.dataset.storyRequest=request;
  const video=slot.querySelector?.("video");
  if(video){video.pause();video.removeAttribute("src");video.load();}
  slot.replaceChildren();slot.hidden=true;
  return request;
 }
 async function renderStory(client,story,slot,preview=false,allowExpired=false){
  if(!slot)return;
  const request=clearStory(slot);
  const {media_kind:kind,media_path:path,author_vatra_id:id}=story||{};
  if(!storyPathValid(path,kind,id))return;
  if(!allowExpired&&story.expires_at&&Date.parse(story.expires_at)<=Date.now())return;
  if(preview&&kind==="video"&&mediaConnectionConstrained())return;
  slot.hidden=false;
  if(!preview)slot.textContent=tr("Завантаження медіа…","Loading media…");
  const current=()=>slot.isConnected&&slot.dataset.storyRequest===request;
  let src=null,signTimer;
  const fail=()=>{
   if(!current())return;
   storyLoadCleanups.get(slot)?.();storyLoadCleanups.delete(slot);
   const forgotten=src?forgetFailedSignedURL(client,kind,path,src,300):Promise.resolve();
   const video=slot.querySelector?.("video");
   if(video){video.pause();video.removeAttribute("src");video.load();}
   slot.replaceChildren();
   if(preview){slot.hidden=true;return;}
   slot.textContent=tr("Медіафайл історії недоступний.","Story media is unavailable.");
   const retry=document.createElement("button");retry.type="button";retry.className="vatra-feed-post-media-open-001";
   retry.textContent=tr("Повторити","Retry");
   retry.addEventListener("click",async()=>{if(retry.disabled)return;retry.disabled=true;await forgotten;if(current())void renderStory(client,story,slot,false,allowExpired);});
   slot.append(retry);
  };
  try{
   if(preview&&kind==="image"){
    if(!await preSignVisible(client,[{media_kind:kind,media_path:path}],300))throw Error("Session changed while signing media");
    if(!current())return;
   }
   const signing=signed(client,kind,path,300,!preview);
   src=preview?await signing:await Promise.race([signing,new Promise((_,reject)=>{signTimer=setTimeout(()=>reject(Error("Story signing timed out")),15000);})]);
   if(!current())return;
   const element=document.createElement(kind==="image"?"img":"video");
   element.className=preview?"vatra-story-media-preview-001":"vatra-story-media-expanded-001";
   if(kind==="image"){
    element.alt=tr("Медіа історії","Story photo");
    element.decoding="async";
   }else{
    element.playsInline=true;element.preload="metadata";
    element.controls=false;
    element.autoplay=!preview;
    element.muted=preview;
    if(preview)element.setAttribute("aria-hidden","true");
   }
   let loadTimer,failed=false;
   const ready=()=>clearTimeout(loadTimer);
   const onError=()=>{if(failed)return;failed=true;fail();};
   if(typeof element.addEventListener==="function"){
    const readyEvent=kind==="image"?"load":"loadedmetadata";
    element.addEventListener(readyEvent,ready,{once:true});
    element.addEventListener("error",onError,{once:true});
    storyLoadCleanups.set(slot,()=>{clearTimeout(loadTimer);element.removeEventListener(readyEvent,ready);element.removeEventListener("error",onError);});
    if(!preview)loadTimer=setTimeout(onError,20000);
   }
   slot.replaceChildren(element);
   element.src=src;
   if(kind==="video"&&!preview&&typeof element.play==="function"){
    void Promise.resolve(element.play()).catch(()=>{if(!current())return;element.muted=true;return element.play();}).catch(()=>{});
   }
  }catch(_){fail();}
  finally{clearTimeout(signTimer);}
 }
 function postBodyPreview(full){
  const chars=Array.from(full);
  return chars.length<=440?full:chars.slice(0,350).join("").trimEnd()+"…";
 }
 function readMoreControl(button,translate=tr){
  button.type="button";button.classList.add("vatra-feed-post-read-more-001");
  const label=document.createElement("span");
  const icon=document.createElementNS("http://www.w3.org/2000/svg","svg");
  icon.setAttribute("viewBox","0 0 24 24");icon.setAttribute("aria-hidden","true");icon.setAttribute("fill","none");icon.setAttribute("stroke","currentColor");icon.setAttribute("stroke-width","1.8");icon.setAttribute("stroke-linecap","round");icon.setAttribute("stroke-linejoin","round");
  const chevron=document.createElementNS(icon.namespaceURI,"path");chevron.setAttribute("d","m6 9 6 6 6-6");icon.append(chevron);button.append(label,icon);
  return expanded=>{label.textContent=expanded?translate("Показати менше","Show less"):translate("Показати більше","Show more");button.setAttribute("aria-expanded",String(expanded));};
 }
 function mediaDescription({kind,limit,translate=tr,onSave,onError}){
  const make=(tag,part)=>{const el=document.createElement(tag);el.className="vatra-media-description-"+part+"-001 vatra-"+kind+"-description-"+part+"-001";return el;};
  const root=make("div","root");root.classList.add("vatra-media-description-001");root.hidden=true;
  const paragraph=make("p","body");paragraph.classList.add("feed-post-body");
  const copy=make("span","copy"),edit=make("button","edit"),more=make("button","more"),form=make("form","form"),input=make("textarea","input"),actions=make("div","controls"),save=make("button","save"),cancel=make("button","cancel");
  edit.type=more.type=cancel.type="button";save.type="submit";input.maxLength=limit;input.rows=2;
  const editLabel=translate("Редагувати опис","Edit description");
  edit.textContent=editLabel;input.placeholder=translate("Введіть опис","Enter a description");input.setAttribute("aria-label",editLabel);
  save.textContent=translate("Зберегти","Save");cancel.textContent=translate("Скасувати","Cancel");
  actions.append(cancel,save);form.append(input,actions);paragraph.append(copy,document.createTextNode(" "),more);root.append(paragraph,edit,form);
  const updateMore=readMoreControl(more,translate);
  let value="",editable=false,expanded=false,editing=false,epoch=0;
  const preview=()=>postBodyPreview(value);
  const render=()=>{
   const compact=preview();root.hidden=!editable&&!value;root.dataset.expanded=String(expanded&&!editing);
   copy.textContent=expanded?value.trimEnd():compact;linkifyHashtags(copy);copy.hidden=editing||!value;paragraph.hidden=editing||!value;
   if(editable){copy.tabIndex=0;copy.setAttribute("role",copy.querySelector("a")?"group":"button");copy.setAttribute("aria-label",editLabel+": "+copy.textContent);}
   else{copy.removeAttribute("tabindex");copy.removeAttribute("role");copy.removeAttribute("aria-label");}
   edit.hidden=editing||!editable||!!value;more.hidden=editing||compact===value;updateMore(expanded);
   form.hidden=!editing;
  };
  const resize=()=>{input.style.height="auto";input.style.height=Math.min(260,Math.max(52,input.scrollHeight+2))+"px";};
  const begin=()=>{if(!editable||editing)return;editing=true;input.value=value;render();resize();input.focus();};
  const finish=()=>{editing=false;render();};
  const paint=(text,canEdit)=>{epoch++;value=String(text||"");editable=!!canEdit;expanded=false;editing=false;save.disabled=cancel.disabled=input.disabled=false;render();};
  copy.addEventListener("click",event=>{if(event.target.closest("a,button"))return;const selection=window.getSelection?.();if(selection&&!selection.isCollapsed&&copy.contains(selection.anchorNode))return;begin();});
  copy.addEventListener("keydown",event=>{if(editable&&event.target===copy&&["Enter"," "].includes(event.key)){event.preventDefault();begin();}});
  edit.addEventListener("click",begin);more.addEventListener("click",()=>{expanded=!expanded;render();if(!expanded&&more.getBoundingClientRect().top<root.closest(".vatra-media-side-unified-001")?.getBoundingClientRect().top)more.scrollIntoView({block:"nearest"});});
  input.addEventListener("input",resize);
  input.addEventListener("keydown",event=>{if(event.key==="Escape"&&!save.disabled){event.preventDefault();event.stopPropagation();finish();}else if(event.key==="Enter"&&(event.ctrlKey||event.metaKey)){event.preventDefault();form.requestSubmit();}});
  cancel.addEventListener("click",finish);
  form.addEventListener("submit",async event=>{event.preventDefault();if(!editable||!editing||save.disabled)return;const ticket=epoch;save.disabled=cancel.disabled=input.disabled=true;
   try{const saved=await onSave(input.value.trim());if(ticket===epoch){value=String(saved??"");expanded=false;finish();}}
   catch(error){if(ticket===epoch)onError?.(error);}
   finally{if(ticket===epoch)save.disabled=cancel.disabled=input.disabled=false;}
  });
  return {root,paint,reset:()=>paint("",false)};
 }
 function collapsibleBody(paragraph){
  if(!paragraph||paragraph.dataset.vatraCollapsed)return;
  const full=paragraph.textContent||"";
  const compact=postBodyPreview(full);if(compact===full)return;
  const button=document.createElement("button");
  const updateMore=readMoreControl(button);
  paragraph.dataset.vatraCollapsed="true";
  let expanded=false;
  const update=()=>{
   paragraph.textContent=expanded?full.trimEnd():compact;
   linkifyHashtags(paragraph);
   updateMore(expanded);
   paragraph.dataset.vatraCollapsed=expanded?"expanded":"true";
   paragraph.append(document.createTextNode(" "),button);
  };
  button.addEventListener("click",()=>{
   expanded=!expanded;update();button.focus({preventScroll:true});
   if(!expanded&&button.getBoundingClientRect().top<0)button.scrollIntoView({block:"nearest"});
  });
  update();
 }

 let mediaDialog=null,mediaDialogContent=null,mediaSide=null,restoreMediaPanel=null,restoreOwnerMenu=null,mediaCaption=null,mediaFooterActions=null,mediaFooterShare=null,mediaFooterDelete=null,mediaFooterDownload=null,mediaFooterOpenPost=null;
 const photoSlides=new WeakMap();
 function clearPhotoSlide(stage){
  const previous=photoSlides.get(stage);
  if(previous){previous.cancel();photoSlides.delete(stage);}
 }
 function beginPhotoSlide(stage,image,direction){
  clearPhotoSlide(stage);
  if(!direction||!image?.naturalWidth||!image.complete||window.matchMedia?.("(prefers-reduced-motion: reduce)").matches||typeof image.animate!=="function")return ()=>{};
  const ghost=document.createElement("img");
  ghost.className="vatra-photo-slide-outgoing-001";ghost.alt="";ghost.setAttribute("aria-hidden","true");
  ghost.src=image.currentSrc||image.src;
  ghost.style.background="#111419";
  stage.append(ghost);
  let animation=null,incoming=null,timer=null;
  const state={cancel(){clearTimeout(timer);animation?.cancel();incoming?.cancel();ghost.remove();}};
  photoSlides.set(stage,state);
  timer=setTimeout(()=>{if(photoSlides.get(stage)===state)clearPhotoSlide(stage);},15000);
  return next=>{
   if(photoSlides.get(stage)!==state||!next?.naturalWidth||!stage.isConnected)return;
   clearTimeout(timer);
   const distance=Math.max(1,stage.clientWidth),sign=direction>0?1:-1;
   const options={duration:300,easing:"cubic-bezier(.22,.61,.36,1)",fill:"both"};
   animation=ghost.animate([{transform:"translateX(0)"},{transform:"translateX("+(-sign*distance)+"px)"}],options);
   incoming=next.animate([{transform:"translateX("+(sign*distance)+"px)"},{transform:"translateX(0)"}],options);
   incoming.finished.then(()=>{if(photoSlides.get(stage)===state)clearPhotoSlide(stage);},()=>{});
  };
 }
 const photoControls=new WeakMap();
 function photoZoomLevel(value,step){return Math.max(1,Math.min(3,Math.round((value+step*.25)*100)/100));}
 function preparePhotoControls(dialog,stage,image){
  const close=dialog.querySelector(".vatra-post-media-close-001,.profile-media-viewer-close,.vatra-album-viewer-close-001");
  if(!close?.parentElement)return null;
  let state=photoControls.get(dialog);
  if(!state){
   const logo=document.createElement("span");logo.className="vatra-photo-viewer-brand-001";logo.setAttribute("role","img");logo.setAttribute("aria-label","VATRA");close.after(logo);
   const bar=document.createElement("div");bar.className="ui-vatra-photo-zoom-controls-001";bar.setAttribute("role","group");bar.setAttribute("aria-label",tr("Масштаб фотографії","Photo zoom"));
   const make=(kind,label)=>{
    const button=document.createElement("button");button.type="button";button.className="vatra-photo-zoom-button-001 vatra-photo-zoom-"+kind+"-001";button.setAttribute("aria-label",label);
    const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),path=document.createElementNS(ns,"path");svg.setAttribute("class","ui-vatra-photo-zoom-icon-001");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.8");svg.setAttribute("stroke-linecap","round");svg.setAttribute("aria-hidden","true");path.setAttribute("class","ui-vatra-photo-zoom-path-001");path.setAttribute("d","M21 21l-5.1-5.1M10.5 3a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15ZM7.5 10.5h6"+(kind==="in"?"M10.5 7.5v6":""));svg.append(path);button.append(svg);return button;
   };
   const plus=make("in",tr("Наблизити","Zoom in")),minus=make("out",tr("Віддалити","Zoom out"));
   const wrap=(button,kind)=>{const item=document.createElement("span");item.className="vatra-photo-zoom-wrap-"+kind+"-001";item.append(button);return item;};
   const count=document.createElement("output");count.className="vatra-photo-zoom-value-001";count.setAttribute("aria-live","polite");
   bar.append(wrap(plus,"in"),wrap(minus,"out"),count);
   bar.addEventListener("mousedown",event=>{if(event.button===0)event.preventDefault();});
   bar.addEventListener("dblclick",event=>{event.preventDefault();event.stopPropagation();});
   bar.addEventListener("selectstart",event=>event.preventDefault());
   bar.addEventListener("dragstart",event=>event.preventDefault());
   close.parentElement.append(bar);
   state={target:null,value:1,ready:false};
   state.paint=()=>{plus.disabled=!state.ready||state.value>=3;minus.disabled=!state.ready||state.value<=1;count.value=Math.round(state.value*100)+"%";if(state.target)state.target.style.scale=state.value===1?"":String(state.value);};
   plus.onclick=()=>{if(state.ready){state.value=photoZoomLevel(state.value,1);state.paint();}};
   minus.onclick=()=>{if(state.ready){state.value=photoZoomLevel(state.value,-1);state.paint();}};
   dialog.addEventListener("close",()=>{if(state.target)state.target.style.removeProperty("scale");state.target=null;state.ready=false;state.value=1;state.paint();});
   photoControls.set(dialog,state);
  }
  if(state.target)state.target.style.removeProperty("scale");
  state.target=image.closest(".ui-profile-photo-canvas-001")||image;state.target.classList.add("vatra-photo-zoom-target-001");state.value=1;state.ready=false;state.paint();return state;
 }
 const photoLoads=new WeakMap();
 function watchPhotoViewer(dialog,stage,image,finish=()=>{}){
  photoLoads.get(stage)?.abort();
  const controller=new AbortController();photoLoads.set(stage,controller);
  const controls=preparePhotoControls(dialog,stage,image);
  const loaded=()=>{if(controller.signal.aborted||!dialog.open||!image.isConnected)return;if(controls){controls.ready=true;controls.paint();}finish(image);};
  if(image.complete&&image.naturalWidth)queueMicrotask(loaded);else image.addEventListener("load",loaded,{once:true,signal:controller.signal});
 }
let photoActionGeneration=0;
 function clearPhotoFooter(){
  photoActionGeneration++;
  mediaFooterActions?.querySelector(".vatra-post-media-photo-more-001")?.remove();
  mediaFooterActions?.querySelector(".vatra-post-media-original-001")?.remove();
  mediaFooterActions?.querySelector(".vatra-post-media-report-001")?.remove();
  mediaFooterDelete.onclick=null;
 }

 function openPhotoReport(client,target,options={}){
  if(!window.VATRA_FEATURES?.load)return;
  void window.VATRA_FEATURES.load("report").then(module=>module.open(client,target,options)).catch(()=>window.VATRA_TOAST?.show?.(tr("Не вдалося надіслати скаргу. Спробуйте ще раз.","Could not submit the report. Please retry."),"error"));
 }
 function configurePhotoFooter(client,post,path,container,kind){
  clearPhotoFooter();
  const owner=String(container?.dataset.vatraMediaOwnerId||post?.author_vatra_id||"");
  const viewer=String(container?.dataset.vatraViewerId||"");
  const mine=validId(owner)&&owner===viewer;
  const sourceMenu=container?.querySelector(".feed-post-header > details[data-vatra-post-owner-menu]");
  const sourceDelete=sourceMenu?.querySelector(".vatra-post-owner-delete-001");
  mediaFooterDownload.hidden=kind!=="image";
  if(kind!=="image")return;
  mediaFooterOpenPost.hidden=mediaFooterShare.hidden=true;
  mediaFooterDelete.hidden=!mine||!sourceDelete;
  if(mine&&sourceDelete)mediaFooterDelete.onclick=()=>sourceDelete.click();
  if(!client||!name(path,"image",owner))return;
  const generation=photoActionGeneration,state=signedCacheFor(client),version=state.version;
  const current=()=>generation===photoActionGeneration&&mediaDialog?.open&&state.version===version;
  const button=(cls,label)=>{const el=document.createElement("button");el.type="button";el.className=cls;el.textContent=label;return el;};
  const original=button("vatra-post-media-original-001",tr("Відкрити оригінал","Open original"));
  original.onclick=async()=>{
   if(original.disabled||!current())return;
   const tab=window.open("about:blank","_blank");
   if(!tab){window.VATRA_TOAST?.show?.(tr("Не вдалося відкрити фото.","Could not open photo."),"error");return;}
   tab.opener=null;original.disabled=true;
   try{
    const href=await signed(client,"image",path);
    if(!current()){tab.close();return;}
    tab.location.replace(href);
   }catch(_){tab.close();window.VATRA_TOAST?.show?.(tr("Не вдалося відкрити фото.","Could not open photo."),"error");}
   finally{original.disabled=false;}
  };
  if(mine){
   const more=document.createElement("details");more.className="vatra-post-owner-menu ui-vatra-post-owner-menu-001 vatra-post-media-photo-more-001";more.dataset.vatraPostOwnerMenu="";
   const trigger=document.createElement("summary");trigger.className="vatra-post-owner-toggle vatra-post-owner-toggle-001 ui-vatra-post-media-more-toggle-001";trigger.textContent=tr("Більше","More");
   const panel=document.createElement("div");panel.className="vatra-post-owner-panel ui-vatra-post-owner-panel-001";
   if(post&&post.kind!=="group"&&container?.dataset.postKind!=="group"&&window.VATRA_FEATURES&&window.VATRA_POST_INTERACTIONS?.editPhoto){
    const edit=button("vatra-post-owner-action vatra-post-media-photo-edit-001",tr("Фоторедактор","Photo editor"));
    edit.onclick=async()=>{
     if(edit.disabled||!current())return;edit.disabled=true;more.open=false;
     try{
      const [feature,href]=await Promise.all([window.VATRA_FEATURES.load("photo-editor"),signed(client,"image",path)]);
      if(!current())return;
      const response=await fetch(href,{credentials:"omit",cache:"no-store"});if(!response.ok)throw Error("Unavailable");
      const blob=await response.blob();if(!formats[blob.type]||formats[blob.type].kind!=="image"||!current())throw Error("Unavailable");
      const file=new File([blob],path.split("/").pop(),{type:blob.type});
      const edited=await feature.open(file,{t:tr});if(!edited||edited===file||!current())return;
      mediaDialog.close();
      await window.VATRA_POST_INTERACTIONS.editPhoto(client,post,viewer,path,edited,sourceMenu);
     }catch(_){window.VATRA_TOAST?.show?.(tr("Не вдалося відкрити фото.","Could not open photo."),"error");}
     finally{edit.disabled=false;}
    };
    panel.append(edit);
   }
   original.classList.add("vatra-post-owner-action");panel.append(original);more.append(trigger,panel);mediaFooterActions.append(more);
  }else{
   const target={type:"post",owner,viewer,postId:post?.id,path};
   if(post?.kind!=="group"&&container?.dataset.postKind!=="group"&&validId(owner)&&validId(viewer)&&owner!==viewer&&!!post?.id){
    const report=button("vatra-post-media-report-001",tr("Поскаржитися","Report"));report.onclick=()=>openPhotoReport(client,target,{active:current,previewUrl:mediaDialogContent.querySelector("img.ui-vatra-post-expanded-image-001")?.src||""});mediaFooterActions.append(report);
   }
   mediaFooterActions.append(original);
  }
  mediaFooterActions.prepend(mediaFooterDelete,mediaFooterDownload);
 }
 function openFullMedia(url,kind,container,post=null,client=null,fromPhotos=false,direction=0,photoPath=null){
  if(!mediaDialog){
   mediaDialog=document.createElement("dialog");
   mediaDialog.id="vatra-post-media-viewer";
   mediaDialog.className="vatra-post-media-viewer ui-vatra-post-media-viewer-001";
   mediaDialog.setAttribute("aria-label",tr("Перегляд медіа","Media viewer"));
   const frame=document.createElement("div");
   frame.className="vatra-post-media-viewer-frame ui-vatra-post-media-viewer-frame-001";
   const close=document.createElement("button");
   close.className="vatra-post-media-close-001";close.type="button";
   close.setAttribute("aria-label",tr("Закрити","Close"));
   const closeIcon=document.createElementNS("http://www.w3.org/2000/svg","svg");
   closeIcon.setAttribute("class","ui-vatra-post-media-close-icon-001");
   closeIcon.setAttribute("viewBox","0 0 24 24");closeIcon.setAttribute("width","21");
   closeIcon.setAttribute("height","21");closeIcon.setAttribute("fill","none");
   closeIcon.setAttribute("stroke","currentColor");closeIcon.setAttribute("stroke-width","1.8");
   closeIcon.setAttribute("stroke-linecap","round");
   const cross=document.createElementNS("http://www.w3.org/2000/svg","path");
   cross.setAttribute("class","ui-vatra-post-media-close-path-001");
   cross.setAttribute("d","M6 6l12 12M18 6 6 18");
   closeIcon.append(cross);close.append(closeIcon);
   close.addEventListener("click",()=>mediaDialog.close());
   mediaDialogContent=document.createElement("div");
   mediaDialogContent.className="ui-vatra-post-media-viewer-content-001";
   mediaCaption=document.createElement("span");
   mediaCaption.className="vatra-post-media-caption-001";
   const footer=document.createElement("footer");
   footer.className="ui-vatra-post-media-footer-001";
   mediaFooterActions=document.createElement("nav");
   mediaFooterActions.className="ui-vatra-post-media-footer-actions-001";
   mediaFooterActions.setAttribute("aria-label",tr("Дії з фотографією","Photo actions"));
   mediaFooterDownload=document.createElement("button");
   mediaFooterDownload.type="button";
   mediaFooterDownload.className="vatra-post-media-footer-download-001";
   mediaFooterDownload.textContent=document.documentElement.lang==="en"?"Download":"Завантажити";
   mediaFooterDownload.addEventListener("click",async()=>{
    const image=mediaDialogContent.querySelector("img:not(.vatra-photo-slide-outgoing-001)"),source=image?.currentSrc||image?.src;
    if(!source||mediaFooterDownload.disabled)return;
    mediaFooterDownload.disabled=true;
    try{
     const response=await fetch(source,{credentials:"omit",cache:"no-store"});
     if(!response.ok)throw Error("Download unavailable");
     const data=await response.blob();
     const ext=data.type==="image/png"?"png":data.type==="image/webp"?"webp":"jpg";
     const url=URL.createObjectURL(data),anchor=document.createElement("a");
     anchor.className="vatra-post-media-download-link-001";
     anchor.href=url;anchor.download="vatra-photo."+ext;
     document.body.append(anchor);anchor.click();anchor.remove();
     setTimeout(()=>URL.revokeObjectURL(url),20000);
    }catch(_){
     window.VATRA_TOAST?.show?.(document.documentElement.lang==="en"?"Could not download photo.":"Не вдалося завантажити фотографію.");
    }finally{mediaFooterDownload.disabled=false;}
   });
   mediaFooterOpenPost=document.createElement("button");
   mediaFooterOpenPost.type="button";
   mediaFooterOpenPost.className="vatra-post-media-footer-open-post-001";
   mediaFooterOpenPost.addEventListener("click",()=>{
    const url=mediaFooterOpenPost.dataset.href;
    if(url)location.assign(url);
   });
   mediaFooterOpenPost.textContent=document.documentElement.lang==="en"?"Go to post":"Перейти до публікації";
   mediaFooterShare=document.createElement("button");
   mediaFooterShare.type="button";
   mediaFooterShare.className="vatra-post-media-footer-share-001";
   mediaFooterShare.textContent=tr("Поділитися","Share");
   mediaFooterShare.addEventListener("click",()=>mediaSide.querySelector(".vatra-post-share-toggle-001")?.click());
   mediaFooterDelete=document.createElement("button");
   mediaFooterDelete.type="button";
   mediaFooterDelete.className="vatra-post-media-footer-delete-001";
   mediaFooterDelete.textContent=tr("Видалити","Delete");
   mediaFooterDelete.hidden=true;
   mediaFooterDelete.addEventListener("click",()=>{if(!mediaFooterDelete.onclick)mediaFooterActions.querySelector(".vatra-post-owner-delete-001")?.click();});
   mediaFooterActions.append(mediaFooterDownload,mediaFooterOpenPost,mediaFooterShare,mediaFooterDelete);
   footer.append(mediaCaption,mediaFooterActions);
   frame.append(close,mediaDialogContent,footer);
   mediaSide=document.createElement("aside");mediaSide.className="ui-vatra-post-media-side-001 vatra-media-side-unified-001";mediaDialog.append(frame,mediaSide);
   mediaDialog.addEventListener("click",event=>{if(event.target===mediaDialog)mediaDialog.close();});
   mediaDialog.addEventListener("close",()=>{
    const video=mediaDialogContent.querySelector("video");
    if(video){video.pause();video.removeAttribute("src");video.load();}
    clearPhotoSlide(mediaDialogContent);photoLoads.get(mediaDialogContent)?.abort();mediaDialogContent.ontouchstart=mediaDialogContent.ontouchcancel=mediaDialogContent.ontouchend=null;
    clearPhotoFooter();mediaDialogContent.replaceChildren();restoreOwnerMenu?.();restoreOwnerMenu=null;restoreMediaPanel?.();restoreMediaPanel=null;mediaSide.replaceChildren();mediaFooterDelete.hidden=true;
   });
   document.body.append(mediaDialog);
  }
  const element=document.createElement(kind==="video"?"video":"img");
  element.className=kind==="video"?"ui-vatra-post-expanded-video-001":"ui-vatra-post-expanded-image-001";
  if(kind==="video"){element.controls=true;let autoplay=true;try{autoplay=localStorage.getItem("vatra:viewer-video-autoplay")!=="off";}catch(_){}element.autoplay=autoplay;element.playsInline=true;}
  else element.alt=tr("Фото публікації","Post photo");
  const finishSlide=beginPhotoSlide(mediaDialogContent,mediaDialogContent.querySelector("img:not(.vatra-photo-slide-outgoing-001)"),kind==="image"?direction:0);
  const ghost=mediaDialogContent.querySelector(".vatra-photo-slide-outgoing-001");
  const previousVideo=mediaDialogContent.querySelector("video");if(previousVideo){previousVideo.pause();previousVideo.removeAttribute("src");previousVideo.load();}
  element.src=url;mediaDialogContent.replaceChildren(element,...(ghost?[ghost]:[]));
  if(kind==="video")window.VATRA_PLAYER?.attach(element,{mode:"viewer"});
  if(kind==="image")watchPhotoViewer(mediaDialog,mediaDialogContent,element,finishSlide);
  restoreOwnerMenu?.();restoreOwnerMenu=null;restoreMediaPanel?.();restoreMediaPanel=null;mediaSide.replaceChildren();
  const postCard=container?.closest(".feed-post-card")||container?.querySelector(".feed-post-card");
  const head=container?.querySelector(".feed-post-header")||postCard?.querySelector(".feed-post-header");
  const identity=head?.querySelector(".feed-post-author"),avatar=head?.querySelector(".feed-post-avatar");
  const postId=container?.dataset.postId||postCard?.dataset.postId;
  const postKind=container?.dataset.postKind||postCard?.dataset.postKind;
  const clubFromPage=location.pathname.match(/(?:^|\/)club([1-9][0-9]*)(?:\/|$)/)?.[1];
  const clubFromLink=(container?.querySelector('a[href*="club"]')?.getAttribute("href")||
   postCard?.querySelector('a[href*="club"]')?.getAttribute("href")||"").match(/(?:^|\/)club([1-9][0-9]*)(?:[?\/]|$)/)?.[1];
  const clubId=container?.dataset.clubId||postCard?.dataset.clubId||clubFromPage||clubFromLink;
  const groupPost=postKind==="group"||!!clubFromPage;
  const validClub=/^[1-9][0-9]*$/.test(String(clubId||""));
  const base=location.pathname.startsWith("/VATRA/")?new URL("/VATRA/",location.origin):new URL("/",location.origin);
  const validPost=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(String(postId||""));
  mediaFooterDelete.onclick=null;
  mediaFooterDownload.hidden=kind!=="image";
  mediaFooterOpenPost.hidden=!validPost||(groupPost&&!validClub);
  if(validPost&&(!groupPost||validClub)){
   const profileOwner=container?.dataset.vatraMediaOwnerId||postCard?.dataset.vatraMediaOwnerId;
   const inProfile=document.body.classList.contains("profile-page")&&/^[1-9][0-9]*$/.test(String(profileOwner||""));
   const path=groupPost?"club"+clubId+"?post="+encodeURIComponent(postId):
    (inProfile?"id"+profileOwner:"feed")+"?post="+encodeURIComponent(postId);
   mediaFooterOpenPost.dataset.href=new URL(path,base).href;
  }
  const ownerId=container?.dataset.vatraMediaOwnerId||postCard?.dataset.vatraMediaOwnerId;
  const viewerId=container?.dataset.vatraViewerId||postCard?.dataset.vatraViewerId;
  const authorName=String(head?.querySelector(".feed-post-name")?.textContent||"").trim();
  const label=kind==="video"?tr("Відео з публікації","Video from a post"):tr("Фотографія з публікації","Photograph from a post");
  mediaCaption.textContent=ownerId&&viewerId&&ownerId===viewerId?label:
   authorName?(groupPost?label+": "+authorName:(window.VATRA_LANGUAGE?.personPhrase?.(kind==="video"?"postVideo":"postPhoto",authorName)||label)):label;
  if(identity){const info=document.createElement("header");info.className="ui-vatra-post-media-author-001 vatra-media-author-unified-001";if(avatar)info.append(avatar.cloneNode(true));info.append(identity.cloneNode(true));mediaSide.append(info);}
  let description=null;
  const attachmentCount=Array.isArray(post?.media_items)&&post.media_items.length?post.media_items.length:(post?.media_path?1:0);
  if(post&&kind==="image"&&attachmentCount===1){
   const mine=!!client&&!groupPost&&ownerId&&viewerId&&ownerId===viewerId;
   description=mediaDescription({kind:"post-photo",limit:20000,onSave:async body=>{
    const {data,error}=await window.COLUMN_CONTRACT.run(client,"feed_posts",fields=>client.from("feed_posts").update({body}).eq("id",post.id).eq(fields.column("author_vatra_id"),ownerId).select("id,body").maybeSingle());if(error||!data)throw Error("Not saved");post.body=data.body;
    const visible=postCard&&!postCard.classList.contains("ui-vatra-photo-source-context-001")?postCard:[...document.querySelectorAll(".feed-post-card")].find(card=>card!==container&&card.dataset.postId===String(post.id));
    if(visible){let paragraph=visible.querySelector(".feed-post-body");if(data.body){if(!paragraph){paragraph=document.createElement("p");paragraph.className="feed-post-body vatra-feed-post-body-001";visible.querySelector(".feed-post-header")?.after(paragraph);}delete paragraph.dataset.vatraCollapsed;paragraph.textContent=data.body;linkifyHashtags(paragraph);collapsibleBody(paragraph);}else paragraph?.remove();}
    window.dispatchEvent(new Event("vatra:profile-media-changed"));return data.body;
   },onError:()=>window.VATRA_TOAST?.show?.(tr("Не вдалося зберегти.","Could not save."),"error")});
   description.paint(post.body,mine);
  }
  restoreMediaPanel=container?window.VATRA_POST_INTERACTIONS?.attachMediaPanel?.(container,mediaSide,description?.root):null;
  mediaSide.scrollTop=0;
  mediaSide.hidden=!restoreMediaPanel;
  mediaFooterShare.hidden=kind==="image"||!restoreMediaPanel;
  if(kind==="image")mediaFooterOpenPost.hidden=true;
  mediaFooterActions.querySelector(".vatra-post-media-set-avatar-001")?.remove();
  mediaFooterActions.querySelector(".vatra-post-media-original-001")?.remove();
  const sourceMenu=container?.querySelector(".feed-post-header > details[data-vatra-post-owner-menu]");
  if(sourceMenu&&kind!=="image"){
   const marker=document.createElement("span");
   marker.className="ui-vatra-post-media-menu-origin-001";
   marker.hidden=true;
   sourceMenu.before(marker);
   const summary=sourceMenu.querySelector("summary");
   const moreLabel=document.createElement("span");
   moreLabel.className="vatra-post-media-more-label-001";
   moreLabel.textContent=tr("Більше","More");
   summary.prepend(moreLabel);
   summary.classList.add("ui-vatra-post-media-more-toggle-001");
   sourceMenu.open=false;
   mediaFooterActions.append(sourceMenu);
   mediaFooterDelete.hidden=!sourceMenu.querySelector(".vatra-post-owner-delete-001");
   restoreOwnerMenu=()=>{
    sourceMenu.open=false;
    summary.classList.remove("ui-vatra-post-media-more-toggle-001");
    moreLabel.remove();
    if(marker.isConnected)marker.replaceWith(sourceMenu);
    else sourceMenu.remove();
   };
  }else mediaFooterDelete.hidden=true;
  configurePhotoFooter(client,post,photoPath||post?.media_path,container,kind);
  if(!mediaDialog.open)mediaDialog.showModal();
 }

 function loadImageSource(image,src){
  return new Promise((resolve,reject)=>{
   let done=false;
   const finish=success=>{
    if(done)return;done=true;
    clearTimeout(timer);
    image.removeEventListener("load",loaded);
    image.removeEventListener("error",failed);
    if(success)resolve();else reject(Error("Image unavailable"));
   };
   const loaded=()=>finish(image.naturalWidth>0);
   const failed=()=>finish(false);
   const timer=setTimeout(failed,15000);
   image.addEventListener("load",loaded,{once:true});
   image.addEventListener("error",failed,{once:true});
   image.src=src;
   if(image.complete)loaded();
  });
 }
 const pendingMedia=new Map();
 function mediaConnectionConstrained(){
  const connection=typeof navigator==="undefined"?null:navigator.connection;
  return connection?.saveData===true||["slow-2g","2g","3g"].includes(connection?.effectiveType);
 }
 let mediaIntersection=null,mediaMountObserver=null;
 let mediaConnection=null,mediaMargin=null,mediaScanQueued=false;
 const mediaPolicyChanged=()=>scanMediaTargets();
 function removeMediaTarget(slot){
  const entry=pendingMedia.get(slot);
  if(!entry)return;
  if(entry.observed)mediaIntersection?.unobserve(slot);
  clearTimeout(entry.timer);
  pendingMedia.delete(slot);
  if(!pendingMedia.size){
   mediaIntersection?.disconnect();mediaIntersection=null;mediaMargin=null;
   mediaMountObserver?.disconnect();mediaMountObserver=null;
   mediaConnection?.removeEventListener?.("change",mediaPolicyChanged);mediaConnection=null;
  }
 }
 function startMediaTarget(slot){
  const entry=pendingMedia.get(slot);
  if(!entry)return;
  removeMediaTarget(slot);
  if(slot.isConnected)void entry.load();
 }
 function scanMediaTargets(){
  const constrained=mediaConnectionConstrained(),margin=constrained?"0px":"440px 0px";
  if(mediaIntersection&&mediaMargin!==margin){
   mediaIntersection.disconnect();mediaIntersection=null;mediaMargin=null;
   for(const entry of pendingMedia.values())entry.observed=false;
  }
  for(const [slot,entry] of pendingMedia){
   if(!slot.isConnected){
    if(entry.observed)removeMediaTarget(slot);
    else if(entry.timer===null)entry.timer=setTimeout(()=>removeMediaTarget(slot),15000);
    continue;
   }
   if(entry.observed)continue;
   clearTimeout(entry.timer);entry.timer=null;
   if((entry.priority<=2&&!constrained)||typeof IntersectionObserver!=="function"){
    startMediaTarget(slot);continue;
   }
   if(!mediaIntersection){
    const observer=new IntersectionObserver(entries=>{
     if(mediaIntersection!==observer)return;
     for(const item of entries)
      if(item.isIntersecting||item.intersectionRatio>0)startMediaTarget(item.target);
    },{rootMargin:margin,threshold:0});
    mediaIntersection=observer;mediaMargin=margin;
   }
   entry.observed=true;mediaIntersection.observe(slot);
  }
 }
 function watchMediaTarget(slot,priority,load){
  if(pendingMedia.has(slot))return;
  const entry={priority,load,observed:false,timer:null};
  pendingMedia.set(slot,entry);
  if(!mediaConnection&&typeof navigator!=="undefined"){
   mediaConnection=navigator.connection||null;
   mediaConnection?.addEventListener?.("change",mediaPolicyChanged);
  }
  if(mediaScanQueued)return;
  mediaScanQueued=true;
  queueMicrotask(()=>{
   mediaScanQueued=false;
   scanMediaTargets();
   if(!pendingMedia.size)return;
   if(!mediaMountObserver&&typeof MutationObserver==="function"){
    mediaMountObserver=new MutationObserver(records=>{
     if(records.some(record=>record.removedNodes.length)||
        [...pendingMedia.values()].some(value=>!value.observed))scanMediaTargets();
    });
    mediaMountObserver.observe(document.documentElement,{childList:true,subtree:true});
   }
  });
 }
 async function mountGallery(client,post,container){
  const id=post.author_vatra_id;
  const media=Array.isArray(post.media_items)?post.media_items.slice(0,GALLERY_LIMIT).filter(item=>
   item&&["image","video"].includes(item.media_kind)&&name(item.media_path,item.media_kind,id)):[];
  if(!media.length)return false;
  const slot=document.createElement("div");
  slot.className="feed-post-media vatra-post-gallery ui-vatra-post-gallery-001";
  slot.dataset.layout=String(media.length>=5?5:media.length);
  slot.setAttribute("aria-label",tr("Медіагалерея публікації","Post media gallery"));
  const previews=media.slice(0,5);
  const tiles=previews.map((item,index)=>{
   const tile=document.createElement("button");
   tile.className="vatra-post-gallery-tile vatra-post-gallery-tile-"+index;
   tile.type="button";
   tile.setAttribute("aria-label",tr("Відкрити файл ","Open media ")+(index+1));
   tile.dataset.kind=item.media_kind;
   const skeleton=document.createElement("span");
   skeleton.className="ui-vatra-post-gallery-skeleton-"+index;
   skeleton.setAttribute("aria-hidden","true");
   tile.append(skeleton);
   if(item.media_kind==="video"){
    const badge=document.createElementNS("http://www.w3.org/2000/svg","svg");
    badge.setAttribute("class","ui-vatra-post-gallery-play-"+index);
    badge.setAttribute("viewBox","0 0 24 24");
    badge.setAttribute("fill","currentColor");badge.setAttribute("aria-hidden","true");
    const play=document.createElementNS("http://www.w3.org/2000/svg","path");
    play.setAttribute("class","ui-vatra-post-gallery-play-path-"+index);
    play.setAttribute("d","M9 5v14l11-7Z");badge.append(play);tile.append(badge);
   }
   if(index===4&&media.length>5){
    const extra=document.createElement("span");extra.className="vatra-post-gallery-extra-001";
    extra.textContent="+"+(media.length-5);tile.append(extra);
   }
   tile.addEventListener("click",()=>{
    if(tile.getAttribute("aria-busy")==="true")return;
    if(tile.classList.contains("is-gallery-unavailable")){void loadTiles(true);return;}
    if(item.media_kind==="image"&&isFeedPhotoCard(container))void openFeedPhoto(client,container,item.media_path);
    else void openGallery(index);
   });
   slot.append(tile);
   return {item,tile,index};
  });
  container.append(slot);
  const priority=++firstImages;
  let begun=false;
  async function loadTiles(retry=false){
   if((begun&&!retry)||!slot.isConnected)return;
   begun=true;
   const previewPath=item=>item.media_kind==="image"&&
    name(item.preview_path,"image",id)&&item.preview_path.endsWith(".webp")?
    item.preview_path:null;
   const activeTiles=retry?tiles.filter(({tile})=>tile.classList.contains("is-gallery-unavailable")):tiles;
   const imageTiles=activeTiles.filter(({item})=>item.media_kind==="image").map(({item})=>({
    media_kind:"image",media_path:previewPath(item)||item.media_path
   }));
   if(!await preSignVisible(client,imageTiles)||!slot.isConnected)return;
   await Promise.allSettled(activeTiles.map(async({item,tile,index})=>{
    tile.classList.remove("is-gallery-unavailable");
    tile.querySelector(".vatra-gallery-unavailable-001")?.remove();
    tile.setAttribute("aria-busy","true");
    try{
     if(item.media_kind==="video"){
      tile.classList.add("is-gallery-ready");
      tile.querySelector('[class^="ui-vatra-post-gallery-skeleton-"]')?.remove();
      return;
     }
     const preview=previewPath(item);
     let element=null;
     for(const path of preview?[preview,item.media_path]:[item.media_path]){
      try{
       const src=await signed(client,"image",path);
       if(!tile.isConnected)return;
       const candidate=document.createElement("img");
       candidate.className="ui-vatra-post-gallery-media-"+index;
       candidate.alt=tr("Фото публікації","Post photo");
       candidate.loading="eager";
       candidate.decoding="async";
       if(priority===1&&index===0&&!mediaConnectionConstrained())candidate.fetchPriority="high";
       candidate.classList.add("is-gallery-pending");
       tile.prepend(candidate);
       try{await loadImageSource(candidate,src);}
       catch(error){candidate.remove();await forgetFailedSignedURL(client,"image",path,src);throw error;}
       candidate.classList.remove("is-gallery-pending");
       element=candidate;break;
      }catch(_){}
     }
     if(!element)throw Error("Image unavailable");
     if(!tile.isConnected)return;
     if(index===0){
      const width=element.naturalWidth,height=element.naturalHeight;
      if(width&&height)slot.dataset.orientation=width>height*1.25?"wide":"portrait";
     }
     tile.classList.remove("is-gallery-unavailable");
     tile.classList.add("is-gallery-ready");
     tile.querySelector('[class^="ui-vatra-post-gallery-skeleton-"]')?.remove();
    }catch(_){
     if(!tile.isConnected)return;
     tile.classList.add("is-gallery-unavailable");
     tile.querySelector('[class^="ui-vatra-post-gallery-skeleton-"]')?.remove();
     const notice=document.createElement("span");
     notice.className="vatra-gallery-unavailable-001";
     notice.textContent=tr("Медіафайл тимчасово недоступний.","Media temporarily unavailable.");
     tile.append(notice);
    }finally{tile.removeAttribute("aria-busy");}
   }));
  }
  watchMediaTarget(slot,priority,loadTiles);
  async function openGallery(startIndex){
   let index=startIndex,active=true;
   const current=media[index];
   try{
    const initial=await signed(client,current.media_kind,current.media_path);
    if(!slot.isConnected)return;
    feedPhotoSession?.abort();feedPhotoSession=null;photoSourceTicket++;restoreMediaPanel?.();restoreMediaPanel=null;photoSourceCleanup?.();photoSourceCleanup=null;
    openFullMedia(initial,current.media_kind,container,post,client,false,0,current.media_path);
   }catch(_){return;}
   const controller=new AbortController();
   mediaDialog.addEventListener("close",()=>{active=false;controller.abort();},{once:true});
   const makeNav=(dir,label)=>{
    const button=document.createElement("button");button.type="button";
    button.className="vatra-post-gallery-nav-"+(dir<0?"prev":"next");
    button.setAttribute("aria-label",label);
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("class","ui-vatra-post-gallery-nav-icon-"+(dir<0?"prev":"next"));
    svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("width","22");svg.setAttribute("height","22");
    svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");
    svg.setAttribute("stroke-width","2");svg.setAttribute("stroke-linecap","round");
    const path=document.createElementNS("http://www.w3.org/2000/svg","path");
    path.setAttribute("class","ui-vatra-post-gallery-nav-path-"+(dir<0?"prev":"next"));
    path.setAttribute("d",dir<0?"m15 18-6-6 6-6":"m9 18 6-6-6-6");
    svg.append(path);button.append(svg);return button;
   };
   let renderTicket=0;
   const render=async(direction=0)=>{
    const token=++renderTicket,item=media[index];
    try{
     const url=await signed(client,item.media_kind,item.media_path);
     if(!active||token!==renderTicket||!mediaDialog.open)return;
     const element=document.createElement(item.media_kind==="video"?"video":"img");
     element.className=item.media_kind==="video"?"ui-vatra-post-expanded-video-001":"ui-vatra-post-expanded-image-001";
     if(item.media_kind==="video"){element.controls=true;element.playsInline=true;try{element.autoplay=localStorage.getItem("vatra:viewer-video-autoplay")!=="off";}catch(_){element.autoplay=true;}}
     else element.alt=tr("Фото публікації","Post photo");
     if(item.media_kind==="image"){await loadImageSource(element,url);if(!active||token!==renderTicket||!mediaDialog.open)return;}
     else element.src=url;
     const prev=makeNav(-1,tr("Попередній файл","Previous media"));
     const next=makeNav(1,tr("Наступний файл","Next media"));
     const counter=document.createElement("span");
     counter.className="vatra-post-gallery-counter-001";
     counter.textContent=(index+1)+" / "+media.length;
     prev.disabled=index===0;next.disabled=index>=media.length-1;
     prev.hidden=next.hidden=media.length<2;
     counter.hidden=media.length<2;
     prev.addEventListener("click",()=>{if(index>0){index--;void render(-1);}});
     next.addEventListener("click",()=>{if(index<media.length-1){index++;void render(1);}});
     openFullMedia(url,item.media_kind,container,post,client,false,direction,item.media_path);
     mediaDialogContent.append(prev,next,counter);
    }catch(_){}
   };
   mediaDialog.addEventListener("keydown",event=>{
    if(event.target?.closest?.("input,textarea,select,video,.vatra-player-root-001,[contenteditable]"))return;
    if(event.key==="ArrowLeft"&&index>0){event.preventDefault();index--;void render(-1);}
    if(event.key==="ArrowRight"&&index<media.length-1){event.preventDefault();index++;void render(1);}
   },{signal:controller.signal});
   void render();
  }
  return true;
 }
 const feedPhotoCards=new WeakMap();
 let feedPhotoSession=null;
 function isFeedPhotoCard(card){
  const root=card.closest("#feed-posts,#profile-posts");
  return !!root&&card.matches(".feed-post-card");
 }
 function registerFeedPhotos(client,post,card){
  if(!card.matches(".feed-post-card"))return;
  const raw=Array.isArray(post?.media_items)&&post.media_items.length?post.media_items.slice(0,GALLERY_LIMIT):
   [{media_kind:post?.media_kind,media_path:post?.media_path}];
  const items=raw.filter(item=>item?.media_kind==="image"&&name(item.media_path,"image",post.author_vatra_id));
  feedPhotoCards.set(card,{client,post,items});
 }
 async function openFeedPhoto(client,card,path){
  if(!isFeedPhotoCard(card))return;
  const record=feedPhotoCards.get(card);
  if(record?.client!==client)return;
  const entries=record.items.map(item=>({container:card,post:record.post,item}));
  let index=entries.findIndex(entry=>entry.container===card&&entry.item.media_path===path);
  if(index<0)return;
  feedPhotoSession?.abort();
  photoSourceTicket++;restoreMediaPanel?.();restoreMediaPanel=null;photoSourceCleanup?.();photoSourceCleanup=null;
  const controller=new AbortController();feedPhotoSession=controller;
  let busy=false;
  const current=()=>!controller.signal.aborted;
  const render=async(next,direction=0)=>{
   if(busy||!current()||!entries[next]?.container.isConnected)return;
   busy=true;
   const entry=entries[next];
   try{
    const url=await signed(client,"image",entry.item.media_path);
    if(!current()||!entry.container.isConnected)return;
    if(direction&&!mediaDialog?.open)return;
    const restoreNavigationFocus=direction&&mediaDialogContent.contains(document.activeElement);
    openFullMedia(url,"image",entry.container,entry.post,client,false,direction,entry.item.media_path);
    index=next;
    if(entries.length>1)photoNavigation(mediaDialogContent,index,entries.length,step);
    if(restoreNavigationFocus||direction&&!mediaDialog.contains(document.activeElement)){
     const preferred=mediaDialogContent.querySelector(direction>0?".vatra-post-gallery-nav-next:not(:disabled)":".vatra-post-gallery-nav-prev:not(:disabled)");
     (preferred||mediaDialogContent.querySelector(".vatra-post-gallery-nav-prev:not(:disabled),.vatra-post-gallery-nav-next:not(:disabled)")||mediaDialog.querySelector(".vatra-post-media-close-001"))?.focus({preventScroll:true});
    }
   }catch(_){
    window.VATRA_TOAST?.show?.(tr("Не вдалося відкрити фото.","Could not open photo."),"error");
   }finally{busy=false;}
  };
  const step=dir=>{
   let next=index+dir;
   while(entries[next]&&!entries[next].container.isConnected)next+=dir;
   if(entries[next])void render(next,dir);
  };
  await render(index);
  if(!current()||!mediaDialog?.open){controller.abort();return;}
  mediaDialog.addEventListener("close",()=>controller.abort(),{once:true,signal:controller.signal});
  mediaDialog.addEventListener("keydown",event=>{
   if(event.target?.closest?.("input,textarea,select,[contenteditable]"))return;
   if(entries.length>1&&(event.key==="ArrowLeft"||event.key==="ArrowRight")){event.preventDefault();step(event.key==="ArrowLeft"?-1:1);}
  },{signal:controller.signal});
 }
 async function mount(client,post,container){
  if(!container)return;
  registerFeedPhotos(client,post,container);
  if(post?.author_vatra_id!=null)container.dataset.vatraMediaOwnerId=String(post.author_vatra_id);
  if(Array.isArray(post?.media_items)&&post.media_items.length){
   await mountGallery(client,post,container);return;
  }
  const kind=post?.media_kind,path=post?.media_path,id=post?.author_vatra_id;
  if(!["image","video"].includes(kind)||!name(path,kind,id)||!container)return;
  const slot=document.createElement("div");
  slot.className="feed-post-media ui-feed-post-media-001 is-loading-media";
  const placeholder=document.createElement("span");
  placeholder.className="vatra-post-media-placeholder ui-vatra-post-media-placeholder-001";
  placeholder.setAttribute("aria-hidden","true");
  slot.append(placeholder);container.append(slot);
  if(kind==="video"){


   const play=document.createElement("button");
   play.className="vatra-feed-post-video-play-001";
   play.type="button";
   const symbol=document.createElementNS("http://www.w3.org/2000/svg","svg");
   symbol.setAttribute("class","ui-feed-post-video-play-icon-001");
   symbol.setAttribute("viewBox","0 0 24 24");
   symbol.setAttribute("fill","currentColor");
   symbol.setAttribute("aria-hidden","true");
   const shape=document.createElementNS("http://www.w3.org/2000/svg","path");
   shape.setAttribute("class","ui-feed-post-video-play-shape-001");
   shape.setAttribute("d","M8 5v14l11-7Z");
   symbol.append(shape);
   const label=document.createElement("span");
   label.className="vatra-feed-post-video-play-label-001";
   label.textContent=tr("Відтворити відео","Play video");
   play.append(symbol,label);
   let pending=false;
   const retry=()=>{
    if(!slot.isConnected)return;
    pending=false;play.disabled=false;
    label.textContent=tr("Повторити завантаження відео","Retry loading video");
    slot.replaceChildren(play);
   };
   play.addEventListener("click",async()=>{
    if(pending)return;
    pending=true;play.disabled=true;
    label.textContent=tr("Завантаження відео…","Loading video…");
    try{
     const src=await signed(client,"video",path);
     if(!slot.isConnected)return;
     const video=document.createElement("video");
     video.className="feed-post-media-video ui-feed-post-media-video-001";
     video.controls=true;video.preload="metadata";video.playsInline=true;
     const expand=document.createElement("button");expand.type="button";
     expand.className="vatra-feed-post-video-expand-001";
     expand.textContent=tr("На весь екран","Fullscreen");
     const recover=async()=>{
      if(!slot.isConnected||(video.parentNode!==slot&&video.parentNode?.parentNode!==slot)||video.error?.code===1)return;
      await forgetFailedSignedURL(client,"video",path,src);
      if(!slot.isConnected||(video.parentNode!==slot&&video.parentNode?.parentNode!==slot))return;
      video.pause();retry();video.removeAttribute("src");video.load();
     };
     video.addEventListener("error",()=>void recover(),{once:true});
     expand.addEventListener("click",async()=>{
      if(expand.disabled)return;
      expand.disabled=true;
      try{
       const current=await signed(client,"video",path);
       if(expand.isConnected){video.pause();openFullMedia(current,"video",container,post,client);}
      }catch(_){await recover();}
      finally{expand.disabled=false;}
     });
     slot.replaceChildren(video,expand);
     if(typeof window!=="undefined"&&window.VATRA_PLAYER?.attach(video,{mode:"inline",onExpand:()=>expand.click()}))expand.hidden=true;
     video.src=src;
     void video.play().catch(()=>{});
    }catch(_){retry();}
   });
   slot.classList.remove("is-loading-media");
   slot.classList.add("is-ready-media");
   slot.replaceChildren(play);
   return;
  }
  const priority=++firstImages;
  let begun=false;
  async function load(){
   if(begun)return;begun=true;
   try{
    if(!await preSignVisible(client,[{media_kind:"image",media_path:path}])||!slot.isConnected)return;
    const src=await signed(client,"image",path);
    if(!slot.isConnected)return;

    const image=new Image();
    image.className="feed-post-media-image ui-feed-post-media-image-001";
    image.alt=tr("Фото до публікації","Post photo");
    image.decoding="async";image.loading="eager";
    if(priority<=2&&!mediaConnectionConstrained())image.fetchPriority="high";
    try{await loadImageSource(image,src);}
    catch(error){await forgetFailedSignedURL(client,"image",path,src);throw error;}
    if(!slot.isConnected)return;
    const frame=document.createElement("button");
    frame.className="vatra-feed-post-media-open-001";frame.type="button";
    frame.setAttribute("aria-label",tr("Відкрити фото на весь екран","View photo fullscreen"));
    frame.addEventListener("click",async()=>{
     try{
      const current=await signed(client,"image",path);
      if(frame.isConnected){if(isFeedPhotoCard(container))await openFeedPhoto(client,container,path);else openFullMedia(current,"image",container,post,client,false,0,path);}
     }catch(_){failure(tr("Медіафайл тимчасово недоступний.","Media temporarily unavailable."));}
    });
    frame.append(image);
    slot.replaceChildren(frame);slot.classList.remove("is-loading-media");
    slot.classList.add("is-ready-media");
   }catch(_){failure(tr("Медіафайл тимчасово недоступний.","Media temporarily unavailable."));}
  }
  function failure(message){
   if(!slot.isConnected)return;
   slot.classList.remove("is-loading-media");
   const notice=document.createElement("p");
   notice.className="vatra-feed-post-media-error-001";notice.textContent=message;
   slot.replaceChildren(notice);
   const retry=document.createElement("button");retry.type="button";retry.className="vatra-feed-post-media-open-001";
   retry.textContent=tr("Повторити","Retry");
   retry.addEventListener("click",()=>{begun=false;slot.classList.add("is-loading-media");slot.replaceChildren(placeholder);void load();});
   slot.append(retry);
  }

  watchMediaTarget(slot,priority,load);
 }
 let photoSourceCleanup=null,photoSourceTicket=0;
 function bindPhotoTileMenu(menu,trigger){
  let timer=0,hovered=false;
  const clear=()=>{clearTimeout(timer);timer=0;};
  const close=()=>{clear();menu.open=false;};
  const exclusive=()=>{for(const other of document.querySelectorAll(".ui-vatra-album-tile-menu-001[open]"))if(other!==menu)other.open=false;};
  menu.addEventListener("pointerenter",event=>{if(event.pointerType!=="mouse")return;hovered=true;clear();exclusive();menu.open=true;});
  menu.addEventListener("pointerleave",event=>{if(event.pointerType!=="mouse"||menu.contains(event.relatedTarget))return;hovered=false;clear();if(menu.open)timer=setTimeout(close,180);});
  menu.addEventListener("toggle",()=>{if(menu.open)exclusive();else clear();});
  menu.addEventListener("focusout",event=>{if(!hovered&&!menu.contains(event.relatedTarget))close();});
  menu.addEventListener("keydown",event=>{if(event.key!=="Escape"||!menu.open)return;event.preventDefault();event.stopPropagation();close();trigger.focus();});
 }
 function photoMenuIcon(kind){
  const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");
  svg.setAttribute("class","vatra-photo-menu-icon-001 vatra-photo-menu-icon-"+kind+"-001");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.85");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");svg.setAttribute("aria-hidden","true");
  const paths={dots:"M5 12h.01M12 12h.01M19 12h.01",download:"M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4",post:"M5 3h14v18H5zM8 8h8M8 12h8M8 16h5",avatar:"M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21v-3a8 8 0 0 1 16 0v3",select:"M8 12l3 3 5-6M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",trash:"M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",album:"M3 7h7l2 2h9v11H3z",share:"M13 5l7 7-7 7v-4.3c-5 0-8.4 1.7-10 4.3.3-7 3.4-10.8 10-10.8V5Z",move:"M3 7h7l2 2h9v11H3zM8 14h8m-3-3 3 3-3 3",archive:"M3 5h18v4H3zM5 9v12h14V9m-9 4h4",pin:"m16 3 5 5-4 1-3 5v3l-2 2-7-7 2-2h3l5-3 1-4ZM8 16l-5 5",restore:"M3 12a9 9 0 1 1 3 7M3 5v7h7"};
  const path=document.createElementNS(ns,"path");path.setAttribute("class","vatra-photo-menu-path-"+kind+"-001");path.setAttribute("d",paths[kind]||paths.album);if(kind==="dots")path.setAttribute("stroke-width","4");svg.append(path);return svg;
 }
 function photoNavigation(stage,index,total,step,hasMore=false){
  const buttons=[-1,1].map(dir=>{const button=document.createElement("button");button.type="button";button.className="vatra-post-gallery-nav-"+(dir<0?"prev":"next");button.setAttribute("aria-label",dir<0?tr("Попередній файл","Previous media"):tr("Наступний файл","Next media"));
   const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");
   const path=document.createElementNS("http://www.w3.org/2000/svg","path");path.setAttribute("d",dir<0?"m15 18-6-6 6-6":"m9 18 6-6-6-6");svg.append(path);button.append(svg);button.disabled=dir<0?index===0:index>=total-1&&!hasMore;button.hidden=total<2&&!hasMore;button.onclick=()=>step(dir);return button;});
  const count=document.createElement("span");count.className="vatra-post-gallery-counter-001";count.textContent=(index+1)+" / "+total+(hasMore?"+":"");count.hidden=total<2&&!hasMore;stage.append(...buttons,count);
  let start=null;
  stage.ontouchstart=event=>{start=event.touches.length===1&&!event.target?.closest?.("button,video")?{x:event.touches[0].clientX,y:event.touches[0].clientY}:null;};
  stage.ontouchcancel=()=>{start=null;};
  stage.ontouchend=event=>{const p=start;start=null;if(!p||event.changedTouches.length!==1)return;const touch=event.changedTouches[0],dx=touch.clientX-p.x,dy=touch.clientY-p.y;if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(dy)*1.4)step(dx<0?1:-1);};
 }
 async function openPostPhoto(client,post,item,settings={}){
  if(!client||!post||item?.media_kind!=="image"||
   !name(item?.media_path,"image",post.author_vatra_id))return;
  feedPhotoSession?.abort();feedPhotoSession=null;
  const ticket=++photoSourceTicket;let src;
  try{src=await signed(client,"image",item.media_path);}catch(_){return;}
  if(ticket!==photoSourceTicket)return;
  const host=document.createElement("article");
  host.className="feed-post-card ui-vatra-photo-source-context-001";
  host.dataset.postId=post.id;
  host.dataset.vatraMediaOwnerId=String(post.author_vatra_id);
  host.dataset.vatraViewerId=String(settings.ownId||"");host.dataset.postKind="person";
  host.style.cssText="position:fixed;left:-99999px;top:0;visibility:hidden;pointer-events:none";
  const header=document.createElement("header");
  header.className="feed-post-header ui-vatra-photo-source-header-001";
  const sourceAvatar=document.querySelector("#profile-avatar");
  const avatar=document.createElement("a");
  avatar.className="feed-post-avatar ui-vatra-photo-source-avatar-001";
  avatar.href=new URL("id"+post.author_vatra_id,new URL(".",location.href)).href;
  avatar.setAttribute("aria-label",String(document.querySelector("#profile-heading")?.textContent||"VATRA").trim());
  const avatarImage=sourceAvatar?.style.backgroundImage||"";
  if(sourceAvatar?.classList.contains("has-photo")&&avatarImage){
   avatar.style.backgroundImage=avatarImage;avatar.classList.add("has-photo");
  }
  const author=document.createElement("div");
  author.className="feed-post-author ui-vatra-photo-source-author-001";
  const display=document.createElement("span");
  display.className="feed-post-name vatra-photo-source-name-001";
  display.textContent=String(document.querySelector("#profile-heading")?.textContent||"").trim()||"VATRA";
  author.append(display);
  const verifyAuthor=()=>window.VATRA_VERIFIED?.attach?.(client,display,post.author_vatra_id);
  const postedAt=Date.parse(post.created_at||"");
  if(Number.isFinite(postedAt)){
   const when=document.createElement("time");when.className="feed-post-date ui-vatra-photo-source-date-001";
   when.dateTime=new Date(postedAt).toISOString();
   when.textContent=window.VATRA_PRESENCE?.relative?.(post.created_at,document.documentElement.lang==="en")||
    new Intl.DateTimeFormat(document.documentElement.lang==="en"?"en-US":"uk-UA",
     {dateStyle:"medium",timeStyle:"short"}).format(postedAt);
   author.append(when);
  }
  header.append(avatar,author);host.append(header);
  const priorDialogs=new Set(document.querySelectorAll("dialog.vatra-post-share-dialog"));
  document.body.append(host);
  window.VATRA_POST_INTERACTIONS?.mount?.(client,{...post,kind:"person"},host,{
   ownId:settings.ownId,userId:settings.userId
  });
  const createdDialogs=[...document.querySelectorAll("dialog.vatra-post-share-dialog")]
   .filter(dialog=>!priorDialogs.has(dialog));
  try{
   try{await verifyAuthor();}catch(_){}
   if(ticket!==photoSourceTicket){host.remove();createdDialogs.forEach(dialog=>dialog.remove());return;}
   restoreMediaPanel?.();restoreMediaPanel=null;photoSourceCleanup?.();
   openFullMedia(src,"image",host,post,client,true,settings.direction||0,item.media_path);
   if(mediaDialog?.open){
    const controller=new AbortController();
    photoSourceCleanup=()=>{controller.abort();host.remove();createdDialogs.forEach(dialog=>dialog.remove());};
    mediaDialog.addEventListener("close",()=>{photoSourceTicket++;restoreMediaPanel?.();restoreMediaPanel=null;photoSourceCleanup?.();photoSourceCleanup=null;},{once:true,signal:controller.signal});
    const items=settings.items||[{post,item}],index=items.findIndex(entry=>entry.post.id===post.id&&entry.item.media_path===item.media_path);
    let stepping=false;
    const step=async dir=>{
     if(stepping||ticket!==photoSourceTicket||!mediaDialog.open)return;
     stepping=true;
     try{
      let entry=items[index+dir];
      if(!entry&&dir>0&&settings.hasMore?.()){await settings.loadMore?.();if(ticket!==photoSourceTicket||!mediaDialog.open)return;entry=items[index+dir];}
      if(entry)await openPostPhoto(client,entry.post,entry.item,{...settings,items,direction:dir});
      else if(ticket===photoSourceTicket&&mediaDialog.open){
       mediaDialogContent.querySelectorAll(".vatra-post-gallery-nav-prev,.vatra-post-gallery-nav-next,.vatra-post-gallery-counter-001").forEach(el=>el.remove());
       photoNavigation(mediaDialogContent,Math.max(0,index),items.length,step,!!settings.hasMore?.());
      }
     }finally{stepping=false;}
    };
    photoNavigation(mediaDialogContent,Math.max(0,index),items.length,step,!!settings.hasMore?.());
    if(!mediaDialog.contains(document.activeElement))mediaDialog.querySelector(".vatra-post-media-close-001")?.focus({preventScroll:true});
    mediaDialog.addEventListener("keydown",event=>{if(event.target?.closest?.("textarea,input,[contenteditable]"))return;if(event.key==="ArrowLeft"||event.key==="ArrowRight"){event.preventDefault();step(event.key==="ArrowLeft"?-1:1);}},{signal:controller.signal});
    const mine=String(settings.ownId)===String(post.author_vatra_id);
    if(mine&&settings.removePost){mediaFooterDelete.hidden=false;mediaFooterDelete.onclick=()=>settings.removePost(post);}
   }else{host.remove();createdDialogs.forEach(dialog=>dialog.remove());}
  }catch(_){host.remove();createdDialogs.forEach(dialog=>dialog.remove());}
 }
 window.VATRA_POST_MEDIA={VIDEO_ACCEPT,MEDIA_ACCEPT,isVideoInput,prepareVideo,openPhotoReport,mediaDescription,beginPhotoSlide,clearPhotoSlide,watchPhotoViewer,bindPicker,bindGalleryPicker,validateGallery,upload,uploadClip,clipPathValid,uploadGallery,removeGallery,uploadStory,remove,mount,clearStory,openPostPhoto,photoNavigation,photoMenuIcon,bindPhotoTileMenu,renderStory,linkifyHashtags,collapsibleBody,signed};
})();
