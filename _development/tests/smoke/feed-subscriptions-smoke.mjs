// Offline regression: Feed subscriptions must not cache failed reads as empty.
// This executes the real Feed audience loader with fake PostgREST responses.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

const source=await readFile("assets/js/feed.js","utf8");
const begin=source.indexOf(" async function loadSubscriptions(signal){");
const end=source.indexOf(" function card(post,engagement){",begin);
assert.ok(begin>0&&end>begin,"Find the production Feed audience loader");

let now=Date.parse("2026-11-15T08:00:00Z");
class Clock extends Date{static now(){return now;}}
const replies={friendships:[],community_follows:[],communities:[],member_content_preferences:[]};
const calls={friendships:0,community_follows:0,communities:0,member_content_preferences:0};
const ok=data=>({data,error:null});
const denied={data:null,error:Error("PostgREST temporarily unavailable")};
const deferred=()=>{
 let resolve;
 const promise=new Promise(done=>{resolve=done;});
 return {promise,resolve};
};
let canonicalFollows=false,legacyFollowsRejected=0;
const client={
 from(table){
  assert.ok(Object.hasOwn(replies,table),"Unexpected database table "+table);
  let filter;
  const query={
   select(){return query;},
   or(){return query;},
   eq(key){filter=key;return query;},
   limit(){
    if(table==="community_follows"){
     if(canonicalFollows&&filter==="member_vatra_id"){legacyFollowsRejected++;return Promise.resolve({data:null,error:{code:"42703",message:"column community_follows.member_vatra_id does not exist"}});}
     assert.equal(filter,canonicalFollows?"member_id":"member_vatra_id");
    }
    return take(table);
   },
   in(){return table==="member_content_preferences"?query:take(table);}
  };
  return query;
 }
};
function take(table){
 calls[table]++;
 if(table==="member_content_preferences"&&!replies[table].length)return Promise.resolve(ok([]));
 assert.ok(replies[table].length,"Unexpected "+table+" request");
 return replies[table].shift();
}
const context={window:{},client,vatraId:"10",
 validId:id=>/^[1-9][0-9]{0,18}$/.test(String(id)),
 friends:new Set(),hiddenPostAuthors:new Set(),followedClubs:new Map(),
 subscriptionsInflight:null,subscriptionsLoadedAt:0,subscriptionsRetryAt:0,subscriptionsController:null,AbortController,
 Promise,Set,Map,Date:Clock,String,Array
};
const deadlineBegin=source.indexOf(" function feedDeadline(");
const deadlineEnd=source.indexOf(" async function init(){",deadlineBegin);
assert.ok(deadlineBegin>=0&&deadlineEnd>deadlineBegin,"Find production deadline helpers");
context.setTimeout=setTimeout;
context.clearTimeout=clearTimeout;
runInNewContext(await readFile("assets/js/column-contract.js","utf8"),context);
runInNewContext(source.slice(deadlineBegin,deadlineEnd)+source.slice(begin,end)+
 "\nglobalThis.feedAudience={ensureSubscriptions,loadSubscriptions,cancelSubscriptions};",context);
const {ensureSubscriptions}=context.feedAudience;
const friend=id=>({requester_id:"10",recipient_id:String(id),status:"accepted"});
const follow=id=>({club_id:String(id)});
const club=(id,name)=>({club_id:String(id),name});
const enqueue=(people,follows,groups)=>{
 replies.friendships.push(Promise.resolve(people));
 replies.community_follows.push(Promise.resolve(follows));
 if(groups!==undefined)replies.communities.push(Promise.resolve(groups));
};
const audience=()=>({
 friends:[...context.friends].sort(),
 clubs:[...context.followedClubs.entries()]
});

// A pair of simultaneous Feed and story opens shares one in-flight snapshot.
const wait=deferred();
replies.friendships.push(wait.promise);
replies.community_follows.push(Promise.resolve(ok([follow(100)])));
replies.communities.push(Promise.resolve(ok([club(100,"Nature")])));
const first=ensureSubscriptions(),second=ensureSubscriptions();
assert.strictEqual(first,second,"Feed and stories must deduplicate subscription reads");
assert.equal(calls.friendships,1);
assert.deepEqual([...context.friends],["10"],
 "The first failed or delayed audience read must not hide the viewer’s own posts");
wait.resolve(ok([friend(20)]));
await Promise.all([first,second]);
assert.deepEqual(audience(),{friends:["10","20"],clubs:[["100","Nature"]]});
assert.equal(context.subscriptionsLoadedAt,now);
await ensureSubscriptions();
assert.equal(calls.friendships,1,"Successful snapshot stays cached for 60 seconds");

// An error in one of two reads must preserve the previous complete snapshot.
now+=60_100;
enqueue(ok([friend(21)]),denied);
await ensureSubscriptions();
assert.deepEqual(audience(),{friends:["10","20"],clubs:[["100","Nature"]]});
assert.equal(context.subscriptionsLoadedAt,now-60_100,
 "A rejected read must not renew the success TTL");
assert.equal(calls.communities,1,"Failed follows must not query groups");
const beforeCooldown=calls.friendships;await ensureSubscriptions();assert.equal(calls.friendships,beforeCooldown,"Do not retry during failure cooldown");now+=15001;
enqueue(ok([friend(21)]),ok([follow(101)]),ok([club(101,"Science")]));
await ensureSubscriptions();
assert.deepEqual(audience(),{friends:["10","21"],clubs:[["101","Science"]]});
assert.equal(context.subscriptionsLoadedAt,now);

// A community-name error is not evidence that all followed groups disappeared.
now+=60_100;
enqueue(ok([friend(22)]),ok([follow(102)]),denied);
await ensureSubscriptions();
assert.deepEqual(audience(),{friends:["10","21"],clubs:[["101","Science"]]});
now+=15001;enqueue(ok([friend(22)]),ok([follow(102)]),ok([club(102,"Art")]));
await ensureSubscriptions();
assert.deepEqual(audience(),{friends:["10","22"],clubs:[["102","Art"]]});

// A genuinely empty successful response is cached, rather than retried forever.
now+=60_100;
enqueue(ok([]),ok([]));
await ensureSubscriptions();
assert.deepEqual(audience(),{friends:["10"],clubs:[]});
const cachedCount=calls.friendships;
await ensureSubscriptions();
assert.equal(calls.friendships,cachedCount);

// Rejected network promises also leave known data alone and allow a new retry.
now+=60_100;
enqueue(Promise.reject(Error("Offline")),ok([follow(103)]));
await ensureSubscriptions();
assert.deepEqual(audience(),{friends:["10"],clubs:[]});
now+=15001;enqueue(ok([friend(23)]),ok([]));
await ensureSubscriptions();
assert.deepEqual(audience(),{friends:["10","23"],clubs:[]});
canonicalFollows=true;now+=60_100;
enqueue(ok([friend(24)]),ok([follow(104)]),ok([club(104,"Music")]));
await ensureSubscriptions();
assert.deepEqual(audience(),{friends:["10","24"],clubs:[["104","Music"]]});
assert.equal(legacyFollowsRejected,1,"Only the explicit missing column triggers contract fallback");
now+=60_100;enqueue(ok([friend(24)]),ok([follow(104)]),ok([club(104,"Music")]));await ensureSubscriptions();
assert.equal(legacyFollowsRejected,1,"The successful canonical contract is cached");
// A failed hidden-author lookup is not a confirmed empty preference list.
now+=60100;enqueue(ok([friend(25)]),ok([follow(104)]),ok([club(104,"Music")]));
replies.member_content_preferences.push(Promise.resolve(denied));
await ensureSubscriptions();
assert.deepEqual(audience(),{friends:["10","24"],clubs:[["104","Music"]]});
now+=15001;enqueue(ok([friend(25)]),ok([follow(104),follow(104)]),ok([club(104,"Music"),club(999,"Unexpected")]));
replies.member_content_preferences.push(Promise.resolve(ok([{author_vatra_id:"25"}])));
await ensureSubscriptions();
assert.deepEqual(audience(),{friends:["10","25"],clubs:[["104","Music"]]});
assert.deepEqual([...context.hiddenPostAuthors],["25"]);
now+=60100;const stale=deferred();replies.friendships.push(stale.promise);replies.community_follows.push(Promise.resolve(ok([])));
const pending=ensureSubscriptions();context.feedAudience.cancelSubscriptions();context.vatraId=null;
stale.resolve(ok([friend(26)]));await pending;
assert.deepEqual(audience(),{friends:[],clubs:[]});assert.equal(context.subscriptionsLoadedAt,0);
console.log("VATRA Feed audience: single-flight, canonical columns, complete snapshots, cooldown and session cancellation passed.");

 
// The complete two-phase read has one deadline; a late first-phase result
// must not trigger another round of SQL queries.
{
 const timers=new Map(),pending=[],reads=[];let serial=0;
 const timeoutContext={...context,vatraId:"30",friends:new Set(),followedClubs:new Map(),hiddenPostAuthors:new Set(),
  subscriptionsLoadedAt:0,subscriptionsRetryAt:0,subscriptionsController:null,subscriptionsInflight:null,
  client:{from(table){reads.push(table);const builder={select(){return builder;},or(){return builder;},eq(){return builder;},
   limit(){return {abortSignal(signal){const wait=deferred();pending.push({signal,wait});return wait.promise;}};}};return builder;}},
  setTimeout(fn,ms){assert.equal(ms,12000);timers.set(++serial,fn);return serial;},clearTimeout(id){timers.delete(id);},window:{}};
 runInNewContext(await readFile("assets/js/column-contract.js","utf8"),timeoutContext);
 runInNewContext(source.slice(deadlineBegin,deadlineEnd)+source.slice(begin,end)+"\nglobalThis.api={ensureSubscriptions};",timeoutContext);
 const result=timeoutContext.api.ensureSubscriptions();assert.equal(reads.length,2);assert.equal(timers.size,1);
 [...timers.values()][0]();await result;
 assert.equal(timers.size,0);assert.ok(pending.every(x=>x.signal.aborted));
 assert.equal(timeoutContext.subscriptionsLoadedAt,0);assert.equal(timeoutContext.subscriptionsRetryAt,now+15000);
 for(const x of pending)x.wait.resolve(ok([friend(32)]));for(let i=0;i<12;i++)await Promise.resolve();
 assert.equal(reads.length,2,"Timed-out first phase must not issue follow-up SQL");
 await timeoutContext.api.ensureSubscriptions();assert.equal(reads.length,2);
}
console.log("VATRA Feed audience: whole-read deadline, cancellation, no follow-up SQL and cooldown passed.");

// Independent avatar metadata reads must overlap, without revealing blocked avatars.
{
 const begin=source.indexOf(" async function loadAvatars(ids){");
 const end=source.indexOf(" const memberName=",begin);
 assert.ok(begin>0&&end>begin);
 const stateWait=deferred(),pathWait=deferred(),started=[];
 const mediaAvatars=new Map(),avatarStates=new Map();
 const avatarContext={client:{},vatraId:"10",user:{email:"test@example.invalid"},
  validId:id=>/^[1-9][0-9]*$/.test(id),mediaAvatars,avatarStates,publicNames:new Map([["20","Blocked name"]]),
  metadataEpoch:0,metadataInvalidated:false,
  window:{VATRA_AVATAR:{
   states(){started.push("states");return stateWait.promise;},
   paths(){started.push("paths");return pathWait.promise;}
  }},applyAvatar(){},q(){return null;},Promise,Map,Set,Array,String};
 runInNewContext(source.slice(source.indexOf(" function rememberFeedMetadata("),source.indexOf(" function clearFeedMetadata("))+source.slice(begin,end)+"\nglobalThis.load=loadAvatars;",avatarContext);
 const pending=avatarContext.load(["20","30"]);
 assert.deepEqual(started,["states","paths"],"Avatar metadata requests must start together");
 pathWait.resolve(ok([{vatra_id:"20",avatar_path:"20/avatar/a.webp"},{vatra_id:"30",avatar_path:"30/avatar/b.webp"}]));
 await Promise.resolve();
 assert.equal(mediaAvatars.size,0,"Do not paint paths before account-state checks");
 stateWait.resolve(new Map([["20","blocked"]]));
 await pending;
 assert.equal(avatarStates.get("20"),"blocked");
 assert.equal(mediaAvatars.has("20"),false);
 assert.equal(avatarContext.publicNames.has("20"),false,"Blocked author name must be evicted");
 assert.equal(mediaAvatars.get("30"),"30/avatar/b.webp");
 // A new viewer must not inherit the old viewer's still-pending metadata.
 const lateState=deferred(),latePath=deferred();
 avatarContext.window.VATRA_AVATAR.states=()=>lateState.promise;
 avatarContext.window.VATRA_AVATAR.paths=()=>latePath.promise;
 const staleLoad=avatarContext.load(["40"]);
 avatarContext.metadataEpoch++;
 avatarContext.metadataInvalidated=true;
 lateState.resolve(new Map());
 latePath.resolve(ok([{vatra_id:"40",avatar_path:"40/avatar/stale.webp"}]));
 await staleLoad;
 assert.equal(mediaAvatars.has("40"),false,"Do not commit avatar data after account invalidation");
 console.log("VATRA avatar metadata: overlapping requests, blocked-avatar safety and stale session protection passed.");
}

// A feature failure must not discard the entire successfully retrieved Feed page.
{
 const start=source.indexOf(" function reportFeedFailure("),end=source.indexOf(" function card(post,engagement){",start);
 assert.ok(start>0&&end>start);
 const reports=[];const ctx={console:{warn:(...args)=>reports.push(args)},Error,TypeError,ReferenceError,String,Number};
 runInNewContext(source.slice(start,end)+"\nglobalThis.optional=optionalFeedFeature;",ctx);
 ctx.optional("media",()=>{throw new TypeError("broken optional module");});
 ctx.optional("interactions",()=>Promise.reject(Error("network failure")));
 await Promise.resolve();await Promise.resolve();
 assert.equal(reports.length,2);
 assert.ok(source.includes("recoverFeedCard(item,engagement)")&&source.includes("Promise.allSettled([\n    feedDeadline(loadPublicNames"),"Post rendering must tolerate optional metadata and feature failure");
}
console.log("VATRA Feed: isolated rendering failures and optional metadata verified.");
