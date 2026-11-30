(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
window.VATRA_AUTH_ENTRY=ctx=>{
 const {q,url,translate,page,auth,replayAuthContent,busy,getMessage,captchaOptions,resetCaptcha,rememberAccount,goToFeed,clearFeedback,feedback,REMEMBERED_ACCOUNT_KEY,LOGGED_OUT_KEY}=ctx;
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
 form.reset();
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


function showLoginRestriction(error,email,form){
 const code=String(error?.code||""),message=String(error?.message||"").trim().toLowerCase();
 if(code!=="user_banned"&&!(code===""&&["user is banned","user is banned."].includes(message)))return false;
 clearFeedback();
 for(const field of form?.querySelectorAll('input[type="password"]')||[]){field.value="";field.dispatchEvent(new Event("input",{bubbles:true}));}
 const tr=(uk,en)=>{const lang=window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk";return lang==="en"?en:translate(uk)};
 const make=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text!==undefined)n.textContent=text;return n};
 const address=String(email||"").trim().toLowerCase(),state={sentAt:0,status:"",notice:null,busy:false};
 const open=()=>{
  const panel=window.VATRA_SERVICE_NOTICE?.show("blocked",{locked:true,support:true,
   description:tr("Вхід до акаунта заблоковано адміністрацією VATRA. Підтвердьте свою електронну пошту, щоб переглянути причину та термін блокування.","Your account has been blocked by VATRA. Confirm your email to view the reason and duration."),
   actionLabel:tr("Повернутися до входу","Return to sign in"),onAction:()=>{if(panel?.open)panel.close();}});
  if(!panel){feedback(tr("Акаунт заблоковано. Зверніться до техпідтримки VATRA.","Account blocked. Contact VATRA support."),"error");return;}
  if(panel.querySelector(".ui-vatra-login-restriction-001"))return;
  const box=make("section","ui-vatra-login-restriction-001"),actions=panel.querySelector(".ui-vatra-service-notice-actions-001");
  if(state.notice){
   const title=make("h3","vatra-login-restriction-title-001",tr("Інформація про блокування","Restriction details"));box.append(title);
   const date=v=>{const d=new Date(v);return Number.isFinite(d.getTime())?d.toLocaleString(window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk"):tr("Невідомо","Unknown")};
   const row=(label,value)=>{const item=make("div","ui-vatra-login-restriction-field-001");item.append(make("strong","vatra-login-restriction-label-001",label),make("p","vatra-login-restriction-value-001",String(value)));box.append(item)};
   row(tr("Дата блокування","Blocked on"),date(state.notice.blocked_at));
   const days=Math.round((Date.parse(state.notice.blocked_until)-Date.parse(state.notice.blocked_at))/86400000);
   if(days>0)row(tr("Термін блокування","Duration"),days>=36500?tr("100 років","100 years"):days+" "+tr("дн.","days"));
   row(tr("Дата розблокування","Blocked until"),date(state.notice.blocked_until));
   row(tr("Причина","Reason"),state.notice.reason);row(tr("Опис порушення","Description"),state.notice.description);
  }else{
   const status=make("p","vatra-login-restriction-status-001",state.status);status.setAttribute("role","status");
   const send=make("button","vatra-service-notice-action-001",state.sentAt?tr("Надіслати код повторно","Send another code"):tr("Отримати код на пошту","Get email code"));send.type="button";
   const ready=()=>{const left=Math.max(0,Math.ceil((state.sentAt+60000-Date.now())/1000));send.disabled=state.busy||left>0;send.textContent=left?tr("Повторне надсилання через ","Resend in ")+left+" "+tr("с","s"):state.sentAt?tr("Надіслати код повторно","Send another code"):tr("Отримати код на пошту","Get email code")};
   if(!address||!form){send.disabled=true;}else{
    ready();const ticker=setInterval(()=>{if(!panel.isConnected||!panel.open){clearInterval(ticker);return}ready()},1000);
    send.addEventListener("click",async()=>{
     if(state.busy||send.disabled)return;state.busy=true;
     // Turnstile is a separate overlay; close the top-layer service dialog first.
     panel.close();panel.remove();busy(form,true);
     try{
      const captcha=await captchaOptions(form);
      const {error}=await auth.auth.resetPasswordForEmail(address,{redirectTo:new URL("reset",location.href).href,...captcha});
      if(error)throw error;
      state.sentAt=Date.now();state.status=tr("Введіть код з останнього листа VATRA для відновлення доступу. Перевірте також папку «Спам». Пароль не змінюється.","Enter the code from the latest VATRA recovery email. Check spam as well. Your password will not be changed.");
     }catch(err){state.status=tr("Не вдалося надіслати код. Повторіть спробу пізніше або зверніться до техпідтримки.","Could not send the code. Try again later or contact support.");}
     finally{resetCaptcha(form);busy(form,false);state.busy=false;open();}
    });
   }
   box.append(send);
   if(state.sentAt){
    const proof=make("form","ui-vatra-login-restriction-proof-001"),label=make("label","vatra-login-restriction-label-001",tr("Код із листа","Email code"));
    const input=make("input","control vatra-login-restriction-code-001");input.type="text";input.inputMode="numeric";input.autocomplete="one-time-code";input.maxLength=10;input.required=true;input.id="vatra-restriction-email-code";label.htmlFor=input.id;
    const verify=make("button","vatra-service-notice-action-001",tr("Переглянути причину блокування","View restriction details"));verify.type="submit";
    proof.append(label,input,verify);box.append(proof);
    proof.addEventListener("submit",async event=>{
     event.preventDefault();if(state.busy)return;
     const value=input.value.trim();input.value="";
     if(!/^[0-9]{6,10}$/.test(value)){status.textContent=tr("Введіть код із листа (6–10 цифр).","Enter the 6–10 digit email code.");return}
     state.busy=true;verify.disabled=true;send.disabled=true;status.textContent=tr("Перевіряємо код…","Checking code…");
     try{
      const {data,error}=await auth.functions.invoke("vatra-restriction-notice",{body:{email:address,code:value}});
      if(!panel.isConnected||!panel.open)return;
      if(error||data?.ok!==true||!data.notice){status.textContent=tr("Код неправильний, прострочений або ліміт спроб вичерпано. Спробуйте пізніше чи зверніться до підтримки.","The code is incorrect, expired, or the attempt limit was reached. Try again later or contact support.");return}
      state.notice=data.notice;panel.close();panel.remove();open();
     }catch(_){status.textContent=tr("Не вдалося перевірити код. Спробуйте пізніше.","Could not verify the code. Try again later.")}
     finally{state.busy=false;verify.disabled=false;ready();}
    });
   }
   box.append(status);
  }
  if(actions)panel.insertBefore(box,actions);else panel.append(box);
 };
 open();return true;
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
  savedForm.reset();password.value="";password.dispatchEvent(new Event("input",{bubbles:true}));
 };

 const revealSavedContents=()=>{
  content.classList.remove("is-revealing");
  void content.offsetWidth;
  content.classList.add("is-revealing");
 };
 const showSaved=()=>{
  clearSaved();savedForm.hidden=true;overview.hidden=false;returnButton.hidden=true;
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
  if(!password.value){feedback("Введіть пароль.","error");return;}
  busy(savedForm,true);
  try{await authenticatePassword(remembered.email,password.value,savedForm);}
  catch(error){
   if(showLoginRestriction(error,remembered.email,savedForm))return;
   const code=String(error?.code||"");
   const detail=String(error?.message||"").toLowerCase();
   const invalidPassword=code==="invalid_credentials"||detail.includes("invalid login credentials");
   feedback(invalidPassword?"Не вдалося увійти. Перевірте пароль.":getMessage(error),"error");
  }
  finally{resetCaptcha(savedForm);busy(savedForm,false);}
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
 form.addEventListener("submit",async e=>{
  e.preventDefault();clearFeedback();
  const email=q("#email").value.trim().toLowerCase(),password=q("#password").value;
  if(!email||!password){feedback("Введіть пошту та пароль.","error");return;}
  busy(form,true);
  try{
   await authenticatePassword(email,password,form);
  }catch(error){if(!showLoginRestriction(error,email,form))feedback(getMessage(error),"error");}finally{resetCaptcha(form);busy(form,false);}
 });
}

 return {wireLogin,wireRememberedAccount};
};
})();
