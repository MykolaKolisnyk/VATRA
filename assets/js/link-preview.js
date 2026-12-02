(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
const TRACKING=new Set(["fbclid","gclid","dclid","msclkid","igshid","mc_cid","mc_eid","utm_source","utm_medium","utm_campaign","utm_term","utm_content","utm_id"]);
const urlPattern=/https?:\/\/[^\s<>"']+/giu;
const plain=(value,limit)=>typeof value==="string"?Array.from(value.slice(0,limit*8).replace(/[\u0000-\u001f\u007f-\u009f]/gu," ").replace(/\s+/gu," ").trim()).slice(0,limit).join(""):"";
function candidate(body,base){
 if(typeof body!=="string"||body.length>40000)return null;
 let origin;try{origin=new URL(base).origin;}catch(_){return null;}
 for(const match of body.matchAll(urlPattern)){
  let raw=match[0].replace(/[.,!?;:]+$/u,"");
  if(raw.length>4096||/[\\\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(raw))continue;
  if(raw.endsWith(")")){
   const excess=(raw.match(/\)/g)||[]).length-(raw.match(/\(/g)||[]).length;
   if(excess>0){let end=raw.length,remaining=excess;while(remaining>0&&raw[end-1]===")"){end--;remaining--;}raw=raw.slice(0,end);}
  }
  let url;try{url=new URL(raw);}catch(_){continue;}
  if(!["http:","https:"].includes(url.protocol)||url.origin===origin||url.username||url.password)continue;
  const destination=raw;
  if(url.protocol!=="https:"||url.port||!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(url.hostname)||/^\d+(?:\.\d+){3}$/.test(url.hostname)||/\.(?:localhost|local|internal|lan|home|test|invalid|onion)$/i.test(url.hostname))continue;
  if(url.hostname.split(".").some(label=>label.startsWith("xn--")))continue;
  let path;try{path=decodeURIComponent(url.pathname);}catch(_){continue;}
  if(/[\\\u0000-\u001f\u007f-\u009f]/u.test(path)||/%(?:2f|5c|3f|23)/i.test(url.pathname)||/%[a-f0-9]{2}/i.test(path))continue;
  if(/(?:^|\/)(?:auth|oauth2?|login|logout|signin|sign-in|signup|sign-up|reset(?:[-_]?password)?|password(?:[-_]?reset)?|invite(?:s)?|invitation(?:s)?|session(?:s)?|token(?:s)?|magic[-_]?link|verify[-_]?email|recover(?:y)?|callback|checkout|account|admin|private)(?:[\/;.]|$)/i.test(path))continue;
  if(path.split("/").some(part=>/^[a-f0-9]{24,}$/i.test(part)||/^[A-Za-z0-9_-]{32,}$/.test(part)&&/[A-Z]/.test(part)&&/[a-z]/.test(part)&&/\d/.test(part)))continue;
  url.hash="";
  for(const key of [...url.searchParams.keys()])if(TRACKING.has(key.toLowerCase()))url.searchParams.delete(key);
  if([...url.searchParams.keys()].length)continue;
  return {destination,requestUrl:url.href,domain:url.hostname};
 }
 return null;
}
function thumbnail(value){
 if(typeof value!=="string"||value.length>10924||value.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))return null;
 try{
  const raw=atob(value);if(raw.length<45||raw.length>8192||raw.slice(0,8)!=="\x89PNG\r\n\x1a\n")return null;
  const b=Uint8Array.from(raw,c=>c.charCodeAt(0)),v=new DataView(b.buffer);
  let pos=8,header=false,data=false;
  while(pos+12<=b.length){
   const size=v.getUint32(pos),end=pos+size+12,type=raw.slice(pos+4,pos+8);
   if(end>b.length)return null;
   if(!header){
    if(type!=="IHDR"||size!==13)return null;
    const w=v.getUint32(pos+8),h=v.getUint32(pos+12);
    if(!w||!h||w>192||h>108||b[pos+16]!==8||![2,6].includes(b[pos+17])||b[pos+18]||b[pos+19]||b[pos+20])return null;
    header=true;
   }else if(type==="IDAT")data=true;
   else if(type==="IEND")return data&&size===0&&end===b.length?value:null;
   else if(data||!Object.hasOwn({sRGB:1,pHYs:9,gAMA:4,cHRM:32},type)||size!==({sRGB:1,pHYs:9,gAMA:4,cHRM:32})[type])return null;
   pos=end;
  }
 }catch(_){}
 return null;
}
async function decodeThumbnailSource(blob,signal){
 if(signal?.aborted)return null;
 if(typeof createImageBitmap==="function"){
  try{const bitmap=await createImageBitmap(blob);if(signal?.aborted){bitmap.close();return null;}return {source:bitmap,width:bitmap.width,height:bitmap.height,release:()=>bitmap.close()};}catch(_){}
 }
 if(signal?.aborted)return null;
 const url=URL.createObjectURL(blob),img=document.createElement("img");
 const release=()=>{img.removeAttribute("src");URL.revokeObjectURL(url);};
 try{
  const loaded=await new Promise(resolve=>{
   let done=false,timer;
   const finish=ok=>{if(done)return;done=true;clearTimeout(timer);img.onload=img.onerror=null;signal?.removeEventListener("abort",cancel);resolve(ok);};
   const cancel=()=>finish(false);
   img.onload=()=>finish(true);img.onerror=cancel;
   timer=setTimeout(cancel,3000);signal?.addEventListener("abort",cancel,{once:true});
   if(signal?.aborted)cancel();else img.src=url;
  });
  if(loaded&&!signal?.aborted)return {source:img,width:img.naturalWidth,height:img.naturalHeight,release};
 }catch(_){}
 release();return null;
}
async function encodeThumbnail(canvas,ctx,signal){
 if(typeof CompressionStream==="function"&&typeof Response==="function"){
  try{
   const w=canvas.width,h=canvas.height,rgba=ctx.getImageData(0,0,w,h).data;
   const raw=new Uint8Array((w*3+1)*h);
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4,j=y*(w*3+1)+1+x*3;
    raw[j]=rgba[i];raw[j+1]=rgba[i+1];raw[j+2]=rgba[i+2];
   }
   const stream=new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"));
   const packed=new Uint8Array(await new Response(stream).arrayBuffer());
   if(signal?.aborted||packed.length+57>8192)return null;
   const header=new Uint8Array(13),view=new DataView(header.buffer);view.setUint32(0,w);view.setUint32(4,h);header[8]=8;header[9]=2;
   function chunk(type,data){
    const b=new Uint8Array(data.length+12),v=new DataView(b.buffer);v.setUint32(0,data.length);
    for(let i=0;i<4;i++)b[4+i]=type.charCodeAt(i);b.set(data,8);
    let crc=0xffffffff;
    for(let i=4;i<b.length-4;i++){crc^=b[i];for(let j=0;j<8;j++)crc=(crc&1)?0xedb88320^(crc>>>1):crc>>>1;}
    v.setUint32(b.length-4,(crc^0xffffffff)>>>0);return b;
   }
   const chunks=[new Uint8Array([137,80,78,71,13,10,26,10]),chunk("IHDR",header),chunk("IDAT",packed),chunk("IEND",new Uint8Array())];
   return thumbnail(btoa(chunks.map(b=>String.fromCharCode(...b)).join("")));
  }catch(_){}
 }
 if(signal?.aborted)return null;
 const url=canvas.toDataURL("image/png");
 return url.startsWith("data:image/png;base64,")?thumbnail(url.slice(22)):null;
}
async function normalizeImage(result,signal){
 if(!result||signal?.aborted)return result;
 const existing=thumbnail(result.thumbnail);
 if(existing)return {...result,thumbnail:existing,sourceImage:undefined};
 const src=result.sourceImage;
 const clean={...result,thumbnail:undefined,sourceImage:undefined};
 if(!src||!["image/jpeg","image/webp"].includes(src.type)||typeof src.bytes!=="string"||src.bytes.length>174764||src.bytes.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(src.bytes)||!Number.isInteger(src.width)||!Number.isInteger(src.height)||src.width<1||src.height<1||src.width>2048||src.height>2048||src.width*src.height>2000000)return clean;
 let bitmap;
 try{
  const raw=atob(src.bytes);if(raw.length>131072)return clean;
  const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
  if(src.type==="image/jpeg"&&!(bytes[0]===255&&bytes[1]===216&&bytes.at(-2)===255&&bytes.at(-1)===217))return clean;
  if(src.type==="image/webp"&&(raw.slice(0,4)!=="RIFF"||raw.slice(8,12)!=="WEBP"))return clean;
  bitmap=await decodeThumbnailSource(new Blob([bytes],{type:src.type}),signal);
  if(!bitmap)return clean;
  if(signal?.aborted||!bitmap.width||!bitmap.height||bitmap.width>2048||bitmap.height>2048||bitmap.width*bitmap.height>2000000||!(bitmap.width===src.width&&bitmap.height===src.height||bitmap.width===src.height&&bitmap.height===src.width))return clean;
  const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d",{alpha:false});
  if(!ctx)return clean;
  for(const max of [192,144,112,80,56]){
   const scale=Math.min(1,max/bitmap.width,108/bitmap.height);
   canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
   ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap.source,0,0,canvas.width,canvas.height);
   const value=await encodeThumbnail(canvas,ctx,signal);
   if(signal?.aborted)return clean;
   if(value)return {...clean,thumbnail:value};
  }
 }catch(_){}finally{bitmap?.release();}
 return clean;
}
function setThumbnail(img,value){
 const safe=thumbnail(value);img.hidden=!safe;
 if(safe){const src="data:image/png;base64,"+safe;if(img.getAttribute("src")!==src)img.src=src;}
 else img.removeAttribute("src");
}
function metadata(result,link){
 if(!result||typeof result!=="object"||result.requestUrl!==link.requestUrl)return null;
 const title=plain(result.title,200),description=plain(result.description,320);
 if(!title&&!description)return null;
 const image=thumbnail(result.thumbnail);
 return {url:link.destination,domain:link.domain,title,description,...(image?{thumbnail:image}:{})};
}
function controller({resolve,onChange,base,delay=350,timeoutMs=8000,select=candidate}){
 if(typeof resolve!=="function"||typeof onChange!=="function")throw TypeError("link preview callbacks required");
 const deadline=Number.isFinite(timeoutMs)?Math.max(10,Math.min(30000,timeoutMs)):8000;
 let timer=null,abort=null,sequence=0,current=null,dismissed=null,closed=false;
 const cache=new Map();
 const CACHE_LIMIT=8,CACHE_TTL=120000;
 function cached(link){
  const entry=cache.get(link.requestUrl);
  if(!entry)return null;
  if(entry.expires<=Date.now()){cache.delete(link.requestUrl);return null;}
  cache.delete(link.requestUrl);cache.set(link.requestUrl,entry);
  return {...entry.preview,url:link.destination,domain:link.domain};
 }
 function remember(link,preview){
  cache.delete(link.requestUrl);
  cache.set(link.requestUrl,{preview:{title:preview.title,description:preview.description,...(preview.thumbnail?{thumbnail:preview.thumbnail}:{})},expires:Date.now()+CACHE_TTL});
  if(cache.size>CACHE_LIMIT)cache.delete(cache.keys().next().value);
 }
 const cancel=()=>{sequence++;if(timer!==null)clearTimeout(timer);timer=null;abort?.abort();abort=null;};
 function update(body){
  if(closed)return;
  const link=select(body,base);
  if(current?.destination===link?.destination)return;
  if(link&&dismissed===link.requestUrl){current=link;onChange({state:"empty"});return;}
  if(link&&current?.requestUrl===link.requestUrl&&(timer!==null||abort)){
   current=link;dismissed=null;onChange({state:"loading",link});return;
  }
  cancel();current=link;
  if(dismissed!==link?.requestUrl)dismissed=null;
  if(!link||dismissed===link.requestUrl){onChange({state:"empty"});return;}
  const hit=cached(link);
  if(hit){onChange({state:"ready",preview:hit});return;}
  onChange({state:"loading",link});
  const ticket=sequence;
  timer=setTimeout(async()=>{
   timer=null;
   const request=new AbortController();abort=request;let timedOut=false;
   const stop=new Promise((_,reject)=>request.signal.addEventListener("abort",()=>reject(Error("Preview request aborted")),{once:true}));
   const expiry=setTimeout(()=>{timedOut=true;request.abort();},deadline);
   try{
    const result=await Promise.race([Promise.resolve().then(()=>{if(request.signal.aborted)throw Error("Preview request aborted");return resolve(link.requestUrl,{signal:request.signal});}),stop]);
    if(closed||ticket!==sequence||request.signal.aborted)return;
    const latest=current;
    const preview=metadata(result,latest);
    if(preview)remember(latest,preview);
    onChange(preview?{state:"ready",preview}:{state:"fallback",link:latest});
   }catch(_){
    if(!closed&&ticket===sequence&&(timedOut||!request.signal.aborted))onChange({state:"fallback",link:current});
   }finally{clearTimeout(expiry);if(abort===request)abort=null;}
  },delay);
 }
 return Object.freeze({
  update,
  restore(body,value){
   if(closed)return;
   cancel();current=null;dismissed=null;
   const link=select(body,base),data=validateSelection(value,body,base);
   if(link&&data?.dismissed===true){current=link;dismissed=link.requestUrl;onChange({state:"empty"});return;}
   if(link&&data)remember(link,data);
   update(body);
   if(!link)onChange({state:"empty"});
  },
  dismiss(){if(closed)return;dismissed=current?.requestUrl||null;cancel();onChange({state:"empty"});},
  retry(){if(closed||!current)return;const value=current.destination;cache.delete(current.requestUrl);current=null;dismissed=null;update(value);},
  reset(){if(closed)return;cancel();cache.clear();current=null;dismissed=null;onChange({state:"empty"});},
  dispose(){closed=true;cancel();cache.clear();current=null;dismissed=null;}
 });
}
const labels={
 uk:["Попередній перегляд посилання","Завантаження…","Попередній перегляд недоступний","Прибрати попередній перегляд","Повторити"],
 en:["Link preview","Loading…","Preview unavailable","Remove preview","Retry"],
 bg:["Преглед на връзката","Зареждане…","Прегледът не е наличен","Премахване на прегледа","Опитай отново"],
 de:["Linkvorschau","Wird geladen…","Vorschau nicht verfügbar","Vorschau entfernen","Erneut versuchen"],
 fr:["Aperçu du lien","Chargement…","Aperçu indisponible","Retirer l’aperçu","Réessayer"],
 it:["Anteprima del link","Caricamento…","Anteprima non disponibile","Rimuovi anteprima","Riprova"],
 ka:["ბმულის გადახედვა","იტვირთება…","გადახედვა მიუწვდომელია","გადახედვის წაშლა","ხელახლა ცდა"],
 pl:["Podgląd linku","Wczytywanie…","Podgląd niedostępny","Usuń podgląd","Spróbuj ponownie"]
};
function mount(container,{input,resolve,base,locale,delay=350,onChange=()=>{},guarded=false,remote=true,initial=null}){
 if(!container||!input||typeof input.value!=="string"||typeof resolve!=="function")throw TypeError("link preview mount options required");
 const t=labels[locale||document.documentElement.lang]||labels.uk;
 const make=(tag,cls,txt)=>{const el=document.createElement(tag);el.className=cls;if(txt!==undefined)el.textContent=txt;return el;};
 const card=make("section","ui-vatra-link-preview");card.hidden=true;card.setAttribute("aria-label",t[0]);
 const image=make("img","vatra-link-preview-image");image.hidden=true;image.alt="";image.decoding="async";image.addEventListener("error",()=>{image.removeAttribute("src");image.hidden=true;image.remove();});
 const body=make("div","ui-vatra-link-preview-body");
 const domain=make("span","vatra-link-preview-domain");
 const title=make("strong","vatra-link-preview-title");
 const description=make("p","vatra-link-preview-description");
 const status=make("p","vatra-link-preview-status");status.setAttribute("role","status");
 const actions=make("div","ui-vatra-link-preview-actions");
 const remove=make("button","vatra-link-preview-remove",t[3]);remove.type="button";
 const retry=make("button","vatra-link-preview-retry",t[4]);retry.type="button";retry.hidden=true;
 body.append(domain,title,description,status);actions.append(retry,remove);card.append(body,actions);container.append(card);
 let snapshot=null,disposed=false,dismissedKey=null;
 const select=guarded?localLink:candidate;
 const c=controller({resolve,base,delay,select,onChange(event){
  card.hidden=event.state==="empty";
  card.dataset.state=event.state;
  snapshot=event.state==="ready"?{...event.preview}:null;
  setThumbnail(image,snapshot?.thumbnail);if(image.hidden)image.remove();else if(image.parentNode!==card)card.prepend(image);
  domain.textContent=event.preview?.domain||event.link?.domain||"";
  title.textContent=event.preview?.title||(guarded?event.link?.domain:"")||"";
  description.textContent=event.preview?.description||(guarded&&event.link?new URL(event.link.requestUrl).pathname.slice(0,160):"");
  status.textContent=event.state==="loading"&&remote?t[1]:event.state==="fallback"&&remote?t[2]:"";
  retry.hidden=event.state!=="fallback"||!remote;
  onChange(snapshot?{...snapshot}:null,event.state);
 }});
 const update=()=>{const link=select(input.value,base);if(link?.requestUrl!==dismissedKey)dismissedKey=null;c.update(input.value);};
 const restore=value=>{if(disposed)return;const link=select(input.value,base),data=validateSelection(value,input.value,base);dismissedKey=data?.dismissed&&link?link.requestUrl:null;c.restore(input.value,data);};
 remove.addEventListener("click",()=>{dismissedKey=select(input.value,base)?.requestUrl||null;c.dismiss();});
 retry.addEventListener("click",()=>{dismissedKey=null;c.retry();});
 input.addEventListener("input",update);if(initial)restore(initial);else update();
 return Object.freeze({getPreview:()=>snapshot?{...snapshot}:null,getSelection(){const link=select(input.value,base);return link&&dismissedKey===link.requestUrl?{url:link.destination,dismissed:true}:validateSelection(snapshot,input.value,base);},refresh:update,restore,reset(){if(!disposed){dismissedKey=null;c.reset();}},dispose(){if(disposed)return;disposed=true;c.dispose();snapshot=null;dismissedKey=null;input.removeEventListener("input",update);card.remove();}});
}
function validatePreview(value,body,base){
 if(!value||typeof value.url!=="string"||value.url.length>4096)return null;
 const link=candidate(body,base);
 if(!link||link.destination!==value.url)return null;
 return metadata({requestUrl:link.requestUrl,title:value.title,description:value.description,thumbnail:value.thumbnail},link);
}
function validateSelection(value,body,base){
 const link=candidate(body,base);
 if(!value||!link||value.url!==link.destination)return null;
 if(value.dismissed===true)return {url:link.destination,dismissed:true};
 return validatePreview(value,body,base);
}
function mountPublished(container,{preview,body,base}){
 if(!container)return null;
 const data=validatePreview(preview,body,base);
 const guard=window.VATRA_EXTERNAL_LINKS;
 if(!data||typeof guard?.inspect!=="function")return null;
 const checked=guard.inspect(data.url,base);
 if(!checked||checked.suspicious)return null;
 const make=(tag,cls,txt)=>{const el=document.createElement(tag);el.className=cls;if(txt!==undefined)el.textContent=txt;return el;};
 const card=make("a","ui-vatra-link-preview vatra-link-preview-published");card.href=data.url;card.target="_blank";card.rel="noopener noreferrer";
 const image=make("img","vatra-link-preview-image");image.alt="";image.decoding="async";image.addEventListener("error",()=>image.remove(),{once:true});setThumbnail(image,data.thumbnail);
 const content=make("div","ui-vatra-link-preview-body");
 content.append(make("span","vatra-link-preview-domain",data.domain),make("strong","vatra-link-preview-title",data.title),make("p","vatra-link-preview-description",data.description));
 if(!image.hidden)card.append(image);card.append(content);container.append(card);return card;
}
function localLink(body,base){
 const link=candidate(body,base),guard=window.VATRA_EXTERNAL_LINKS;
 if(!link||typeof guard?.inspect!=="function")return null;
 const checked=guard.inspect(link.destination,base);
 return checked&&!checked.suspicious?link:null;
}
function renderLocal(container,{body,base,composer=false}){
 if(!container)return null;
 const link=localLink(body,base);
 if(!link)return null;
 const card=document.createElement(composer?"section":"a");card.className="ui-vatra-link-preview vatra-link-preview-local"+(composer?"":" vatra-link-preview-published");
 if(!composer){card.href=link.destination;card.target="_blank";card.rel="noopener noreferrer nofollow ugc";}
 const content=document.createElement("div");content.className="ui-vatra-link-preview-body";
 const domain=document.createElement("strong");domain.className="vatra-link-preview-title";domain.textContent=link.domain;
 const address=document.createElement("p");address.className="vatra-link-preview-description";address.textContent=new URL(link.requestUrl).pathname.slice(0,160);
 content.append(domain,address);card.append(content);container.append(card);return card;
}
function attachLocal(container,{input,base}){
 let card=null,previous=null;
 const refresh=()=>{const value=input.value;if(value===previous)return;previous=value;card?.remove();card=renderLocal(container,{body:value,base,composer:true});};
 input.addEventListener("input",refresh);refresh();
 return Object.freeze({refresh,reset(){card?.remove();card=null;previous=null;},dispose(){input.removeEventListener("input",refresh);card?.remove();card=null;}});
}
window.VATRA_LINK_PREVIEW=Object.freeze({candidate,metadata,controller,mount,validatePreview,mountPublished,validateSelection,localLink,renderLocal,attachLocal,thumbnail,normalizeImage});
})();
