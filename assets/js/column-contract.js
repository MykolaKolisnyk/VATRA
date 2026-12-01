(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
const maps=Object.freeze({
 marketplace_listings:Object.freeze({seller_vatra_id:"seller_member-id",rules_accepted_at:"rules_accepted-at"}),
 marketplace_suspensions:Object.freeze({seller_vatra_id:"seller_member-id"}),
 member_blocks:Object.freeze({blocker_vatra_id:"blocker_member-id",blocked_vatra_id:"blocked_member-id"}),
 profile_presence:Object.freeze({last_seen_at:"last_seen-at"})
});
const clients=new WeakMap();
function fields(table,canonical){
 const map=maps[table];if(!map)throw Error("Unsupported column contract table");
 const column=name=>canonical&&Object.hasOwn(map,name)?map[name]:name;
 return Object.freeze({column,select:projection=>projection.split(",").map(name=>column(name)===name?name:name+":"+column(name)).join(","),payload:record=>Object.fromEntries(Object.entries(record).map(([name,value])=>[column(name),value]))});
}
function missingField(error,table,canonical){
 if(!error||!["42703","PGRST204"].includes(error.code))return false;
 const message=String(error.message||"");if(!/does not exist|could not find/i.test(message))return false;
 return Object.keys(maps[table]).map(name=>fields(table,canonical).column(name)).some(name=>new RegExp("(^|[^a-zA-Z0-9_-])"+name+"([^a-zA-Z0-9_-]|$)").test(message));
}
// Retry only explicit missing-column errors; never retry an ambiguous transport error.
async function run(client,table,operation,{signal}={}){
 if(!maps[table])throw Error("Unsupported column contract table");
 let state=clients.get(client);if(!state){state=new Map();clients.set(client,state);}
 const canonical=state.get(table)===true;
 const first=await operation(fields(table,canonical));
 if(signal?.aborted||!missingField(first?.error,table,canonical)){
  if(first&&!first.error)state.set(table,canonical);return first;
 }
 const alternate=await operation(fields(table,!canonical));
 if(alternate&&!alternate.error)state.set(table,!canonical);return alternate;
}
window.VATRA_COLUMN_CONTRACT=Object.freeze({run});
})();
