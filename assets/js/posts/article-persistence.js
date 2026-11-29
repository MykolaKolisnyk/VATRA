(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const fields="id,user_id,title,blocks,visibility,comments_enabled,revision,updated_at";
const summaryFields="id,title,visibility,comments_enabled,revision,updated_at";
function create(client,{userId,owner,draftId=null}){
 const m=window.VATRA_ARTICLE_MODEL;
 if(!m||!client||!uuid.test(userId)||!/^[1-9][0-9]{0,18}$/.test(String(owner))||(draftId!==null&&!uuid.test(draftId)))throw Error("article-session");
 let id=draftId,revision=null,closed=false,consumed=false,tail=Promise.resolve();
 const active=()=>{if(closed||consumed)throw Error("article-session-closed");};
 const checked=result=>{if(result.error)throw result.error;return result.data;};
 const selectDraft=()=>client.from("article_drafts").select(fields).eq("id",id).eq("user_id",userId).maybeSingle();
 const serialize=work=>{const run=tail.then(()=>{active();return work();});tail=run.catch(()=>{});return run;};
 const normalize=(value,publish=false)=>{
  const data=m.normalize(value,owner,{publish});
  if(data.cover||data.blocks.some(b=>b.type==="media"))throw Error("article-media-unavailable");
  const {cover,...payload}=data;return payload;
 };
 function accept(row){
  active();
  if(!row||row.id!==id||row.user_id!==userId||!Number.isSafeInteger(row.revision)||row.revision<0)throw Error("article-draft-unavailable");
  revision=row.revision;
  return m.normalize({...row,cover:null},owner);
 }
 async function load(){
  if(!id)return m.fromPost("","only_me",true);
  return accept(checked(await selectDraft()));
 }
 async function write(payload){
  active();
  let row;
  if(id===null){
   id=crypto.randomUUID();
   const result=await client.from("article_drafts").insert({id,user_id:userId,...payload}).select(fields).single();
   if(result.error){id=null;throw result.error;}
   row=checked(result);
  }else{
   if(revision===null)throw Error("article-draft-load-required");
   row=checked(await client.from("article_drafts").update(payload).eq("id",id).eq("user_id",userId).eq("revision",revision).select(fields).maybeSingle());
   if(!row)throw Error("article-draft-conflict");
  }
  accept(row);return id;
 }
 return Object.freeze({
  load:()=>serialize(load),
  saveDraft:value=>{const payload=normalize(value);return serialize(()=>write(payload));},
  publish:value=>{const payload=normalize(value,true);return serialize(async()=>{
   await write(payload);active();
   const postId=checked(await client.rpc("vatra_publish_article_draft",{p_id:id,p_revision:revision}));
   if(!uuid.test(postId))throw Error("article-publish-response");
   consumed=true;return postId;
  });},
  getId:()=>id,
  dispose(){closed=true;}
 });
}
async function list(client,userId,{limit=30,offset=0}={}){
 if(!client||!uuid.test(userId)||!Number.isInteger(limit)||limit<1||limit>50||!Number.isInteger(offset)||offset<0||offset>10000)throw Error("article-list-options");
 const {data,error}=await client.from("article_drafts").select(summaryFields).eq("user_id",userId).order("updated_at",{ascending:false}).order("id",{ascending:false}).range(offset,offset+limit-1);
 if(error)throw error;return data||[];
}
window.VATRA_ARTICLE_PERSISTENCE=Object.freeze({create,list});
})();
