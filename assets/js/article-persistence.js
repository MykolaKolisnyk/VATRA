(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const fields="id,user_id,title,blocks,cover,visibility,comments_enabled,revision,updated_at";
const summaryFields="id,title,visibility,comments_enabled,revision,updated_at";
const READ_TIMEOUT=12000,WRITE_TIMEOUT=20000;
const attachSignal=(query,signal)=>typeof query?.abortSignal==="function"?query.abortSignal(signal):query;
function bounded(build,signal,kind="read",timeout=READ_TIMEOUT){
 if(signal?.aborted)return Promise.reject(Error("article-"+kind+"-cancelled"));
 const controller=new AbortController(),local=controller.signal,expires=Date.now()+timeout;
 let timer,onAbort,expire;
 const cancel=()=>controller.abort();
 const interrupted=new Promise((_,reject)=>{
  onAbort=()=>reject(Error("article-"+kind+"-cancelled"));
  local.addEventListener("abort",onAbort,{once:true});
  expire=()=>{reject(Error("article-"+kind+"-timeout"));controller.abort();};
  timer=setTimeout(expire,timeout);
 });
 signal?.addEventListener("abort",cancel,{once:true});
 const check=()=>{
  if(local.aborted)throw Error("article-"+kind+"-cancelled");
  if(Date.now()>=expires){expire();throw Error("article-"+kind+"-timeout");}
 };
 const query=Promise.resolve().then(()=>{check();return build(local);});
 return Promise.race([interrupted,query]).then(result=>{check();return result;}).finally(()=>{
  clearTimeout(timer);local.removeEventListener("abort",onAbort);signal?.removeEventListener("abort",cancel);
 });
}
const readBounded=(build,signal)=>bounded(build,signal);
const writeBounded=(build,signal)=>bounded(build,signal,"write",WRITE_TIMEOUT);
function create(client,{userId,owner,draftId=null}){
 const m=window.ARTICLE_MODEL;
 if(!m||!client||typeof userId!=="string"||!uuid.test(userId)||!m.validMember(owner)||(draftId!==null&&!uuid.test(draftId)))throw Error("article-session");
 let id=draftId,revision=null,confirmedSnapshot=null,closed=false,consumed=false,tail=Promise.resolve(),pendingInsert=null,pendingWrite=null,pendingPublish=null;
 const lifetime=new AbortController();
 const active=()=>{if(closed||consumed)throw Error("article-session-closed");};
 const checked=result=>{if(result.error)throw result.error;return result.data;};
 const selectDraft=()=>readBounded(signal=>attachSignal(client.from("article_drafts").select(fields).eq("id",id).eq("user_id",userId),signal).maybeSingle(),lifetime.signal);
 const serialize=work=>{const run=tail.then(()=>{active();return work();});tail=run.catch(()=>{});return run;};
 const normalize=(value,publish=false)=>m.normalize(value,owner,{publish});
 function accept(row,expectedRevision=null,expectedSnapshot=null){
  active();
  if(!row||row.id!==id||row.user_id!==userId||!Number.isSafeInteger(row.revision)||row.revision<0)throw Error("article-draft-unavailable");
  const normalized=m.normalize({...row,cover:row.cover??null},owner);
  const snapshot=JSON.stringify(normalized);
  if(expectedRevision!==null&&(row.revision!==expectedRevision||snapshot!==expectedSnapshot))throw Error("article-draft-receipt");
  revision=row.revision;confirmedSnapshot=snapshot;
  return normalized;
 }
 async function load(){
  if(!id)return m.fromPost("","only_me",true);
  const value=accept(checked(await selectDraft()));
  pendingInsert=null;pendingWrite=null;pendingPublish=null;
  return value;
 }
 async function write(payload){
  active();
  let row,recovered=null,needsFence=false;
  if(pendingWrite){
   const existing=checked(await selectDraft());active();
   if(!existing||existing.id!==id||existing.user_id!==userId)throw Error("article-draft-conflict");
   if(existing.revision!==pendingWrite.revision){
    if(existing.revision!==pendingWrite.revision+1||JSON.stringify(normalize(existing))!==JSON.stringify(pendingWrite.payload))throw Error("article-draft-conflict");
    recovered=accept(existing);
   }else{
    if(JSON.stringify(normalize(existing))!==confirmedSnapshot)throw Error("article-draft-conflict");
    needsFence=true;
   }
   pendingWrite=null;
  }
  if(id!==null&&revision===null){
   if(draftId!==null)throw Error("article-draft-load-required");
   const existing=checked(await selectDraft());active();
   if(existing){
    if(existing.revision!==0||!pendingInsert||JSON.stringify(normalize(existing))!==JSON.stringify(pendingInsert))throw Error("article-draft-conflict");
    recovered=accept(existing);
   }
  }
  if((recovered&&JSON.stringify(recovered)===JSON.stringify(payload))||(!needsFence&&!pendingInsert&&!pendingWrite&&!pendingPublish&&confirmedSnapshot===JSON.stringify(payload))){
   pendingInsert=null;pendingWrite=null;pendingPublish=null;return id;
  }
  if(revision===null){
   if(id===null)id=crypto.randomUUID();
   pendingInsert=payload;
   row=checked(await writeBounded(signal=>attachSignal(client.from("article_drafts").insert({id,user_id:userId,...payload}).select(fields),signal).single(),lifetime.signal));
  }else{
   pendingWrite={revision,payload};
   row=checked(await writeBounded(signal=>attachSignal(client.from("article_drafts").update(payload).eq("id",id).eq("user_id",userId).eq("revision",revision).select(fields),signal).maybeSingle(),lifetime.signal));
   if(!row)throw Error("article-draft-conflict");
  }
  accept(row,pendingWrite?pendingWrite.revision+1:0,JSON.stringify(payload));pendingInsert=null;pendingWrite=null;pendingPublish=null;return id;
 }
 return Object.freeze({
  load:()=>serialize(load),
  saveDraft:value=>{const payload=normalize(value);return serialize(()=>write(payload));},
  publish:value=>{const payload=normalize(value,true);return serialize(async()=>{
   const snapshot=JSON.stringify(payload);
   if(!pendingPublish||pendingPublish.snapshot!==snapshot){
    if(revision===null||pendingInsert||pendingWrite||confirmedSnapshot!==snapshot)await write(payload);
    active();pendingPublish={revision,snapshot};
   }
   const postId=checked(await writeBounded(signal=>attachSignal(client.rpc("publish_article-draft",{p_id:id,p_revision:pendingPublish.revision}),signal),lifetime.signal));
   active();
   if(typeof postId!=="string"||postId!==id)throw Error("article-publish-response");
   consumed=true;pendingPublish=null;return postId;
  });},
  getId:()=>id,
  dispose(){closed=true;lifetime.abort();}
 });
}
function cursorMicros(value){
 if(typeof value!=="string")return null;
 const parts=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(?:Z|[+-](\d{2}):(\d{2}))$/.exec(value);
 if(!parts)return null;
 const [year,month,day,hour,minute,second]=parts.slice(1,7).map(Number);
 const leap=year%4===0&&(year%100!==0||year%400===0),days=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];
 if(year<1||month<1||month>12||day<1||day>days[month-1]||hour>23||minute>59||second>59||Number(parts[8])>23||Number(parts[9])>59)return null;
 const ms=Date.parse(parts[7]?value.replace("."+parts[7],""):value);
 return Number.isFinite(ms)?BigInt(ms)*1000n+BigInt((parts[7]||"").padEnd(6,"0")):null;
}
const cursorStamp=value=>cursorMicros(value)!==null;
async function list(client,userId,{limit=30,before=null,search="",signal}={}){
 if(typeof search!=="string"||search.length>400||Array.from(search).length>200||/\u0000|[\uD800-\uDFFF]/u.test(search))throw Error("article-list-options");
 const term=search.trim();
 if(!client||typeof userId!=="string"||!uuid.test(userId)||!Number.isInteger(limit)||limit<1||limit>50||(before!==null&&(!before||typeof before.id!=="string"||!uuid.test(before.id)||!cursorStamp(before.updated_at))))throw Error("article-list-options");
 const cursor=before?{id:before.id.toLowerCase(),updated_at:before.updated_at}:null;
 const {data,error}=await readBounded(local=>{
  let query=client.from("article_drafts").select(summaryFields).eq("user_id",userId);
  if(term)query=query.ilike("title","%"+term.replace(/[\\%_]/g,"\\$&")+"%");
  if(cursor)query=query.or("updated_at.lt."+cursor.updated_at+",and(updated_at.eq."+cursor.updated_at+",id.lt."+cursor.id+")");
  return attachSignal(query.order("updated_at",{ascending:false}).order("id",{ascending:false}).range(0,limit-1),local);
 },signal);
 if(error)throw error;
 if(!Array.isArray(data)||data.length>limit)throw Error("article-list-response");
 const seen=new Set();let prior=cursor?{id:cursor.id,stamp:cursorMicros(cursor.updated_at)}:null;
 for(const row of data){
  if(!row||typeof row.id!=="string"||!uuid.test(row.id)||seen.has(row.id.toLowerCase())||!cursorStamp(row.updated_at)||typeof row.title!=="string"||row.title.length>400||Array.from(row.title).length>200||/\u0000|[\uD800-\uDFFF]/u.test(row.title)||!["public","friends","only_me"].includes(row.visibility)||typeof row.comments_enabled!=="boolean"||!Number.isSafeInteger(row.revision)||row.revision<0)throw Error("article-list-response");
  const id=row.id.toLowerCase(),stamp=cursorMicros(row.updated_at);
  if(prior&&(stamp>prior.stamp||stamp===prior.stamp&&id>=prior.id))throw Error("article-list-response");
  seen.add(id);prior={id,stamp};
 }
 return data.map(row=>({...row,id:row.id.toLowerCase()}));
}
async function removeDraft(client,userId,draftId,revision,{signal}={}){
 if(!client||typeof userId!=="string"||!uuid.test(userId)||typeof draftId!=="string"||!uuid.test(draftId)||!Number.isSafeInteger(revision)||revision<0)throw Error("article-delete-options");
 const {data,error}=await writeBounded(local=>attachSignal(client.from("article_drafts").delete().eq("id",draftId).eq("user_id",userId).eq("revision",revision).select("id"),local).maybeSingle(),signal);
 if(error)throw error;
 if(data?.id!==draftId)throw Error("article-draft-conflict");
 return true;
}
async function loadPublished(client,postId,{signal}={}){
 const m=window.ARTICLE_MODEL;
 if(!m||!client||typeof postId!=="string"||!uuid.test(postId))throw Error("article-id");
 const id=postId.toLowerCase();
 const {data,error}=await readBounded(local=>attachSignal(client.from("articles").select("post_id,title,blocks,cover,parent:feed_posts!inner(id,author_member_id:author_member-id,visibility,comments_enabled,created_at)").eq("post_id",id),local).maybeSingle(),signal);
 if(error)throw error;
 if(!data||data.post_id!==id||data.parent?.id!==id)return null;
 const owner=data.parent.author_member_id;
 if(!m.validMember(owner))throw Error("article-owner");
 const article=m.normalize({title:data.title,blocks:data.blocks,cover:data.cover??null,visibility:data.parent.visibility,comments_enabled:data.parent.comments_enabled},String(owner),{publish:true});
 const stamp=data.parent.created_at;
 const createdAt=cursorStamp(stamp)?stamp:null;
 return {postId:id,owner:String(owner),article,createdAt};
}
function createPostConversion(client,{userId,owner}){
 const session=create(client,{userId,owner});
 return Object.freeze({
  save:({body,visibility,comments_enabled=true})=>session.saveDraft(window.ARTICLE_MODEL.fromPost(body,visibility,comments_enabled)),
  dispose:()=>session.dispose()
 });
}
async function convertPost(client,{userId,owner,body,visibility,comments_enabled=true}){
 const conversion=createPostConversion(client,{userId,owner});
 try{return await conversion.save({body,visibility,comments_enabled});}
 finally{conversion.dispose();}
}
window.ARTICLE_PERSISTENCE=Object.freeze({create,list,removeDraft,loadPublished,convertPost,createPostConversion});
})();
