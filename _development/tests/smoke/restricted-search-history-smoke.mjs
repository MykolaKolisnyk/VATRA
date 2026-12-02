import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source=readFileSync("assets/js/notifications.js","utf8");
const start=source.indexOf("async function restrictedNames(viewer,ids){"),end=source.indexOf("window.VATRA_SITE_SEARCH=",start);
assert.ok(start>=0&&end>start);
const fixture={
 account_states:[{vatra_id:1,state:"blocked",blocked_until:null},{vatra_id:2,state:"deleted"},{vatra_id:3,state:"blocked",blocked_until:"2000-01-01T00:00:00Z"}],
 public_profiles:[{vatra_id:1,display_name:"PRIVATE"},{vatra_id:2,display_name:"PRIVATE"},{vatra_id:3,display_name:"Active"}],
 profile_media:[{vatra_id:1,avatar_path:"PRIVATE"},{vatra_id:3,avatar_path:"3/avatar/photo.webp"}]
};
const run=async (failure=false)=>{
 const client={rpc:async(name,args)=>{assert.equal(name,"restricted_member-names");assert.deepEqual(args.member_ids,["1"]);return {data:[{member_id:1,display_name:"Мар’яна Тестова"},{member_id:2,display_name:"FORBIDDEN"}],error:null};},from:table=>({select:()=>({in:async()=>({data:fixture[table],error:failure?Error("Unavailable"):null})})})};
 const window={};
 new Function("window",readFileSync("assets/js/column-contract.js","utf8"))(window);
 const lookup=new Function("client","validId","window",source.slice(start,end)+"\nreturn recentPeople;")(client,id=>/^[1-9][0-9]*$/.test(id),window);
 return lookup(["1","2","3","4"]);
};
const rows=await run();
assert.deepEqual(rows,[{vatra_id:"1",state:"blocked",display_name:"Мар’яна Тестова"},{vatra_id:"2",state:"deleted"},{vatra_id:"3",display_name:"Active",avatar_path:"3/avatar/photo.webp"}]);
await assert.rejects(()=>run(true));
const shell=readFileSync("assets/js/social-shell.js","utf8");
const a=shell.indexOf("const privateRecent="),b=shell.indexOf("const readViews=",a);
const privateRecent=new Function(shell.slice(a,b)+"return privateRecent;")();
assert.deepEqual(privateRecent({kind:"people",vatra_id:"1",title:"PRIVATE",avatar_path:"PRIVATE"}),{kind:"people",vatra_id:"1",title:"",avatar_path:null});
assert.equal(privateRecent({kind:"communities",title:"Group"}).title,"Group");
console.log("VATRA history: fresh account-state checks, no persisted profile names or avatars, fail closed.");
