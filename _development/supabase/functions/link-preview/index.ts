// Staged only. Never enable until managed-runtime pinning and publisher rights
// have been reviewed. The allowlist is operator configuration, not user input.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.119.0";
import {createClient as createRedisClient} from "npm:redis@5.0.1";
import {redisDeadline} from "../_shared/redis-deadline.ts";
import {createHandler} from "./handler.mjs";
import {resolveMetadata} from "./resolver.mjs";
import {resolveThumbnail} from "./image-thumbnail.mjs";
const enabled=Deno.env.get("LINK_PREVIEW_ENABLED")==="true"&&Deno.env.get("LINK_PREVIEW_PINNED_TRANSPORT_VERIFIED")==="true";
const allowedHosts=new Set((Deno.env.get("LINK_PREVIEW_ALLOWED_HOSTS")||"").split(",").map(s=>s.trim().toLowerCase()).filter(Boolean));
const allowedImageHosts=new Set((Deno.env.get("LINK_PREVIEW_ALLOWED_IMAGE_HOSTS")||"").split(",").map(s=>s.trim().toLowerCase()).filter(Boolean));
const images=Deno.env.get("LINK_PREVIEW_IMAGES_ENABLED")==="true"&&allowedImageHosts.size>0;
const prefix="vatra:link-preview:";
let connection:Promise<ReturnType<typeof createRedisClient>|null>|null=null;
async function redis(){
 const url=Deno.env.get("REDIS_URL")||"";
 if(Deno.env.get("REDIS_ENABLED")!=="true"||!/^rediss?:\/\//.test(url))return null;
 if(!connection){
  connection=(async()=>{
   const c=createRedisClient({url,disableOfflineQueue:true,socket:{connectTimeout:700,reconnectStrategy:false}});
   c.on("error",()=>{});
   await redisDeadline(()=>c.connect(),()=>c.destroy());
   return c;
  })().catch(()=>null);
 }
 const c=await connection;
 if(!c?.isReady){connection=null;return null;}
 return c;
}
const reserveScript="local a=tonumber(redis.call('GET',KEYS[1]) or '0'); local g=tonumber(redis.call('GET',KEYS[2]) or '0'); if a>=8 or g>=60 then return 0 end; if redis.call('INCR',KEYS[1])==1 then redis.call('EXPIRE',KEYS[1],120) end; if redis.call('INCR',KEYS[2])==1 then redis.call('EXPIRE',KEYS[2],120) end; return 1";
const unlockScript="if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end; return 0";
async function store(){
 const c=await redis();if(!c)return null;
 const run=<T>(fn:()=>Promise<T>)=>redisDeadline(fn,()=>{try{c.destroy();}finally{connection=null;}});
 const meta=(key:string)=>prefix+"metadata:"+key,lock=(key:string)=>prefix+"lock:"+key;
 return {
  async reserve(user:string){const minute=Math.floor(Date.now()/60000);return await run(()=>c.eval(reserveScript,{keys:[prefix+"account:"+user+":"+minute,prefix+"global:"+minute],arguments:[]}))===1;},
  async read(key:string){const raw=await run(()=>c.get(meta(key)));return raw===null?null:JSON.parse(raw);},
  async lock(key:string,value:string){return await run(()=>c.set(lock(key),value,{NX:true,PX:10000}))==="OK";},
  async write(key:string,value:unknown,ttl:number){await run(()=>c.set(meta(key),JSON.stringify(value),{EX:ttl}));},
  async unlock(key:string,value:string){await run(()=>c.eval(unlockScript,{keys:[lock(key)],arguments:[value]}));}
 };
}
async function authorize(authorization:string,signal:AbortSignal){
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_ANON_KEY")||JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")||"{}").default;
 if(!url||!key)return null;
 const client=createClient(url,key,{global:{headers:{Authorization:authorization},fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.any([signal,AbortSignal.timeout(4000),...(init?.signal?[init.signal]:[])])})},auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await client.auth.getUser(authorization.slice(7));
 const user=data?.user;
 if(error||!user?.email_confirmed_at||user.is_anonymous||signal.aborted)return null;
 const account=await client.from("accounts").select("member_id").eq("user_id",user.id).maybeSingle();
 if(account.error||!(/^[1-9][0-9]{0,18}$/.test(String(account.data?.member_id||""))))return null;
 const state=await client.from("account_states").select("state,blocked_until").eq("member_id",String(account.data.member_id)).maybeSingle();
 if(state.error||state.data?.state==="deleted"||state.data?.state==="blocked"&&(!state.data.blocked_until||!Number.isFinite(Date.parse(state.data.blocked_until))||Date.parse(state.data.blocked_until)>Date.now()))return null;
 return user.id;
}
Deno.serve(createHandler({enabled,allowedHosts,authorize,store,images,resolve:(url,options)=>resolveMetadata(url,{...options,resolveImage:images?input=>resolveThumbnail({...input,allowedPageHosts:allowedHosts,allowedImageHosts,envelope:true}):undefined})}));
