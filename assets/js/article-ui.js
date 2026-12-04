(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
const words={
 uk:["Нова стаття","Заголовок","Абзац","Підзаголовок","Цитата","Список","Додати блок","Вище","Нижче","Видалити","Хто може бачити","Усі","Друзі","Лише я","Дозволити коментарі","Зберегти чернетку","Опублікувати","Чернетку збережено","Не вдалося зберегти. Спробуйте ще раз.","Перевірте заголовок і текст.","Коментарі","Закрити коментарі","Коментарі недоступні."],
 en:["New article","Title","Paragraph","Heading","Quote","List","Add block","Move up","Move down","Delete","Who can see","Everyone","Friends","Only me","Allow comments","Save draft","Publish","Draft saved","Could not save. Try again.","Check the title and text.","Comments","Close comments","Comments unavailable."],
 pl:["Nowy artykuł","Tytuł","Akapit","Nagłówek","Cytat","Lista","Dodaj blok","W górę","W dół","Usuń","Kto może zobaczyć","Wszyscy","Znajomi","Tylko ja","Zezwalaj na komentarze","Zapisz wersję roboczą","Opublikuj","Zapisano wersję roboczą","Nie udało się zapisać. Spróbuj ponownie.","Sprawdź tytuł i tekst.","Komentarze","Zamknij komentarze","Komentarze niedostępne."],
 de:["Neuer Artikel","Titel","Absatz","Überschrift","Zitat","Liste","Block hinzufügen","Nach oben","Nach unten","Löschen","Wer kann das sehen","Alle","Freunde","Nur ich","Kommentare erlauben","Entwurf speichern","Veröffentlichen","Entwurf gespeichert","Speichern fehlgeschlagen. Erneut versuchen.","Titel und Text prüfen.","Kommentare","Kommentare schließen","Kommentare nicht verfügbar."],
 fr:["Nouvel article","Titre","Paragraphe","Intertitre","Citation","Liste","Ajouter un bloc","Monter","Descendre","Supprimer","Qui peut voir","Tout le monde","Amis","Moi uniquement","Autoriser les commentaires","Enregistrer le brouillon","Publier","Brouillon enregistré","Échec de l’enregistrement. Réessayez.","Vérifiez le titre et le texte.","Commentaires","Fermer les commentaires","Commentaires indisponibles."],
 it:["Nuovo articolo","Titolo","Paragrafo","Sottotitolo","Citazione","Elenco","Aggiungi blocco","Sposta su","Sposta giù","Elimina","Chi può vedere","Tutti","Amici","Solo io","Consenti commenti","Salva bozza","Pubblica","Bozza salvata","Salvataggio non riuscito. Riprova.","Controlla il titolo e il testo.","Commenti","Chiudi commenti","Commenti non disponibili."],
 ka:["ახალი სტატია","სათაური","აბზაცი","ქვესათაური","ციტატა","სია","ბლოკის დამატება","ზემოთ","ქვემოთ","წაშლა","ვის შეუძლია ნახვა","ყველა","მეგობრები","მხოლოდ მე","კომენტარების დაშვება","მონახაზის შენახვა","გამოქვეყნება","მონახაზი შენახულია","შენახვა ვერ მოხერხდა. სცადეთ ხელახლა.","შეამოწმეთ სათაური და ტექსტი.","კომენტარები","კომენტარების დახურვა","კომენტარები მიუწვდომელია."],
 bg:["Нова статия","Заглавие","Абзац","Подзаглавие","Цитат","Списък","Добавяне на блок","Нагоре","Надолу","Изтриване","Кой може да вижда","Всички","Приятели","Само аз","Разрешаване на коментари","Запазване на чернова","Публикуване","Черновата е запазена","Неуспешно запазване. Опитайте отново.","Проверете заглавието и текста.","Коментари","Затваряне на коментарите","Коментарите не са достъпни."]
};
const labels=()=>words[window.VATRA_LANGUAGE?.locale||document.documentElement.lang]||words.uk;
const make=(tag,cls,content)=>{const el=document.createElement(tag);el.className=cls;if(content!==undefined)el.textContent=content;return el;};
const button=(cls,label)=>{const b=make("button",cls,label);b.type="button";return b;};
const types=["paragraph","heading","quote","list"];
const model=()=>{if(!window.ARTICLE_MODEL)throw Error("Article model unavailable");return window.ARTICLE_MODEL;};
const editorMediaWords={
 uk:["Обкладинка","Вибрати обкладинку","Прибрати обкладинку","Додати фото або відео","Підпис до медіа","Завантаження файлу…","Не вдалося додати файл.","До 12 файлів, з них до 4 відео."],
 en:["Cover","Choose cover","Remove cover","Add photo or video","Media caption","Uploading file…","Could not add file.","Up to 12 files, including 4 videos."],
 pl:["Okładka","Wybierz okładkę","Usuń okładkę","Dodaj zdjęcie lub film","Podpis multimediów","Przesyłanie pliku…","Nie udało się dodać pliku.","Do 12 plików, w tym 4 filmy."],
 de:["Titelbild","Titelbild auswählen","Titelbild entfernen","Foto oder Video hinzufügen","Medienbeschreibung","Datei wird hochgeladen…","Datei konnte nicht hinzugefügt werden.","Bis zu 12 Dateien, davon 4 Videos."],
 fr:["Couverture","Choisir une couverture","Retirer la couverture","Ajouter une photo ou vidéo","Légende du média","Téléversement…","Impossible d’ajouter le fichier.","Jusqu’à 12 fichiers, dont 4 vidéos."],
 it:["Copertina","Scegli copertina","Rimuovi copertina","Aggiungi foto o video","Didascalia","Caricamento file…","Impossibile aggiungere il file.","Fino a 12 file, di cui 4 video."],
 ka:["ყდა","ყდის არჩევა","ყდის წაშლა","ფოტოს ან ვიდეოს დამატება","მედიის წარწერა","ფაილი იტვირთება…","ფაილის დამატება ვერ მოხერხდა.","12-მდე ფაილი, მათ შორის 4 ვიდეო."],
 bg:["Корица","Избери корица","Премахни корицата","Добави снимка или видео","Описание на медията","Качване на файл…","Файлът не можа да бъде добавен.","До 12 файла, от които 4 видеоклипа."]
};
const offlineWords={
 uk:"Немає інтернету. Зміни залишаються в редакторі.",en:"No internet connection. Changes remain in the editor.",
 pl:"Brak połączenia z internetem. Zmiany pozostają w edytorze.",de:"Keine Internetverbindung. Änderungen bleiben im Editor.",
 fr:"Pas de connexion Internet. Les modifications restent dans l’éditeur.",it:"Nessuna connessione Internet. Le modifiche restano nell’editor.",
 ka:"ინტერნეტთან კავშირი არ არის. ცვლილებები რედაქტორში რჩება.",bg:"Няма интернет връзка. Промените остават в редактора."
};
function mediaDeadline(build,parent,ms=15000){
 if(parent?.aborted)return Promise.reject(Error("Article media cancelled"));
 const controller=new AbortController(),signal=controller.signal,expires=Date.now()+ms;
 let timer,onAbort;
 const cancel=()=>controller.abort();
 const interrupted=new Promise((_,reject)=>{
  onAbort=()=>reject(Error("Article media interrupted"));
  signal.addEventListener("abort",onAbort,{once:true});
  timer=setTimeout(cancel,ms);
 });
 parent?.addEventListener("abort",cancel,{once:true});
 if(parent?.aborted)cancel();
 const check=()=>{if(!signal.aborted&&Date.now()>=expires)cancel();if(signal.aborted)throw Error("Article media interrupted");};
 const operation=Promise.resolve().then(()=>{check();return build(signal,check);});
 return Promise.race([operation,interrupted]).then(value=>{check();return value;}).finally(()=>{clearTimeout(timer);signal.removeEventListener("abort",onAbort);parent?.removeEventListener("abort",cancel);});
}
function articleMediaAccess(client,active){
 const check=(signal,deadline)=>{deadline?.();if(signal?.aborted||!active())throw Error("Article media cancelled");};
 const load=async (signal,deadline)=>{check(signal,deadline);const media=await window.VATRA_FEATURES.load("comment-media");check(signal,deadline);return media;};
 const path=(item,small)=>small&&item.preview_path?item.preview_path:item.media_path;
 return Object.freeze({
  async resolve(item,small,signal,deadline){
   const media=await load(signal,deadline);check(signal,deadline);
   return media.signed(client,item.media_kind,path(item,small),900);
  },
  async forget(item,url,small,signal,deadline){
   const media=await load(signal,deadline);check(signal,deadline);
   await media.forgetFailedSignedURL(client,item.media_kind,path(item,small),url,900);
  }
 });
}
function createArticleUploadGate(upload,normalize,discard,onIdle,ms=240000){
 let current=null,closed=false;
 return Object.freeze({
  busy:()=>current!==null,
  start(file){
   if(closed||current)return Promise.reject(Error("Article media upload unavailable"));
   const controller=new AbortController(),signal=controller.signal,record={controller},expires=Date.now()+ms;
   current=record;
   let timer,onAbort;
   const interrupted=new Promise((_,reject)=>{
    onAbort=()=>reject(Error("Article media upload interrupted"));
    signal.addEventListener("abort",onAbort,{once:true});timer=setTimeout(()=>controller.abort(),ms);
   });
   const operation=Promise.resolve().then(()=>{
    if(Date.now()>=expires)controller.abort();
    if(signal.aborted)throw Error("Article media upload cancelled");
    return upload(file,signal);
   }).then(normalize).then(item=>{
    if(Date.now()>=expires)controller.abort();
    if(closed||signal.aborted){discard(item);throw Error("Article media upload cancelled");}
    return item;
   }).finally(()=>{if(current===record){current=null;onIdle();}});
   return Promise.race([operation,interrupted]).finally(()=>{clearTimeout(timer);signal.removeEventListener("abort",onAbort);});
  },
  dispose(){closed=true;current?.controller.abort();}
 });
}
const draftPreviewWords={
 uk:["Попередній перегляд","До редагування"],en:["Preview","Back to editing"],pl:["Podgląd","Wróć do edycji"],de:["Vorschau","Zurück zur Bearbeitung"],fr:["Aperçu","Retour à l’édition"],it:["Anteprima","Torna alla modifica"],ka:["წინასწარი ნახვა","რედაქტირებაზე დაბრუნება"],bg:["Предварителен преглед","Към редактиране"]
};
const draftConflictWords={
 uk:["Чернетку змінено в іншій вкладці або вона недоступна. Збережіть свої правки як нову чернетку.","Зберегти як нову чернетку"],
 en:["The draft changed elsewhere or is unavailable. Save your edits as a new draft.","Save as new draft"],
 pl:["Wersja robocza zmieniła się w innym miejscu lub jest niedostępna. Zapisz zmiany jako nową wersję.","Zapisz jako nową wersję"],
 de:["Der Entwurf wurde anderswo geändert oder ist nicht verfügbar. Speichere deine Änderungen als neuen Entwurf.","Als neuen Entwurf speichern"],
 fr:["Le brouillon a été modifié ailleurs ou est indisponible. Enregistrez vos modifications dans un nouveau brouillon.","Enregistrer un nouveau brouillon"],
 it:["La bozza è stata modificata altrove o non è disponibile. Salva le modifiche come nuova bozza.","Salva come nuova bozza"],
 ka:["მონახაზი სხვაგან შეიცვალა ან მიუწვდომელია. შეინახეთ ცვლილებები ახალ მონახაზად.","ახალ მონახაზად შენახვა"],
 bg:["Черновата е променена другаде или е недостъпна. Запазете промените като нова чернова.","Запази като нова чернова"]
};
const editorActionWords={
 uk:["Слів: {n}","Додати нижче","Дублювати","Збереження чернетки…","Публікація…"],
 en:["Words: {n}","Insert below","Duplicate","Saving draft…","Publishing…"],
 pl:["Słowa: {n}","Wstaw poniżej","Duplikuj","Zapisywanie wersji roboczej…","Publikowanie…"],
 de:["Wörter: {n}","Darunter einfügen","Duplizieren","Entwurf wird gespeichert…","Wird veröffentlicht…"],
 fr:["Mots : {n}","Insérer en dessous","Dupliquer","Enregistrement du brouillon…","Publication…"],
 it:["Parole: {n}","Inserisci sotto","Duplica","Salvataggio bozza…","Pubblicazione…"],
 ka:["სიტყვები: {n}","ქვემოთ ჩასმა","დუბლირება","მონახაზი ინახება…","გამოქვეყნება…"],
 bg:["Думи: {n}","Вмъкни отдолу","Дублирай","Запазване на чернова…","Публикуване…"]
};
function mountEditor(container,{owner,initial,saveDraft,publish,saveCopy,onPublished=()=>{},onDraftSaved=()=>{},uploadMedia,resolveMedia,forgetMedia,discardMedia,mediaSupport}){
 const m=model(),t=labels(),locale=window.VATRA_LANGUAGE?.locale||document.documentElement.lang,mt=editorMediaWords[locale]||editorMediaWords.uk;
 const actions=editorActionWords[locale]||editorActionWords.uk,numberFormat=new Intl.NumberFormat(Object.hasOwn(editorActionWords,locale)?locale:"uk");
 const offline=()=>navigator.onLine===false,offlineMessage=offlineWords[locale]||offlineWords.uk,pt=draftPreviewWords[locale]||draftPreviewWords.uk,ct=draftConflictWords[locale]||draftConflictWords.uk;
 if(!container||typeof saveDraft!=="function"||typeof publish!=="function")throw Error("Article persistence unavailable");
 const input=m.normalize(initial||m.fromPost("","only_me",true),owner);

 const form=make("form","vatra-article-editor");
 const head=make("header","ui-vatra-article-editor-head");
 head.append(make("h1","vatra-article-editor-heading",t[0]));
 const status=make("p","vatra-article-editor-status");status.setAttribute("role","status");
 head.append(status);
 const fields=make("fieldset","ui-vatra-article-editor-fields");
 const title=make("input","vatra-article-editor-title");title.placeholder=t[1];title.setAttribute("aria-label",t[1]);title.maxLength=m.TITLE_LIMIT*2;title.value=input.title;
 const titleCount=make("output","vatra-article-field-counter");titleCount.id="vatra-article-title-count";title.setAttribute("aria-describedby",titleCount.id);titleCount.setAttribute("aria-live","off");
 const titleGroup=make("div","ui-vatra-article-editor-title-group");titleGroup.append(title,titleCount);
 const blocks=make("div","ui-vatra-article-editor-blocks");
 const add=button("vatra-article-add-block","+ "+t[6]);
 const coverPanel=make("section","ui-vatra-article-editor-cover");
 const coverSlot=make("div","ui-vatra-article-cover-preview");
 const coverChoose=button("vatra-article-cover-choose",mt[1]),coverRemove=button("vatra-article-cover-remove",mt[2]);
 const coverFile=make("input","vatra-article-cover-file");coverFile.type="file";coverFile.accept="image/jpeg,image/png,image/webp";coverFile.hidden=true;coverFile.setAttribute("aria-label",mt[1]);
 const mediaFile=make("input","vatra-article-media-file");mediaFile.type="file";mediaFile.accept="image/jpeg,image/png,image/webp,video/mp4,video/webm";mediaFile.hidden=true;mediaFile.setAttribute("aria-label",mt[3]);
 function setMediaSupport(support){if(disposed||!support||typeof support.MEDIA_ACCEPT!=="string"||typeof support.isVideoInput!=="function")return;mediaSupport=support;mediaFile.accept=support.MEDIA_ACCEPT;}
 const addMedia=button("vatra-article-add-media",mt[3]),tools=make("div","ui-vatra-article-add-tools");
 coverPanel.append(make("h2","vatra-article-cover-heading",mt[0]),coverSlot,coverChoose,coverRemove,coverFile);
 tools.append(add,addMedia,mediaFile,make("span","vatra-article-media-limit",mt[7]));
 coverChoose.hidden=addMedia.hidden=typeof uploadMedia!=="function";
 const footer=make("footer","ui-vatra-article-editor-footer");
 const audienceLabel=make("label","ui-vatra-article-audience-label",t[10]);
 const audience=make("select","vatra-article-audience");
 for(const [i,key] of ["public","friends","only_me"].entries()){const o=make("option","vatra-article-audience-option",t[11+i]);o.value=key;audience.append(o);}
 audience.value=input.visibility;audienceLabel.append(audience);
 const commentLabel=make("label","ui-vatra-article-comments-label");
 const comments=make("input","vatra-article-comments-checkbox");comments.type="checkbox";comments.checked=input.comments_enabled;commentLabel.append(comments,document.createTextNode(t[14]));
 const previewToggle=button("vatra-article-draft-preview-toggle",pt[0]),draft=button("vatra-article-save-draft",t[15]),submit=button("vatra-article-publish",t[16]);submit.type="submit";
 const counter=make("output","vatra-article-counter"),copy=button("vatra-article-save-copy",ct[1]);copy.hidden=true;
 const statistics=make("div","ui-vatra-article-editor-statistics"),wordCounter=make("span","vatra-article-word-count"),duration=make("span","vatra-article-editor-reading-time");
 statistics.append(wordCounter,duration,counter);counter.setAttribute("aria-live","off");
 draft.setAttribute("aria-keyshortcuts","Control+S Meta+S");
 footer.append(audienceLabel,commentLabel,statistics,previewToggle,draft,copy,submit);
 const previewPanel=make("section","ui-vatra-article-draft-preview"),previewClose=button("vatra-article-draft-preview-close",pt[1]),previewContent=make("div","ui-vatra-article-draft-preview-content");
 previewPanel.hidden=true;previewPanel.append(previewClose,previewContent);
 fields.append(titleGroup,coverPanel,blocks,tools,footer);form.append(head,fields,previewPanel);container.replaceChildren(form);
 let disposed=false,busy=false,published=false,revision=0,savedRevision=-1,rows=[],timer=null,pending=null,pendingRevision=-1,total=0,totalWords=0,fieldSequence=0,attemptedSave=false,leaveGuard=false,reconnectGuard=false,reconnectedDuringSave=false,cover=input.cover,previewCleanup=null,conflict=false;
 const previews=new Map(),uncommittedMedia=new Map();
 setMediaSupport(mediaSupport);
 const currentMedia=()=>[cover,...rows.map(r=>r.media)].filter(Boolean);
 function markAttempt(payload){
  for(const item of [payload.cover,...payload.blocks.filter(b=>b.type==="media").map(b=>b.media)].filter(Boolean))uncommittedMedia.delete(item.media_path);
 }
 function discardFresh(item){
  if(typeof discardMedia==="function")void Promise.resolve().then(()=>discardMedia(item)).catch(()=>{});
 }
 const normalizeUpload=uploaded=>m.normalize({title:"",blocks:[{type:"media",media:uploaded,caption:""}],cover:null,visibility:"only_me",comments_enabled:true},owner).blocks[0].media;
 const uploadGate=createArticleUploadGate((file,signal)=>uploadMedia(file,signal),normalizeUpload,item=>{
  if(!currentMedia().some(value=>value.media_path===item.media_path))discardFresh(item);
 },()=>{if(!disposed&&!published)refresh();});
 function discardUnused(item){
  if(!item||!uncommittedMedia.has(item.media_path)||currentMedia().some(value=>value.media_path===item.media_path))return;
  const uploaded=uncommittedMedia.get(item.media_path);uncommittedMedia.delete(item.media_path);
  discardFresh(uploaded);
 }
 function clearPreview(slot){
  previews.get(slot)?.();previews.delete(slot);slot.replaceChildren();
 }
 function preview(slot,item,alt="",failedURL=null){
  clearPreview(slot);if(!item)return;
  const controller=new AbortController();let element=null,unbind=null,sourceURL=null;
  const active=()=>!controller.signal.aborted&&!disposed;
  previews.set(slot,()=>{controller.abort();unbind?.();unbind=null;if(element){if(element.tagName==="VIDEO"){element.pause();element.removeAttribute("src");element.load();}else element.removeAttribute("src");}});
  const error=()=>{
   if(!active())return;
   clearPreview(slot);
   const words=mediaWords[window.VATRA_LANGUAGE?.locale||document.documentElement.lang]||mediaWords.uk;
   const retry=button("vatra-article-media-retry",words[1]);
   retry.addEventListener("click",()=>{if(!disposed&&slot.contains(retry))preview(slot,item,alt,sourceURL||failedURL);});
   slot.append(make("span","vatra-article-media-status",words[0]),retry);
  };
  if(typeof resolveMedia!=="function"){slot.append(make("span","vatra-article-media-status",item.media_path.split("/").pop()));return;}
  mediaDeadline(async (signal,check)=>{
   if(failedURL&&typeof forgetMedia==="function")await forgetMedia(item,failedURL,true,signal,check);
   check();
   return resolveMedia(item,true,signal,check);
  },controller.signal).then(value=>{
   if(!active())return;const url=new URL(value);if(url.protocol!=="https:")throw Error("Invalid media URL");sourceURL=url.href;
   element=make(item.media_kind==="image"?"img":"video","vatra-article-reader-media");
   if(item.media_kind==="image"){element.alt=alt;element.loading="lazy";element.decoding="async";}else{element.controls=true;element.playsInline=true;element.preload="none";}
   element.addEventListener("error",error,{once:true});unbind=()=>element.removeEventListener("error",error);slot.replaceChildren(element);element.src=url.href;
  }).catch(error);
 }
 function paintCover(){coverRemove.hidden=!cover;coverSlot.hidden=!cover;preview(coverSlot,cover,mt[0]);}
 const needsProtection=()=>!disposed&&!published&&(busy||conflict||((revision>0||attemptedSave)&&revision!==savedRevision));
 const beforeLeave=event=>{if(needsProtection()){event.preventDefault();event.returnValue="";}};
 function syncLeaveGuard(){const needed=needsProtection();if(needed===leaveGuard)return;leaveGuard=needed;if(needed)window.addEventListener("beforeunload",beforeLeave);else window.removeEventListener("beforeunload",beforeLeave);}
 const onReconnect=()=>{
  if(disposed||published||busy||!reconnectGuard||offline())return;
  if(pending){reconnectedDuringSave=true;return;}
  if(revision===savedRevision){setReconnect(false);return;}
  void persist();
 };
 function showConflict(error){
  if(typeof saveCopy!=="function"||!(error?.message==="article-draft-conflict"||(error?.code==="40001"&&error?.message==="Draft changed")))return false;
  conflict=true;clearTimeout(timer);setReconnect(false);draft.disabled=submit.disabled=true;copy.hidden=false;status.textContent=ct[0];syncLeaveGuard();return true;
 }
 function setReconnect(needed){if(needed===reconnectGuard)return;reconnectGuard=needed;if(needed)window.addEventListener("online",onReconnect);else window.removeEventListener("online",onReconnect);}
 const count=value=>{let n=0;for(const _ of value)n++;return n;};
 const fieldCounter=(field,output,max)=>{
  const length=count(field.value),invalid=length>max||/\u0000|[\uD800-\uDFFF]/u.test(field.value);
  output.value=length+" / "+max;output.setAttribute("data-over-limit",String(invalid));field.setAttribute("aria-invalid",String(invalid));return length;
 };
 const updateCounter=()=>{
  counter.value=total+" / "+m.ARTICLE_LIMIT;counter.setAttribute("data-over-limit",String(total>m.ARTICLE_LIMIT));
  wordCounter.textContent=actions[0].replace("{n}",numberFormat.format(totalWords));
  duration.textContent=readingTimeLabel(totalWords,locale);duration.hidden=!totalWords;
  for(const r of rows)if(r.duplicate)r.duplicate.disabled=rows.length>=m.BLOCK_LIMIT||total+r.length>m.ARTICLE_LIMIT||r.invalidText;
 };
 const read=()=>m.normalize({title:title.value,blocks:rows.map(r=>r.media?{type:"media",media:r.media,caption:r.text.value}:{type:r.kind.value,text:r.text.value}),cover,visibility:audience.value,comments_enabled:comments.checked},owner);
 function closeDraftPreview(){
  if(!previewCleanup)return;const clear=previewCleanup;previewCleanup=null;clear();previewPanel.hidden=true;fields.hidden=false;fields.disabled=false;
  if(!disposed)previewToggle.focus();
 }
 previewClose.addEventListener("click",()=>{if(!disposed)closeDraftPreview();});
 previewToggle.addEventListener("click",()=>{
  if(disposed||busy||published||previewCleanup)return;
  try{
   previewCleanup=mountReader(previewContent,{article:read(),owner,draftPreview:true,
    resolveMedia:typeof resolveMedia==="function"?(item,signal,check)=>resolveMedia(item,false,signal,check):undefined,
    forgetMedia:typeof forgetMedia==="function"?(item,url,signal,check)=>forgetMedia(item,url,false,signal,check):undefined});
   fields.hidden=true;fields.disabled=true;for(const video of fields.querySelectorAll?.("video")||[])video.pause();previewPanel.hidden=false;previewClose.focus();
  }catch(_){status.textContent=t[19];}
 });
 const galleryCount=(withoutCover=false)=>{
  const items=new Map();
  for(const item of [withoutCover?null:cover,...rows.map(r=>r.media)].filter(Boolean))items.set(item.media_path,item);
  return {count:items.size,videos:[...items.values()].filter(item=>item.media_kind==="video").length};
 };
 async function pick(file,isCover){
  if(!file||disposed||busy||published||previewCleanup||uploadGate.busy()||typeof uploadMedia!=="function")return;
  if(offline()){status.textContent=offlineMessage;return;}
  const isImage=["image/jpeg","image/png","image/webp"].includes(file.type),isVideo=!isImage&&(typeof mediaSupport?.isVideoInput==="function"?mediaSupport.isVideoInput(file):["video/mp4","video/webm"].includes(file.type));
  if(!file.size||(!isImage&&!isVideo)||(isCover&&!isImage)||file.size>(isImage?31457280:52428800)){status.textContent=mt[6];return;}
  const limits=galleryCount(isCover);
  if(limits.count>=12||(isVideo&&limits.videos>=4)||(!isCover&&rows.length>=m.BLOCK_LIMIT)){status.textContent=mt[7];return;}
  try{read();}catch(_){status.textContent=t[19];return;}
  busy=true;fields.disabled=true;syncLeaveGuard();clearTimeout(timer);status.textContent=mt[5];
  try{
   if(pending)await pending;if(disposed)return;
   if(offline())throw Error("Article media offline");
   const item=await uploadGate.start(file);
   const fresh=!currentMedia().some(value=>value.media_path===item.media_path);
   if(disposed){if(fresh)discardFresh(item);return;}
   if(fresh)uncommittedMedia.set(item.media_path,item);
   const current=read(),block={type:"media",media:item,caption:""};
   const checked=m.normalize({...current,cover:isCover?item:current.cover,blocks:isCover?current.blocks:[...current.blocks,block]},owner);
   const before=cover;
   if(isCover){cover=checked.cover;paintCover();discardUnused(before);}else insert(checked.blocks.at(-1),true);
   refresh();changed();
  }catch(_){if(!disposed){for(const item of uncommittedMedia.values())discardUnused(item);status.textContent=offline()?offlineMessage:mt[6];}}
  finally{busy=false;if(!disposed&&!published){fields.disabled=false;syncLeaveGuard();refresh();if(!conflict&&revision!==savedRevision&&revision>0){clearTimeout(timer);timer=setTimeout(()=>void persist(),1000);}}}
 }
 coverChoose.addEventListener("click",()=>coverFile.click());addMedia.addEventListener("click",()=>mediaFile.click());
 coverFile.addEventListener("change",()=>{const file=coverFile.files?.[0];coverFile.value="";void pick(file,true);});
 mediaFile.addEventListener("change",()=>{const file=mediaFile.files?.[0];mediaFile.value="";void pick(file,false);});
 coverRemove.addEventListener("click",()=>{if(disposed||busy||published||previewCleanup||!cover)return;const previous=cover;cover=null;paintCover();discardUnused(previous);refresh();changed();});
 function refresh(){
  updateCounter();
  rows.forEach((r,i)=>{r.up.disabled=i===0;r.down.disabled=i===rows.length-1;r.remove.disabled=rows.length===1&&!r.media;r.insertBelow.disabled=rows.length>=m.BLOCK_LIMIT;});
  add.disabled=rows.length>=m.BLOCK_LIMIT;
  addMedia.disabled=uploadGate.busy()||rows.length>=m.BLOCK_LIMIT||galleryCount().count>=12;
  coverChoose.disabled=uploadGate.busy()||galleryCount(true).count>=12;
 }
 function changed(){
  if(disposed||published||previewCleanup)return;
  revision++;syncLeaveGuard();status.textContent=conflict?ct[0]:offline()?offlineMessage:"";clearTimeout(timer);
  if(conflict)return;timer=setTimeout(()=>{void persist();},1000);
 }
 function insert(block,focus=false,index=rows.length){
  const row=make("section","ui-vatra-article-block");
  const toolbar=make("div","ui-vatra-article-block-tools");
  const kind=make("select","vatra-article-block-kind");kind.setAttribute("aria-label",t[6]);
  const isMedia=block.type==="media",slot=isMedia?make("div","ui-vatra-article-editor-media-preview"):null;
  if(isMedia){const opt=make("option","vatra-article-block-option",mt[3]);opt.value="media";kind.append(opt);kind.disabled=true;}else types.forEach((key,i)=>{const opt=make("option","vatra-article-block-option",t[i+2]);opt.value=key;kind.append(opt);});kind.value=block.type;
  const up=button("vatra-article-block-up","↑"),down=button("vatra-article-block-down","↓"),remove=button("vatra-article-block-remove","×");
  up.setAttribute("aria-label",t[7]);down.setAttribute("aria-label",t[8]);remove.setAttribute("aria-label",t[9]);
  const text=make("textarea",isMedia?"vatra-article-block-caption":"vatra-article-block-text");text.rows=isMedia?2:4;text.value=isMedia?block.caption:block.text;text.setAttribute("aria-label",isMedia?mt[4]:t[types.indexOf(block.type)+2]);text.maxLength=(isMedia?m.TITLE_LIMIT:m.ARTICLE_LIMIT)*2;
  const insertBelow=button("vatra-article-block-insert",actions[1]),duplicate=isMedia?null:button("vatra-article-block-duplicate",actions[2]);
  toolbar.append(kind,up,down,insertBelow);if(duplicate)toolbar.append(duplicate);toolbar.append(remove);row.append(toolbar);if(slot){row.append(slot);preview(slot,block.media,block.caption);}row.append(text);
  const captionCount=isMedia?make("output","vatra-article-field-counter"):null;
  if(captionCount){captionCount.id="vatra-article-caption-count-"+(++fieldSequence);captionCount.setAttribute("aria-live","off");text.setAttribute("aria-describedby",captionCount.id);row.append(captionCount);}
  blocks.append(row);
  const measure=()=>captionCount?fieldCounter(text,captionCount,m.TITLE_LIMIT):count(text.value);
  const item={row,kind,text,up,down,remove,insertBelow,duplicate,media:isMedia?block.media:null,slot,length:measure(),words:articleWordCount(text.value),invalidText:/\u0000|[\uD800-\uDFFF]/u.test(text.value)};
  if(index<rows.length)rows[index].row.before(row);
  rows.splice(index,0,item);total+=item.length;totalWords+=item.words;
  const currentRow=()=>!disposed&&!busy&&!published&&!previewCleanup&&rows.includes(item);
  const move=delta=>{if(!currentRow())return;const i=rows.indexOf(item),j=i+delta;if(j<0||j>=rows.length)return;[rows[i],rows[j]]=[rows[j],rows[i]];if(delta<0)rows[i].row.before(row);else rows[i].row.after(row);refresh();changed();const control=delta<0?up:down;(control.disabled?text:control).focus();};
  up.addEventListener("click",()=>move(-1));down.addEventListener("click",()=>move(1));
  insertBelow.addEventListener("click",()=>{if(!currentRow()||insertBelow.disabled)return;insert({type:"paragraph",text:""},true,rows.indexOf(item)+1);refresh();changed();});
  duplicate?.addEventListener("click",()=>{if(!currentRow()||duplicate.disabled)return;insert({type:kind.value,text:text.value},true,rows.indexOf(item)+1);refresh();changed();});
  remove.addEventListener("click",()=>{if(!currentRow())return;const i=rows.indexOf(item);if(rows.length===1&&!item.media)return;rows.splice(i,1);total-=item.length;totalWords-=item.words;if(item.slot)clearPreview(item.slot);discardUnused(item.media);row.remove();if(!rows.length)insert({type:"paragraph",text:""});refresh();changed();rows[Math.min(i,rows.length-1)].text.focus();});
  if(!isMedia)kind.addEventListener("change",()=>{if(!currentRow())return;text.setAttribute("aria-label",t[types.indexOf(kind.value)+2]);changed();});text.addEventListener("input",()=>{if(!currentRow())return;const length=measure(),words=articleWordCount(text.value);total+=length-item.length;totalWords+=words-item.words;item.length=length;item.words=words;item.invalidText=/\u0000|[\uD800-\uDFFF]/u.test(text.value);updateCounter();changed();});
  if(focus)text.focus();
 }
 (input.blocks.length?input.blocks:[{type:"paragraph",text:""}]).forEach(b=>insert(b));paintCover();refresh();
 fieldCounter(title,titleCount,m.TITLE_LIMIT);title.addEventListener("input",()=>{if(disposed||busy||published||previewCleanup)return;fieldCounter(title,titleCount,m.TITLE_LIMIT);changed();});audience.addEventListener("change",changed);comments.addEventListener("change",changed);
 add.addEventListener("click",()=>{if(!disposed&&!busy&&!published&&!previewCleanup&&rows.length<m.BLOCK_LIMIT){insert({type:"paragraph",text:""},true);refresh();changed();}});
 async function persist(){
  clearTimeout(timer);if(disposed||busy||published||conflict)return false;
  if(revision===savedRevision)return true;
  attemptedSave=true;syncLeaveGuard();
  if(pending){const waitingFor=pendingRevision;await pending;if(disposed||busy||published)return false;if(revision===savedRevision)return true;return revision!==waitingFor?persist():false;}
  let payload;try{payload=read();}catch(_){setReconnect(false);status.textContent=t[19];return false;}
  if(offline()){setReconnect(true);status.textContent=offlineMessage;return false;}
  const ticket=revision;pendingRevision=ticket;reconnectedDuringSave=false;let retryAfterReconnect=false;setReconnect(true);status.textContent=actions[3];
  pending=Promise.resolve().then(()=>{if(disposed||published||offline())throw Error("Article save interrupted");markAttempt(payload);return saveDraft(payload);}).then(id=>{
   if(!disposed){setReconnect(false);savedRevision=ticket;syncLeaveGuard();if(ticket===revision)status.textContent=t[17];if(typeof id==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))try{onDraftSaved(id.toLowerCase());}catch(_){}}
   return true;
  },error=>{if(!disposed&&!published&&!busy&&!showConflict(error)){retryAfterReconnect=reconnectedDuringSave;setReconnect(true);if(ticket===revision)status.textContent=offline()?offlineMessage:t[18];}return false;}).finally(()=>{pending=null;pendingRevision=-1;reconnectedDuringSave=false;});
  const ok=await pending;
  if(!ok&&retryAfterReconnect&&!disposed&&!published&&!busy&&!offline())return persist();
  return ok&&!disposed&&ticket===revision;
 }
 draft.addEventListener("click",()=>void persist());
 form.addEventListener("keydown",event=>{
  if(disposed||published||event.isComposing||event.altKey||event.shiftKey||!(event.ctrlKey||event.metaKey)||String(event.key).toLowerCase()!=="s")return;
  event.preventDefault();if(!busy&&!previewCleanup&&!conflict&&!event.repeat)void persist();
 });
 copy.addEventListener("click",async()=>{
  if(disposed||busy||published||previewCleanup||!conflict||pending)return;
  if(offline()){status.textContent=offlineMessage;return;}
  let payload;try{payload=read();}catch(_){status.textContent=t[19];return;}
  busy=true;attemptedSave=true;syncLeaveGuard();fields.disabled=true;clearTimeout(timer);const ticket=revision;
  try{
   status.textContent=actions[3];markAttempt(payload);const id=await saveCopy(payload);if(disposed)return;
   if(typeof id!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))throw Error("Invalid draft ID");
   conflict=false;copy.hidden=true;draft.disabled=submit.disabled=false;savedRevision=ticket;status.textContent=t[17];
   try{onDraftSaved(id.toLowerCase());}catch(_){}
  }catch(_){if(!disposed)status.textContent=offline()?offlineMessage:t[18];}
  finally{busy=false;syncLeaveGuard();if(!disposed&&!published){fields.disabled=false;if(!conflict)draft.focus();}}
 });
 form.addEventListener("submit",async event=>{
  event.preventDefault();if(disposed||busy||published||previewCleanup||conflict)return;
  if(offline()){status.textContent=offlineMessage;return;}
  let payload;try{payload=m.normalize(read(),owner,{publish:true});}catch(_){status.textContent=t[19];return;}
  busy=true;setReconnect(false);syncLeaveGuard();fields.disabled=true;clearTimeout(timer);
  try{
   if(pending)await pending;if(disposed)return;
   if(offline()){status.textContent=offlineMessage;return;}
   if(conflict)return;status.textContent=actions[4];markAttempt(payload);const id=await publish(payload);if(disposed)return;
   if(typeof id!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))throw Error("Invalid article ID");
   published=true;syncLeaveGuard();onPublished(id);
  }catch(error){if(!disposed&&!published&&!showConflict(error))status.textContent=t[18];}
  finally{busy=false;syncLeaveGuard();if(!disposed&&!published)fields.disabled=false;}
 });
 return Object.freeze({read,save:persist,setMediaSupport,hasChanges:()=>conflict||revision!==0||attemptedSave,canLeave:()=>!busy&&!published,dispose(){disposed=true;closeDraftPreview();uploadGate.dispose();setReconnect(false);syncLeaveGuard();clearTimeout(timer);for(const clear of previews.values())clear();previews.clear();for(const item of uncommittedMedia.values())discardFresh(item);uncommittedMedia.clear();form.remove();}});
}
const mediaWords={uk:["Медіа недоступне.","Повторити"],en:["Media unavailable.","Retry"],pl:["Multimedia niedostępne.","Ponów"],de:["Medium nicht verfügbar.","Erneut versuchen"],fr:["Média indisponible.","Réessayer"],it:["Contenuto multimediale non disponibile.","Riprova"],ka:["მედია მიუწვდომელია.","ხელახლა ცდა"],bg:["Медията е недостъпна.","Опитай отново"]};
function createArticleListRenderer(){
 const queue=[];let timer=null,disposed=false;
 function run(){
  timer=null;if(disposed)return;
  let budget=256;
  while(queue.length&&budget>0){
   const item=queue[0];
   while(item.index<item.lines.length&&budget>0){
    const line=item.lines[item.index++];budget--;
    if(line)item.list.append(make("li","vatra-article-reader-list-item",line));
   }
   if(item.index===item.lines.length)queue.shift();
  }
  if(queue.length)timer=setTimeout(run,0);
 }
 return Object.freeze({
  add(list,text){if(!disposed)queue.push({list,lines:text.split("\n"),index:0});},
  start:run,
  dispose(){disposed=true;clearTimeout(timer);timer=null;queue.length=0;}
 });
}
const contentsWords={uk:"Зміст",en:"Contents",pl:"Spis treści",de:"Inhaltsverzeichnis",fr:"Sommaire",it:"Indice",ka:"სარჩევი",bg:"Съдържание"};
const readingTimeWords={
 uk:"Приблизно {n} хв читання",en:"About {n} min read",
 pl:"Około {n} min czytania",de:"Ca. {n} Min. Lesezeit",
 fr:"Environ {n} min de lecture",it:"Circa {n} min di lettura",
 ka:"კითხვის დრო: დაახლოებით {n} წთ",bg:"Около {n} мин четене"
};
function articleWordCount(text){
 const wordPattern=/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:['’ʼ-][\p{L}\p{N}][\p{L}\p{N}\p{M}]*)*/gu;
 let count=0;for(const _ of text.matchAll(wordPattern))count++;return count;
}
function readingTime(blocks,locale){return readingTimeLabel(blocks.reduce((sum,block)=>sum+articleWordCount(block.type==="media"?block.caption:block.text),0),locale);}
function readingTimeLabel(count,locale){
 if(!count)return "";
 const minutes=Math.ceil(count/200);
 const label=Object.hasOwn(readingTimeWords,locale)?locale:"uk";
 return readingTimeWords[label].replace("{n}",new Intl.NumberFormat(label).format(minutes));
}
function mountReader(container,{article,owner,postId,root,author="",date="",resolveAuthor,mountComments,openComments=false,resolveMedia,forgetMedia,draftPreview=false}){
 const m=model(),t=labels(),data=m.normalize(article,owner,{publish:!draftPreview});if(!draftPreview)m.permalink(postId,root);
 const mt=mediaWords[window.VATRA_LANGUAGE?.locale||document.documentElement.lang]||mediaWords.uk;
 let disposed=false;const mediaNodes=[],loaders=new Map(),mediaLifetime=new AbortController(),listRenderer=createArticleListRenderer();
 const observer=typeof IntersectionObserver==="function"?new IntersectionObserver(entries=>{
  for(const entry of entries)if(entry.isIntersecting){observer.unobserve(entry.target);void loaders.get(entry.target)?.();}
 },{rootMargin:"250px"}):null;
 function figure(item,caption,cover=false){
  const fig=make("figure",cover?"vatra-article-cover":"vatra-article-media");
  const slot=make("div","ui-vatra-article-media-slot"),status=make("p","vatra-article-media-status");
  status.setAttribute("role","status");slot.append(status);fig.append(slot);
  if(caption)fig.append(make("figcaption","vatra-article-media-caption",caption));
  let busy=false,media=null,failedURL=null,unbind=null,retryAction=null;
  const clear=()=>{unbind?.();unbind=null;if(media){const previous=media;media=null;if(previous.tagName==="VIDEO"){previous.pause();previous.removeAttribute("src");previous.load();}else previous.removeAttribute("src");previous.remove();}};
  mediaNodes.push(clear);
  function failed(){
   if(disposed)return;clear();slot.replaceChildren(status);status.textContent=mt[0];
   const retry=button("vatra-article-media-retry",mt[1]);retryAction=retry;retry.addEventListener("click",()=>{if(retryAction===retry)void load();});slot.append(retry);
  }
  async function load(){
   if(disposed||busy)return;busy=true;retryAction=null;slot.replaceChildren(status);status.textContent="";
   try{
    if(typeof resolveMedia!=="function")throw Error("Media unavailable");
    const resolved=await mediaDeadline(async (signal,check)=>{
     if(failedURL&&typeof forgetMedia==="function")await forgetMedia(item,failedURL,signal,check);
     check();if(disposed)throw Error("Article media cancelled");
     failedURL=null;
     return resolveMedia(item,signal,check);
    },mediaLifetime.signal);
    const url=new URL(resolved);if(url.protocol!=="https:")throw Error("Invalid media URL");
    if(disposed)return;
    media=make(item.media_kind==="image"?"img":"video","vatra-article-reader-media");
    if(item.media_kind==="image"){media.loading="lazy";media.decoding="async";media.alt=cover?data.title:"";}
    else{media.controls=true;media.playsInline=true;media.preload="none";}
    const element=media;
    const onError=()=>{if(disposed||media!==element)return;failedURL=url.href;failed();};
    element.addEventListener("error",onError,{once:true});unbind=()=>element.removeEventListener("error",onError);
    slot.replaceChildren(element);element.src=url.href;
   }catch(_){failed();}finally{busy=false;}
  }
  loaders.set(fig,load);return fig;
 }
 const shell=make("article","vatra-article-reader"),head=make("header","ui-vatra-article-reader-head");
 head.append(make("h1","vatra-article-reader-title",data.title||(draftPreview?t[1]:"")));
 const byline=make("p","vatra-article-reader-byline",[author,date].filter(Boolean).join(" · "));
 const duration=readingTime(data.blocks,window.VATRA_LANGUAGE?.locale||document.documentElement.lang);
 if(!draftPreview||duration){
  const meta=make("div","ui-vatra-article-reader-meta");
  if(!draftPreview)meta.append(byline);
  if(duration)meta.append(make("p","vatra-article-reading-time",duration));
  head.append(meta);
 }
 const body=make("div","ui-vatra-article-reader-content"),headings=[];
 if(data.cover)head.append(figure(data.cover,"",true));
 for(const b of data.blocks){
  if(b.type==="media"){body.append(figure(b.media,b.caption));continue;}
  if(b.type==="list"){const ul=make("ul","vatra-article-reader-list");listRenderer.add(ul,b.text);body.append(ul);}
  else{
   const block=make(b.type==="heading"?"h2":b.type==="quote"?"blockquote":"p","vatra-article-reader-"+b.type,b.text);body.append(block);
   if(b.type==="heading"&&b.text.trim()){block.tabIndex=-1;headings.push({block,text:b.text.trim()});}
  }
 }
 shell.append(head);
 if(headings.length>1){
  const locale=window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk",label=contentsWords[locale]||contentsWords.uk;
  const nav=make("nav","vatra-article-contents");nav.setAttribute("aria-label",label);
  const details=make("details","vatra-article-contents-details");details.open=headings.length<=8;details.append(make("summary","vatra-article-contents-summary",label));
  const list=make("ul","vatra-article-contents-list");
  for(const {block,text} of headings){
   let caption="",length=0;
   for(const char of text){if(length++===120){caption+="…";break;}caption+=char;}
   const item=make("li","vatra-article-contents-item"),link=button("vatra-article-contents-link",caption);
   link.addEventListener("click",()=>{if(disposed)return;block.focus({preventScroll:true});block.scrollIntoView?.({block:"start"});});
   item.append(link);list.append(item);
  }
  details.append(list);nav.append(details);shell.append(nav);
 }
 shell.append(body);
 let cleanup=null,attempt=null,loaded=false;
 if(!draftPreview&&data.comments_enabled&&typeof mountComments==="function"){
  const toggle=button("vatra-article-comments-toggle",t[20]),panel=make("section","ui-vatra-article-comments-panel");
  panel.hidden=true;toggle.setAttribute("aria-expanded","false");shell.append(toggle,panel);
  toggle.addEventListener("click",async()=>{
   if(disposed)return;
   const opening=panel.hidden;panel.hidden=!opening;toggle.setAttribute("aria-expanded",String(opening));toggle.textContent=opening?t[21]:t[20];
   if(loaded){cleanup?.setVisible?.(opening);return;}
   if(!opening){attempt?.abort();attempt=null;panel.removeAttribute("aria-busy");return;}
   if(attempt)return;
   const current=new AbortController();attempt=current;panel.textContent="";
   const active=()=>!disposed&&!current.signal.aborted&&attempt===current;
   panel.setAttribute("aria-busy","true");
   try{
    const destroy=await mountComments(panel,postId,{owner,article:data,signal:current.signal});
    if(!active()){if(typeof destroy==="function")destroy();return;}
    if(typeof destroy!=="function")throw Error("Comments unavailable");
    cleanup=destroy;loaded=true;cleanup.setVisible?.(!panel.hidden);
   }catch(_){if(active())panel.textContent=t[22];}
   finally{if(attempt===current){attempt=null;panel.removeAttribute("aria-busy");}}
  });
  if(openComments)queueMicrotask(()=>{if(!disposed&&panel.hidden)toggle.click();});
 }
 container.replaceChildren(shell);listRenderer.start();
 if(!draftPreview&&typeof resolveAuthor==="function")void mediaDeadline(resolveAuthor,mediaLifetime.signal,12000).then(name=>{
  if(!disposed&&typeof name==="string"&&name.trim()&&name.length<=160)byline.textContent=[name,date].filter(Boolean).join(" · ");
 }).catch(()=>{});
 for(const [fig,load] of loaders){if(observer)observer.observe(fig);else void load();}
 return ()=>{if(disposed)return;disposed=true;attempt?.abort();attempt=null;mediaLifetime.abort();listRenderer.dispose();observer?.disconnect();loaders.clear();for(const clear of mediaNodes)clear();cleanup?.();shell.remove();};
}
function mountPreview(container,{id,root,title,excerpt}){
 const url=model().permalink(id,root);
 if(typeof title!=="string"||!title.trim()||typeof excerpt!=="string")throw Error("Invalid article preview");
 const link=make("a","vatra-article-preview");link.href=url;
 link.append(make("strong","vatra-article-preview-title",Array.from(title).slice(0,200).join("")),
  make("p","vatra-article-preview-excerpt",Array.from(excerpt).slice(0,280).join("")));
 container.append(link);return link;
}
const workspaceWords={
 uk:["Чернетки статей","Створити статтю","Без заголовка","Чернеток поки немає","Показати ще","Завантаження…","Не вдалося завантажити чернетки.","Повторити","До чернеток","Зберегти перед виходом не вдалося. Повторіть спробу."],
 en:["Article drafts","Create article","Untitled","No drafts yet","Show more","Loading…","Could not load drafts.","Retry","Back to drafts","Could not save before leaving. Try again."],
 bg:["Чернови на статии","Създаване на статия","Без заглавие","Все още няма чернови","Покажи още","Зареждане…","Черновите не можаха да се заредят.","Опитай отново","Към черновите","Неуспешно запазване преди излизане. Опитайте отново."],
 de:["Artikelentwürfe","Artikel erstellen","Ohne Titel","Noch keine Entwürfe","Mehr anzeigen","Wird geladen…","Entwürfe konnten nicht geladen werden.","Erneut versuchen","Zurück zu Entwürfen","Speichern vor dem Verlassen fehlgeschlagen. Erneut versuchen."],
 fr:["Brouillons d’articles","Créer un article","Sans titre","Aucun brouillon","Afficher plus","Chargement…","Impossible de charger les brouillons.","Réessayer","Retour aux brouillons","Impossible d’enregistrer avant de quitter. Réessayez."],
 it:["Bozze degli articoli","Crea articolo","Senza titolo","Nessuna bozza","Mostra altro","Caricamento…","Impossibile caricare le bozze.","Riprova","Torna alle bozze","Impossibile salvare prima di uscire. Riprova."],
 ka:["სტატიების მონახაზები","სტატიის შექმნა","უსათაურო","მონახაზები ჯერ არ არის","მეტის ჩვენება","იტვირთება…","მონახაზების ჩატვირთვა ვერ მოხერხდა.","ხელახლა ცდა","მონახაზებზე დაბრუნება","გასვლამდე შენახვა ვერ მოხერხდა. სცადეთ ხელახლა."],
 pl:["Wersje robocze artykułów","Utwórz artykuł","Bez tytułu","Brak wersji roboczych","Pokaż więcej","Wczytywanie…","Nie udało się wczytać wersji roboczych.","Spróbuj ponownie","Wróć do wersji roboczych","Nie udało się zapisać przed wyjściem. Spróbuj ponownie."]
};
const draftRefreshWords={uk:"Оновити список",en:"Refresh list",bg:"Обнови списъка",de:"Liste aktualisieren",fr:"Actualiser la liste",it:"Aggiorna elenco",ka:"სიის განახლება",pl:"Odśwież listę"};
const draftDeleteWords={"uk":["Видалити чернетку?","Скасувати","Не вдалося видалити чернетку. Оновіть список і повторіть спробу."],"en":["Delete draft?","Cancel","Could not delete the draft. Refresh the list and try again."],"bg":["Изтриване на черновата?","Отказ","Черновата не можа да бъде изтрита. Обновете списъка и опитайте отново."],"de":["Entwurf löschen?","Abbrechen","Entwurf konnte nicht gelöscht werden. Liste aktualisieren und erneut versuchen."],"fr":["Supprimer le brouillon ?","Annuler","Impossible de supprimer le brouillon. Actualisez la liste et réessayez."],"it":["Eliminare la bozza?","Annulla","Impossibile eliminare la bozza. Aggiorna l’elenco e riprova."],"ka":["წაიშალოს მონახაზი?","გაუქმება","მონახაზი ვერ წაიშალა. განაახლეთ სია და სცადეთ ხელახლა."],"pl":["Usunąć wersję roboczą?","Anuluj","Nie udało się usunąć wersji roboczej. Odśwież listę i spróbuj ponownie."]};
const draftSearchWords={
 uk:["Пошук за назвою","Знайти","Очистити пошук","Чернеток за цим запитом не знайдено."],
 en:["Search by title","Search","Clear search","No drafts match this search."],
 pl:["Szukaj według tytułu","Szukaj","Wyczyść wyszukiwanie","Nie znaleziono pasujących wersji roboczych."],
 de:["Nach Titel suchen","Suchen","Suche löschen","Keine passenden Entwürfe gefunden."],
 fr:["Rechercher par titre","Rechercher","Effacer la recherche","Aucun brouillon correspondant."],
 it:["Cerca per titolo","Cerca","Cancella ricerca","Nessuna bozza corrispondente."],
 ka:["სათაურით ძიება","ძიება","ძიების გასუფთავება","შესაბამისი მონახაზი ვერ მოიძებნა."],
 bg:["Търсене по заглавие","Търси","Изчисти търсенето","Няма съответстващи чернови."]
};
function mountWorkspace(container,{client,userId,owner,initial=null,draftId=null,onPublished=()=>{},onDraftChange=()=>{}}){
 const m=model(),p=window.ARTICLE_PERSISTENCE;
 if(!container||!p||!client)throw Error("Article workspace unavailable");
 const locale=window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk",t=workspaceWords[locale]||workspaceWords.uk;
 const shell=make("section","vatra-article-workspace"),head=make("header","ui-vatra-article-workspace-head");
 const heading=make("h2","vatra-article-workspace-title",t[0]),create=button("vatra-article-workspace-create",t[1]),refresh=button("vatra-article-workspace-refresh",draftRefreshWords[locale]||draftRefreshWords.uk),back=button("vatra-article-workspace-back",t[8]);
 const status=make("p","vatra-article-workspace-status");status.setAttribute("role","status");
 const searchLabels=draftSearchWords[locale]||draftSearchWords.uk,searchForm=make("form","ui-vatra-article-draft-search"),searchInput=make("input","vatra-article-draft-search-input");
 searchInput.type="search";searchInput.placeholder=searchLabels[0];searchInput.setAttribute("aria-label",searchLabels[0]);searchInput.maxLength=400;
 const searchSubmit=button("vatra-article-draft-search-submit",searchLabels[1]),searchClear=button("vatra-article-draft-search-clear",searchLabels[2]);searchSubmit.type="submit";searchClear.hidden=true;searchForm.append(searchInput,searchSubmit,searchClear);
 const list=make("div","ui-vatra-article-draft-list"),more=button("vatra-article-draft-more",t[4]),retry=button("vatra-article-draft-retry",t[7]);
 const body=make("div","ui-vatra-article-workspace-editor");
 head.append(heading,create,refresh,back);shell.append(head,searchForm,status,list,more,retry,body);container.replaceChildren(shell);
 const PAGE=30,seen=new Set();let before=null,activeSearch="",hasMore=false,listLoaded=false,disposed=false,busy=false,editor=null,session=null,copySession=null,converted=false,epoch=0,listGeneration=0,retryAction=null,listController=null,mutationController=null;
 const reportDraft=id=>{try{onDraftChange(id);}catch(_){}};
 function mode(editing){create.hidden=refresh.hidden=list.hidden=searchForm.hidden=editing;back.hidden=body.hidden=!editing;more.hidden=retry.hidden=true;}
 function lock(value){busy=value;create.disabled=refresh.disabled=back.disabled=more.disabled=retry.disabled=searchInput.disabled=searchSubmit.disabled=searchClear.disabled=value;list.inert=value;}
 function clearEditor(){editor?.dispose();session?.dispose();copySession?.dispose();editor=session=copySession=null;converted=false;body.replaceChildren();}
 async function load(reset=false){
  if(disposed||busy||editor)return;
  retryAction=null;
  mode(false);lock(true);status.textContent=t[5];const ticket=++epoch,current=new AbortController();listController=current;
  try{
   const rows=await p.list(client,userId,{limit:PAGE,before:reset?null:before,search:activeSearch,signal:current.signal});
   if(disposed||epoch!==ticket||current.signal.aborted)return;
   if(reset){before=null;listGeneration++;seen.clear();list.replaceChildren();}listLoaded=true;
   for(const row of rows){
    if(seen.has(row.id))continue;seen.add(row.id);
    const generation=listGeneration;
    const currentRow=()=>!disposed&&generation===listGeneration&&seen.has(row.id);
    const item=button("vatra-article-draft-item",row.title?.trim()||t[2]);
    const audienceIndex=["public","friends","only_me"].indexOf(row.visibility),audience=audienceIndex<0?"":labels()[11+audienceIndex];
    let updated="";if(typeof row.updated_at==="string")try{updated=new Intl.DateTimeFormat(locale,{dateStyle:"medium",timeStyle:"short"}).format(new Date(row.updated_at.replace(/(\.\d{3})\d+(?=Z|[+-]\d{2}:\d{2}$)/,"$1")));}catch(_){}
    if(audience||updated){
     const meta=make("span","vatra-article-draft-meta");if(audience)meta.append(make("span","vatra-article-draft-audience",audience));
     if(updated){const stamp=make("time","vatra-article-draft-updated",updated);stamp.dateTime=row.updated_at;meta.append(stamp);}
     item.append(meta);
    }

    item.addEventListener("click",()=>{if(currentRow())void open(row.id);});
    const entry=make("div","ui-vatra-article-draft-row");entry.append(item);
    if(typeof p.removeDraft==="function"&&Number.isSafeInteger(row.revision)&&row.revision>=0){
     const d=draftDeleteWords[locale]||draftDeleteWords.uk,remove=button("vatra-article-draft-delete",labels()[9]),confirm=button("vatra-article-draft-confirm",d[0]),cancel=button("vatra-article-draft-cancel",d[1]);
     confirm.hidden=cancel.hidden=true;
     const reset=()=>{remove.hidden=false;confirm.hidden=cancel.hidden=true;};
     remove.addEventListener("click",()=>{if(busy||!currentRow())return;remove.hidden=true;confirm.hidden=cancel.hidden=false;confirm.focus();});
     cancel.addEventListener("click",()=>{if(currentRow()){reset();remove.focus();}});
     confirm.addEventListener("click",async()=>{
      if(busy||!currentRow()||editor||confirm.hidden)return;lock(true);
      const current=new AbortController();mutationController=current;
      let removed=false;
      try{await p.removeDraft(client,userId,row.id,row.revision,{signal:current.signal});removed=true;}
      catch(_){if(!disposed){status.textContent=d[2];reset();retryAction=()=>load(true);retry.hidden=false;}}
      finally{if(mutationController===current)mutationController=null;if(!disposed)lock(false);}
      if(removed&&!disposed){entry.remove();seen.delete(row.id);void load(true);}
     });
     entry.append(remove,confirm,cancel);
    }
    list.append(entry);
   }
   if(rows.length){const last=rows[rows.length-1];before={id:last.id,updated_at:last.updated_at};}hasMore=rows.length===PAGE;more.hidden=!hasMore;status.textContent=seen.size?"":activeSearch?searchLabels[3]:t[3];
  }catch(_){if(!disposed&&epoch===ticket){if(reset)hasMore=false;status.textContent=t[6];retryAction=()=>load(reset);retry.hidden=false;}}
  finally{if(listController===current)listController=null;if(!disposed&&epoch===ticket)lock(false);}
 }
 async function open(id=null,seed=null){
  if(disposed||busy||editor)return;
  retryAction=null;retry.hidden=true;
  lock(true);status.textContent=t[5];const ticket=++epoch;
  try{
   session=p.create(client,{userId,owner,draftId:id});
   const data=seed?m.normalize(seed,owner):await session.load();
   if(disposed||epoch!==ticket)return;
   converted=!!seed;
   const mediaSupport=window.VATRA_POST_MEDIA;
   const mediaAccess=articleMediaAccess(client,()=>!disposed&&epoch===ticket);
   editor=mountEditor(body,{owner,initial:data,saveDraft:value=>session.saveDraft(value),publish:value=>session.publish(value),saveCopy:async value=>{
    if(disposed||epoch!==ticket)throw Error("Article editor closed");
    const replacement=copySession||(copySession=p.create(client,{userId,owner})),saved=await replacement.saveDraft(value);
    if(disposed||epoch!==ticket||copySession!==replacement)throw Error("Article editor closed");
    if(typeof saved!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(saved))throw Error("Invalid draft ID");
    session.dispose();session=replacement;copySession=null;return saved;
   },mediaSupport,onDraftSaved:saved=>{if(!disposed&&epoch===ticket)reportDraft(saved);},
    uploadMedia:async (file,signal)=>{
     const media=await window.VATRA_FEATURES.load("comment-media");
     if(disposed||epoch!==ticket||signal?.aborted)throw Error("Article editor closed");
     return media.upload(client,String(owner),file,{signal});
    },
    discardMedia:async item=>{
     const media=await window.VATRA_FEATURES.load("comment-media");
     const {data,error}=await client.auth.getUser();
     if(error||data?.user?.id!==userId)return;
     await media.removeGallery(client,[item]);
    },
    resolveMedia:mediaAccess.resolve,forgetMedia:mediaAccess.forget,onPublished:postId=>{
    if(disposed)return;
    clearEditor();lock(false);mode(false);reportDraft(null);void load(true);onPublished(postId);
   }});
   mode(true);status.textContent="";reportDraft(id);
   if(!mediaSupport&&window.VATRA_FEATURES?.load){const currentEditor=editor;void window.VATRA_FEATURES.load("comment-media").then(media=>{if(!disposed&&epoch===ticket&&editor===currentEditor)currentEditor.setMediaSupport(media);}).catch(()=>{});}
   if(converted)void editor.save();
  }catch(_){if(!disposed&&epoch===ticket){clearEditor();status.textContent=t[6];mode(false);back.hidden=listLoaded;more.hidden=!hasMore;retryAction=()=>open(id,seed);retry.hidden=false;}}
  finally{if(!disposed&&epoch===ticket)lock(false);}
 }
 back.addEventListener("click",async()=>{
  if(disposed||busy)return;
  if(!editor){if(!back.hidden&&!listLoaded){reportDraft(null);void load(true);}return;}
  if(!editor.canLeave())return;
  lock(true);body.inert=true;
  try{
   if((editor.hasChanges()||converted)&&!await editor.save()){status.textContent=t[9];return;}
   if(disposed)return;
   clearEditor();mode(false);status.textContent="";reportDraft(null);
  }finally{if(!disposed){body.inert=false;lock(false);}}
  if(!disposed&&!editor)void load(true);
 });
 function applySearch(term){
  if(disposed||busy||editor||searchForm.hidden)return;
  if(!back.hidden&&!listLoaded)reportDraft(null);
  if(term!==activeSearch){activeSearch=term;listGeneration++;seen.clear();before=null;hasMore=false;list.replaceChildren();}
  searchInput.value=term;searchClear.hidden=!term;void load(true);
 }
 searchForm.addEventListener("submit",event=>{event.preventDefault();applySearch(Array.from(searchInput.value.trim()).slice(0,200).join(""));});
 searchClear.addEventListener("click",()=>applySearch(""));
 refresh.addEventListener("click",()=>{if(disposed||busy||editor||refresh.hidden)return;if(!back.hidden&&!listLoaded)reportDraft(null);void load(true);});
 create.addEventListener("click",()=>void open());more.addEventListener("click",()=>void load());retry.addEventListener("click",()=>{if(!disposed&&!busy)void retryAction?.();});
 mode(false);if(draftId)void open(draftId);else if(initial)void open(null,initial);else void load(true);
 return Object.freeze({dispose(){disposed=true;epoch++;retryAction=null;listController?.abort();listController=null;mutationController?.abort();mutationController=null;clearEditor();shell.remove();}});
}
const readerUnavailable={
 uk:"Стаття недоступна.",en:"Article unavailable.",pl:"Artykuł niedostępny.",de:"Artikel nicht verfügbar.",fr:"Article indisponible.",it:"Articolo non disponibile.",ka:"სტატია მიუწვდომელია.",bg:"Статията не е достъпна."
};
function mountPublished(container,{client,userId,postId,root,mountComments,openComments=false}){
 const p=window.ARTICLE_PERSISTENCE;
 if(!container||!p?.loadPublished)throw Error("Article reader unavailable");
 const locale=window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk",t=workspaceWords[locale]||workspaceWords.uk;
 const shell=make("section","vatra-article-workspace"),status=make("p","vatra-article-workspace-status"),retry=button("vatra-article-draft-retry",t[7]),body=make("div","ui-vatra-article-workspace-editor");
 status.setAttribute("role","status");retry.hidden=true;shell.append(status,retry,body);container.replaceChildren(shell);
 let disposed=false,controller=null,cleanup=null;
 async function load(){
  if(disposed||controller)return;
  const current=new AbortController();controller=current;status.textContent=t[5];retry.hidden=true;body.setAttribute("aria-busy","true");
  try{
   const result=await p.loadPublished(client,postId,{signal:current.signal});
   if(disposed||current.signal.aborted)return;
   if(!result){status.textContent=readerUnavailable[locale]||readerUnavailable.uk;return;}
   const mediaAccess=articleMediaAccess(client,()=>!disposed&&!current.signal.aborted);
   let date="";
   if(result.createdAt)try{date=new Intl.DateTimeFormat(locale,{dateStyle:"medium",timeStyle:"short"}).format(new Date(result.createdAt));}catch(_){}
   const resolveAuthor=userId&&window.VATRA_FEATURES?.load?async (signal,check)=>{
    if(disposed||signal.aborted)return "";
    const names=await window.VATRA_FEATURES.load("comment-names");
    check();if(disposed||signal.aborted)return "";
    names.bindViewer(client,userId);
    const {data,error}=await names.get(client,[result.owner]);
    if(disposed||signal.aborted||error||!Array.isArray(data))return "";
    return data.find(row=>String(row?.vatra_id)===result.owner)?.display_name||"";
   }:undefined;
   cleanup=mountReader(body,{...result,root,mountComments,openComments,date,resolveAuthor,
    resolveMedia:(item,signal,check)=>mediaAccess.resolve(item,false,signal,check),
    forgetMedia:(item,url,signal,check)=>mediaAccess.forget(item,url,false,signal,check)});status.textContent="";
  }catch(_){
   if(!disposed&&!current.signal.aborted){status.textContent=readerUnavailable[locale]||readerUnavailable.uk;retry.hidden=false;}
  }finally{if(controller===current){controller=null;body.removeAttribute("aria-busy");}}
 }
 retry.addEventListener("click",()=>void load());
 void load();
 return ()=>{disposed=true;controller?.abort();cleanup?.();shell.remove();};
}
function mountRoute(container,{client,userId,owner,root,url,initial=null,onPublished,mountComments,onDraftChange}){
 const route=new URL(url,root),base=new URL(root);
 if(route.origin!==base.origin||![new URL("article",base).pathname,new URL("article.html",base).pathname].includes(route.pathname))throw Error("Article route unavailable");
 const ids=route.searchParams.getAll("id"),drafts=route.searchParams.getAll("draft"),valid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
 if(ids.length+drafts.length>1||[...ids,...drafts].some(id=>!valid.test(id)))throw Error("Invalid article ID");
 const comments=route.searchParams.getAll("comment");
 if(comments.length>1||comments.some(id=>!valid.test(id))||comments.length&&ids.length!==1)throw Error("Invalid article comment");
 if(ids.length===1)return mountPublished(container,{client,userId,postId:ids[0],root,mountComments,openComments:comments.length===1});
 if(!userId||!owner)throw Error("Article sign-in required");
 const workspace=mountWorkspace(container,{client,userId,owner,initial,draftId:drafts[0]?.toLowerCase()||null,onPublished,onDraftChange});
 return ()=>workspace.dispose();
}
window.ARTICLE_UI=Object.freeze({mountEditor,mountReader,mountPreview,mountWorkspace,mountPublished,mountRoute});
})();
