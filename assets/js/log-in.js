(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
window.VATRA_AUTH_ENTRY=ctx=>{
 const {q,url,translate,page,auth,replayAuthContent,busy,getMessage,captchaOptions,resetCaptcha,rememberAccount,goToFeed,clearFeedback,feedback,REMEMBERED_ACCOUNT_KEY,LOGGED_OUT_KEY}=ctx;
const loginAttempts=new WeakMap();
function cancelLoginAttempt(form){loginAttempts.get(form)?.abort();}
function beginLoginAttempt(form){
 cancelLoginAttempt(form);const attempt=new AbortController();loginAttempts.set(form,attempt);return attempt;
}
function finishLoginAttempt(form,attempt){
 if(loginAttempts.get(form)!==attempt)return false;
 loginAttempts.delete(form);return true;
}
function readRememberedAccount(){
 try{
  const item=JSON.parse(localStorage.getItem(REMEMBERED_ACCOUNT_KEY)||"null");
  if(item?.v!==1||typeof item.email!=="string"||
   !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.email)||item.email.length>254||
   typeof item.name!=="string"||item.name.length>120)return null;
  return item;
 }catch(_){return null;}
}

function clearLoginFields(){
 const form=q("#login-form");if(!form)return;
 cancelLoginAttempt(form);form.reset();
 for(const input of form.querySelectorAll("input")){
  input.value="";
  input.dispatchEvent(new Event("input",{bubbles:true}));
 }
}

async function authenticatePassword(email,password,form){
 const options=await captchaOptions(form);
 const {data,error}=await auth.auth.signInWithPassword({email,password,options});
 if(error)throw error;
 if(!data?.session||!data?.user?.email_confirmed_at){
  const confirmationError=new Error("Email not confirmed");
  confirmationError.code="email_not_confirmed";
  throw confirmationError;
 }
 rememberAccount(data.user);
 goToFeed();
}


async function showLoginRestriction(error,email,password,form,attemptSignal){
 const code=String(error?.code||""),message=String(error?.message||"").trim().toLowerCase();
 if(code!=="user_banned"&&!(code===""&&["user is banned","user is banned."].includes(message)))return false;
 const normalizedEmail=String(email||"").trim().toLowerCase();
 const stale=()=>{
  const field=form?.querySelector?.('input[type="email"]');
  return attemptSignal?.aborted||form?.isConnected===false||!!form?.closest?.("[hidden]")||!!field&&String(field.value||"").trim().toLowerCase()!==normalizedEmail;
 };
 if(stale()){password="";return true;}
 clearFeedback();
 for(const field of form?.querySelectorAll('input[type="password"]')||[]){field.value="";field.dispatchEvent(new Event("input",{bubbles:true}));}
 const tr=(uk,en)=>{const lang=window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk";return lang==="en"?en:translate(uk)};
 const make=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text!==undefined)n.textContent=text;return n};
 const proofController=new AbortController(),signal=proofController.signal,expires=Date.now()+15000;
 let result,timer,onAbort,leaving=false,revokedProof=false;
 const revokeProof=async data=>{
  if(revokedProof||data?.ok!==true||typeof data.token!=="string"||!/^[0-9a-f]{64}$/.test(data.token))return;
  revokedProof=true;
  try{await auth.functions.invoke("vatra-restriction-access",{body:{action:"revoke",token:data.token},timeout:10000});}catch(_){}
 };
 const pageHide=()=>{leaving=true;proofController.abort();};
 window.addEventListener("pagehide",pageHide,{once:true});
 attemptSignal?.addEventListener("abort",pageHide,{once:true});
 try{
  if(attemptSignal?.aborted)return true;
  const interrupted=new Promise((_,reject)=>{
   onAbort=()=>reject(Error("Restriction proof interrupted"));
   signal.addEventListener("abort",onAbort,{once:true});
   timer=setTimeout(()=>proofController.abort(),15000);
  });
  if(Date.now()>=expires){proofController.abort();await interrupted;}
  const pending=auth.functions.invoke("vatra-restriction-access",{body:{action:"prove",email:normalizedEmail,password},signal});
  password="";
  void pending.then(value=>{if(signal.aborted&&!value?.error)void revokeProof(value?.data);},()=>{});
  const {data,error}=await Promise.race([pending,interrupted]);
  if(Date.now()>=expires)proofController.abort();
  if(error||signal.aborted){if(!error)void revokeProof(data);throw error||Error("Restriction proof interrupted");}
  result=data;
 }catch(_){}
 finally{password="";clearTimeout(timer);signal.removeEventListener("abort",onAbort);window.removeEventListener("pagehide",pageHide);attemptSignal?.removeEventListener("abort",pageHide);}
 if(leaving)return true;
 const notice=result?.notice;
 const stampMicros=value=>{
  if(typeof value!=="string")return null;
  const parts=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.(\d{1,6}))?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if(!parts)return null;
  const ms=Date.parse(parts[1]?value.replace("."+parts[1],""):value);
  return Number.isFinite(ms)?BigInt(ms)*1000n+BigInt((parts[1]||"").padEnd(6,"0")):null;
 };
 const blockedAt=stampMicros(notice?.blocked_at),blockedUntil=stampMicros(notice?.blocked_until);
 const validText=value=>typeof value==="string"&&!/\u0000|[\uD800-\uDFFF]/u.test(value);
 const verified=result?.ok===true&&typeof result.token==="string"&&/^[0-9a-f]{64}$/.test(result.token)&&notice&&validText(notice.reason)&&validText(notice.description)&&blockedAt!==null&&blockedUntil!==null&&blockedUntil>blockedAt;
 if(!verified){void revokeProof(result);if(stale())return true;feedback(tr("Не вдалося увійти. Перевірте пароль або повторіть спробу пізніше.","Could not sign in. Check your password or try again later."),"error");return true}
 let token=result.token;result=null;
 const request=async(action,statement,signal)=>{
  if(!token||signal?.aborted)return {ok:false};
  const {data,error}=await auth.functions.invoke("vatra-restriction-access",{body:{action,token,...(typeof statement==="string"?{statement}:{})},...(signal?{signal}:{timeout:10000})});
  if(error)throw error;return data;
 };
 if(stale()){void request("revoke").catch(()=>{});token="";return true;}
 let panel;
 try{panel=window.VATRA_SERVICE_NOTICE?.show("blocked",{locked:true,support:false,
  description:tr("Доступ до Вашого акаунта обмежено адміністрацією VATRA.","VATRA administration has restricted access to your account."),
  actionLabel:tr("Вийти","Sign out"),onAction:()=>{if(panel?.open)panel.close();}});}catch(_){}
 if(!panel){void request("revoke").catch(()=>{});token="";if(!stale())feedback(tr("Не вдалося увійти. Перевірте пароль або повторіть спробу пізніше.","Could not sign in. Check your password or try again later."),"error");return true;}
 const box=make("section","ui-vatra-login-restriction-001"),actions=panel.querySelector(".ui-vatra-service-notice-actions-001");
 const details=make("div","ui-vatra-login-restriction-details-001");
 const host=make("div","ui-vatra-login-restriction-appeal-host-001");host.hidden=true;
 const date=value=>new Date(Number(value/1000n)).toLocaleString(window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk");
 const privateRows=[];
 const row=(label,value)=>{const item=make("div","ui-vatra-login-restriction-field-001"),copy=make("p","vatra-login-restriction-value-001",String(value));item.append(make("strong","vatra-login-restriction-label-001",label),copy);details.append(item);privateRows.push(copy);return copy;};
 const minutes=Number((blockedUntil-blockedAt+59999999n)/60000000n);
 const permanent=minutes>=36500*24*60;
 const durationText=m=>[Math.floor(m/1440)?Math.floor(m/1440)+" "+tr("дн.","d"):"",Math.floor(m%1440/60)?Math.floor(m%1440/60)+" "+tr("год.","h"):"",m%60?m%60+" "+tr("хв.","min"):""].filter(Boolean).join(" ")||tr("Менше хвилини","Less than a minute");
 const duration=durationText(minutes);
 row(tr("Причина","Reason"),notice.reason);row(tr("Опис порушення","Description"),notice.description);
 row(tr("Дата блокування","Blocked on"),date(blockedAt));
 row(tr("Термін блокування","Duration"),permanent?tr("Назавжди","Permanently"):duration);
 if(!permanent)row(tr("Дата розблокування","Blocked until"),date(blockedUntil));
 let appealView=null,appealDraft="",appealTicket=null,appealReconcile=false,appealGeneration=0;
 const appeal=make("button","vatra-service-notice-action-001",tr("Оскаржити блокування","Appeal restriction"));appeal.type="button";
 const appealStatus=make("p","vatra-login-restriction-value-001");appealStatus.hidden=true;appealStatus.setAttribute("role","status");
 appeal.addEventListener("click",()=>{
  if(!token||appealView)return;
  const generation=++appealGeneration;
  const active=()=>!!token&&generation===appealGeneration;
  const scopedRequest=async(action,statement,signal)=>{if(!active())return {ok:false};const result=await request(action,statement,signal);return active()?result:{ok:false};};
  appealStatus.hidden=true;appealStatus.textContent="";
  details.hidden=true;host.hidden=false;
  try{
   const mounted=window.VATRA_RESTRICTION_APPEAL?.mount?.(host,{read:({signal}={})=>scopedRequest("read",undefined,signal),submit:({statement,signal})=>scopedRequest("submit",statement,signal),attachments:false},{initialDraft:appealDraft,initialTicket:appealTicket,initialReconcile:appealReconcile,focusOnMount:true,onBack:(retained,ticket,uncertain)=>{if(!active())return;appealGeneration++;appealDraft=typeof retained==="string"?retained:"";appealTicket=ticket??null;appealReconcile=uncertain===true;appealView=null;host.hidden=true;details.hidden=false;appeal.focus()}});
   if(typeof mounted?.destroy!=="function")throw Error("Appeal unavailable");
   appealView=mounted;appealDraft="";appealTicket=null;appealReconcile=false;
  }catch(_){
   appealGeneration++;appealView=null;host.replaceChildren();host.hidden=true;details.hidden=false;
   appealStatus.textContent=tr("Не вдалося виконати дію. Спробуйте ще раз.","Unable to complete the action. Please try again.");appealStatus.hidden=false;appeal.focus();
  }
 });
 details.append(appeal,appealStatus);box.append(details,host);
 if(actions)panel.insertBefore(box,actions);else panel.append(box);
 const onPageHide=()=>{dispose();if(panel.open)panel.close();};
 const dispose=()=>{appealGeneration++;window.removeEventListener("pagehide",onPageHide);if(token){void request("revoke").catch(()=>{});token="";}appealView?.destroy();appealView=null;appealDraft="";appealTicket=null;appealReconcile=false;for(const row of privateRows)row.textContent="";privateRows.length=0;host.replaceChildren();details.replaceChildren();};
 panel.addEventListener("close",dispose,{once:true});
 window.addEventListener("pagehide",onPageHide,{once:true});
 return true;
}
function wireSavedAccountTooltip(button){
 if(!button)return;
 const tip=document.createElement("span");
 tip.id="vatra-saved-account-tooltip";
 tip.className="vatra-saved-tooltip vatra-home-saved-tooltip-001";
 tip.setAttribute("role","tooltip");
 tip.hidden=true;
 document.body.append(tip);
 let suppressRestore=false;
 const hide=()=>{tip.classList.remove("is-visible");tip.hidden=true;};


 const suppress=()=>{suppressRestore=true;hide();};
 const position=()=>{
  if(tip.hidden)return;
  const buttonBox=button.getBoundingClientRect();
  const view=window.visualViewport;
  const leftBound=(view?.offsetLeft||0)+12;
  const topBound=(view?.offsetTop||0)+12;
  const rightBound=(view?.offsetLeft||0)+(view?.width||innerWidth)-12;
  const bottomBound=(view?.offsetTop||0)+(view?.height||innerHeight)-12;
  if(buttonBox.bottom<topBound||buttonBox.top>bottomBound){hide();return;}
  const width=tip.offsetWidth,height=tip.offsetHeight;
  const left=Math.max(leftBound,Math.min(buttonBox.left+buttonBox.width/2-width/2,rightBound-width));
  const below=buttonBox.bottom+10;
  const above=buttonBox.top-height-10;
  const top=below+height<=bottomBound?below:above>=topBound?above:
   Math.max(topBound,Math.min(below,bottomBound-height));
  tip.style.left=Math.round(left)+"px";
  tip.style.top=Math.round(top)+"px";
 };
 const reveal=event=>{
  if(suppressRestore||event?.pointerType==="touch"||
   document.querySelector("#saved-account-remove-dialog")?.open)return;
  tip.textContent=button.getAttribute("data-vatra-tooltip")||button.getAttribute("aria-label")||"";
  if(!tip.textContent)return;
  tip.hidden=false;
  position();
  requestAnimationFrame(()=>{if(!tip.hidden)tip.classList.add("is-visible");});
 };
 button.addEventListener("pointerenter",reveal);
 button.addEventListener("pointermove",event=>{

  if(suppressRestore&&event.isTrusted&&event.pointerType!=="touch"&&
   (event.movementX||event.movementY)){
   suppressRestore=false;
   reveal(event);
  }
 });
 button.addEventListener("pointerleave",hide);
 button.addEventListener("focus",event=>{
  if(button.matches(":focus-visible"))reveal(event);
 });
 button.addEventListener("blur",()=>{
  hide();
  if(!document.querySelector("#saved-account-remove-dialog")?.open)
   suppressRestore=false;
 });
 button.addEventListener("click",suppress);
 window.addEventListener("resize",position,{passive:true});
 window.addEventListener("scroll",position,{passive:true,capture:true});
 document.addEventListener("scroll",position,{passive:true,capture:true});
 window.visualViewport?.addEventListener("resize",position,{passive:true});
 window.visualViewport?.addEventListener("scroll",position,{passive:true});
 document.addEventListener("keydown",event=>{if(event.key==="Escape")hide();});
 return {suppress,hide};
}
function wireRememberedAccount(){
 const remembered=readRememberedAccount();
 const panel=q("#saved-account-panel"),standard=q("#standard-login-panel"),back=q("#saved-switch-back");
 const overview=q("#saved-account-overview"),savedForm=q("#saved-login-form"),content=q("#saved-account-content");
 const returnButton=q("#saved-account-return");
 if(!panel||!standard||!back||!overview||!savedForm||!content||!returnButton)return;
 let signedOut=false;
 try{signedOut=sessionStorage.getItem(LOGGED_OUT_KEY)==="1";sessionStorage.removeItem(LOGGED_OUT_KEY);}catch(_){}
 if(signedOut)clearLoginFields();
 if(!remembered)return;
 const name=q("#saved-account-title"),email=q("#saved-account-email"),initials=q("#saved-account-initials");
 name.textContent=remembered.name;email.textContent=remembered.email;
 const removeButton=q("#saved-account-remove");
 let removeTooltip=null;
 if(removeButton){
  const label=translate("Вилучити збережений акаунт");
  removeButton.setAttribute("aria-label",label);
  removeButton.setAttribute("data-vatra-tooltip",label);
  removeTooltip=wireSavedAccountTooltip(removeButton);
 }
 const parts=remembered.name.split(/\s+/).filter(Boolean);
 initials.textContent=parts.length>1?(parts[0][0]+parts[parts.length-1][0]).toLocaleUpperCase():remembered.name.slice(0,1).toLocaleUpperCase();
 window.VATRA_AVATAR?.applyRemembered(q(".saved-account-avatar"),remembered.email);
 const password=q("#saved-password");
 const clearSaved=()=>{
  cancelLoginAttempt(savedForm);savedForm.reset();password.value="";password.dispatchEvent(new Event("input",{bubbles:true}));
 };

 const revealSavedContents=()=>{
  content.classList.remove("is-revealing");
  void content.offsetWidth;
  content.classList.add("is-revealing");
 };
 const showSaved=()=>{
  cancelLoginAttempt(q("#login-form"));clearSaved();savedForm.hidden=true;overview.hidden=false;returnButton.hidden=true;
  standard.hidden=true;back.hidden=true;panel.hidden=false;
  document.body.dataset.savedLogin="overview";
  revealSavedContents();
 };
 const showOther=()=>{
  clearSaved();clearLoginFields();
  standard.hidden=false;panel.hidden=true;back.hidden=false;
  document.body.dataset.savedLogin="other";
  q("#email")?.focus({preventScroll:true});
 };
 q("#saved-account-continue")?.addEventListener("click",()=>{
  overview.hidden=true;savedForm.hidden=false;returnButton.hidden=false;
  document.body.dataset.savedLogin="password";
  revealSavedContents();
  password.focus({preventScroll:true});
 });
 q("#saved-account-return")?.addEventListener("click",showSaved);
 q("#saved-account-other")?.addEventListener("click",showOther);
 back.addEventListener("click",showSaved);
 const dialog=q("#saved-account-remove-dialog");
 removeButton?.addEventListener("click",()=>{
  removeTooltip?.suppress();
  dialog?.showModal?.();
 });

 dialog?.addEventListener("close",()=>removeTooltip?.suppress());
 q("#saved-remove-cancel")?.addEventListener("click",()=>{
  removeTooltip?.suppress();
  dialog?.close();
 });
 q("#saved-remove-confirm")?.addEventListener("click",()=>{
  try{localStorage.removeItem(REMEMBERED_ACCOUNT_KEY);}catch(_){}
  dialog?.close();clearSaved();clearLoginFields();
  back.hidden=true;panel.hidden=true;standard.hidden=false;
  delete document.body.dataset.savedLogin;
  q("#email")?.focus({preventScroll:true});
 });
 savedForm.addEventListener("submit",async event=>{
  event.preventDefault();
  let submittedPassword=password.value;
  if(!submittedPassword){feedback("Введіть пароль.","error");return;}
  const attempt=beginLoginAttempt(savedForm);busy(savedForm,true);
  try{await authenticatePassword(remembered.email,submittedPassword,savedForm);}
  catch(error){
   if(attempt.signal.aborted||await showLoginRestriction(error,remembered.email,submittedPassword,savedForm,attempt.signal))return;
   const code=String(error?.code||"");
   const detail=String(error?.message||"").toLowerCase();
   const invalidPassword=code==="invalid_credentials"||detail.includes("invalid login credentials");
   feedback(invalidPassword?"Не вдалося увійти. Перевірте пароль.":getMessage(error),"error");
  }
  finally{submittedPassword="";if(finishLoginAttempt(savedForm,attempt)){resetCaptcha(savedForm);busy(savedForm,false);}}
 });
 showSaved();
}
function wireLogin(){
 const form=q("#login-form");
 if(!form)return;

 window.addEventListener("pagehide",()=>{
  for(const id of ["#password","#saved-password"]){
   const input=q(id);if(input)input.value="";
  }
 },{once:true});
 q("#email")?.addEventListener("input",()=>cancelLoginAttempt(form));
 form.addEventListener("submit",async e=>{
  e.preventDefault();clearFeedback();
  const email=q("#email").value.trim().toLowerCase(),password=q("#password").value;
  if(!email||!password){feedback("Введіть пошту та пароль.","error");return;}
  const attempt=beginLoginAttempt(form);busy(form,true);
  try{
   await authenticatePassword(email,password,form);
  }catch(error){if(!attempt.signal.aborted&&!await showLoginRestriction(error,email,password,form,attempt.signal))feedback(getMessage(error),"error");}finally{if(finishLoginAttempt(form,attempt)){resetCaptcha(form);busy(form,false);}}
 });
}

 return {wireLogin,wireRememberedAccount};
};
})();
