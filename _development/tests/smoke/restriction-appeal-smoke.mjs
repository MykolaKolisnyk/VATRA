import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const source=readFileSync("assets/js/restriction-appeal.js","utf8");
const window={};runInNewContext(source,{window,AbortController,setTimeout,clearTimeout});
const a=window.VATRA_RESTRICTION_APPEAL;
assert.equal(a.validStatement(" ".repeat(20)),false);
assert.equal(a.validStatement("а".repeat(20)),true);
assert.equal(a.validStatement("а".repeat(3001)),false);
assert.equal(a.validStatement("😀".repeat(3000)),true);
assert.equal(a.validStatement(" ".repeat(6001)+"valid appeal statement"),false);
assert.equal(a.validFiles([{type:"image/png",size:1024}]),true);
assert.equal(a.validFiles([{type:"image/svg+xml",size:1024}]),false);
assert.equal(a.validFiles([{type:"image/png",size:6*1024*1024}]),false);
assert.equal(a.validFiles(Array.from({length:4},()=>({type:"image/png",size:1}))),false);
const id="00000000-0000-4000-8000-000000000001",statement="Valid statement for review",created_at="2026-12-01T10:00:00.123456+00:00",reviewed_at="2026-12-03T10:00:00.123456+00:00";
assert.equal(a.normalizeTicket({id,status:"pending",statement,response:null,created_at,reviewed_at:null}).id,id);
assert.equal(a.normalizeTicket({id,status:"unknown",statement}),null);
assert.equal(a.normalizeTicket({id:"1",status:"pending",statement}),null);
assert.equal(a.normalizeTicket({id,status:"pending",statement:"short",created_at,reviewed_at:null,response:null}),null);
assert.equal(a.normalizeTicket({id,status:"pending",statement,response:"unexpected",created_at,reviewed_at:null}),null);
assert.equal(a.normalizeTicket({id,status:"resolved",statement,response:null,created_at,reviewed_at}),null);
assert.equal(a.normalizeTicket({id,status:"rejected",statement,response:"x".repeat(3001),created_at,reviewed_at}),null);
assert.equal(a.normalizeTicket({id,status:"resolved",statement,response:" ".repeat(6001)+"Reviewed",created_at,reviewed_at}),null);
assert.equal(a.normalizeTicket({id,status:"resolved",statement,response:"Reviewed",created_at,reviewed_at,private_data:"ignored"}).private_data,undefined);
for(const files of [null,{},[null],[{type:"image/png",size:NaN}],[{type:"image/png",size:1.5}]])assert.equal(a.validFiles(files),false);
assert.throws(()=>a.mount({},{}),/Verified restriction gateway/);
console.log("VATRA restriction appeal validation and fail-closed gateway contract passed");

const mk=tag=>({tag,children:[],listeners:{},textContent:"",value:"",disabled:false,append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items},attributes:{},setAttribute(k,v){this.attributes[k]=v},addEventListener(k,fn){this.listeners[k]=fn},remove(){this.removed=true},focus(){doc.activeElement=this;}});
const doc={createElement:mk,body:{},activeElement:null},host=mk("div");host.ownerDocument=doc;
const all=n=>[n,...n.children.flatMap(all)],find=cls=>all(host).find(n=>n.className===cls);
const flush=()=>new Promise(resolve=>setImmediate(resolve));
let savedDraft=null,settle,readResult={ok:true,ticket:null},submits=0;
const api={read:async()=>readResult,submit:async()=>{submits++;return new Promise(resolve=>{settle=resolve;});}};
let view=a.mount(host,api,{onBack:value=>{savedDraft=value;},initialDraft:"Previously typed text"});
await flush();
let input=find("vatra-restriction-appeal-input-001");
assert.equal(input.value,"Previously typed text");
input.value="A longer unsent appeal statement"; // Browser restoration need not emit input.
find("vatra-restriction-appeal-back-001").listeners.click();
assert.equal(savedDraft,"A longer unsent appeal statement");assert.equal(input.value,"","Detached textarea must not retain unsent personal text");
view=a.mount(host,api,{initialDraft:savedDraft,onBack:value=>{savedDraft=value;}});
await flush();
input=find("vatra-restriction-appeal-input-001");
assert.equal(input.value,savedDraft);
let pending=find("ui-vatra-restriction-appeal-form-001").listeners.submit({preventDefault(){}});
assert.equal(submits,1);assert.equal(find("vatra-restriction-appeal-back-001").disabled,true);
find("vatra-restriction-appeal-back-001").listeners.click();
assert.equal(find("ui-vatra-restriction-appeal-001").removed,undefined);
settle({ok:false});await pending;
assert.equal(input.value,savedDraft);assert.equal(find("vatra-restriction-appeal-back-001").disabled,false);
const oldForm=find("ui-vatra-restriction-appeal-form-001");
pending=oldForm.listeners.submit({preventDefault(){}});
await flush();
settle({ok:true,ticket:{id,status:"pending",statement:savedDraft,response:null,created_at,reviewed_at:null}});await pending;
assert.equal(find("vatra-restriction-appeal-input-001"),undefined);assert.equal(input.value,"","Accepted appeal must clear detached textarea");
const acceptedSubmits=submits;input.value="Stale detached draft text";input.listeners.input();await oldForm.listeners.submit({preventDefault(){}});assert.equal(submits,acceptedSubmits,"Detached form cannot submit a second appeal");
find("vatra-restriction-appeal-back-001").listeners.click();assert.equal(savedDraft,"");
readResult={ok:true,ticket:{id,status:"pending",statement,response:null,created_at,reviewed_at:null}};
view=a.mount(host,api,{initialDraft:"Do not restore after accepted appeal",onBack:value=>{savedDraft=value;}});
await flush();find("vatra-restriction-appeal-back-001").listeners.click();assert.equal(savedDraft,"");
console.log("VATRA appeal: in-session draft restoration, pending submit lock and clearing accepted drafts passed");

{
 let reads=0,resolveRead;
 const ticket={id,status:"pending",statement,response:null,created_at,reviewed_at:null};
 const api={read:async()=>{reads++;if(reads===1)return {ok:true,ticket};if(reads===2)return new Promise(resolve=>{resolveRead=resolve;});return {ok:true,ticket:{...ticket,status:"resolved",response:"Reviewed",reviewed_at}};},submit:async()=>{throw Error("Unexpected submit");}};
 const view=a.mount(host,api);await flush();
 const refresh=()=>all(host).find(n=>n.className==="vatra-service-notice-action-001");
 assert.equal(find("vatra-restriction-appeal-statement-001").textContent,statement);
 const previousRefresh=refresh();const loading=previousRefresh.listeners.click();
 assert.equal(find("vatra-restriction-appeal-statement-001").textContent,statement,"Keep the last known ticket during refresh");
 await refresh().listeners.click();assert.equal(reads,2,"Do not duplicate in-flight refresh");
 resolveRead({ok:false});await loading;
 assert.equal(find("vatra-restriction-appeal-statement-001").textContent,statement,"Failed refresh must retain last known status");
 assert.ok(find("vatra-restriction-appeal-status-001").textContent);
 await refresh().listeners.click();
 assert.equal(find("vatra-restriction-appeal-response-001").textContent,"Reviewed");
 await previousRefresh.listeners.click();assert.equal(reads,3,"Detached refresh cannot start a request");
 view.destroy();
}
console.log("VATRA appeal: last confirmed status stays visible during failed refresh; retry remains available.");

{
 const clock=new Map();let next=0;
 const window={};runInNewContext(source,{window,AbortController,setTimeout:(fn,ms)=>{assert.equal(ms,12000);clock.set(++next,fn);return next},clearTimeout:id=>clock.delete(id)});
 const a=window.VATRA_RESTRICTION_APPEAL;
 const ticket={id,status:"pending",statement,response:null,created_at,reviewed_at:null};
 const requests=[];
 const api={read:({signal})=>new Promise(resolve=>requests.push({signal,resolve})),submit:async()=>{throw Error("Unexpected submit")}};
 const expire=()=>{assert.equal(clock.size,1);[...clock.values()][0]()};
 const action=()=>all(host).find(n=>n.className==="vatra-service-notice-action-001");
 const view=a.mount(host,api);assert.equal(requests.length,1);expire();await flush();
 assert.equal(requests[0].signal.aborted,true);assert.equal(clock.size,0);assert.ok(action());
 const retry=action().listeners.click();requests[1].resolve({ok:true,ticket});await retry;
 assert.equal(find("vatra-restriction-appeal-statement-001").textContent,statement);
 requests[0].resolve({ok:true,ticket:null});await flush();assert.equal(find("vatra-restriction-appeal-statement-001").textContent,statement);
 const refresh=action().listeners.click();expire();await refresh;
 assert.equal(find("vatra-restriction-appeal-statement-001").textContent,statement);assert.equal(requests[2].signal.aborted,true);
 const nextRefresh=action().listeners.click();requests[3].resolve({ok:true,ticket:{...ticket,status:"resolved",response:"Reviewed",reviewed_at}});await nextRefresh;
 requests[2].resolve({ok:true,ticket:null});await flush();assert.equal(find("vatra-restriction-appeal-response-001").textContent,"Reviewed");
 const leaving=action().listeners.click();view.destroy();await leaving;assert.equal(requests[4].signal.aborted,true);assert.equal(clock.size,0);
 requests[4].resolve({ok:true,ticket:null});await flush();assert.equal(find("ui-vatra-restriction-appeal-001").removed,true);assert.equal(find("vatra-restriction-appeal-response-001"),undefined,"Disposed view must release private ticket DOM");
}
console.log("VATRA appeal: bounded read, retry, retained ticket, and disposal ignore late replies.");

{
 const clock=new Map();let seq=0,reads=0,submits=0,late,submissionSignal;
 const window={};runInNewContext(source,{window,AbortController,setTimeout(fn,ms){assert.ok([12000,25000].includes(ms));clock.set(++seq,{fn,ms});return seq;},clearTimeout(id){clock.delete(id);}});
 const ticket={id,status:"pending",statement,response:null,created_at,reviewed_at:null};
 let alreadySubmitted=false;
 const api={read:async()=>{reads++;return {ok:true,ticket:alreadySubmitted?ticket:null};},submit:({signal})=>{submits++;submissionSignal=signal;return new Promise(resolve=>late=resolve);}};
 const view=window.VATRA_RESTRICTION_APPEAL.mount(host,api,{initialDraft:statement});await flush();
 const input=find("vatra-restriction-appeal-input-001");
 const send=()=>find("ui-vatra-restriction-appeal-form-001").listeners.submit({preventDefault(){}});
 const pending=send();assert.equal(submits,1);const timer=[...clock.values()].find(x=>x.ms===25000);assert.ok(timer);timer.fn();await pending;
 assert.equal(submissionSignal.aborted,true);assert.equal(input.value,statement);assert.equal(input.disabled,false);assert.equal(clock.size,0);
 alreadySubmitted=true;await send();assert.equal(reads,2);assert.equal(submits,1,"Uncertain submit must read status before resending");
 assert.equal(find("vatra-restriction-appeal-statement-001").textContent,statement);
 late({ok:false});await flush();assert.equal(find("vatra-restriction-appeal-statement-001").textContent,statement);view.destroy();
 alreadySubmitted=false;const second=window.VATRA_RESTRICTION_APPEAL.mount(host,api,{initialDraft:statement});await flush();const interrupted=send();second.destroy();await interrupted;assert.equal(submissionSignal.aborted,true);assert.equal(clock.size,0);
 late({ok:true,ticket});await flush();assert.equal(find("ui-vatra-restriction-appeal-001").removed,true);
}
console.log("VATRA appeal: bounded submit, ambiguous receipt recovery, no duplicate submission and disposal passed.");

{
 const pending={id,status:"pending",statement,response:null,created_at,reviewed_at:null};
 const reviewed={...pending,status:"resolved",response:"Reviewed",reviewed_at};
 const replies=[pending,null,{...pending,id:"00000000-0000-4000-8000-000000000002"},{...pending,statement:"Different statement for review"},reviewed,pending,{...reviewed,status:"rejected"},{...reviewed,response:"Different response"},reviewed];
 let reads=0,submits=0;
 const view=a.mount(host,{read:async()=>({ok:true,ticket:replies[reads++]}),submit:async()=>{submits++;throw Error("Unexpected submit");}});
 await flush();
 const refresh=()=>find("vatra-service-notice-action-001").listeners.click();
 for(let i=0;i<3;i++){
  await refresh();
  assert.equal(find("vatra-restriction-appeal-input-001"),undefined,"A known appeal cannot reopen the submission form");
  assert.equal(find("vatra-restriction-appeal-statement-001").textContent,statement);
  assert.ok(find("vatra-restriction-appeal-status-001").textContent,"Contradictory receipt must be reported");
 }
 await refresh();
 assert.equal(find("vatra-restriction-appeal-response-001").textContent,"Reviewed");
 for(let i=0;i<3;i++){
  await refresh();
  assert.equal(find("vatra-restriction-appeal-response-001").textContent,"Reviewed","Terminal receipt cannot regress or change");
  assert.ok(find("vatra-restriction-appeal-status-001").textContent);
 }
 await refresh();
 assert.equal(find("vatra-restriction-appeal-status-001").textContent,"");
 assert.equal(reads,9);assert.equal(submits,0);
 view.destroy();
}
console.log("VATRA appeal: contradictory receipts cannot reopen an accepted appeal or regress a terminal review.");

{
 const ticket={id,status:"resolved",statement,response:"Reviewed",created_at,reviewed_at};
 let retainedDraft,retainedTicket,resolveRead;
 const view=a.mount(host,{read:async()=>({ok:true,ticket}),submit:async()=>{throw Error("Unexpected submit");}},{onBack:(draft,ticket)=>{retainedDraft=draft;retainedTicket=ticket;}});
 await flush();
 find("vatra-restriction-appeal-back-001").listeners.click();
 assert.equal(retainedDraft,"");assert.equal(retainedTicket.id,id);
 const reopened=a.mount(host,{read:()=>new Promise(resolve=>{resolveRead=resolve}),submit:async()=>{throw Error("Unexpected submit");}},{initialDraft:"Obsolete draft",initialTicket:retainedTicket});
 assert.equal(find("vatra-restriction-appeal-response-001").textContent,"Reviewed");
 resolveRead({ok:true,ticket:null});await flush();
 assert.equal(find("vatra-restriction-appeal-input-001"),undefined);
 assert.equal(find("vatra-restriction-appeal-response-001").textContent,"Reviewed");
 reopened.destroy();
}
console.log("VATRA appeal: accepted receipt remains scoped to the same in-memory restriction notice across navigation.");

{
 const initial={id,status:"pending",statement,response:null,created_at,reviewed_at:null};
 let calls=0,finish;
 const view=a.mount(host,{read:()=>{calls++;return calls===1?Promise.resolve({ok:true,ticket:initial}):new Promise(resolve=>{finish=resolve;});},submit:async()=>{throw Error("unexpected");}});
 await flush();
 const action=find("vatra-service-notice-action-001");
 doc.activeElement=action;
 let refreshing=action.listeners.click();assert.equal(action.disabled,true);
 finish({ok:true,ticket:{...initial}});await refreshing;
 assert.equal(find("vatra-service-notice-action-001"),action,"Identical receipt should not recreate the DOM or lose focus");
 assert.equal(action.disabled,false);
 refreshing=action.listeners.click();finish({ok:false});await refreshing;
 assert.equal(find("vatra-service-notice-action-001"),action);assert.equal(action.disabled,false);
 const next=action.listeners.click();finish({ok:true,ticket:{...initial,status:"resolved",response:"Reviewed",reviewed_at}});await next;
 assert.notEqual(find("vatra-service-notice-action-001"),action);assert.equal(find("vatra-restriction-appeal-response-001").textContent,"Reviewed");
 doc.activeElement=null;view.destroy();
 console.log("VATRA appeal: bounded text, in-flight refresh disabling and unchanged ticket DOM retention passed.");
}

{
 let finish,submits=0;
 const ticket={id,status:"pending",statement,response:null,created_at,reviewed_at:null};
 const view=a.mount(host,{read:async()=>({ok:true,ticket:null}),submit:()=>{submits++;return new Promise(resolve=>finish=resolve);}},{initialDraft:statement});
 await flush();
 const send=()=>find("ui-vatra-restriction-appeal-form-001").listeners.submit({preventDefault(){}});
 const submit=find("vatra-service-notice-action-001");
 submit.focus();let pending=send();doc.activeElement=doc.body;
 finish({ok:false});await pending;
 assert.equal(doc.activeElement,submit,"Restore keyboard focus after failed submit");
 assert.equal(submit.disabled,false);
 submit.focus();pending=send();await flush();doc.activeElement=doc.body;
 finish({ok:true,ticket});await pending;
 const refresh=find("vatra-service-notice-action-001");
 assert.notEqual(refresh,submit);assert.equal(doc.activeElement,refresh,"Focus the accepted appeal status control");
 assert.equal(submits,2);view.destroy();
}
{
 let finish;
 const view=a.mount(host,{read:async()=>({ok:true,ticket:null}),submit:()=>new Promise(resolve=>finish=resolve)},{initialDraft:statement});
 await flush();
 const submit=find("vatra-service-notice-action-001"),outside=mk("button");
 submit.focus();const pending=find("ui-vatra-restriction-appeal-form-001").listeners.submit({preventDefault(){}});
 outside.focus();finish({ok:true,ticket:{id,status:"pending",statement,response:null,created_at,reviewed_at:null}});await pending;
 assert.equal(doc.activeElement,outside,"Never steal focus when the user moved elsewhere");
 view.destroy();doc.activeElement=null;
}
console.log("VATRA appeal: submit focus restored on failure and transferred to the accepted ticket without stealing external focus.");

{
 let reads=0,submits=0,retained;
 const ticket={id,status:"pending",statement,response:null,created_at,reviewed_at:null};
 const api={read:async()=>({ok:true,ticket:++reads>=3?ticket:null}),submit:async()=>{submits++;return {ok:false};}};
 let view=a.mount(host,api,{initialDraft:statement,focusOnMount:true,onBack:(draft,ticket,uncertain)=>{retained={initialDraft:draft,initialTicket:ticket,initialReconcile:uncertain};}});
 assert.equal(doc.activeElement,find("vatra-restriction-appeal-heading-001"));
 await flush();
 const send=()=>find("ui-vatra-restriction-appeal-form-001").listeners.submit({preventDefault(){}});
 const body=find("ui-vatra-restriction-appeal-body-001");
 const latest=statement+" Updated without input event.";
 find("vatra-restriction-appeal-input-001").value=latest;
 const pending=send();assert.equal(body.attributes["aria-busy"],"true");
 await pending;assert.equal(body.attributes["aria-busy"],"false");
 find("vatra-restriction-appeal-back-001").listeners.click();
 assert.equal(retained.initialReconcile,true);assert.equal(retained.initialDraft,latest);
 view=a.mount(host,api,retained);await flush();assert.equal(reads,2);
 assert.equal(find("vatra-restriction-appeal-input-001").value,latest);
 await send();assert.equal(reads,3);assert.equal(submits,1,"A late accepted request must be reconciled after navigating back");
 assert.equal(find("vatra-restriction-appeal-statement-001").textContent,statement);
 view.destroy();
}
{
 let readCount=0,resolveRead;
 const view=a.mount(host,{read:()=>++readCount===1?Promise.resolve({ok:false}):new Promise(resolve=>resolveRead=resolve),submit:async()=>{throw Error("Unexpected submit");}},{focusOnMount:true});
 await flush();
 const retry=find("vatra-service-notice-action-001");retry.focus();
 const loading=retry.listeners.click();doc.activeElement=doc.body;
 resolveRead({ok:true,ticket:null});await loading;
 assert.equal(doc.activeElement,find("vatra-restriction-appeal-input-001"),"Retry that opens the form restores focus to its input");
 view.destroy();doc.activeElement=null;
}
console.log("VATRA appeal: uncertain receipt survives navigation, busy state and retry focus verified.");

{
 const clock=new Map();let now=1000,next=0;
 const window={};runInNewContext(source,{window,AbortController,Date:{now:()=>now},setTimeout:(fn,ms)=>{clock.set(++next,fn);return next;},clearTimeout:id=>clock.delete(id)});
 const api=window.VATRA_RESTRICTION_APPEAL,requests=[];
 const view=api.mount(host,{read:({signal})=>new Promise(resolve=>requests.push({resolve,signal})),submit:async()=>{throw Error("Unexpected submit");}});
 assert.equal(requests.length,1);now+=12001;
 requests[0].resolve({ok:true,ticket:{id,status:"pending",statement,response:null,created_at,reviewed_at:null}});await flush();
 assert.equal(requests[0].signal.aborted,true);assert.equal(clock.size,0);assert.equal(find("vatra-restriction-appeal-statement-001"),undefined,"Expired late reply cannot show private status even if timer has not run");
 const retry=find("vatra-service-notice-action-001").listeners.click();
 requests[1].resolve({ok:true,ticket:null});await retry;
 assert.ok(find("vatra-restriction-appeal-input-001"));assert.equal(clock.size,0);
 view.destroy();
 let submits=0;
 const uncertain=api.mount(host,{read:({signal})=>new Promise(resolve=>requests.push({resolve,signal})),submit:async()=>{submits++;return {ok:true,ticket:{id,status:"pending",statement,response:null,created_at,reviewed_at:null}};}},{initialReconcile:true,initialDraft:statement});
 requests[2].resolve({ok:true,ticket:null});await flush();
 const submit=find("ui-vatra-restriction-appeal-form-001").listeners.submit({preventDefault(){}});assert.equal(requests.length,4);
 now+=25001;requests[3].resolve({ok:true,ticket:null});await submit;
 assert.equal(submits,0,"An expired reconciliation read cannot dispatch a new submission");
 assert.equal(requests[3].signal.aborted,true);assert.equal(clock.size,0);
 assert.equal(find("vatra-restriction-appeal-input-001").value,statement);
 uncertain.destroy();console.log("VATRA appeal: delayed browser timer cannot admit expired read receipt or dispatch an expired submission; fresh retry works.");
}

{
 const nav={onLine:false},window={navigator:nav,VATRA_LANGUAGE:{locale:"en"}};
 runInNewContext(source,{window,AbortController,setTimeout,clearTimeout});
 const api=window.VATRA_RESTRICTION_APPEAL;let reads=0,submits=0;
 const view=api.mount(host,{read:async()=>{reads++;return {ok:true,ticket:null};},submit:async()=>{submits++;return {ok:true,ticket:{id,status:"pending",statement,response:null,created_at,reviewed_at:null}};}},{initialDraft:statement});
 await flush();assert.equal(reads,0);assert.equal(find("vatra-restriction-appeal-status-001").textContent,"No internet connection.");
 nav.onLine=true;await find("vatra-service-notice-action-001").listeners.click();assert.equal(reads,1);
 const input=find("vatra-restriction-appeal-input-001"),send=find("ui-vatra-restriction-appeal-form-001").listeners.submit;
 assert.equal(input.value,statement);nav.onLine=false;await send({preventDefault(){}});assert.equal(submits,0);
 assert.equal(input.value,statement);assert.equal(find("vatra-restriction-appeal-status-001").textContent,"No internet connection.");
 nav.onLine=true;await flush();assert.equal(submits,0,"Reconnection must never auto-submit");
 await send({preventDefault(){}});assert.equal(submits,1);assert.equal(reads,1,"No ambiguous receipt read needed for a skipped offline submit");
 view.destroy();
 let reconcileReads=0,finishRead;
 const uncertain=api.mount(host,{read:()=>{reconcileReads++;return reconcileReads===1?Promise.resolve({ok:true,ticket:null}):new Promise(resolve=>finishRead=resolve);},submit:async()=>{submits++;return {ok:true,ticket:{id,status:"pending",statement,response:null,created_at,reviewed_at:null}};}},{initialReconcile:true,initialDraft:statement});
 await flush();const pending=find("ui-vatra-restriction-appeal-form-001").listeners.submit({preventDefault(){}});assert.equal(reconcileReads,2);
 nav.onLine=false;finishRead({ok:true,ticket:null});await pending;
 assert.equal(submits,1,"Offline transition during reconciliation cannot dispatch the mutation");assert.equal(find("vatra-restriction-appeal-input-001").value,statement);
 uncertain.destroy();console.log("VATRA appeal: offline load, submission and reconciliation avoid transport, preserve draft and require explicit retry.");
}

{
 const valid="Українське звернення 🇺🇦 😀 e\u0301 𐍈";
 assert.equal(a.validStatement(valid),true);
 for(const invalid of ["\u0000","\uD800","\uDC00","\uDC00\uD800"]){
  assert.equal(a.validStatement(valid+invalid),false);
  assert.equal(a.normalizeTicket({id,status:"pending",statement:valid+invalid,created_at,reviewed_at:null,response:null}),null);
  assert.equal(a.normalizeTicket({id,status:"resolved",statement:valid,response:"Reviewed"+invalid,created_at,reviewed_at}),null);
 }
 let calls=0;
 const view=a.mount(host,{read:async()=>({ok:true,ticket:null}),submit:async()=>{calls++;throw Error("Invalid request");}});
 await flush();
 const input=find("vatra-restriction-appeal-input-001");
 input.value=valid+"\u0000";
 await find("ui-vatra-restriction-appeal-form-001").listeners.submit({preventDefault(){}});
 assert.equal(calls,0,"Invalid encoding must never dispatch");
 assert.equal(input.value,valid+"\u0000","Do not silently change an invalid draft");
 assert.ok(find("vatra-restriction-appeal-status-001").textContent);
 view.destroy();
 console.log("VATRA appeal: malformed Unicode rejected in drafts and tickets before network dispatch.");
}

{
 const pending={id,status:"pending",statement,response:null,created_at,reviewed_at:null};
 const terminal={...pending,status:"resolved",response:"Reviewed",reviewed_at};
 for(const invalid of ["2026-02-29T12:00:00Z","1900-02-29T00:00:00Z","2026-04-31T00:00:00Z","2026-12-01T24:00:00Z","2026-12-01T00:00:00+00:60"]){
  assert.equal(a.normalizeTicket({...pending,created_at:invalid}),null);
  assert.equal(a.normalizeTicket({...terminal,reviewed_at:invalid}),null);
 }
 assert.ok(a.normalizeTicket({...pending,created_at:"2000-02-29T12:00:00.123456+00:00"}));
 for(const bad of [{...pending,created_at:null},{...pending,reviewed_at},{...terminal,reviewed_at:null},{...terminal,reviewed_at:"2026-11-30T00:00:00Z"},{...pending,response:undefined},{...terminal,created_at:"2026-12-03T10:00:00.123457+00:00"}])assert.equal(a.normalizeTicket(bad),null);
 const results=[pending,{...pending,created_at:"2026-12-01T10:00:00.123457+00:00"},terminal,{...terminal,reviewed_at:"2026-12-03T10:00:00.123457+00:00"}];let count=0;
 const view=a.mount(host,{read:async()=>({ok:true,ticket:results[count++]}),submit:async()=>{throw Error("Unexpected submit");}});
 await flush();const original=find("vatra-restriction-appeal-statement-001");
 const dateNodes=()=>all(host).filter(n=>n.className==="vatra-restriction-appeal-date-001");
 assert.equal(dateNodes().length,1);const checked=find("vatra-restriction-appeal-checked-001");assert.ok(checked.dateTime);assert.match(checked.textContent,/Остання перевірка/);const submitted=dateNodes()[0];assert.equal(submitted.dateTime,created_at);assert.match(submitted.textContent,/Надіслано/);
 await find("vatra-service-notice-action-001").listeners.click();assert.equal(find("vatra-restriction-appeal-statement-001"),original);assert.ok(find("vatra-restriction-appeal-status-001").textContent);
 await find("vatra-service-notice-action-001").listeners.click();assert.equal(original.textContent,"","Detached previous private statement is scrubbed");
 assert.equal(submitted.textContent,"");assert.equal(submitted.dateTime,"");assert.equal(checked.textContent,"");assert.equal(checked.dateTime,"");
 const reviewed=find("vatra-restriction-appeal-response-001"),current=find("vatra-restriction-appeal-statement-001");
 const checkedNew=find("vatra-restriction-appeal-checked-001");const timestamps=dateNodes();assert.deepEqual(timestamps.map(node=>node.dateTime),[created_at,reviewed_at]);assert.match(timestamps[1].textContent,/Розглянуто/);
 await find("vatra-service-notice-action-001").listeners.click();assert.equal(find("vatra-restriction-appeal-response-001"),reviewed);assert.ok(find("vatra-restriction-appeal-status-001").textContent);
 view.destroy();assert.equal(reviewed.textContent,"");assert.equal(current.textContent,"");for(const node of [...timestamps,checkedNew]){assert.equal(node.textContent,"");assert.equal(node.dateTime,"");}
 console.log("VATRA appeal: exact receipt chronology and microseconds, immutable terminal review, detached private text cleanup passed.");
}

{
 let sent=0;
 const view=a.mount(host,{attachments:true,read:async()=>({ok:true,ticket:null}),submit:async()=>{sent++;throw Error("Unexpected submit");}});
 await flush();
 const input=find("vatra-restriction-appeal-input-001"),counter=find("vatra-restriction-appeal-counter-001"),file=find("vatra-restriction-appeal-file-001"),names=find("vatra-restriction-appeal-filenames-001");
 assert.equal(counter.textContent,"0 / 3000");assert.equal(input.attributes["aria-describedby"],"vatra-appeal-hint "+counter.id);assert.ok(find("vatra-restriction-appeal-hint-001").textContent.includes("3000"));
 input.value="Коротко";input.listeners.input();assert.equal(input.attributes["aria-invalid"],"false");
 input.listeners.blur();assert.equal(input.attributes["aria-invalid"],"true");
 input.value=statement;input.listeners.input();assert.equal(input.attributes["aria-invalid"],"false");
 input.value="  "+"😀".repeat(3000)+"  ";input.listeners.input();assert.equal(counter.textContent,"3000 / 3000");assert.equal(input.attributes["aria-invalid"],"false");
 input.value="а".repeat(3001);input.listeners.input();assert.equal(counter.textContent,"3001 / 3000");assert.equal(input.attributes["aria-invalid"],"true");
 await find("ui-vatra-restriction-appeal-form-001").listeners.submit({preventDefault(){}});assert.equal(sent,0);
 input.value=statement+"\u0000";input.listeners.input();assert.equal(input.attributes["aria-invalid"],"true");
 input.value=statement;input.listeners.input();assert.equal(input.attributes["aria-invalid"],"false");
 const clear=find("vatra-restriction-appeal-clear-001");assert.equal(clear.hidden,true);
 file.files=[{type:"image/png",size:100,name:"private-evidence.png"}];file.listeners.change();assert.equal(names.textContent,"private-evidence.png");assert.equal(clear.hidden,false);
 clear.listeners.click();assert.equal(clear.hidden,true);assert.equal(names.textContent,"");assert.equal(file.value,"");assert.equal(doc.activeElement,file);
 file.files=[{type:"image/svg+xml",size:100,name:"invalid.svg"}];file.listeners.change();assert.equal(clear.hidden,true);assert.equal(names.textContent,"");
 file.files=[{type:"image/png",size:100,name:"private-evidence.png"}];file.listeners.change();assert.equal(clear.hidden,false);
 view.destroy();assert.equal(counter.textContent,"");assert.equal(names.textContent,"");assert.equal(input.value,"");
 input.listeners.input();file.listeners.change();clear.listeners.click();assert.equal(counter.textContent,"");assert.equal(names.textContent,"");
 console.log("VATRA appeal: Unicode character counter, accessible validation and detached filename cleanup passed.");
}

{
 const received=[];let finish;
 const view=a.mount(host,{attachments:true,read:async()=>({ok:true,ticket:null}),submit:request=>{received.push(request);return new Promise(resolve=>finish=resolve);}},{initialDraft:statement});
 await flush();
 const file=find("vatra-restriction-appeal-file-001"),clear=find("vatra-restriction-appeal-clear-001"),form=find("ui-vatra-restriction-appeal-form-001");
 file.files=[{type:"image/png",size:100,name:"evidence.png"}];file.listeners.change();
 const first=form.listeners.submit({preventDefault(){}});assert.equal(clear.disabled,true);clear.listeners.click();assert.equal(received[0].files.length,1);
 finish({ok:false});await first;assert.equal(clear.disabled,false);clear.listeners.click();assert.equal(clear.hidden,true);
 const second=form.listeners.submit({preventDefault(){}});await flush();assert.equal(received[1].files.length,0,"Cleared evidence must not be sent on retry");
 finish({ok:true,ticket:{id,status:"pending",statement,response:null,created_at,reviewed_at:null}});await second;view.destroy();
 console.log("VATRA appeal: evidence clear is locked during submission and excludes cleared files from retry.");
}

{
 let now=Date.parse("2026-12-04T10:00:00Z"),reads=0;
 class Clock extends Date{static now(){return now;}}
 const window={VATRA_LANGUAGE:{locale:"en"}};runInNewContext(source,{window,AbortController,Date:Clock,setTimeout,clearTimeout});
 const ticket={id,status:"pending",statement,response:null,created_at,reviewed_at:null};
 const view=window.VATRA_RESTRICTION_APPEAL.mount(host,{read:async()=>{reads++;if(reads===2)throw Error("Offline");return {ok:true,ticket};},submit:async()=>{throw Error("Unexpected submit");}});
 await flush();const checked=find("vatra-restriction-appeal-checked-001"),refresh=find("vatra-service-notice-action-001");
 assert.equal(checked.dateTime,"2026-12-04T10:00:00.000Z");assert.match(checked.textContent,/Last checked/);
 now+=60000;await refresh.listeners.click();assert.equal(checked.dateTime,"2026-12-04T10:00:00.000Z","Failed refresh must not advance confirmation time");
 now+=60000;await refresh.listeners.click();assert.equal(find("vatra-restriction-appeal-checked-001"),checked);assert.equal(checked.dateTime,"2026-12-04T10:02:00.000Z");
 view.destroy();assert.equal(checked.textContent,"");assert.equal(checked.dateTime,"");
 console.log("VATRA appeal: last successful status check advances only on confirmed receipt and scrubs on disposal.");
}
