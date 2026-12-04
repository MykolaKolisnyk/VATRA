// Site-wide search uses a single permission-scoped RPC per uncached phrase.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
const source=await readFile("assets/js/notifications.js","utf8");
const start=source.indexOf("const SITE_SEARCH_TTL_MS=8_000,SITE_SEARCH_MAX=24;");
const end=source.indexOf("window.VATRA_SITE_SEARCH={search:findSite,",start);
assert.ok(start>=0&&end>start);
let now=Date.now();class TestDate extends Date{static now(){return now;}}
const context={client:null,Date:TestDate,Map,Set,WeakMap,Promise,String,Number,Error,Object,Array,AbortController,setTimeout,clearTimeout,validId:id=>/^[1-9][0-9]{0,18}$/.test(String(id))};
runInNewContext(source.slice(start,end)+"\nglobalThis.testSiteSearch={findSite};",context);
const findSite=context.testSiteSearch.findSite;
function viewer(label,{slow=false,fail=false,combined=false}={}){
 const calls=[],held=[],aborts=[],restrictedCalls=[];let auth;
 const client={auth:{onAuthStateChange(fn){auth=fn;}},rpc(name,args){
  if(name==="search_restricted-members"){restrictedCalls.push(args.search_term);return Promise.resolve({data:[{member_id:2,display_name:"Blocked member"}],error:null});}
  assert.equal(name,"search_site");assert.equal(args.p_limit,20);calls.push(args.p_query);
  const data={people:[{vatra_id:"1",display_name:label}],communities:[{club_id:"2"}],posts:[{id:"p"}],products:[{id:"m"}],clips:[{id:"c"}],photos:[{id:"p"}],videos:[{id:"v"}]};
  if(combined)data.restricted_people=[{member_id:2,display_name:"Blocked member"}];
  let finish,finished=false;const response=new Promise(resolve=>{finish=value=>{if(!finished){finished=true;resolve(value);}};});
  const settle=()=>finish({data,error:fail?Error("RPC failed"):null});
  if(slow)held.push(settle);else settle();
  response.abortSignal=signal=>{const cancel=()=>{aborts.push(args.p_query);finish({data:null,error:Error("Aborted")});};if(signal.aborted)cancel();else signal.addEventListener("abort",cancel,{once:true});return response;};return response;
 }};
 return {client,calls,held,aborts,restrictedCalls,event:(name,session)=>auth(name,session),settle:()=>held.splice(0).forEach(fn=>fn())};
}
{
 const v=viewer("One");context.client=v.client;
 const [a,b]=await Promise.all([findSite(" VATRA "),findSite("vatra")]);assert.equal(v.calls.length,1);
 assert.equal(a.people[0].display_name,"Blocked member");assert.equal(a.people[1].display_name,"One");assert.equal(b.products.length,1);assert.equal(a.clips.length,1);assert.equal(a.photos.length,1);assert.equal(a.videos.length,1);
 await findSite("VATRA");assert.equal(v.calls.length,1);
 const session={user:{id:"viewer-a"},access_token:"test-token-a"};
 v.event("INITIAL_SESSION",session);v.event("TOKEN_REFRESHED",session);v.event("SIGNED_IN",session);await findSite("vatra");assert.equal(v.calls.length,1);
 a.people[1].display_name="mutated";a.people.push({vatra_id:"3"});
 assert.equal(b.people[1].display_name,"One");assert.equal((await findSite("vatra")).people.length,2);
 const other=viewer("Other");context.client=other.client;assert.equal((await findSite("vatra")).people[1].display_name,"Other");assert.equal(other.calls.length,1);
 context.client=v.client;v.event("SIGNED_OUT");await findSite("vatra");assert.equal(v.calls.length,2);
 now+=8100;await findSite("vatra");assert.equal(v.calls.length,3);
 await findSite("x");assert.equal(v.calls.length,3);
 await findSite("1");await findSite("VATRA ID 1");await findSite("100%_rate");assert.deepEqual(v.calls.slice(-3),["1","VATRA ID 1","100%_rate"]);
}
{
 const v=viewer("Slow",{slow:true});context.client=v.client;const a=new AbortController(),b=new AbortController();
 const first=findSite("same",a.signal),second=findSite("same",b.signal);assert.equal(v.calls.length,1);
 a.abort();assert.equal((await first).people.length,0);assert.equal(v.aborts.length,0);v.settle();assert.equal((await second).people.length,2);
 const dead=new AbortController(),old=findSite("different",dead.signal);dead.abort();assert.equal((await old).people.length,0);assert.equal(v.aborts.length,1);
 const fresh=findSite("different");v.settle();assert.equal((await fresh).people.length,2);
 const stale=findSite("new session");v.event("SIGNED_OUT");v.settle();assert.equal((await stale).people.length,0);
}
{
 const v=viewer("Fail",{fail:true});context.client=v.client;await assert.rejects(findSite("vatra"));await assert.rejects(findSite("vatra"));assert.equal(v.calls.length,2);
}
console.log("VATRA global search: single RPC, seven categories, cache TTL, viewer isolation, cancellation, exact input and errors passed.");

{
 const sql=await readFile("_development/supabase/search-site.sql","utf8");
 assert.ok(sql.includes("exact_id::numeric<=9223372036854775807::numeric then exact_id::bigint"),"Exact ID conversion must guard bigint overflow");
 assert.ok(sql.includes("p.vatra_id=q.exact_bigint")&&!sql.includes("p.vatra_id::text=q.exact_id"),"Exact search must compare the indexed bigint column directly");
 assert.ok(sql.includes("where q.exact_id is not null")&&sql.includes("where q.exact_id is null and (p.display_name ilike q.pattern or p.status_text ilike q.pattern)"),"Numeric and pattern lookup branches must stay mutually exclusive");
}
console.log("VATRA server search: bounded numeric cast and separate exact lookup verified.");

{
 const v=viewer("Pressure",{slow:true});context.client=v.client;
 const requests=Array.from({length:3},(_,i)=>findSite("phrase "+i));
 const shared=findSite("phrase 0");
 await assert.rejects(findSite("fourth"),/Too many active searches/);
 assert.equal(v.calls.length,3,"Only three distinct active searches");
 v.settle();await Promise.all([...requests,shared]);
 await findSite("phrase 2");assert.equal(v.calls.length,3);
 const old=findSite("old session");
 v.event("INITIAL_SESSION",{user:{id:"a"},access_token:"a"});
 v.event("TOKEN_REFRESHED",{user:{id:"b"},access_token:"b"});
 v.settle();assert.equal((await old).people.length,0);
 const fresh=findSite("old session");v.settle();assert.equal((await fresh).people.length,2);
}
{
 const legacy=viewer("Legacy"),combined=viewer("Legacy",{combined:true});
 context.client=legacy.client;const previous=await findSite("member");
 context.client=combined.client;const next=await findSite("member");
 assert.deepEqual(JSON.parse(JSON.stringify(next)),JSON.parse(JSON.stringify(previous)));
 assert.equal(legacy.restrictedCalls.length,1);assert.equal(combined.restrictedCalls.length,0);
}
{
 const timers=new Map();let serial=0,finish;
 const ctx={...context,client:{rpc(){return new Promise(resolve=>finish=resolve);}},
  setTimeout(fn,ms){assert.equal(ms,12000);timers.set(++serial,fn);return serial;},clearTimeout(id){timers.delete(id);}};
 runInNewContext(source.slice(start,end)+"\nglobalThis.api={findSite};",ctx);
 const pending=ctx.api.findSite("timeout");
 [...timers.values()][0]();
 await assert.rejects(pending,/timed out/);
 assert.equal(timers.size,0);
 await assert.rejects(ctx.api.findSite("next"),/temporarily paused/);
 finish({data:{people:[{vatra_id:"1"}]},error:null});await Promise.resolve();
 now+=15001;
 const fresh=ctx.api.findSite("timeout");
 finish({data:{people:[],restricted_people:[]},error:null});assert.equal((await fresh).people.length,0);
 assert.equal(timers.size,0);
}
console.log("VATRA search: independent in-flight requests, copy isolation and changed-session cancellation passed.");

{
 const sql=await readFile("_development/supabase/search-site-canonical-candidate.sql","utf8");
 assert.ok(sql.includes("p.member_id=q.exact_bigint")&&!sql.includes("p.member_id::text=q.exact_id"));
 assert.ok(sql.includes("exact_id::numeric<=9223372036854775807::numeric then exact_id::bigint"));
 assert.ok(sql.includes("security invoker set search_path=''")&&sql.includes('public."search_restricted-members"'));
 assert.ok(sql.includes("r.member_id::text")&&sql.includes("'restricted_people'"));
 assert.ok(sql.includes("revoke all on function public.search_site(text,integer) from public,anon;"));
 assert.ok(sql.includes("grant execute on function public.search_site(text,integer) to authenticated;"));
 for(const category of ["people","communities","posts","products","clips","photos","videos"])assert.ok(sql.includes("'"+category+"'"));
}
console.log("VATRA canonical search candidate: static schema and permission checks passed; database equivalence still required.");
