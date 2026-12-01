(()=>{
"use strict";
const root=new URL("../../",document.currentScript.src);
const t=(uk,en)=>{const code=window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk";if(code==="uk")return uk;if(code==="en")return en;return window.VATRA_LANGUAGE?.translate?.(uk)||uk;};
const node=(tag,cls,copy)=>{const el=document.createElement(tag);el.className=cls;if(copy!==undefined)el.textContent=copy;return el;};
const button=(cls,copy,fn)=>{const b=node("button",cls,copy);b.type="button";b.addEventListener("click",fn);return b;};
let context=null,epoch=0,subscription=null,blockedDialog=null;
const valid=id=>/^[1-9][0-9]{0,18}$/.test(String(id||""));
const sessionUuid=value=>typeof value==="string"&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const browserRegistrations=new Map();
async function registerBrowser(client,id){
 if(!valid(id)||!client?.auth?.getSession||!window.crypto?.randomUUID)return false;
 try{
  const key="vatra-browser-device-v1:"+id;
  let browser=window.localStorage.getItem(key);
  if(!sessionUuid(browser)){browser=window.crypto.randomUUID();window.localStorage.setItem(key,browser);}
  const {data,error}=await client.auth.getSession();
  if(error||!data?.session?.access_token)return false;
  const encoded=data.session.access_token.split(".")[1];
  const sessionId=JSON.parse(window.atob(encoded.replace(/-/g,"+").replace(/_/g,"/"))).session_id;
  if(!sessionUuid(sessionId))return false;
  const marker=key+":"+sessionId+":"+browser;
  try{if(window.sessionStorage.getItem(marker)==="1")return true;}catch(_){}
  if(browserRegistrations.has(marker))return await browserRegistrations.get(marker);
  const pending=(async()=>{
   try{
    const result=await client.rpc("register_browser-session",{expected_session:sessionId,browser_key:browser});
    if(result.error||result.data!==true)return false;
    try{window.sessionStorage.setItem(marker,"1");}catch(_){}
    return true;
   }catch(_){return false;}
  })();
  browserRegistrations.set(marker,pending);
  try{return await pending;}finally{browserRegistrations.delete(marker);}
 }catch(_){return false;}
}
function clear(){epoch++;blockedDialog?.remove();blockedDialog=null;subscription?.unsubscribe?.();subscription=null;context=null;}
function session(client,id){
 if(!client||!valid(id))return Promise.resolve(false);
 id=String(id);
 if(context?.client!==client||context.id!==id){
  clear();const current={client,id,checked:false,pending:null};context=current;
  const ticket=epoch;
  if(client.auth?.onAuthStateChange){
   const {data}=client.auth.onAuthStateChange(event=>{
    if(event==="SIGNED_OUT"&&context===current&&ticket===epoch){
     if(window.VATRA_ACCOUNT_CONTEXT?.client===client&&String(window.VATRA_ACCOUNT_CONTEXT.id)===id)delete window.VATRA_ACCOUNT_CONTEXT;
     clear();
    }
   });
   subscription=data?.subscription;
  }
 }
 const current=context,ticket=epoch;
 if(current.checked)return Promise.resolve(true);
 if(current.pending)return current.pending;
 const task=Promise.resolve().then(async()=>{
  if(context!==current||ticket!==epoch)return false;
  try{
   const {data:state,error}=await window.VATRA_COLUMN_CONTRACT.run(client,"account_states",fields=>client.from("account_states").select("state,blocked_until,changed_at").eq(fields.column("vatra_id"),id).maybeSingle());
   if(context!==current||ticket!==epoch||error)return false;
   current.checked=true;
   if(state?.state==="deleted"||state?.state==="blocked"&&(!state.blocked_until||Date.parse(state.blocked_until)>Date.now())){
    showBlocked(client,state);return true;
   }
   void registerBrowser(client,id);
   return true;
  }catch(_){current.checked=false;return false;}
 }).finally(()=>{if(current.pending===task)current.pending=null;});
 current.pending=task;return task;
}
function restrictionDate(value){
 const date=new Date(value);return Number.isFinite(date.getTime())?date.toLocaleString(window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk"):null;
}
async function appendRestrictionDetails(client,state,dialog){
 if(state.state!=="blocked")return;
 let details=null;try{const {data,error}=await client.rpc("my_restriction");if(!error&&data&&typeof data==="object")details=data;}catch(_){}
 if(blockedDialog!==dialog||!dialog.isConnected)return;
 const list=node("div","ui-vatra-account-restriction-details-001");list.style.cssText="display:grid;gap:9px;width:min(100%,420px);text-align:left;margin-top:14px";
 const field=(label,value)=>{const row=node("p","vatra-service-notice-copy-001"),name=node("strong","vatra-account-restriction-label-001",label+": ");name.style.color="var(--ink,#293951)";row.append(name,document.createTextNode(String(value)));list.append(row);};
 const start=details?.blocked_at||state.changed_at,end=state.blocked_until;
 if(start)field(t("Заблоковано","Blocked on"),restrictionDate(start)||t("Невідомо","Unknown"));
 if(end&&start){const days=Math.round((Date.parse(end)-Date.parse(start))/86400000);if(days>0)field(t("Термін","Duration"),days>=36500?t("100 років","100 years"):days+" "+t("дн.","days"));}
 field(t("Розблокування","Unblocking"),end?(restrictionDate(end)||t("Невідомо","Unknown")):t("Безстроково","Indefinitely"));
 field(t("Причина","Reason"),details?.reason||t("Причину не зазначено. Зверніться до підтримки.","No reason recorded. Contact support."));
 if(details?.description)field(t("Опис порушення","Description"),details.description);
 const actions=dialog.querySelector(".ui-vatra-service-notice-actions-001,.vatra-account-blocked-support-001");
 if(actions)dialog.insertBefore(list,actions);else dialog.append(list);
}
function showBlocked(client,state){
 if(blockedDialog)return;
 const signOut=async()=>{await client.auth.signOut({scope:"local"});location.replace(root.href);};
 const description=state.state==="blocked"?t("Ваш акаунт заблоковано. Нижче наведено інформацію про обмеження.","Your account is blocked. Restriction details are shown below."):undefined;
 const service=window.VATRA_SERVICE_NOTICE?.show(state.state==="deleted"?"deleted":"blocked",{locked:true,support:true,actionLabel:t("Вийти","Sign out"),onAction:signOut,description});
 if(service){blockedDialog=service;void appendRestrictionDetails(client,state,service);return;}
 const d=node("dialog","ui-vatra-account-blocked-001");blockedDialog=d;d.append(node("h2","vatra-account-blocked-title-001",state.state==="blocked"?t("Ваш акаунт заблоковано","Your account is blocked"):t("Доступ до VATRA обмежено","Access to VATRA is restricted")),node("p","vatra-account-blocked-copy-001",description||t("Зверніться до підтримки VATRA.","Contact VATRA support.")));
 const support=node("a","vatra-account-blocked-support-001",t("Техпідтримка","Support"));support.href="mailto:vatra.support@gmail.com";d.append(support,button("vatra-account-blocked-action-001",t("Вийти","Sign out"),signOut));d.addEventListener("cancel",e=>e.preventDefault());document.body.append(d);d.showModal();void appendRestrictionDetails(client,state,d);
}
window.VATRA_REGISTER_BROWSER_SESSION=registerBrowser;
window.VATRA_ACCOUNT_SESSION=session;
window.VATRA_ACCOUNT_END=(client,id)=>{if(context?.client===client&&context.id===String(id))clear();};
if(window.VATRA_ACCOUNT_CONTEXT)void session(window.VATRA_ACCOUNT_CONTEXT.client,window.VATRA_ACCOUNT_CONTEXT.id);
})();