import {validateRequest,resolveMetadata} from "./resolver.mjs";
const MAX_BODY=8192;
const ORIGIN="https://mykolakolisnyk.github.io";
const CORS={"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Vary":"Origin","Cache-Control":"private, no-store"};
const reply=(status,data=null)=>new Response(JSON.stringify(data),{status,headers:{...CORS,"Content-Type":"application/json; charset=utf-8"}});
async function readBody(req,signal){
 const length=req.headers.get("content-length");
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_BODY))throw Error("Invalid body length");
 const reader=req.body?.getReader();if(!reader)throw Error("Missing body");
 const abort=()=>{void reader.cancel().catch(()=>{});};
 signal.addEventListener("abort",abort,{once:true});if(signal.aborted)abort();
 let size=0,text="",done=false;
 const decoder=new TextDecoder("utf-8",{fatal:true});
 try{
  while(true){const next=await reader.read();if(signal.aborted)throw Error("Cancelled");if(next.done){done=true;break;}
   size+=next.value.byteLength;if(size>MAX_BODY)throw Error("Body limit");
   text+=decoder.decode(next.value,{stream:true});
  }
  return JSON.parse(text+decoder.decode());
 }finally{signal.removeEventListener("abort",abort);if(!done)abort();reader.releaseLock();}
}
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))),x=>x.toString(16).padStart(2,"0")).join("");
function safeBase64(value,max){
 if(typeof value!=="string"||!value.length||value.length>Math.ceil(max/3)*4||value.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))return false;
 const padding=value.endsWith("==")?2:value.endsWith("=")?1:0;
 return value.length/4*3-padding<=max;
}
function validData(value,images=false){
 if(!(value&&typeof value.title==="string"&&Array.from(value.title).length<=200&&typeof value.description==="string"&&Array.from(value.description).length<=320&&(value.title||value.description)))return null;
 const data={title:value.title,description:value.description};
 if(images&&safeBase64(value.thumbnail,8192))data.thumbnail=value.thumbnail;
 const src=value.sourceImage;
 if(images&&!data.thumbnail&&src&&["image/jpeg","image/webp"].includes(src.type)&&safeBase64(src.bytes,128*1024)&&Number.isInteger(src.width)&&Number.isInteger(src.height)&&src.width>0&&src.height>0&&src.width<=2048&&src.height<=2048&&src.width*src.height<=2000000)data.sourceImage={type:src.type,bytes:src.bytes,width:src.width,height:src.height};
 return data;
}
export function createHandler({enabled,allowedHosts,authorize,store,resolve=resolveMetadata,images=false}){
 return async req=>{
  if(req.headers.get("origin")!==ORIGIN)return reply(403);
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:CORS});
  if(req.method!=="POST")return reply(405);
  if(!enabled)return reply(503);
  const authorization=req.headers.get("authorization")||"";
  if(!/^Bearer [^\s]+$/i.test(authorization))return reply(401);
  if(new URL(req.url).search||String(req.headers.get("content-type")||"").split(";")[0].trim().toLowerCase()!=="application/json")return reply(400);
  const signal=AbortSignal.any([req.signal,AbortSignal.timeout(14000)]);
  let payload;try{payload=await readBody(req,AbortSignal.any([signal,AbortSignal.timeout(3000)]));}catch{return reply(400);}
  if(!payload||typeof payload!=="object"||Object.keys(payload).length!==1)return reply(400);
  const url=validateRequest(payload.url);
  if(!url||!allowedHosts.has(url.hostname))return reply(200,{preview:null});
  try{
   const user=await authorize(authorization,signal);
   if(signal.aborted)return reply(503);
   if(!user)return reply(401);
   const cache=await store();
   if(!cache||signal.aborted)return reply(503);
   const reserved=await cache.reserve(user);
   if(signal.aborted)return reply(503);
   if(!reserved)return reply(429);
   const key=await digest((images?"image-v1:":"text-v1:")+url.href);
   const read=async()=>{const hit=await cache.read(key);if(hit===null)return null;return {preview:validData(hit,images)};};
   const response=data=>reply(200,{preview:data?{requestUrl:payload.url,...data}:null});
   const hit=await read();if(signal.aborted)return reply(503);
   if(hit)return response(hit.preview);
   const lock=crypto.randomUUID();
   const acquired=await cache.lock(key,lock);
   if(!acquired)return signal.aborted?reply(503):response(null);
   try{
    if(signal.aborted)return reply(503);
    const late=await read();if(signal.aborted)return reply(503);
    if(late)return response(late.preview);
    const fresh=await resolve(url.href,{signal});
    if(signal.aborted)return reply(503);
    const data=fresh?.requestUrl===url.href?validData(fresh,images):null;
    await cache.write(key,data||{},data&&!data.sourceImage&&(!images||data.thumbnail)?600:60);
    return signal.aborted?reply(503):response(data);
   }finally{try{await cache.unlock(key,lock);}catch{/* TTL releases it. */}}
  }catch{return reply(503);}
 };
}
