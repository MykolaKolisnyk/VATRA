const allowedOrigin="https://mykolakolisnyk.github.io";
const headers={"Access-Control-Allow-Origin":allowedOrigin,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Cache-Control":"no-store","Vary":"Origin","Content-Type":"application/json; charset=utf-8","X-Content-Type-Options":"nosniff"};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
const invalidEncoding=(value: string)=>/\u0000|[\uD800-\uDFFF]/u.test(value);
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
   if(input.action==="submit"&&(typeof input.statement!=="string"||input.statement.length>6000||invalidEncoding(input.statement)||Array.from(input.statement.trim()).length<20||Array.from(input.statement.trim()).length>3000))return reply({ok:false});
   rpc="restriction_capability_action";body={p_token:input.token,p_statement:input.action==="submit"?input.statement.trim():null,p_revoke:input.action==="revoke"};
  }else return reply({ok:false});
  if(req.signal.aborted)return reply({ok:false},408);
  const project=Deno.env.get("SUPABASE_URL"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!project||!secret)return reply({ok:false},503);
  const rpcExpires=Date.now()+10000,rpcSignal=AbortSignal.any([req.signal,AbortSignal.timeout(10000)]);
  if(rpcSignal.aborted||Date.now()>=rpcExpires)return reply({ok:false},408);
  const response=await fetch(project+"/rest/v1/rpc/"+rpc,{method:"POST",headers:{apikey:secret,Authorization:"Bearer "+secret,"Content-Type":"application/json"},body:JSON.stringify(body),redirect:"error",signal:rpcSignal});
  if(rpcSignal.aborted||Date.now()>=rpcExpires){void response.body?.cancel().catch(()=>{});return reply({ok:false},408);}
  if(!response.ok){void response.body?.cancel().catch(()=>{});return reply({ok:false},503);}
  const data=await response.json();if(rpcSignal.aborted||Date.now()>=rpcExpires)return reply({ok:false},408);if(data?.ok!==true)return reply({ok:false});
  if(input.action==="prove"){
   const notice=data.notice;
   if(typeof data.token!=="string"||!/^[0-9a-f]{64}$/.test(data.token)||!notice||typeof notice.reason!=="string"||typeof notice.description!=="string"||typeof notice.blocked_at!=="string"||typeof notice.blocked_until!=="string")return reply({ok:false},503);
   return reply({ok:true,token:data.token,notice:{reason:notice.reason,description:notice.description,blocked_at:notice.blocked_at,blocked_until:notice.blocked_until}});
  }
  if(input.action==="revoke")return reply({ok:true});
  const ticket=data.ticket;
  if(ticket===null)return reply({ok:true,ticket:null});
  if(!ticket||typeof ticket.id!=="string"||!["pending","resolved","rejected"].includes(ticket.status)||typeof ticket.statement!=="string"||invalidEncoding(ticket.statement)||typeof ticket.created_at!=="string"||(ticket.response!==null&&(typeof ticket.response!=="string"||invalidEncoding(ticket.response)))||(ticket.reviewed_at!==null&&typeof ticket.reviewed_at!=="string"))return reply({ok:false},503);
  return reply({ok:true,ticket:{id:ticket.id,status:ticket.status,statement:ticket.statement,response:ticket.response,created_at:ticket.created_at,reviewed_at:ticket.reviewed_at}});
 }catch{return reply({ok:false})}
});
