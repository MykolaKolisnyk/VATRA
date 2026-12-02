// Only a fresh mailbox code can reveal a restricted user's notice. No session or credential changes.
const allowedOrigin="https://mykolakolisnyk.github.io";
const headers={"Access-Control-Allow-Origin":allowedOrigin,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Cache-Control":"no-store","Vary":"Origin","Content-Type":"application/json; charset=utf-8","X-Content-Type-Options":"nosniff"};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
Deno.serve(async(req)=>{
 if(req.headers.get("origin")!==allowedOrigin)return reply({ok:false},403);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({ok:false},405);
 if(!req.headers.get("content-type")?.toLowerCase().startsWith("application/json"))return reply({ok:false},415);
 const reader=req.body?.getReader();if(!reader)return reply({ok:false},400);
 let bytes=0,raw="";const decoder=new TextDecoder();
 try{
  while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>1024){await reader.cancel();return reply({ok:false},413)}raw+=decoder.decode(value,{stream:true})}
  raw+=decoder.decode();
  const input=JSON.parse(raw),email=input?.email,code=input?.code;
  if(typeof email!=="string"||email.length>254||email!==email.trim().toLowerCase()||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||typeof code!=="string"||!/^[0-9]{6,10}$/.test(code))return reply({ok:false});
  const project=Deno.env.get("SUPABASE_URL"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!project||!secret)return reply({ok:false,unavailable:true},503);
  const result=await fetch(project+"/rest/v1/rpc/vatra_restriction_notice",{method:"POST",headers:{apikey:secret,Authorization:"Bearer "+secret,"Content-Type":"application/json"},body:JSON.stringify({p_email:email,p_code:code}),signal:AbortSignal.timeout(7000)});
  if(!result.ok)return reply({ok:false,unavailable:true},503);
  const data=await result.json();
  if(!data||typeof data.reason!=="string"||typeof data.description!=="string"||typeof data.blocked_at!=="string"||typeof data.blocked_until!=="string")return reply({ok:false});
  return reply({ok:true,notice:{reason:data.reason,description:data.description,blocked_at:data.blocked_at,blocked_until:data.blocked_until}});
 }catch{return reply({ok:false})}
});
