import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
const scope={window:{}};runInNewContext(await readFile("assets/js/column-contract.js","utf8"),scope);
const {run}=scope.window.COLUMN_CONTRACT,client={},other={};
const ok={data:[],error:null};
const unknown=(name,code="42703")=>({data:null,error:{code,message:code==="PGRST204"?"Could not find the '"+name+"' column in the schema cache":"column "+name+" does not exist"}});
const seen=[];
await run(client,"member_blocks",f=>{seen.push(f.column("blocked_vatra_id"));return seen.length===1?unknown("blocked_vatra_id"):ok;});
assert.deepEqual(seen,["blocked_vatra_id","blocked_member-id"]);
await run(client,"member_blocks",f=>{assert.equal(f.select("blocker_vatra_id,blocked_vatra_id,created_at"),"blocker_vatra_id:blocker_member-id,blocked_vatra_id:blocked_member-id,created_at");assert.equal(JSON.stringify(f.payload({blocked_vatra_id:2})),JSON.stringify({"blocked_member-id":2}));return ok;});
await run(other,"member_blocks",f=>{assert.equal(f.column("blocked_vatra_id"),"blocked_vatra_id");return ok;});
let n=0;await run(client,"member_blocks",()=>++n===1?unknown("blocked_member-id"):ok);assert.equal(n,2);
n=0;await run(client,"marketplace_listings",f=>{n++;assert.equal(f.column("seller_vatra_id"),n===1?"seller_vatra_id":"seller_member-id");return n===1?unknown("seller_vatra_id","PGRST204"):ok;});assert.equal(n,2);
for(const error of [{code:"42501",message:"permission denied"},{code:"23505",message:"duplicate"},{code:"57014",message:"cancelled"},{code:"42703",message:"column unrelated does not exist"},{code:"PGRST204",message:"Could not find the 'unknown' column"}]){n=0;const result=await run(client,"profile_presence",()=>{n++;return {error};});assert.equal(result.error,error);assert.equal(n,1);}
n=0;await assert.rejects(run(client,"profile_presence",()=>{n++;throw Error("network failure");}),/network failure/);assert.equal(n,1);
const controller=new AbortController();controller.abort();n=0;await run(client,"profile_presence",()=>{n++;return unknown("last_seen_at");},{signal:controller.signal});assert.equal(n,1);
console.log("VATRA column contract: legacy/canonical fields, payloads, client isolation, rollback and no ambiguous write retries passed.");

const stages={},trail=[];
const both=await run(stages,"profile_presence",f=>{trail.push([f.column("last_seen_at"),f.column("vatra_id")]);if(f.column("last_seen_at")==="last_seen_at")return unknown("last_seen_at");if(f.column("vatra_id")==="vatra_id")return unknown("vatra_id","PGRST204");assert.equal(f.select("vatra_id,last_seen_at"),"vatra_id:member_id,last_seen_at:last_seen-at");return ok;});
assert.equal(both,ok);assert.deepEqual(trail,[["last_seen_at","vatra_id"],["last_seen-at","vatra_id"],["last_seen-at","member_id"]]);
await run(stages,"profile_presence",f=>{assert.equal(f.column("vatra_id"),"member_id");return ok;});
const partial={};await run(partial,"profile_presence",f=>f.column("last_seen_at")==="last_seen_at"?unknown("last_seen_at"):ok);await run(partial,"profile_presence",f=>{assert.equal(f.column("vatra_id"),"vatra_id");assert.equal(f.column("last_seen_at"),"last_seen-at");return ok;});
await run(stages,"accounts",f=>f.column("vatra_id")==="vatra_id"?unknown("vatra_id"):ok);await run(stages,"accounts",f=>{assert.equal(f.select("vatra_id"),"vatra_id:member_id");return ok;});
console.log("Independent presence migration stages and identity columns passed.");

// Match the explicitly configured published page: canonical is the first request.
const canonicalScope={window:{},document:{currentScript:{dataset:{columnSchema:"canonical"}}}};
runInNewContext(await readFile("assets/js/column-contract.js","utf8"),canonicalScope);
const production=canonicalScope.window.COLUMN_CONTRACT;
assert.equal(production.preferredColumn("member_notifications","recipient_vatra_id"),"recipient_member-id");
const fresh={},canonicalTrail=[];
await production.run(fresh,"profile_presence",f=>{canonicalTrail.push([f.column("last_seen_at"),f.column("vatra_id")]);return ok;});
assert.deepEqual(canonicalTrail,[["last_seen-at","member_id"]]);
const reverse={},reverseTrail=[];
await production.run(reverse,"profile_presence",f=>{
 reverseTrail.push([f.column("last_seen_at"),f.column("vatra_id")]);
 if(f.column("last_seen_at")==="last_seen-at")return unknown("last_seen-at");
 if(f.column("vatra_id")==="member_id")return unknown("member_id","PGRST204");
 return ok;
});
assert.deepEqual(reverseTrail,[["last_seen-at","member_id"],["last_seen_at","member_id"],["last_seen_at","vatra_id"]]);
await production.run(reverse,"profile_presence",f=>{assert.equal(f.column("vatra_id"),"vatra_id");return ok;});
await production.run(reverse,"profile_presence",f=>f.column("vatra_id")==="vatra_id"?unknown("vatra_id"):ok);
await production.run(reverse,"profile_presence",f=>{assert.equal(f.column("vatra_id"),"member_id");return ok;});
console.log("VATRA published canonical-first contract: zero initial retries, reverse and mixed-schema negotiation verified.");

for(const [table,path] of [["feed_posts","assets/js/clip-composer.js"],["stories","assets/js/story-editor.js"]]){
 const runtime=await readFile(path,"utf8");
 assert.ok(runtime.includes('COLUMN_CONTRACT.run(client,"'+table+'",fields=>client.from("'+table+'").insert(fields.payload('));
 const writes=[];
 await production.run({},table,fields=>{writes.push(fields.payload({author_vatra_id:42,body:"test"}));return ok;});
 assert.equal(JSON.stringify(writes),JSON.stringify([{"author_member-id":42,body:"test"}]));
 const oldWrites=[];
 await production.run({},table,fields=>{oldWrites.push(fields.payload({author_vatra_id:42,body:"test"}));return oldWrites.length===1?unknown("author_member-id","PGRST204"):ok;});
 assert.equal(JSON.stringify(oldWrites),JSON.stringify([{"author_member-id":42,body:"test"},{author_vatra_id:42,body:"test"}]));
}
console.log("VATRA clip and story publication use the canonical-first write contract.");
