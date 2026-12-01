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
 accounts:[identity],account_states:[identity],public_profiles:[identity],profile_media:[identity],profile_preferences:[identity],member_directory:[identity],verified_accounts:[identity],profile_details:[identity],onboarding_done:[identity],"post_poll-voters":[identity]
});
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
async function run(client,table,operation,{signal}={}){
 if(!Object.hasOwn(maps,table))throw Error("Unsupported column contract table");
 let state=clients.get(client);if(!state){state=new Map();clients.set(client,state);}
 let mask=state.get(table)||0;
 const tried=new Set();
 for(let attempt=0;attempt<=maps[table].length;attempt++){
  tried.add(mask);
  const result=await operation(fields(table,mask));
  if(result&&!result.error){state.set(table,mask);return result;}
  const group=missingGroup(result?.error,table,mask);
  if(signal?.aborted||group<0)return result;
  const next=mask^(1<<group);
  if(tried.has(next)||attempt===maps[table].length)return result;
  mask=next;
 }
}
window.VATRA_COLUMN_CONTRACT=Object.freeze({run});
})();
