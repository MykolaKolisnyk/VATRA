(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
const validId=id=>/^[1-9][0-9]{0,18}$/.test(String(id||""));
const uuidPath="[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const postPath=(path,id)=>validId(id)&&typeof path==="string"&&new RegExp("^"+id+"/posts/"+uuidPath+"[.](jpg|png|webp)$").test(path);
const albumPath=(path,id,albumId)=>typeof path==="string"&&new RegExp("^"+id+"/albums/"+albumId.toLowerCase()+"/"+uuidPath+"[.](jpg|jpeg|png|webp)$").test(path);
const node=(tag,cls,copy)=>{const el=document.createElement(tag);el.className=cls;if(copy!==undefined)el.textContent=copy;return el;};
const t=(uk,en)=>{const locale=window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk";return locale==="uk"?uk:locale==="en"?en:window.VATRA_LANGUAGE?.translate?.(uk)||uk;};
 function photoReportPayload(target,reason,details=""){
  const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
  const owner=String(target?.owner||""),viewer=String(target?.viewer||"");
  if(!validId(owner)||!validId(viewer)||owner===viewer||!reason||typeof reason!=="string"||reason.length>200)return null;
  const payload={target_vatra_id:owner,category:target.type==="album"?"specific_album":"specific_photo",reason,details:String(details).trim().slice(0,1500)};
  if(target.type==="post"&&uuid(target.postId)&&postPath(target.path,owner)){payload.post_id=target.postId;payload.photo_path=target.path;}
  else if(target.type==="album-photo"&&uuid(target.albumId)&&uuid(target.photoId)&&albumPath(target.path,owner,target.albumId)){payload.album_id=target.albumId;payload.album_photo_id=target.photoId;payload.photo_path=target.path;}
  else if(target.type==="album"&&uuid(target.albumId))payload.album_id=target.albumId;
  else return null;
  return payload;
 }

function ensureDialog(){
 let dialog=document.getElementById("profile-report-dialog");if(dialog)return dialog;
 const template=document.createElement("template");template.innerHTML="<dialog id=\"profile-report-dialog\" class=\"profile-report-dialog ui-profile-report-dialog-001\" aria-labelledby=\"profile-report-heading\">\n          <div class=\"profile-report-head ui-profile-report-head-001\">\n            <button id=\"profile-report-back\" type=\"button\" class=\"vatra-profile-report-back-001\" aria-label=\"Назад\" hidden><svg class=\"ui-profile-report-back-icon-001\" viewBox=\"0 0 24 24\" width=\"19\" height=\"19\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path class=\"ui-profile-report-back-path-001\" d=\"m14.5 5-7 7 7 7\"/></svg></button>\n            <h2 id=\"profile-report-heading\" class=\"vatra-profile-report-heading-001\" data-social-uk=\"Скарга\" data-social-en=\"Report\">Скарга</h2>\n            <button id=\"profile-report-close\" type=\"button\" class=\"vatra-profile-report-close-001\" aria-label=\"Закрити\"><svg class=\"ui-profile-report-close-icon-001\" viewBox=\"0 0 24 24\" width=\"19\" height=\"19\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" aria-hidden=\"true\"><path class=\"ui-profile-report-close-path-001\" d=\"M6 6l12 12M18 6 6 18\"/></svg></button>\n          </div>\n          <div id=\"profile-report-content\" class=\"profile-report-content ui-profile-report-content-001\" aria-live=\"polite\"></div>\n          <p id=\"profile-report-error\" class=\"vatra-profile-report-error-001\" role=\"alert\" hidden></p>\n          <div id=\"profile-report-footer\" class=\"profile-report-footer ui-profile-report-footer-001\" hidden>\n            <button id=\"profile-report-submit\" type=\"button\" class=\"vatra-profile-report-submit-001\" data-social-uk=\"Надіслати\" data-social-en=\"Submit\">Надіслати</button>\n          </div>\n        </dialog>";dialog=template.content.firstElementChild;document.body.append(dialog);return dialog;
}
let reportSession=null;
function open(client,target,{active=()=>true,previewUrl=""}={}){
 const owner=String(target?.owner||""),viewer=String(target?.viewer||"");
 if(reportSession||!client||!active()||!validId(owner)||!validId(viewer)||owner===viewer)return false;
 target=Object.freeze({...target,owner,viewer});
 if(target.type==="avatar"){if(typeof target.path!=="string"||!new RegExp("^"+owner+"/avatar/[A-Za-z0-9_-]+[.](jpe?g|png|webp)$","i").test(target.path))return false;previewUrl=client.storage.from("avatars").getPublicUrl(target.path).data?.publicUrl||"";}
 else if(target.type!=="profile"&&!photoReportPayload(target,"Spam"))return false;
 const dialog=ensureDialog();if(dialog.open)return false;
 const q=selector=>dialog.querySelector(selector),back=q("#profile-report-back"),close=q("#profile-report-close"),content=q("#profile-report-content"),error=q("#profile-report-error"),footer=q("#profile-report-footer"),submit=q("#profile-report-submit");
 q("#profile-report-heading").textContent=t("Скарга","Report");back.setAttribute("aria-label",t("Назад","Back"));close.setAttribute("aria-label",t("Закрити","Close"));submit.textContent=t("Надіслати","Submit");
 let kind=target.type==="profile"?"profile":target.type==="album"?"album":"photo",step=kind==="profile"?"kind":"category",category="",reason="",sending=false;
 const events=new AbortController(),signal=events.signal;reportSession=events;
 const current=()=>reportSession===events&&dialog.open&&!signal.aborted;
 dialog.dataset.reportDraft="";
 const base=[
  ["underage","Проблема стосується людини, молодшої за 18 років","A person under 18 is involved"],
  ["harassment","Цькування, переслідування чи жорстоке поводження","Bullying or harassment"],
  ["self_harm","Самогубство чи самоушкодження","Suicide or self-harm"],
  ["hateful","Жорстокий, ненависницький або тривожний контент","Violent, hateful or disturbing content"],
  ["regulated","Продаж або просування товарів з обмеженим доступом","Restricted goods"],
  ["adult","Контент для дорослих","Adult content"],
  ["fraud","Шахрайство або неправдива інформація","Fraud or false information"],
  ["fake","Фальшивий профіль","Fake profile"],
  ["intellectual_property","Інтелектуальна власність","Intellectual property"],
  ["other","Інше","Something else"]
 ];
 const specific={
  underage:[
   ["Погроза поширити мої оголені зображення","Threat to share my intimate images"],
   ["Схоже на сексуальну експлуатацію","Possible sexual exploitation"],
   ["Поширення оголених зображень іншої людини","Sharing someone's intimate images"],
   ["Цькування чи переслідування","Bullying or harassment"],
   ["Фізичне насильство","Physical violence"]],
  harassment:[["Цькування чи переслідування","Bullying or stalking"],["Погрози","Threats"],["Образи або приниження","Abuse or humiliation"]],
  fake:[["Видає себе за мене","Impersonates me"],["Видає себе за іншу людину","Impersonates someone else"],["Підроблена особа або організація","Fake identity or organization"]],
  fraud:[["Шахрайська схема","Scam"],["Оманлива інформація","Misleading information"],["Підозріле посилання","Suspicious link"]]
 };
 const option=(label,action)=>{
  const button=node("button","profile-report-option ui-profile-report-option-001");
  button.type="button";
  button.append(node("span","vatra-profile-report-option-label-001",label),
   node("span","vatra-profile-report-option-arrow-001","›"));
  button.addEventListener("click",action);content.append(button);
 };
 const paragraph=(value,cl="vatra-profile-report-copy-001")=>content.append(node("p",cl,value));
 const heading=value=>content.append(node("h3","vatra-profile-report-prompt-001",value));
 const message=value=>{error.textContent=value;error.hidden=!value;if(value)window.VATRA_TOAST?.show?.(value,"error");};
 const render=()=>{
  content.replaceChildren();message("");
  back.hidden=step==="kind"||step==="success";
  footer.hidden=step!=="review";
  if(step==="kind"){
   heading(t("На що ви хочете поскаржитися?","What would you like to report?"));
   paragraph(t("Якщо є безпосередня небезпека, зверніться по екстрену допомогу.","If someone is in immediate danger, contact emergency services."));
   option(t("Певна інформація про цей профіль","Something about this profile"),()=>{kind="profile";step="category";render();});
   option(t("Конкретний допис","A specific post"),()=>{kind="post";step="category";render();});
  }else if(step==="category"){
   if(kind==="photo"||kind==="album"){
    heading(kind==="album"?t("Чому ви скаржитеся на цей альбом?","Why are you reporting this album?"):t("Чому ви скаржитеся на цю фотографію?","Why are you reporting this photo?"));
    for(const [uk,en] of [
     ["Спам","Spam"],["Образи або цькування","Harassment or bullying"],
     ["Насильство чи жорстокість","Violence or gore"],
     ["Відверте зображення","Nudity or sexual content"],
     ["Порушення авторських прав","Copyright infringement"],
     ["Шахрайство чи обман","Scam or fraud"],["Інша причина","Another reason"]
    ])option(t(uk,en),()=>{category=kind==="album"?"specific_album":"specific_photo";reason=t(uk,en);step="review";render();});
   }else{
    heading(t("Чому ви скаржитеся на цей профіль?","Why are you reporting this profile?"));
    for(const [code,uk,en] of base)option(t(uk,en),()=>{category=kind==="post"?"specific_post":code;reason=t(uk,en);step="reason";render();});
   }
  }else if(step==="reason"){
   heading(t("Який із варіантів найліпше описує проблему?","Which option best describes the issue?"));
   const choices=specific[category]||[
    ["Порушення правил спільноти VATRA","Violates VATRA community rules"],
    ["Небезпечний або неприйнятний контент","Unsafe or inappropriate content"],
    ["Інша проблема","Another problem"]
   ];
   for(const [uk,en] of choices)option(t(uk,en),()=>{reason=t(uk,en);step="review";render();});
  }else if(step==="review"){
   heading(t("Ви збираєтеся надіслати скаргу","You're about to submit a report"));
   paragraph(t("Скарга надходить на перевірку. Надсилання не означає автоматичного видалення контенту.","Your report is reviewed. Submitting does not automatically remove content."));
   const group=node("div","profile-report-review ui-profile-report-review-001");
   const chosen=base.find(x=>x[0]===category);
   group.append(node("small","vatra-profile-report-category-label-001",t("Причина скарги","Report category")),
    node("strong","vatra-profile-report-category-value-001",
     category==="specific_album"?t("Альбом","Album"):category==="specific_photo"?(target.type==="avatar"?t("Фотографія профілю","Profile photo"):t("Фотографія","Photograph")):
     category==="specific_post"?t("Конкретний допис","Specific post"):chosen?t(chosen[1],chosen[2]):reason));
   if(kind==="photo"&&previewUrl){
    const preview=node("img","ui-profile-report-photo-preview-001");
    preview.alt=t("Фото, на яке надсилається скарга","Photo being reported");
    preview.src=previewUrl;
    group.append(preview);
   }
   group.append(node("small","vatra-profile-report-reason-label-001",t("Уточнення","Details")),
    node("strong","vatra-profile-report-reason-value-001",reason));
   content.append(group);
   const label=node("label","vatra-profile-report-details-label-001",t("Додаткова інформація (необов’язково)","Additional details (optional)"));
   label.setAttribute("for","profile-report-details");
   const input=node("textarea","ui-profile-report-details-001");
   input.id="profile-report-details";input.maxLength=1500;input.rows=4;
   input.placeholder=t("Опишіть, що сталося…","Describe what happened…");
   input.value=dialog.dataset.reportDraft||"";
   input.addEventListener("input",()=>{dialog.dataset.reportDraft=input.value;});
   content.append(label,input);
  }else if(step==="success"){
   heading(t("Дякуємо за скаргу","Thank you for your report"));
   paragraph(t("Скаргу надіслано для перевірки. Дякуємо, що допомагаєте підтримувати безпеку VATRA.","Your report was submitted for review. Thank you for helping keep VATRA safe."));
   const done=node("button","vatra-profile-report-done-001",t("Готово","Done"));
   done.type="button";done.addEventListener("click",()=>dialog.close());content.append(done);
  }
 };

 close.addEventListener("click",()=>{if(!sending)dialog.close();},{signal});
 dialog.addEventListener("cancel",event=>{if(sending)event.preventDefault();},{signal});
 back.addEventListener("click",()=>{if(sending)return;if(kind==="photo"||kind==="album"){if(step==="category"){dialog.close();return;}step="category";}else step=step==="review"?"reason":step==="reason"?"category":"kind";render();},{signal});
 submit.addEventListener("click",async()=>{
  if(!current()||sending||step!=="review")return;
  if(!active()){message(t("Не вдалося надіслати скаргу. Спробуйте ще раз.","Could not submit the report. Please retry."));return;}
  const details=String(dialog.dataset.reportDraft||"").trim().slice(0,1500);
  const data=target.type==="profile"?{target_vatra_id:owner,category,reason,details}:target.type==="avatar"?{target_vatra_id:owner,category:"specific_photo",reason,details,photo_path:target.path}:photoReportPayload(target,reason,details);
  if(!data)return;sending=true;submit.disabled=back.disabled=close.disabled=true;message("");
  try{const {error:failure}=await window.VATRA_COLUMN_CONTRACT.run(client,"profile_reports",fields=>client.from("profile_reports").insert(fields.payload(data)),{signal});if(!current())return;if(failure){if(failure.code==="23505"){message(t("Ви вже надсилали таку скаргу.","You've already sent this report."));return;}throw failure;}step="success";render();}
  catch(_){if(current())message(t("Не вдалося надіслати скаргу. Спробуйте ще раз.","Could not submit the report. Please retry."));}
  finally{sending=false;if(current())submit.disabled=back.disabled=close.disabled=false;}
 },{signal});
 dialog.addEventListener("close",()=>{events.abort();if(reportSession!==events)return;reportSession=null;submit.disabled=back.disabled=close.disabled=false;dialog.dataset.reportDraft="";content.replaceChildren();message("");},{once:true,signal});
 render();dialog.showModal();close.focus({preventScroll:true});return true;
}
window.VATRA_REPORT=Object.freeze({open,photoReportPayload});
})();
