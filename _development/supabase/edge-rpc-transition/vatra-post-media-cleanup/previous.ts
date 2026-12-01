import {createClient} from "npm:@supabase/supabase-js@2.119.0";
Deno.serve(async req=>{
 const reply=(body:unknown,status=200)=>Response.json(body,{status});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const token=req.headers.get("x-vatra-cleanup-token");
 if(!token||!/^[0-9a-f-]{72}$/.test(token))return reply({error:"Unauthorized"},401);
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!key)return reply({error:"Unavailable"},503);
 const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await client.rpc("vatra_claim_post_media_cleanup",{p_token:token});
 if(error)return reply({error:error.code==="42501"?"Unauthorized":"Unavailable"},error.code==="42501"?401:503);
 let removed=0,retry=0;
 for(const row of data||[]){
  let success=false;
  try{
   if(!["post-images","videos"].includes(row.bucket)||typeof row.object_path!=="string"||
    !/^[1-9][0-9]{0,18}\/(?:posts|comments)\/[a-f0-9-]{36}\.(?:jpg|png|webp|mp4|webm)$/.test(row.object_path))throw Error("Invalid path");
   const result=await client.storage.from(row.bucket).remove([row.object_path]);
   success=!result.error;
  }catch(_){}
  const finished=await client.rpc("vatra_finish_post_media_cleanup",{p_lease:row.lease_id,p_success:success});
  if(!finished.error&&finished.data===true)removed++;else retry++;
 }
 return reply({removed,retry},retry?503:200);
});