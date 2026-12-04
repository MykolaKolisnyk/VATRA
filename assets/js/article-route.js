(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED!==true)return;
const root=new URL("./",location.href),app=document.querySelector("#vatra-article-app"),status=document.querySelector("#vatra-article-status"),home=document.querySelector("#vatra-article-home");
const project="https://cxrcycxrlkufozomsxcs.supabase.co",key="sb_publishable_oKypZDxi8PP1oxSylfh5wQ_H6HxeM-i";
const words={uk:["До стрічки","Завантаження…","Статті недоступні. Спробуйте пізніше."],en:["Back to feed","Loading…","Articles unavailable. Try again later."],pl:["Wróć do aktualności","Wczytywanie…","Artykuły niedostępne. Spróbuj później."],de:["Zum Feed","Wird geladen…","Artikel nicht verfügbar. Versuche es später erneut."],fr:["Retour au fil","Chargement…","Articles indisponibles. Réessayez plus tard."],it:["Torna al feed","Caricamento…","Articoli non disponibili. Riprova più tardi."],ka:["არხზე დაბრუნება","იტვირთება…","სტატიები მიუწვდომელია. მოგვიანებით სცადეთ."],bg:["Към емисията","Зареждане…","Статиите не са достъпни. Опитайте по-късно."]};
let dispose=null,subscription=null,closed=false,client=null;
const lifetime=new AbortController();
function validMember(value){
 if(typeof value!=="string"&&!Number.isSafeInteger(value))return false;
 const id=String(value);return /^[1-9][0-9]{0,18}$/.test(id)&&(id.length<19||id<="9223372036854775807");
}
function deadline(start,ms=15000,controller=null,parent=null){
 let timer,onAbort;const expires=Date.now()+ms,signal=lifetime.signal;
 const expire=()=>{controller?.abort();throw Error("Article request timed out");};
 const check=()=>{if(signal.aborted||parent?.aborted){controller?.abort();throw Error("Article route closed");}if(Date.now()>=expires)expire();};
 const interrupted=new Promise((_,reject)=>{
  onAbort=()=>{reject(Error("Article route closed"));controller?.abort();};
  signal.addEventListener("abort",onAbort,{once:true});
  parent?.addEventListener("abort",onAbort,{once:true});
  if(signal.aborted||parent?.aborted)onAbort();
  else timer=setTimeout(()=>{reject(Error("Article request timed out"));controller?.abort();},ms);
 });
 const operation=Promise.resolve().then(()=>{check();return start();});
 return Promise.race([operation,interrupted]).then(value=>{check();return value;}).finally(()=>{clearTimeout(timer);signal.removeEventListener("abort",onAbort);parent?.removeEventListener("abort",onAbort);});
}
function accountRead(build){
 const controller=new AbortController();
 return deadline(()=>{const query=build();return (typeof query?.abortSignal==="function"?query.abortSignal(controller.signal):query).maybeSingle();},15000,controller);
}
function cleanup(){if(closed)return;closed=true;lifetime.abort();const destroy=dispose,sub=subscription;dispose=subscription=null;try{destroy?.();}catch(_){}try{sub?.unsubscribe?.();}catch(_){}}
window.addEventListener("pagehide",cleanup,{once:true});
window.addEventListener("pageshow",event=>{if(event.persisted)location.reload();});
async function init(){
 await deadline(()=>window.VATRA_LANGUAGE?.ready,5000).catch(()=>{});
 if(closed)return;
 const t=words[window.VATRA_LANGUAGE?.locale||document.documentElement.lang]||words.uk;home.textContent=t[0];status.textContent=t[1];
 try{
  if(!window.supabase?.createClient||!window.VATRA_FEATURES?.load)throw Error("Article dependencies unavailable");
  const params=new URL(location.href).searchParams;
  const ids=params.getAll("id"),drafts=params.getAll("draft"),comments=params.getAll("comment"),uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  if(ids.length+drafts.length>1||comments.length>1||comments.length&&ids.length!==1||[...ids,...drafts,...comments].some(id=>!uuid.test(id)))throw Error("Invalid article route");
  const readable=ids.length===1;
  if(window.VATRA_FEATURES.articleStorage?.()!==true||!readable&&window.VATRA_FEATURES.articleWrite?.()!==true)throw Error("Article release unavailable");
  client=window.supabase.createClient(project,key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,flowType:"pkce"}});
  const {data,error}=await deadline(()=>client.auth.getUser());if(closed)return;
  if(error){if(error.name==="AuthSessionMissingError"||["session_expired","session_not_found","refresh_token_not_found","user_not_found"].includes(error.code)){location.replace(root.href);return;}throw error;}
  if(!data?.user?.id||!data.user.email_confirmed_at){location.replace(root.href);return;}
  const userId=data.user.id;
  const created=client.auth.onAuthStateChange?.((event,session)=>{if(event==="SIGNED_OUT"||session?.user?.id&&session.user.id!==userId){cleanup();app.replaceChildren();location.replace(root.href);}})?.data?.subscription;
  if(closed){created?.unsubscribe?.();return;}subscription=created;
  const account=await accountRead(()=>client.from("accounts").select("member_id").eq("user_id",userId));
  if(closed)return;
  if(account.error||!validMember(account.data?.member_id))throw Error("Article account unavailable");
  const owner=String(account.data.member_id);
  const state=await accountRead(()=>client.from("account_states").select("state,blocked_until").eq("member_id",owner));
  if(closed)return;
  if(state.error||state.data?.state==="deleted"||state.data?.state==="blocked"&&(!state.data.blocked_until||!Number.isFinite(Date.parse(state.data.blocked_until))||Date.parse(state.data.blocked_until)>Date.now()))throw Error("Article account restricted");
  const module=await deadline(()=>window.VATRA_FEATURES.load("article"),45000);if(closed)return;
  const mountComments=async(panel,postId,{owner:author,article,signal})=>{
   if(closed||signal?.aborted||!panel.isConnected)return ()=>{};
   const interactions=await deadline(()=>window.VATRA_FEATURES.load("article-comments"),45000,null,signal);
   if(closed||signal?.aborted||!panel.isConnected)return ()=>{};
   if(article.comments_enabled!==true)throw Error("Article comments disabled");
   const destroy=interactions.mount(client,{id:postId,kind:"person",author_vatra_id:author,article:{title:article.title},comments_enabled:true},panel,{ownId:owner,userId,inlineComments:true,commentsOnly:true});
   if(typeof destroy!=="function")throw Error("Article comments unavailable");
   return destroy;
  };
  const onDraftChange=id=>{
   if(closed||readable)return;
   const url=new URL(location.href);url.searchParams.delete("id");url.searchParams.delete("comment");
   if(id===null)url.searchParams.delete("draft");
   else if(typeof id==="string"&&uuid.test(id))url.searchParams.set("draft",id.toLowerCase());
   else return;
   if(url.href!==location.href)try{window.history.replaceState(window.history.state,"",url.href);}catch(_){}
  };
  dispose=module.mountRoute(app,{client,userId,owner,root:root.href,url:location.href,mountComments,onDraftChange,onPublished:id=>location.assign(window.ARTICLE_MODEL.permalink(id,root.href))});
  status.hidden=true;
 }catch(_){if(!closed){cleanup();app.replaceChildren();status.textContent=t[2];status.hidden=false;}}
}
void init();
})();
