(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
const identity=Object.freeze({vatra_id:"member_id"});
const maps=Object.freeze({
 marketplace_listings:[{seller_vatra_id:"seller_member-id",rules_accepted_at:"rules_accepted-at"}],
 marketplace_suspensions:[{seller_vatra_id:"seller_member-id"}],
 member_blocks:[{blocker_vatra_id:"blocker_member-id",blocked_vatra_id:"blocked_member-id"}],
 profile_presence:[{last_seen_at:"last_seen-at"},identity],
 profile_gifts:[{recipient_vatra_id:"recipient_member-id"}],
 "album_photos":[{"owner_vatra_id":"owner_member-id"}],
 "avatar_comments":[{"owner_vatra_id":"owner_member-id","author_vatra_id":"author_member-id"}],
 "avatar_likes":[{"owner_vatra_id":"owner_member-id"}],
 "avatar_photo-descriptions":[{"owner_vatra_id":"owner_member-id"}],
 "avatar_photo-tags":[{"owner_vatra_id":"owner_member-id","tagged_vatra_id":"tagged_member-id"}],
 "community_follows":[{"member_vatra_id":"member_id"}],
 "community_posts":[{"author_vatra_id":"author_member-id"}],
 "feed_posts":[{"author_vatra_id":"author_member-id","shared_post_kind":"shared_post-kind","shared_post_id":"shared_post-id"}],
 "member_notifications":[{"recipient_vatra_id":"recipient_member-id","actor_vatra_id":"actor_member-id","avatar_owner_vatra_id":"avatar_owner-member-id"}],
 "photo_album-comments":[{"author_vatra_id":"author_member-id"}],
 "photo_album-summaries":[{"owner_vatra_id":"owner_member-id","show_in_photos":"show_in-photos"}],
 "photo_albums":[{"owner_vatra_id":"owner_member-id","show_in_photos":"show_in-photos"}],
 "post_comments":[{"author_vatra_id":"author_member-id","parent_comment_id":"parent_comment-id"}],
 "post_saves":[{"owner_vatra_id":"owner_member-id"}],
 "profile_reports":[{"target_vatra_id":"target_member-id","album_photo_id":"album_photo-id"}],
 "scheduled_feed-posts":[{"author_vatra_id":"author_member-id"}],
 "stories":[{"author_vatra_id":"author_member-id"}],
 "story_reactions":[{"reactor_vatra_id":"reactor_member-id"}],
 "story_views":[{"viewer_vatra_id":"viewer_member-id"}],
 accounts:[identity],account_states:[identity],public_profiles:[identity],profile_media:[identity],profile_preferences:[identity],member_directory:[identity],verified_accounts:[identity],profile_details:[identity],onboarding_done:[identity],"post_poll-voters":[identity]
});
const canonicalFirst=typeof document!=="undefined"&&document.currentScript?.dataset?.columnSchema==="canonical";
const initialMask=table=>canonicalFirst?(1<<maps[table].length)-1:0;
const clients=new WeakMap();
function fields(table,mask){
 const groups=maps[table];
 const column=name=>{
  for(let i=0;i<groups.length;i++)if((mask&(1<<i))&&Object.hasOwn(groups[i],name))return groups[i][name];
  return name;
 };
 return Object.freeze({column,select:projection=>projection.split(",").map(name=>column(name)===name?name:name+":"+column(name)).join(","),payload:record=>Object.fromEntries(Object.entries(record).map(([name,value])=>[column(name),value]))});
}
function missingGroup(error,table,mask){
 if(!error||!["42703","PGRST204"].includes(error.code))return -1;
 const message=String(error.message||"");if(!/does not exist|could not find/i.test(message))return -1;
 const mapping=fields(table,mask);
 const hits=maps[table].map((group,i)=>Object.keys(group).some(name=>new RegExp("(^|[^a-zA-Z0-9_-])"+mapping.column(name)+"([^a-zA-Z0-9_-]|$)").test(message))?i:-1).filter(i=>i>=0);
 return hits.length===1?hits[0]:-1;
}
async function runContract(client,table,operation,{signal}={}){
 if(!Object.hasOwn(maps,table))throw Error("Unsupported column contract table");
 let state=clients.get(client);if(!state){state=new Map();clients.set(client,state);}
 let mask=state.get(table)??initialMask(table);
 const tried=new Set();
 for(let attempt=0;attempt<=maps[table].length;attempt++){
  tried.add(mask);
  const result=await operation(fields(table,mask),signal);
  if(result&&!result.error){if(!signal?.aborted)state.set(table,mask);return result;}
  const group=missingGroup(result?.error,table,mask);
  if(signal?.aborted||group<0)return result;
  const next=mask^(1<<group);
  if(tried.has(next)||attempt===maps[table].length)return result;
  mask=next;
 }
}
// Opt-in deadline for idempotent reads only. Existing writes keep their
// original contract, and schema compatibility retries share one deadline.
async function run(client,table,operation,{signal,timeoutMs}={}){
 if(!Number.isFinite(timeoutMs)||timeoutMs<=0||typeof AbortController!=="function"||typeof setTimeout!=="function"||typeof clearTimeout!=="function")
  return runContract(client,table,operation,{signal});
 if(signal?.aborted)throw signal.reason??Error("Read cancelled");
 const controller=new AbortController();
 let timer,cancel;
 const timeout=Object.assign(Error("Database read timed out"),{code:"VATRA_READ_TIMEOUT"});
 const deadline=new Promise((_,reject)=>{
  cancel=()=>{reject(signal.reason??Error("Read cancelled"));controller.abort();};
  signal?.addEventListener("abort",cancel,{once:true});
  timer=setTimeout(()=>{reject(timeout);controller.abort();},timeoutMs);
 });
 try{return await Promise.race([deadline,runContract(client,table,operation,{signal:controller.signal})]);}
 finally{clearTimeout(timer);signal?.removeEventListener("abort",cancel);}
}
window.COLUMN_CONTRACT=Object.freeze({run,preferredColumn:(table,name)=>fields(table,initialMask(table)).column(name)});
})();
