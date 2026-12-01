import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
const scope={window:{}};runInNewContext(await readFile("assets/js/column-contract.js","utf8"),scope);
const {run}=scope.window.VATRA_COLUMN_CONTRACT,client={},other={};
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
