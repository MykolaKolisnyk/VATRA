const allowedOrigin="https://mykolakolisnyk.github.io";
const headers={"Access-Control-Allow-Origin":allowedOrigin,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Cache-Control":"no-store","Vary":"Origin","Content-Type":"application/json; charset=utf-8","X-Content-Type-Options":"nosniff"};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
const invalidEncoding=(value: string)=>/\u0000|[\uD800-\uDFFF]/u.test(value);
const boundedText=(value: unknown,min: number)=>{
 if(typeof value!=="string"||value.length>6000||invalidEncoding(value))return false;
 const count=Array.from(value.trim()).length;return count>=min&&count<=3000;
};
const stampMicros=(value: unknown)=>{
 if(typeof value!=="string")return null;
 const parts=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.(\d{1,6}))?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
 if(!parts)return null;
 const milliseconds=Date.parse(parts[1]?value.replace("."+parts[1],""):value);
 if(!Number.isFinite(milliseconds))return null;
 return BigInt(milliseconds)*1000n+BigInt((parts[1]||"").padEnd(6,"0"));
};
const validStamp=(value: unknown)=>stampMicros(value)!==null;
async function readRPCJson(response: Response,signal: AbortSignal,expires: number){
 const length=response.headers.get("content-length"),limit=65536;
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>limit)){void response.body?.cancel().catch(()=>{});throw Error("RPC response limit");}
 const reader=response.body?.getReader();if(!reader)throw Error("RPC response missing");
 let bytes=0,raw="",complete=false;
 const cancel=()=>{void reader.cancel().catch(()=>{});};
 const check=()=>{if(signal.aborted||Date.now()>=expires)throw Error("RPC response expired");};
 signal.addEventListener("abort",cancel,{once:true});
 try{
  check();const decoder=new TextDecoder("utf-8",{fatal:true});
  while(true){
   const {done,value}=await reader.read();check();
   if(done)break;
   bytes+=value.byteLength;if(bytes>limit)throw Error("RPC response limit");
   raw+=decoder.decode(value,{stream:true});
  }
  raw+=decoder.decode();check();const data=JSON.parse(raw);complete=true;return data;
 }finally{signal.removeEventListener("abort",cancel);if(!complete)cancel();reader.releaseLock();}
}
Deno.serve(async(req)=>{
 if(req.headers.get("origin")!==allowedOrigin)return reply({ok:false},403);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({ok:false},405);
 if(req.headers.get("content-type")?.split(";",1)[0].trim().toLowerCase()!=="application/json")return reply({ok:false},415);
 try{
  const length=req.headers.get("content-length");
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>16384)){
   void req.body?.cancel().catch(()=>{});
   return reply({ok:false},/^\d+$/.test(length)?413:400);
  }
  const reader=req.body?.getReader();if(!reader)return reply({ok:false},400);
  let bytes=0,raw="",interrupted=false,complete=false;const expires=Date.now()+5000;
  const interrupt=()=>{interrupted=true;void reader.cancel().catch(()=>{});};
  const timer=setTimeout(interrupt,5000);
  req.signal.addEventListener("abort",interrupt,{once:true});
  if(req.signal.aborted)interrupt();
  const decoder=new TextDecoder("utf-8",{fatal:true});
  try{
   while(true){
    const {done,value}=await reader.read();
    if(interrupted)return reply({ok:false},408);
    if(Date.now()>=expires){interrupt();return reply({ok:false},408);}
    if(done)break;
    bytes+=value.byteLength;if(bytes>16384)return reply({ok:false},413);
    raw+=decoder.decode(value,{stream:true});
   }
   raw+=decoder.decode();if(Date.now()>=expires){interrupt();return reply({ok:false},408);}complete=true;
  }finally{
   clearTimeout(timer);req.signal.removeEventListener("abort",interrupt);
   if(!complete&&!interrupted)void reader.cancel().catch(()=>{});
   reader.releaseLock();
  }
  const input=JSON.parse(raw);raw="";
  if(!input||typeof input!=="object"||Array.isArray(input))return reply({ok:false},400);
  let rpc:string,body:Record<string,unknown>;
  if(input?.action==="prove"){
   const email=input.email,password=input.password;
   if(typeof email!=="string"||email.length>254||invalidEncoding(email)||email!==email.trim().toLowerCase()||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||typeof password!=="string"||!password||invalidEncoding(password)||new TextEncoder().encode(password).length>72)return reply({ok:false});
   rpc="restriction_password_proof";body={p_email:email,p_password:password};
  }else if(["read","submit","revoke"].includes(input?.action)){
   if(typeof input.token!=="string"||!/^[0-9a-f]{64}$/.test(input.token))return reply({ok:false});
   if(input.action==="submit"&&!boundedText(input.statement,20))return reply({ok:false});
   rpc="restriction_capability_action";body={p_token:input.token,p_statement:input.action==="submit"?input.statement.trim():null,p_revoke:input.action==="revoke"};
  }else return reply({ok:false});
  if(req.signal.aborted)return reply({ok:false},408);
  const project=Deno.env.get("SUPABASE_URL"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!project||!secret)return reply({ok:false},503);
  const rpcExpires=Date.now()+10000,rpcSignal=AbortSignal.any([req.signal,AbortSignal.timeout(10000)]);
  if(rpcSignal.aborted||Date.now()>=rpcExpires)return reply({ok:false},408);
  let data;
  try{
   const response=await fetch(project+"/rest/v1/rpc/"+rpc,{method:"POST",headers:{apikey:secret,Authorization:"Bearer "+secret,"Content-Type":"application/json"},body:JSON.stringify(body),redirect:"error",signal:rpcSignal});
   if(rpcSignal.aborted||Date.now()>=rpcExpires){void response.body?.cancel().catch(()=>{});return reply({ok:false},408);}
   if(!response.ok){void response.body?.cancel().catch(()=>{});return reply({ok:false},503);}
   data=await readRPCJson(response,rpcSignal,rpcExpires);
  }catch{return reply({ok:false},rpcSignal.aborted||Date.now()>=rpcExpires?408:503);}
  if(rpcSignal.aborted||Date.now()>=rpcExpires)return reply({ok:false},408);if(data?.ok!==true)return reply({ok:false},data?.ok===false?200:503);
  if(input.action==="prove"){
   const notice=data.notice;
   if(typeof data.token!=="string"||!/^[0-9a-f]{64}$/.test(data.token)||!notice||typeof notice.reason!=="string"||typeof notice.description!=="string"||invalidEncoding(notice.reason)||invalidEncoding(notice.description)||!validStamp(notice.blocked_at)||!validStamp(notice.blocked_until)||stampMicros(notice.blocked_until)!<=stampMicros(notice.blocked_at)!)return reply({ok:false},503);
   return reply({ok:true,token:data.token,notice:{reason:notice.reason,description:notice.description,blocked_at:notice.blocked_at,blocked_until:notice.blocked_until}});
  }
  if(input.action==="revoke")return reply({ok:true});
  const ticket=data.ticket;
  if(ticket===null)return input.action==="submit"?reply({ok:false},503):reply({ok:true,ticket:null});
  if(!ticket||typeof ticket.id!=="string"||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(ticket.id)||!["pending","resolved","rejected"].includes(ticket.status)||!boundedText(ticket.statement,20)||!validStamp(ticket.created_at))return reply({ok:false},503);
  if(ticket.status==="pending"?ticket.response!==null||ticket.reviewed_at!==null:!boundedText(ticket.response,1)||!validStamp(ticket.reviewed_at)||stampMicros(ticket.reviewed_at)!<stampMicros(ticket.created_at)!)return reply({ok:false},503);
  return reply({ok:true,ticket:{id:ticket.id,status:ticket.status,statement:ticket.statement,response:ticket.response,created_at:ticket.created_at,reviewed_at:ticket.reviewed_at}});
 }catch{return reply({ok:false})}
});
