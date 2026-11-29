(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
const TRACKING=new Set(["fbclid","gclid","dclid","msclkid","igshid","mc_cid","mc_eid","utm_source","utm_medium","utm_campaign","utm_term","utm_content","utm_id"]);
const urlPattern=/https?:\/\/[^\s<>"']+/giu;
const plain=(value,limit)=>typeof value==="string"?Array.from(value.replace(/[\u0000-\u001f\u007f-\u009f]/gu," ").replace(/\s+/gu," ").trim()).slice(0,limit).join(""):"";
function candidate(body,base){
 if(typeof body!=="string"||body.length>40000)return null;
 let origin;try{origin=new URL(base).origin;}catch(_){return null;}
 for(const match of body.matchAll(urlPattern)){
  let raw=match[0].replace(/[.,!?;:]+$/u,"");
  while(raw.endsWith(")")&&(raw.match(/\)/g)||[]).length>(raw.match(/\(/g)||[]).length)raw=raw.slice(0,-1);
  if(raw.length>4096)continue;
  let url;try{url=new URL(raw);}catch(_){continue;}
  if(!["http:","https:"].includes(url.protocol)||url.origin===origin||url.username||url.password)continue;
  const destination=url.href;
  if(url.protocol!=="https:"||url.port||!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(url.hostname)||/^\d+(?:\.\d+){3}$/.test(url.hostname)||/\.(?:localhost|local|internal|lan|home|test|invalid|onion)$/i.test(url.hostname))continue;
  if(url.hostname.split(".").some(label=>label.startsWith("xn--")))continue;
  url.hash="";
  for(const key of [...url.searchParams.keys()])if(TRACKING.has(key.toLowerCase()))url.searchParams.delete(key);
  if([...url.searchParams.keys()].length)continue;
  return {destination,requestUrl:url.href,domain:url.hostname};
 }
 return null;
}
function metadata(result,link){
 if(!result||typeof result!=="object"||result.requestUrl!==link.requestUrl)return null;
 const title=plain(result.title,200),description=plain(result.description,320);
 if(!title&&!description)return null;
 return {url:link.destination,domain:link.domain,title,description};
}
function controller({resolve,onChange,base,delay=350}){
 if(typeof resolve!=="function"||typeof onChange!=="function")throw TypeError("link preview callbacks required");
 let timer=null,abort=null,sequence=0,current=null,dismissed=null,closed=false;
 const cancel=()=>{sequence++;if(timer!==null)clearTimeout(timer);timer=null;abort?.abort();abort=null;};
 function update(body){
  if(closed)return;
  const link=candidate(body,base);
  if(current?.destination===link?.destination)return;
  cancel();current=link;
  if(dismissed!==link?.destination)dismissed=null;
  if(!link||dismissed===link.destination){onChange({state:"empty"});return;}
  onChange({state:"loading",link});
  const ticket=sequence;
  timer=setTimeout(async()=>{
   timer=null;
   const request=new AbortController();abort=request;
   try{
    const result=await resolve(link.requestUrl,{signal:request.signal});
    if(closed||ticket!==sequence||request.signal.aborted)return;
    const preview=metadata(result,link);
    onChange(preview?{state:"ready",preview}:{state:"fallback",link});
   }catch(_){
    if(!closed&&ticket===sequence&&!request.signal.aborted)onChange({state:"fallback",link});
   }finally{if(abort===request)abort=null;}
  },delay);
 }
 return Object.freeze({
  update,
  dismiss(){if(closed)return;dismissed=current?.destination||null;cancel();onChange({state:"empty"});},
  retry(){if(closed||!current)return;const value=current.destination;current=null;dismissed=null;update(value);},
  reset(){if(closed)return;cancel();current=null;dismissed=null;onChange({state:"empty"});},
  dispose(){closed=true;cancel();current=null;dismissed=null;}
 });
}
window.VATRA_LINK_PREVIEW=Object.freeze({candidate,metadata,controller});
})();
