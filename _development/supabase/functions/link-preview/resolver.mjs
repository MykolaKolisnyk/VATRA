// Private resolver candidate. Never expose as an unrestricted HTTP endpoint.
// IPv4-only, HTTPS-only, no redirects, no cookies, no external image delivery.
import {resolve4} from "node:dns/promises";
import {request} from "node:https";
import {isIP} from "node:net";
import {checkServerIdentity} from "node:tls";
const LIMIT=256*1024;
const MAX_URL=4096;
const deniedPath=/(?:^|\/)(?:auth|oauth2?|login|logout|signin|sign-in|signup|sign-up|reset(?:[-_]?password)?|password(?:[-_]?reset)?|invite(?:s)?|invitation(?:s)?|session(?:s)?|token(?:s)?|magic[-_]?link|verify[-_]?email|recover(?:y)?|callback|checkout|account|admin|private|download)(?:[\/;.]|$)/i;
export function validateRequest(raw){
 if(typeof raw!=="string"||!raw.startsWith("https://")||raw.length>MAX_URL||/[\\\u0000-\u0020\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(raw))return null;
 let url;try{url=new URL(raw);}catch{return null;}
 const host=url.hostname;
 if(url.protocol!=="https:"||url.username||url.password||url.port||url.search||url.hash||isIP(host)||!host.includes(".")||host.length>253||!host.split(".").every(x=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x)&&!x.startsWith("xn--"))||/\.(?:localhost|local|internal|lan|home|test|invalid|onion|example|arpa)$/i.test(host)||host==="mykolakolisnyk.github.io")return null;
 let path;try{path=decodeURIComponent(url.pathname);}catch{return null;}
 if(/[\\\u0000-\u001f\u007f-\u009f]/u.test(path)||/%(?:2f|5c|3f|23)/i.test(url.pathname)||/%[a-f0-9]{2}/i.test(path)||deniedPath.test(path)||path.split("/").some(part=>/^[a-f0-9]{24,}$/i.test(part)||/^[A-Za-z0-9_-]{32,}$/.test(part)&&/[A-Z]/.test(part)&&/[a-z]/.test(part)&&/\d/.test(part)))return null;
 return url;
}
export function publicIPv4(value){
 if(typeof value!=="string"||isIP(value)!==4)return false;
 const [a,b,c]=value.split(".").map(Number);
 return !(a===0||a===10||a===127||a>=224||a===100&&b>=64&&b<=127||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&(b===168||b===0&&(c===0||c===2)||b===88&&c===99)||a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113);
}
export function pinnedOptions(url,ip,signal){
 if(!publicIPv4(ip)||!validateRequest(url.href))throw Error("Invalid target");
 return {hostname:ip,port:443,servername:url.hostname,method:"GET",path:url.pathname,
  agent:false,rejectUnauthorized:true,checkServerIdentity:(_host,cert)=>checkServerIdentity(url.hostname,cert),
  signal,maxHeaderSize:16384,headers:{Host:url.hostname,Accept:"text/html,application/xhtml+xml","Accept-Encoding":"identity","User-Agent":"VATRA-LinkPreview/1.0",Connection:"close"}};
}
function fetchPinned(url,ip,{signal}){
 return new Promise((resolve,reject)=>{
  const req=request(pinnedOptions(url,ip,signal),res=>{
   const type=String(res.headers["content-type"]||"").split(";")[0].trim().toLowerCase();
   if(res.statusCode!==200||!["text/html","application/xhtml+xml"].includes(type)||!["","identity"].includes(String(res.headers["content-encoding"]||"").toLowerCase())){
    res.destroy();resolve(null);return;
   }
   const decoder=new TextDecoder("utf-8",{fatal:true});let text="",size=0,done=false;
   const finish=(error,value)=>{if(done)return;done=true;res.destroy();error?reject(error):resolve(value);};
   res.on("error",error=>finish(error));
   res.on("aborted",()=>finish(Error("Response interrupted")));
   res.on("data",chunk=>{
    try{
     size+=chunk.byteLength;if(size>LIMIT){finish(null,null);return;}
     text+=decoder.decode(chunk,{stream:true});
     if(/<\/head\s*>/i.test(text))finish(null,text);
    }catch(error){finish(error);}
   });
   res.on("end",()=>{try{finish(null,text+decoder.decode());}catch(error){finish(error);}});
   res.on("close",()=>{if(!done)finish(Error("Response closed"));});
  });
  req.on("error",reject);req.end();
 });
}
const decode=value=>value.replace(/&(#x[a-f0-9]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos|nbsp|ndash|mdash|laquo|raquo);/gi,(all,key)=>{
 const names={amp:"&",lt:"<",gt:">",quot:'"',apos:"'",nbsp:" ",ndash:"–",mdash:"—",laquo:"«",raquo:"»"};
 if(key[0]!=="#")return names[key.toLowerCase()]??all;
 const point=key[1].toLowerCase()==="x"?parseInt(key.slice(2),16):Number(key.slice(1));
 return point>0&&point<=0x10ffff&&!(point>=0xd800&&point<=0xdfff)?String.fromCodePoint(point):" ";
});
const plain=(value,limit)=>Array.from(decode(value||"").replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu," ").replace(/\s+/gu," ").trim()).slice(0,limit).join("");
function headMetadata(html){
 if(typeof html!=="string"||html.length>LIMIT)return null;
 // Only examine the head; discard comments and raw-text elements before meta extraction.
 const cleaned=html.replace(/<!--[\s\S]*?(?:-->|$)/g,"").replace(/<(script|style|template|noscript)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>[\s\S]*?(?:<\/\1\s*>|$)/gi,"");
 const head=cleaned.match(/<head\b(?:[^"'<>]|"[^"]*"|'[^']*')*>([\s\S]*?)<\/head\s*>/i)?.[1];
 if(head===undefined)return null;
 const fields=new Map();
 for(const tag of head.matchAll(/<meta\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi)){
  const attrs=new Map();
  for(const a of tag[0].slice(5,-1).matchAll(/([^\s=/"'<>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+))/g)){
   const key=a[1].toLowerCase();if(!attrs.has(key))attrs.set(key,a[2]??a[3]??a[4]);
  }
  const key=(attrs.get("property")||attrs.get("name")||"").toLowerCase();
  if(["og:title","og:description","twitter:title","twitter:description","description","og:image","og:image:secure_url","twitter:image"].includes(key)&&!fields.has(key))fields.set(key,attrs.get("content")||"");
 }
 return {head,fields};
}
export function extractMetadata(html){
 const parsed=headMetadata(html);if(!parsed)return null;
 const {head,fields}=parsed;
 const title=plain(fields.get("og:title")||fields.get("twitter:title")||head.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1],200);
 const description=plain(fields.get("og:description")||fields.get("twitter:description")||fields.get("description"),320);
 return title||description?{title,description}:null;
}
export function extractImageCandidate(html,pageUrl,allowedHosts){
 const page=validateRequest(pageUrl),parsed=headMetadata(html);
 if(!page||!parsed||!(allowedHosts instanceof Set)||!allowedHosts.size)return null;
 for(const key of ["og:image:secure_url","og:image","twitter:image"]){
  const value=parsed.fields.get(key);if(!value||value.length>4096)continue;
  let absolute;try{absolute=new URL(decode(value).trim(),page).href;}catch{continue;}
  const url=validateRequest(absolute);
  if(url&&allowedHosts.has(url.hostname))return url.href;
 }
 return null;
}
export async function resolveMetadata(raw,{lookup=resolve4,transport=fetchPinned,timeoutMs=6500,signal:externalSignal,resolveImage}={}){
 const url=validateRequest(raw);if(!url)return null;
 const timer=AbortSignal.timeout(Math.max(50,Math.min(8000,timeoutMs)));
 const signal=externalSignal?AbortSignal.any([timer,externalSignal]):timer;
 let onAbort,textOnly=null;
 const abort=new Promise((_,reject)=>{onAbort=()=>reject(Error("Preview cancelled"));signal.addEventListener("abort",onAbort,{once:true});if(signal.aborted)onAbort();});
 try{
  const result=await Promise.race([abort,(async()=>{
   if(signal.aborted)return null;
   const addresses=await lookup(url.hostname);
   if(signal.aborted||!Array.isArray(addresses)||addresses.length<1||addresses.length>16||!addresses.every(publicIPv4))return null;
   const html=await transport(url,addresses[0],{signal});
   if(signal.aborted)return null;
   const data=extractMetadata(html);
   if(!data)return null;
   textOnly={requestUrl:raw,...data};
   let image=null;if(typeof resolveImage==="function"&&!signal.aborted){try{image=await resolveImage({html,pageUrl:url.href,signal});}catch{}}
   return externalSignal?.aborted?null:signal.aborted?textOnly:{...textOnly,...(image||{})};
  })()]);
  return result;
 }catch{return externalSignal?.aborted?null:textOnly;}
 finally{signal.removeEventListener("abort",onAbort);}
}
