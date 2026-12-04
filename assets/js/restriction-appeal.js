(()=>{
"use strict";
const tr=(uk,en)=>window.VATRA_LANGUAGE?.locale==="en"?en:(window.VATRA_LANGUAGE?.translate?.(uk)||uk);
const words=()=>({
 heading:tr("Оскарження блокування акаунта","Appeal account restriction"),
 description:tr("Опишіть, чому Ви вважаєте блокування помилковим.","Explain why you believe the restriction is incorrect."),
 label:tr("Опишіть свою ситуацію","Describe your situation"),
 placeholder:tr("Чому Ви вважаєте блокування помилковим?","Why do you believe the restriction is incorrect?"),
 attachment:tr("Додати скриншот або доказ","Add a screenshot or evidence"),
 attachmentError:tr("Додайте до 3 зображень JPEG, PNG або WEBP, кожне до 5 МБ.","Add up to 3 JPEG, PNG or WEBP images, each up to 5 MB."),
 submit:tr("Надіслати звернення","Submit appeal"),
 back:tr("Назад","Back"),
 loading:tr("Завантаження…","Loading…"),
 sending:tr("Надсилання…","Sending…"),
 invalid:tr("Введіть від 20 до 3000 символів.","Enter 20–3000 characters."),
 failure:tr("Не вдалося виконати дію. Спробуйте ще раз.","Unable to complete the action. Please try again."),
 offline:tr("Немає підключення до інтернету.","No internet connection."),
 retry:tr("Повторити спробу","Try again"),
 pending:tr("Звернення на розгляді","Appeal under review"),
 resolved:tr("Звернення розглянуто","Appeal reviewed"),
 rejected:tr("Оскарження відхилено","Appeal declined"),
 reply:tr("Відповідь адміністрації","Administration response"),
 refresh:tr("Оновити статус","Refresh status"),
 statement:tr("Ваше звернення","Your appeal")
});
const dateWords={
 uk:["Надіслано","Розглянуто"],en:["Submitted","Reviewed"],pl:["Wysłano","Rozpatrzono"],de:["Eingereicht","Geprüft"],fr:["Envoyé","Examiné"],it:["Inviato","Esaminato"],ka:["გაგზავნილია","განხილულია"],bg:["Изпратено","Разгледано"]
};
const checkedWords={uk:"Остання перевірка",en:"Last checked",pl:"Ostatnie sprawdzenie",de:"Zuletzt geprüft",fr:"Dernière vérification",it:"Ultimo controllo",ka:"ბოლო შემოწმება",bg:"Последна проверка"};
const clearEvidenceWords={uk:"Очистити вибрані файли",en:"Clear selected files",pl:"Wyczyść wybrane pliki",de:"Ausgewählte Dateien entfernen",fr:"Effacer les fichiers sélectionnés",it:"Rimuovi i file selezionati",ka:"არჩეული ფაილების გასუფთავება",bg:"Изчисти избраните файлове"};
const boundedText=(value,min)=>{
 if(typeof value!=="string"||value.length>6000||/\u0000|[\uD800-\uDFFF]/u.test(value))return false;
 let count=0;for(const _ of value.trim())if(++count>3000)return false;
 return count>=min;
};
const validStatement=s=>boundedText(s,20);
const validFiles=files=>Array.isArray(files)&&files.length<=3&&files.every(f=>f&&["image/jpeg","image/png","image/webp"].includes(f.type)&&Number.isSafeInteger(f.size)&&f.size>0&&f.size<=5*1024*1024);
const stampMicros=value=>{
 if(typeof value!=="string")return null;
 const parts=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(?:Z|[+-](\d{2}):(\d{2}))$/.exec(value);
 if(!parts)return null;
 const [year,month,day,hour,minute,second]=parts.slice(1,7).map(Number);
 const leap=year%4===0&&(year%100!==0||year%400===0),days=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];
 if(year<1||month<1||month>12||day<1||day>days[month-1]||hour>23||minute>59||second>59||Number(parts[8])>23||Number(parts[9])>59)return null;
 const milliseconds=Date.parse(parts[7]?value.replace("."+parts[7],""):value);
 if(!Number.isFinite(milliseconds))return null;
 return BigInt(milliseconds)*1000n+BigInt((parts[7]||"").padEnd(6,"0"));
};
const validStamp=value=>stampMicros(value)!==null;
const normalizeTicket=t=>{
 if(!t||typeof t.id!=="string"||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(t.id)||!["pending","resolved","rejected"].includes(t.status)||!validStatement(t.statement)||!validStamp(t.created_at))return null;
 if(t.status==="pending"?t.response!==null||t.reviewed_at!==null:!boundedText(t.response,1)||!validStamp(t.reviewed_at)||stampMicros(t.reviewed_at)<stampMicros(t.created_at))return null;
 return {id:t.id.toLowerCase(),status:t.status,statement:t.statement,response:t.response,created_at:t.created_at,reviewed_at:t.reviewed_at};
};
const consistentTicket=(previous,next)=>!previous||!!next&&previous.id===next.id&&previous.statement===next.statement&&previous.created_at===next.created_at&&(previous.status==="pending"||previous.status===next.status&&previous.response===next.response&&previous.reviewed_at===next.reviewed_at);
function mount(container,api,{onBack=()=>{},initialDraft="",initialTicket=null,initialReconcile=false,focusOnMount=false}={}){
 if(!container||typeof api?.read!=="function"||typeof api?.submit!=="function")throw new TypeError("Verified restriction gateway required");
 const w=words(),doc=container.ownerDocument,offline=()=>window.navigator?.onLine===false;
 const locale=window.VATRA_LANGUAGE?.locale||doc.documentElement?.lang||"uk",dates=dateWords[locale]||dateWords.uk;
 let disposed=false,busy=false,sending=false,version=0,lastTicket=null,readController=null,submitController=null,reconcileSubmit=initialReconcile===true,action=null,formInput=null,formFiles=null,checkedNode=null,draft=typeof initialDraft==="string"?initialDraft.slice(0,6000):"",files=[];
 const root=doc.createElement("section");root.className="ui-vatra-restriction-appeal-001";
 root.setAttribute("aria-labelledby","vatra-restriction-appeal-heading");
 const make=(tag,cls,value)=>{const el=doc.createElement(tag);el.className=cls;if(value!==undefined)el.textContent=value;return el};
 const heading=make("h2","vatra-restriction-appeal-heading-001",w.heading);heading.id="vatra-restriction-appeal-heading";heading.tabIndex=-1;
 const body=make("div","ui-vatra-restriction-appeal-body-001");
 const status=make("p","vatra-restriction-appeal-status-001","");status.setAttribute("role","status");status.setAttribute("aria-live","polite");
 const back=make("button","vatra-restriction-appeal-back-001",w.back);back.type="button";
 const privateNodes=new Set();
 const privateText=(cls,value)=>{const node=make("p",cls,value);privateNodes.add(node);return node;};
 const privateDate=(label,value)=>{
  let formatted=value;
  try{formatted=new Intl.DateTimeFormat(locale,{dateStyle:"medium",timeStyle:"short"}).format(new Date(Number(stampMicros(value)/1000n)));}catch(_){}
  const node=make("time","vatra-restriction-appeal-date-001",label+": "+formatted);node.dateTime=value;privateNodes.add(node);return node;
 };
 const clearPrivate=()=>{for(const node of privateNodes){node.textContent="";if(node.dateTime)node.dateTime="";}privateNodes.clear();checkedNode=null;};
 function markChecked(){
  if(!lastTicket||disposed)return;
  try{
   const now=new Date(Date.now()),value=now.toISOString(),formatted=new Intl.DateTimeFormat(locale,{dateStyle:"medium",timeStyle:"medium"}).format(now);
   if(!checkedNode){checkedNode=make("time","vatra-restriction-appeal-checked-001");privateNodes.add(checkedNode);body.append(checkedNode);}
   checkedNode.dateTime=value;checkedNode.textContent=(checkedWords[locale]||checkedWords.uk)+": "+formatted;
  }catch(_){}
 }
 const clearFields=()=>{if(formInput)formInput.value="";if(formFiles)formFiles.value="";formInput=formFiles=null;};
 const destroy=()=>{if(disposed)return;disposed=true;version++;readController?.abort();readController=null;submitController?.abort();submitController=null;lastTicket=null;files=[];draft="";action=null;clearFields();clearPrivate();body.replaceChildren();status.textContent="";root.remove()};
 back.addEventListener("click",()=>{if(disposed||sending)return;const retained=typeof formInput?.value==="string"?formInput.value.slice(0,6000):draft,ticket=lastTicket,uncertain=reconcileSubmit;destroy();onBack(retained,ticket,uncertain)});
 root.append(heading,body,status,back);container.replaceChildren(root);
 function button(label,run){const b=make("button","vatra-service-notice-action-001",label);b.type="button";b.addEventListener("click",()=>{if(!disposed&&action===b&&!b.disabled)return run();});return b}
 async function bounded(controller,ms,task){
  let timer,interrupt;const expires=Date.now()+ms;
  const check=()=>{if(controller.signal.aborted||Date.now()>=expires){controller.abort();throw Error("Gateway interrupted");}};
  try{
   const deadline=new Promise((_,reject)=>{interrupt=()=>reject(Error("Gateway interrupted"));controller.signal.addEventListener("abort",interrupt,{once:true});if(controller.signal.aborted)interrupt();else timer=setTimeout(()=>controller.abort(),ms)});
   const operation=controller.signal.aborted?deadline:task(controller.signal,check);
   const result=await Promise.race([operation,deadline]);
   check();
   return result;
  }finally{clearTimeout(timer);controller.signal.removeEventListener("abort",interrupt)}
 }
 function render(ticket){
  status.textContent="";
  if(ticket&&lastTicket&&consistentTicket(lastTicket,ticket)&&lastTicket.status===ticket.status&&lastTicket.response===ticket.response)return;
  clearFields();clearPrivate();body.replaceChildren();action=null;lastTicket=ticket;
  if(ticket){
   draft="";files=[];reconcileSubmit=false;
   const state=make("h3","vatra-restriction-appeal-state-001",w[ticket.status]);
   const copy=privateText("vatra-restriction-appeal-statement-001",ticket.statement);
   body.append(state,make("h4","vatra-restriction-appeal-label-001",w.statement),copy,privateDate(dates[0],ticket.created_at));
   if(typeof ticket.response==="string"&&ticket.response.trim())body.append(make("h4","vatra-restriction-appeal-label-001",w.reply),privateText("vatra-restriction-appeal-response-001",ticket.response),privateDate(dates[1],ticket.reviewed_at));
   action=button(w.refresh,load);body.append(action);return;
  }
  const form=make("form","ui-vatra-restriction-appeal-form-001");
  const label=make("label","vatra-restriction-appeal-label-001",w.label);
  const input=make("textarea","vatra-restriction-appeal-input-001");input.id="vatra-appeal-statement";label.htmlFor=input.id;formInput=input;
  input.required=true;input.rows=5;input.maxLength=6000;input.placeholder=w.placeholder;input.value=draft;
  const hint=make("p","vatra-restriction-appeal-hint-001",w.invalid);hint.id="vatra-appeal-hint";
  const counter=make("output","vatra-restriction-appeal-counter-001");counter.id="vatra-appeal-counter";input.setAttribute("aria-describedby",hint.id+" "+counter.id);counter.setAttribute("for",input.id);counter.setAttribute("aria-live","off");privateNodes.add(counter);
  let validationSeen=false;
  const updateCount=()=>{const count=Array.from(input.value.trim()).length;counter.textContent=count+" / 3000";input.setAttribute("aria-invalid",(validationSeen&&count<20)||count>3000||/\u0000|[\uD800-\uDFFF]/u.test(input.value)?"true":"false");};
  updateCount();input.addEventListener("input",()=>{if(disposed||formInput!==input||sending)return;draft=input.value;updateCount();status.textContent=""});
  input.addEventListener("blur",()=>{if(disposed||formInput!==input||sending||!input.value.trim())return;validationSeen=true;updateCount();});
  form.append(make("p","vatra-restriction-appeal-description-001",w.description),label,hint,input,counter);
  let fileInput=null,fileClear=null;
  if(api.attachments===true){
   const fileLabel=make("label","vatra-restriction-appeal-attachment-001",w.attachment);
   fileInput=make("input","vatra-restriction-appeal-file-001");formFiles=fileInput;fileInput.type="file";fileInput.multiple=true;fileInput.accept="image/jpeg,image/png,image/webp";fileInput.id="vatra-appeal-files";fileLabel.htmlFor=fileInput.id;
   const names=privateText("vatra-restriction-appeal-filenames-001","");
   fileClear=make("button","vatra-restriction-appeal-clear-001",clearEvidenceWords[locale]||clearEvidenceWords.uk);fileClear.type="button";fileClear.hidden=true;
   const resetFiles=()=>{fileInput.value="";files=[];names.textContent="";fileClear.hidden=true;};
   fileClear.addEventListener("click",()=>{if(disposed||formInput!==input||sending||fileClear.hidden)return;resetFiles();status.textContent="";fileInput.focus();});
   fileInput.addEventListener("change",()=>{if(disposed||formInput!==input||sending)return;const chosen=Array.from(fileInput.files||[]);if(!validFiles(chosen)){resetFiles();status.textContent=w.attachmentError;return}files=chosen;names.textContent=files.map(f=>f.name).join(", ");fileClear.hidden=!files.length;status.textContent=""});
   form.append(fileLabel,fileInput,names,fileClear);
  }
  const submit=make("button","vatra-service-notice-action-001",w.submit);submit.type="submit";form.append(submit);body.append(form);
  let formVersion=version;
  form.addEventListener("submit",async event=>{
   event.preventDefault();if(busy||disposed||formInput!==input||lastTicket||formVersion!==version)return;
   draft=input.value;validationSeen=true;updateCount();
   if(!validStatement(draft)){input.setAttribute("aria-invalid","true");status.textContent=w.invalid;input.focus();return}
   if(offline()){status.textContent=w.offline;return;}
   const statement=draft.trim(),attachments=files.slice();
   const focused=doc.activeElement,restoreFocus=!!focused&&(focused===input||focused===submit||focused===fileInput||focused===fileClear);
   busy=sending=true;const request=++version;formVersion=request;back.disabled=submit.disabled=input.disabled=true;if(fileInput)fileInput.disabled=fileClear.disabled=true;status.textContent=w.sending;body.setAttribute("aria-busy","true");
   const controller=new AbortController();submitController=controller;
   try{
    const result=await bounded(controller,25000,async (signal,check)=>{
     if(reconcileSubmit){
      const existing=await api.read({signal});check();
      if(existing?.ok!==true||!(existing.ticket===null||normalizeTicket(existing.ticket)))throw Error("Unverified prior submission");
      if(existing.ticket!==null)return existing;
     }
     check();if(offline())throw Error("Network unavailable");
     return api.submit({statement,files:attachments,signal});
    });
    if(disposed||request!==version)return;
    const ticket=normalizeTicket(result?.ticket);if(result?.ok!==true||!ticket)throw Error("Rejected");
    reconcileSubmit=false;files=[];draft="";render(ticket);markChecked();
   }catch(_){if(!disposed&&request===version){reconcileSubmit=true;status.textContent=offline()?w.offline:w.failure}}
   finally{
    if(submitController===controller)submitController=null;
    if(request===version){
     busy=sending=false;body.setAttribute("aria-busy","false");back.disabled=submit.disabled=input.disabled=false;if(fileInput)fileInput.disabled=fileClear.disabled=false;
     if(restoreFocus&&(!doc.activeElement||doc.activeElement===doc.body||doc.activeElement===focused)){
      const target=lastTicket?action:focused;target?.focus();
     }
    }
   }
  });
 }
 async function load(){
  if(disposed||busy)return;busy=true;const request=++version,trigger=action,restoreFocus=!!trigger&&doc.activeElement===trigger;
  if(trigger)trigger.disabled=true;
  if(!lastTicket){body.replaceChildren();action=null;}status.textContent=w.loading;body.setAttribute("aria-busy","true");
  const controller=new AbortController();readController=controller;
  try{
   if(offline())throw Error("Network unavailable");
   const result=await bounded(controller,12000,signal=>api.read({signal}));if(disposed||request!==version)return;
   const ticket=normalizeTicket(result?.ticket);
   if(result?.ok!==true||!(result.ticket===null||ticket)||!consistentTicket(lastTicket,ticket))throw Error("Invalid gateway result");
   render(ticket);markChecked();
  }catch(_){if(!disposed&&request===version){if(lastTicket)render(lastTicket);else{action=button(w.retry,load);body.append(action);}status.textContent=offline()?w.offline:w.failure}}
  finally{if(readController===controller)readController=null;if(request===version){busy=false;body.setAttribute("aria-busy","false");if(action)action.disabled=false;if(restoreFocus&&(!doc.activeElement||doc.activeElement===doc.body||doc.activeElement===trigger))(action||formInput)?.focus();}}
 }
 const retainedTicket=normalizeTicket(initialTicket);if(retainedTicket)render(retainedTicket);
 if(focusOnMount)heading.focus();
 void load();return Object.freeze({destroy});
}
window.VATRA_RESTRICTION_APPEAL=Object.freeze({mount,validStatement,validFiles,normalizeTicket});
})();
