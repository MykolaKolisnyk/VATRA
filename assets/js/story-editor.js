(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
const script=document.currentScript?.src||location.href;
const W=540,H=960,MAX_DRAFTS=6,MAX_IMAGE_PIXELS=16000000;
const palette=["#ffffff","#202938","#b6a99e","#427deb","#20b486","#ffcd42","#f65379","#a697f4","#8054ec","#ef5aa9","#fb913f","#a8d72f","#73d3f3","#5b6573","#dcd3ca","#e9edf4"];
const backgrounds=[["#385ee4","#9759df"],["#176fbc","#65c7dc"],["#ed7591","#7f55bb"],["#1b927c","#91d4a7"],["#ff904d","#ffd56a"],["#232b46","#615a9c"],["#f4d9cb","#f7bbda"],["#e7edf7","#c9d9fc"]];
const fonts=[["Onest","Onest"],["Georgia","Georgia"],["Arial","Arial"],["Verdana","Verdana"],["Courier New","Courier New"]];
const filterNames=[["Оригінал","Original"],["Ватра","Flame"],["Світанок","Dawn"],["Прохолода","Cool"],["Монохром","Mono"],["Вінтаж","Vintage"],["Карпати","Carpathians"],["Бурштин","Amber"],["Полонина","Meadow"],["Туман","Mist"],["Захід сонця","Sunset"],["Океан","Ocean"],["Льон","Linen"],["Плівка","Film"],["Сепія","Sepia"],["Іній","Frost"],["Вишня","Cherry"],["Срібло","Silver"],["Мед","Honey"],["Гроза","Storm"]];
const filterValues=[[1,1,1,0],[1.06,1.1,1.24,.12],[1.16,.95,1.15,.1],[1.02,1.07,.9,0],[1,1.12,0,0],[.99,.92,.7,.48],[1.03,1.12,1.18,0],[1.05,1.09,1.08,.25],[1.08,1.05,1.25,.04],[1.12,.76,.65,0],[.97,1.2,1.2,.38],[1,1.14,1.12,0],[1.15,.84,.75,.18],[.95,1.28,.8,.1],[1.04,.92,0,.75],[1.1,1.08,.7,0],[.98,1.12,1.38,.12],[1.05,1.28,0,0],[1.12,1.04,1.12,.4],[.84,1.35,.55,0]];
const translate=(uk,en)=>document.documentElement.lang==="en"?en:(window.VATRA_LANGUAGE?.translate?.(uk)||uk);
const node=(tag,cls,value)=>{const el=document.createElement(tag);el.className=cls;if(value!==undefined)el.textContent=value;return el;};
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const symbol=kind=>{const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");for(const [k,v] of Object.entries({viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":"1.8","stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":"true"}))svg.setAttribute(k,v);const paths={text:"M4 19 10 5l6 14M6.5 13h7M18 12v7M16 14a2 2 0 0 1 4 0v5",brush:"m14 6 4-4 4 4-10 10-4-4ZM8 12c-4 0-4 4-4 6l-2 2c5 1 10-1 10-5",background:"M3 5h18v14H3zM3 16l6-6 5 5 3-3 4 4M15 8h.01",filters:"M9 10a5 5 0 1 0 6 0M12 3a5 5 0 1 0 0 10 5 5 0 0 0 0-10M7 12a5 5 0 1 0 5 8M17 12a5 5 0 1 1-5 8",adjust:"M4 6h16M4 12h16M4 18h16M8 4v4M16 10v4M10 16v4",undo:"M9 5 4 10l5 5M4 10h10a5 5 0 0 1 0 10",redo:"m15 5 5 5-5 5m5-5H10a5 5 0 0 0 0 10",close:"m6 6 12 12M18 6 6 18",upload:"M12 16V4m-5 5 5-5 5 5M4 15v5h16v-5",left:"M4 6h16M4 10h10M4 14h16M4 18h10",center:"M4 6h16M7 10h10M4 14h16M7 18h10",right:"M4 6h16M10 10h10M4 14h16M10 18h10",back:"m15 5-7 7 7 7"};const p=document.createElementNS(ns,"path");p.setAttribute("d",paths[kind]||paths.background);svg.append(p);return svg;};

const freshPhoto=()=>({fit:"cover",zoom:100,x:0,y:0});
const fresh=()=>({background:null,media:null,kind:null,photo:freshPhoto(),texts:[],strokes:[],filter:0,intensity:100,adjust:{brightness:0,contrast:0,warmth:0,saturation:0,vignette:0,sharpness:0,noise:0},caption:""});
function mount({dialog,trigger,client,id,prefix,onPublished}){
 if(!dialog||!trigger||!client||!(/^[1-9][0-9]{0,18}$/.test(String(id)))||dialog.dataset.storyEditor)return;
 dialog.dataset.storyEditor="true";
 const e=(tag,suffix,value)=>node(tag,"ui-vatra-story-"+suffix+"-001",value);
 const tr=(uk,en)=>translate(uk,en);
 const button=(suffix,label,fn,ident)=>{const b=node("button","vatra-story-"+suffix+"-001",label);b.type="button";if(ident)b.id=ident;b.addEventListener("click",fn);return b;};
 const form=e("form","form");form.id=prefix+"-form";
 const header=e("header","header"),title=node("h2","vatra-story-title-001",tr("Нова історія","New story"));title.id=prefix+"-title";
 const close=button("close","",()=>requestClose(),prefix+"-cancel");close.append(symbol("close"));close.setAttribute("aria-label",tr("Закрити","Close"));header.append(title,close);
 const work=e("div","workspace"),stage=e("div","stage"),surface=e("div","surface");surface.id=prefix+"-media-preview";
 const canvas=e("canvas","canvas");canvas.width=W;canvas.height=H;canvas.setAttribute("aria-label",tr("Попередній перегляд історії","Story preview"));canvas.setAttribute("role","img");canvas.hidden=true;
 const video=e("video","video");video.controls=true;video.playsInline=true;video.preload="metadata";video.hidden=true;
 const empty=e("div","empty"),uploadIcon=e("span","upload-icon");uploadIcon.append(symbol("upload"));uploadIcon.setAttribute("aria-hidden","true");
 const dropCopy=node("p","vatra-story-drop-copy-001",tr("Перетягніть сюди фото або відео","Drag a photo or video here"));
 const file=e("input","file");file.multiple=true;file.id=prefix==="feed-story"?prefix+"-media":prefix+"-media-input";file.type="file";file.accept="image/*,"+window.VATRA_POST_MEDIA.VIDEO_ACCEPT;file.hidden=true;
 const choose=button("choose",tr("Вибрати файл","Choose file"),()=>file.click(),prefix+"-media-choose");
 const pickBackground=button("empty-background",tr("Вибрати фон","Choose background"),()=>setPanel("background"));
 empty.append(uploadIcon,dropCopy,choose,pickBackground);
 const history=e("div","history"),undo=button("undo","",()=>restore(-1)),redo=button("redo","",()=>restore(1));undo.append(symbol("undo"));redo.append(symbol("redo"));undo.setAttribute("aria-label",tr("Скасувати дію","Undo"));redo.setAttribute("aria-label",tr("Повторити дію","Redo"));history.append(undo,redo);
 const inlineInput=e("textarea","inline-text");inlineInput.hidden=true;inlineInput.maxLength=260;inlineInput.setAttribute("aria-label",tr("Текст історії","Story text"));inlineInput.placeholder=tr("Розкажіть усім…","Tell your story…");
 surface.append(canvas,video,empty,history,inlineInput);
 const mediaActions=e("div","media-actions"),replace=button("replace",tr("Вибрати файл","Choose file"),()=>{replaceNext=true;file.multiple=false;file.click();}),remove=button("remove",tr("Прибрати медіа","Remove media"),()=>{mutate(()=>{state.media=null;state.kind=null;state.caption="";});setPanel(active);},prefix+"-media-remove");
 const frame=button("frame",tr("Область відображення","Display area"),()=>setPanel("media"));frame.setAttribute("aria-pressed","false");
 mediaActions.append(file,replace,frame,remove);const strip=e("div","draft-strip");stage.append(surface,strip,mediaActions);
 const sidebar=e("div","sidebar"),nav=e("nav","tools"),panel=e("section","panel");
 const toolDefs=[
  ["text","Текст","Text"],["brush","Пензель","Brush"],
  ["background","Тло","Background"],["filters","Фільтри","Filters"],["adjust","Корекція кольору","Color correction"]
 ];
 const toolButtons=new Map();
 for(const [key,uk,en] of toolDefs){const b=button("tool-"+key,"",()=>setPanel(key));const pict=node("span","ui-vatra-story-tool-icon-"+key+"-001"),label=node("span","vatra-story-tool-label-"+key+"-001",tr(uk,en));pict.append(symbol(key));pict.setAttribute("aria-hidden","true");b.setAttribute("aria-label",tr(uk,en));b.title=tr(uk,en);b.append(pict,label);b.setAttribute("aria-pressed","false");toolButtons.set(key,b);nav.append(b);}
 sidebar.append(nav,panel);work.append(stage,sidebar);
 const footer=e("footer","editor-footer"),info=e("div","info");
 const audience=node("select","vatra-story-audience-001"),time=node("span","vatra-story-duration-001",tr("24 години","24 hours"));
 audience.id=prefix+"-audience";audience.setAttribute("aria-label",tr("Видимість","Visibility"));
 for(const [value,uk,en] of [["friends","Для друзів","Friends only"],["public","Публічно","Public"]]){const option=node("option","vatra-story-audience-option-001",tr(uk,en));option.value=value;audience.append(option);}
 const audienceField=node("label","ui-vatra-story-audience-field-001");audienceField.htmlFor=audience.id;audienceField.append(node("span","vatra-story-audience-label-001",tr("Видимість","Visibility")),audience);
 info.append(audienceField,time);
 const error=node("p","vatra-story-error-001");error.id=prefix+"-error";error.setAttribute("role","status");error.hidden=true;
 const save=button("publish",tr("Опублікувати","Publish"),()=>{},prefix+"-save");save.type="submit";save.disabled=true;
 const progress=e("progress","publish-progress");progress.hidden=true;progress.max=1;progress.value=0;progress.setAttribute("aria-label",tr("Опублікувати","Publish"));
 const stop=button("stop-publish",tr("Скасувати","Cancel"),()=>{if(publishing){stopRequested=true;stop.disabled=true;}});stop.hidden=true;
 const uploadStatus=e("div","upload-status");uploadStatus.hidden=true;const uploadCopy=node("span","vatra-story-upload-copy-001",tr("Завантаження медіа…","Loading media…"));uploadCopy.setAttribute("role","status");uploadStatus.append(uploadCopy,stop,progress);surface.append(uploadStatus);
 footer.append(info,error,save);form.append(header,work,footer);const confirm=e("dialog","discard-dialog");const confirmTitle=node("h3","vatra-story-discard-title-001",tr("Закрити редактор?","Close editor?"));confirmTitle.id=prefix+"-discard-title";confirm.setAttribute("aria-labelledby",confirmTitle.id);const confirmCopy=node("p","vatra-story-discard-copy-001",tr("Незбережені зміни буде втрачено.","Unsaved changes will be lost."));const confirmActions=e("div","discard-actions");const keep=button("discard-keep",tr("Продовжити","Continue editing"),()=>confirm.close());keep.autofocus=true;const discard=button("discard-confirm",tr("Закрити","Close"),()=>{confirm.close();dialog.close();});confirmActions.append(keep,discard);confirm.append(confirmTitle,confirmCopy,confirmActions);dialog.replaceChildren(form,confirm);
 let state=fresh(),back=[],forward=[],assets=new Map(),assetSerial=0,layerSerial=0,active="overview",selected=null,brush={color:"#ffffff",width:18,opacity:1},pointer=null,loading=false,publishing=false,request=0,conversion=null;
 let drafts=[],draftIndex=0,replaceNext=false,publishedAny=false,stopRequested=false;
 let previewBase=null,previewKey="",inlineEdit=null;
 const clone=()=>JSON.parse(JSON.stringify(state));
 const snapshot=()=>({state,back,forward,selected,active,brush,visibility:audience.value});
 const blank=()=>({state:fresh(),back:[],forward:[],selected:null,active:"overview",brush:{color:"#ffffff",width:18,opacity:1},visibility:"friends"});
 const hasDraftArt=s=>!!(s.media||s.background||s.texts.some(a=>a.text.trim())||s.strokes.length);
 function rememberDraft(){drafts[draftIndex]=snapshot();}
 function selectDraft(index){
  if(index<0||index>=drafts.length)return;
  rememberDraft();draftIndex=index;({state,back,forward,selected,active,brush}=drafts[index]);audience.value=drafts[index].visibility;pointer=null;
  render();setPanel(active);paintStrip();
 }
 function pruneAssets(){
  const used=new Set();for(const d of drafts){for(const s of [d.state,...d.back,...d.forward])if(s.media)used.add(s.media);}
  for(const [key,a] of assets)if(!used.has(key)){URL.revokeObjectURL(a.url);assets.delete(key);}
 }
 function paintStrip(){
  strip.replaceChildren();for(let i=0;i<drafts.length;i++){
   const s=i===draftIndex?state:drafts[i].state,b=button("draft-item",String(i+1),()=>{if(!publishing&&!loading)selectDraft(i);});
   b.setAttribute("aria-label",tr("Історія","Story")+" "+(i+1));b.setAttribute("aria-pressed",String(i===draftIndex));
   const a=assets.get(s.media);if(a?.img){const img=e("img","draft-thumb");img.src=a.url;img.alt="";b.prepend(img);}
   else if(Array.isArray(s.background))b.style.background="linear-gradient(135deg,"+s.background.join(",")+")";else if(s.background)b.style.background=s.background;
   b.disabled=publishing||loading;strip.append(b);
  }
  const add=button("draft-add","+",()=>{if(publishing||loading||drafts.length>=MAX_DRAFTS)return;rememberDraft();drafts.push(blank());selectDraft(drafts.length-1);});add.setAttribute("aria-label",tr("Додати історію","Add story"));add.disabled=publishing||loading||drafts.length>=MAX_DRAFTS;strip.append(add);
  if(drafts.length>1){const del=button("draft-remove","×",()=>{if(publishing||loading)return;drafts.splice(draftIndex,1);draftIndex=Math.min(draftIndex,drafts.length-1);({state,back,forward,selected,active,brush}=drafts[draftIndex]);audience.value=drafts[draftIndex].visibility;pointer=null;pruneAssets();render();setPanel(active);paintStrip();});del.setAttribute("aria-label",tr("Видалити історію","Delete story"));del.disabled=publishing||loading;strip.append(del);}
 }

 const note=value=>{error.textContent=value||"";error.hidden=!value;};
 const checkpoint=()=>{back.push(clone());if(back.length>25)back.shift();forward=[];};
 const changed=()=>{rememberDraft();pruneAssets();render();paintStrip();};
 const mutate=fn=>{if(publishing||loading)return;checkpoint();fn();changed();};
 const restore=dir=>{if(publishing||loading||pointer)return;const src=dir<0?back:forward,dst=dir<0?forward:back;if(!src.length)return;dst.push(clone());state=src.pop();selected=null;changed();setPanel(active);};
 const reset=()=>{conversion?.abort();conversion=null;inlineEdit=null;inlineInput.hidden=true;previewBase=null;previewKey="";request++;loading=false;pointer=null;state=fresh();audience.value="friends";selected=null;back=[];forward=[];for(const a of assets.values())if(a.url)URL.revokeObjectURL(a.url);assets.clear();file.value="";video.pause();video.removeAttribute("src");video.load();note("");progress.hidden=true;progress.value=0;active="overview";brush={color:"#ffffff",width:18,opacity:1};replaceNext=false;publishedAny=false;stopRequested=false;stop.hidden=true;stop.disabled=false;uploadStatus.hidden=true;draftIndex=0;drafts=[snapshot()];render();setPanel("overview");paintStrip();};
 const hasArt=()=>!!(state.media||state.background||state.texts.some(a=>a.text.trim())||state.strokes.length);
 const requestClose=()=>{if(publishing)return;if(hasArt()||drafts.some((d,i)=>i!==draftIndex&&hasDraftArt(d.state))||loading){if(!confirm.open)confirm.showModal();}else dialog.close();};
 const addAsset=(file,img,url)=>{const key=String(++assetSerial);assets.set(key,{file,img,url});return key;};
 const filterString=()=>{const f=filterValues[state.filter]||filterValues[0],s=state.intensity/100,a=state.adjust;return "brightness("+Math.max(.1,1+(f[0]-1)*s+a.brightness/100)+") contrast("+Math.max(.1,1+(f[1]-1)*s+a.contrast/100)+") saturate("+Math.max(0,1+(f[2]-1)*s+a.saturation/100)+") sepia("+Math.min(1,f[3]*s+Math.max(0,a.warmth)/180)+") hue-rotate("+Math.min(0,a.warmth)*.5+"deg)";};
 const photoRect=art=>{const {fit,zoom,x,y}=state.photo,iw=art.naturalWidth,ih=art.naturalHeight;const scale=(fit==="contain"?Math.min(W/iw,H/ih):Math.max(W/iw,H/ih))*zoom/100,w=iw*scale,h=ih*scale,dx=Math.abs(W-w)/2,dy=Math.abs(H-h)/2;return {w,h,dx,dy,left:(W-w)/2+dx*x/100,top:(H-h)/2+dy*y/100};};
 const wrap=(ctx,value,max)=>{const lines=[];for(const paragraph of value.split("\n")){let line="";for(const word of paragraph.split(/\s+/)){const next=line?line+" "+word:word;if(ctx.measureText(next).width>max&&line){lines.push(line);line=word;}else line=next;while(ctx.measureText(line).width>max&&Array.from(line).length>1){const chars=Array.from(line);let part="";while(chars.length&&ctx.measureText(part+chars[0]).width<=max)part+=chars.shift();if(!part)break;lines.push(part);line=chars.join("");}}lines.push(line);}return lines.slice(0,24);};
 const textMetrics=(ctx,a)=>{ctx.font="700 "+a.size+"px "+JSON.stringify(a.font)+",Onest,sans-serif";const lines=wrap(ctx,a.text,a.width),lineHeight=a.size*1.22,w=Math.max(60,Math.min(a.width,Math.max(...lines.map(l=>ctx.measureText(l).width),0)+16)),h=Math.max(lineHeight,lines.length*lineHeight)+12;return {lines,lineHeight,w,h};};
 function drawBase(target){
  const ctx=target.getContext("2d");if(!ctx)return;
  ctx.save();ctx.scale(target.width/W,target.height/H);ctx.clearRect(0,0,W,H);
  const fill=state.background||backgrounds[0];if(Array.isArray(fill)){const g=ctx.createLinearGradient(0,0,W,H);g.addColorStop(0,fill[0]);g.addColorStop(1,fill[1]);ctx.fillStyle=g;}else ctx.fillStyle=fill;
  ctx.fillRect(0,0,W,H);
  const art=assets.get(state.media)?.img;
  if(art){const r=photoRect(art);if(!state.background&&state.photo.fit==="contain"){const scale=Math.max(W/art.naturalWidth,H/art.naturalHeight),bw=art.naturalWidth*scale,bh=art.naturalHeight*scale;ctx.save();ctx.filter="blur(20px) brightness(.88)";ctx.drawImage(art,(W-bw)/2,(H-bh)/2,bw,bh);ctx.restore();}ctx.save();ctx.filter=filterString();ctx.drawImage(art,r.left,r.top,r.w,r.h);ctx.restore();}
  else if(state.filter||Object.values(state.adjust).some(Boolean)){const base=document.createElement("canvas");base.width=W;base.height=H;const bx=base.getContext("2d");if(Array.isArray(fill)){const g=bx.createLinearGradient(0,0,W,H);g.addColorStop(0,fill[0]);g.addColorStop(1,fill[1]);bx.fillStyle=g;}else bx.fillStyle=fill;bx.fillRect(0,0,W,H);ctx.save();ctx.filter=filterString();ctx.drawImage(base,0,0);ctx.restore();}
  if(state.adjust.vignette){const g=ctx.createRadialGradient(W/2,H/2,H*.16,W/2,H/2,H*.64);g.addColorStop(0,"transparent");g.addColorStop(1,"rgba(0,0,0,"+(state.adjust.vignette/100)*.85+")");ctx.fillStyle=g;ctx.fillRect(0,0,W,H);}
  ctx.restore();
  const sharp=state.adjust.sharpness/100,noise=state.adjust.noise/100;
  if(!sharp&&!noise)return;
  const w=target.width,h=target.height,pixels=ctx.getImageData(0,0,w,h),d=pixels.data,src=sharp||noise<0?new Uint8ClampedArray(d):d;
  const radius=Math.max(1,Math.round(w/W)),grain=Math.max(0,noise)*30,smooth=Math.max(0,-noise);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=(y*w+x)*4,left=x>=radius?i-radius*4:i,right=x+radius<w?i+radius*4:i,up=y>=radius?i-radius*w*4:i,down=y+radius<h?i+radius*w*4:i;
   let g=0;if(grain){let hash=Math.imul(Math.floor(x/radius)+1,374761393)^Math.imul(Math.floor(y/radius)+1,668265263);hash=Math.imul(hash^(hash>>>13),1274126177);g=(((hash^(hash>>>16))>>>0)/4294967295*2-1)*grain;}
   for(let c=0;c<3;c++){const v=src[i+c],mean=(src[left+c]+src[right+c]+src[up+c]+src[down+c])/4;d[i+c]=v+(v-mean)*sharp+(mean-v)*smooth+g;}
  }
  ctx.putImageData(pixels,0,0);
 }
 function draw(target,decorations=false){
  const ctx=target.getContext("2d");if(!ctx)return;
  if(target===canvas){
   const key=JSON.stringify([state.background,state.media,state.photo,state.filter,state.intensity,state.adjust]);
   if(!previewBase||key!==previewKey){if(!previewBase){previewBase=document.createElement("canvas");previewBase.width=W;previewBase.height=H;}drawBase(previewBase);previewKey=key;}
   ctx.clearRect(0,0,target.width,target.height);ctx.drawImage(previewBase,0,0);
  }else drawBase(target);
  ctx.save();ctx.scale(target.width/W,target.height/H);
  for(const s of state.strokes){if(!s.points.length)continue;ctx.save();ctx.globalAlpha=s.opacity;ctx.strokeStyle=s.color;ctx.fillStyle=s.color;ctx.lineWidth=s.width;ctx.lineCap="round";ctx.lineJoin="round";ctx.beginPath();ctx.moveTo(s.points[0].x,s.points[0].y);for(const p of s.points.slice(1))ctx.lineTo(p.x,p.y);if(s.points.length===1){ctx.arc(s.points[0].x,s.points[0].y,s.width/2,0,Math.PI*2);ctx.fill();}else ctx.stroke();ctx.restore();}
  for(const a of state.texts){if(decorations&&inlineEdit?.layer===a)continue;const m=textMetrics(ctx,a);ctx.textAlign=a.align;ctx.textBaseline="middle";ctx.font="700 "+a.size+"px "+JSON.stringify(a.font)+",Onest,sans-serif";
   if(a.backing){ctx.fillStyle=a.color==="#ffffff"?"rgba(20,29,48,.76)":"rgba(255,255,255,.82)";ctx.beginPath();ctx.roundRect(a.x-m.w/2-6,a.y-m.h/2,m.w+12,m.h,10);ctx.fill();}
   ctx.fillStyle=a.color;const x=a.align==="left"?a.x-m.w/2:a.align==="right"?a.x+m.w/2:a.x;
   m.lines.forEach((line,i)=>ctx.fillText(line,x,a.y+(i-(m.lines.length-1)/2)*m.lineHeight,a.width));
   if(decorations&&selected===a.id){ctx.strokeStyle="#fff";ctx.lineWidth=2;ctx.strokeRect(a.x-m.w/2-6,a.y-m.h/2,m.w+12,m.h);}
  }
  ctx.restore();
 }
 function render(){
  if(inlineEdit&&(publishing||loading||active!=="text"||currentText()!==inlineEdit.layer)){inlineEdit=null;inlineInput.hidden=true;}
  const art=hasArt(),isVideo=state.kind==="video";canvas.hidden=!art||isVideo;video.hidden=!isVideo;empty.hidden=art;history.hidden=!art;surface.dataset.ready=String(art);
  const url=isVideo?assets.get(state.media)?.url:null;
  if(url&&video.getAttribute("src")!==url)video.src=url;
  if(!isVideo&&video.hasAttribute("src")){video.pause();video.removeAttribute("src");video.load();}
  if(art&&!isVideo)draw(canvas,true);
  remove.hidden=!state.media;replace.hidden=!art;frame.hidden=state.kind!=="image";frame.disabled=publishing||loading;frame.setAttribute("aria-pressed",String(active==="media"));undo.disabled=!back.length||publishing||loading;redo.disabled=!forward.length||publishing||loading;
  save.disabled=!(art||drafts.some((d,i)=>i!==draftIndex&&hasDraftArt(d.state)))||publishing||loading;for(const b of strip.querySelectorAll("button"))b.disabled=publishing||loading||(b.classList.contains("vatra-story-draft-add-001")&&drafts.length>=MAX_DRAFTS);audience.disabled=publishing||loading;close.disabled=publishing;replace.disabled=remove.disabled=choose.disabled=pickBackground.disabled=publishing||loading;panel.inert=publishing||loading;
  for(const [key,b] of toolButtons){b.disabled=publishing||loading||(isVideo&&key!=="text")||(!art&&!["text","background"].includes(key));b.setAttribute("aria-pressed",String(key===active));}
  canvas.dataset.tool=active;
  if(inlineEdit)positionInline();
 }
 const currentText=()=>state.texts.find(a=>a.id===selected);
 function positionInline(){
  if(!inlineEdit)return;const a=inlineEdit.layer,scale=canvas.clientWidth/W;if(!scale)return;
  const m=textMetrics(canvas.getContext("2d"),a),width=Math.min(W-12,Math.max(100,a.width)),height=Math.min(H-12,Math.max(a.size*1.5,m.h));
  inlineInput.style.left=clamp(a.x-width/2,6,W-width-6)/W*100+"%";
  inlineInput.style.top=clamp(a.y-height/2,6,H-height-6)/H*100+"%";
  inlineInput.style.width=width/W*100+"%";inlineInput.style.height=height/H*100+"%";
  inlineInput.style.fontFamily=JSON.stringify(a.font)+",Onest,sans-serif";inlineInput.style.fontSize=a.size*scale+"px";inlineInput.style.textAlign=a.align;inlineInput.style.color=a.color;
  inlineInput.style.backgroundColor=a.backing?(a.color==="#ffffff"?"rgba(20,29,48,.76)":"rgba(255,255,255,.82)"):"transparent";
 }
 function beginInline(){
  const a=currentText();if(!a||publishing||loading||state.kind==="video")return;
  inlineEdit={layer:a,remembered:false};inlineInput.value=a.text;inlineInput.hidden=false;render();inlineInput.focus({preventScroll:true});
 }
 function finishInline(){if(!inlineEdit)return;inlineEdit=null;inlineInput.hidden=true;rememberDraft();render();}
 function paintLayerLabel(a){const selectedButton=panel.querySelector('.vatra-story-text-layer-001[aria-pressed="true"]');if(selectedButton){selectedButton.textContent=Array.from(a.text.trim()).slice(0,24).join("")||tr("Текст","Text");selectedButton.title=a.text||selectedButton.textContent;}}
 inlineInput.addEventListener("input",()=>{if(!inlineEdit||publishing||loading)return;const a=inlineEdit.layer;if(!inlineEdit.remembered){checkpoint();inlineEdit.remembered=true;}a.text=inlineInput.value;const other=panel.querySelector(".ui-vatra-story-text-001");if(other)other.value=a.text;paintLayerLabel(a);render();});
 inlineInput.addEventListener("blur",finishInline);
 inlineInput.addEventListener("keydown",event=>{if(event.key==="Escape"){event.preventDefault();event.stopPropagation();finishInline();}});
 if(typeof ResizeObserver==="function")new ResizeObserver(()=>{if(inlineEdit)positionInline();}).observe(canvas);
 const heading=(uk,en)=>{const row=e("div","panel-header"),goBack=button("panel-back","",()=>setPanel("overview"));goBack.append(symbol("back"));goBack.setAttribute("aria-label",tr("Усі інструменти","All tools"));row.append(goBack,node("h3","vatra-story-panel-heading-001",tr(uk,en)));panel.append(row);};
 const description=(uk,en)=>panel.append(node("p","vatra-story-panel-note-001",tr(uk,en)));
 function field(label,suffix,value,min,max,step,apply){
  const line=e("label",suffix+"-field"),name=node("span","vatra-story-"+suffix+"-label-001",label),display=node("output","vatra-story-"+suffix+"-value-001",String(value)),input=e("input",suffix+"-range");
  input.type="range";input.min=min;input.max=max;input.step=step;input.value=value;input.setAttribute("aria-label",label);
  let saved=false;const remember=()=>{if(!saved){checkpoint();saved=true;}};input.addEventListener("input",()=>{if(publishing||loading)return;remember();const v=Number(input.value);display.value=String(v);apply(v);render();});input.addEventListener("change",()=>{saved=false;});
  line.append(name,display,input);panel.append(line);return input;
 }
 function colors(suffix,chosen,apply){
  const grid=e("div",suffix+"-colors");for(const color of palette){const b=button(suffix+"-color","",()=>apply(color));b.style.backgroundColor=color;b.setAttribute("aria-label",color);b.setAttribute("aria-pressed",String(color===chosen));grid.append(b);}panel.append(grid);
 }
 function addText(){mutate(()=>{if(state.texts.length>=12)return;if(!hasArt())state.background=backgrounds[0];const a={id:"text-"+(++layerSerial),text:"",x:W/2,y:H/2,width:W*.8,size:48,font:"Onest",color:"#ffffff",align:"center",backing:false};state.texts.push(a);selected=a.id;});setPanel("text");beginInline();}
 function setPanel(key){
  if(publishing||loading)return;
  if(key==="media"&&state.kind!=="image")key="overview";
  if(state.kind==="video"&&!["text","overview"].includes(key))key="text";
  active=key;sidebar.dataset.panel=key;panel.hidden=key==="overview";panel.replaceChildren();render();if(key==="overview")return;
  if(key==="media"){
   heading("Область відображення","Display area");description("Переміщуйте фото на полотні або скористайтесь повзунками.","Drag the photo on the canvas or use the sliders.");
   const modes=e("div","photo-modes");for(const [fit,uk,en] of [["cover","Заповнити","Fill"],["contain","Ціле фото","Fit photo"]]){const b=button("photo-"+fit,tr(uk,en),()=>{mutate(()=>{state.photo.fit=fit;state.photo.x=0;state.photo.y=0;});setPanel(key);});b.setAttribute("aria-pressed",String(state.photo.fit===fit));modes.append(b);}panel.append(modes);
   field(tr("Масштаб (%)","Zoom (%)"),"photo-zoom",state.photo.zoom,100,300,1,v=>state.photo.zoom=v);
   field(tr("Горизонталь","Horizontal"),"photo-x",state.photo.x,-100,100,1,v=>state.photo.x=v);
   field(tr("Вертикаль","Vertical"),"photo-y",state.photo.y,-100,100,1,v=>state.photo.y=v);
   panel.append(button("photo-reset",tr("Скинути","Reset"),()=>{mutate(()=>state.photo=freshPhoto());setPanel(key);}));
  }else if(key==="text"){
   heading("Текст","Text");
   if(state.kind==="video"){
    description("Відео публікується без перекодування. Можна додати підпис; мальовані шари та фільтри доступні для фото.","Video is published without re-encoding. Add a caption; drawing layers and filters are available for photos.");
    const input=e("textarea","caption");input.maxLength=260;input.value=state.caption;input.placeholder=tr("Підпис до відео","Video caption");input.setAttribute("aria-label",input.placeholder);input.addEventListener("input",()=>{state.caption=input.value;});panel.append(input);return;
   }
   panel.append(button("add-text",tr("＋ Додати текст","+ Add text"),addText));
   if(state.texts.length){const list=e("div","text-layers");for(const layer of state.texts){const name=Array.from(layer.text.trim()).slice(0,24).join("")||tr("Текст","Text"),b=button("text-layer",name,()=>{selected=layer.id;setPanel(key);});b.setAttribute("aria-pressed",String(selected===layer.id));b.title=layer.text||name;list.append(b);}panel.append(list);}
   const a=currentText();if(!a){description("Додайте текст і перемістіть його на полотні.","Add text and move it on the canvas.");return;}
   const text=e("textarea","text");text.id=prefix+"-text";text.maxLength=260;text.value=a.text;text.placeholder=tr("Розкажіть усім…","Tell your story…");text.setAttribute("aria-label",tr("Текст історії","Story text"));
   let remembered=false;text.addEventListener("input",()=>{if(!remembered){checkpoint();remembered=true;}a.text=text.value;paintLayerLabel(a);if(inlineEdit?.layer===a)inlineInput.value=a.text;render();});text.addEventListener("change",()=>{remembered=false;});panel.append(text,button("edit-inline",tr("Текст історії","Story text"),beginInline));
   const fontGrid=e("div","fonts");for(const [name,font] of fonts){const b=button("font",name,()=>{mutate(()=>a.font=font);setPanel(key);});b.style.fontFamily=font;b.setAttribute("aria-pressed",String(a.font===font));fontGrid.append(b);}panel.append(fontGrid);
   field(tr("Розмір тексту","Text size"),"text-size",a.size,20,96,1,v=>a.size=v);
   field(tr("Ширина","Width"),"text-width",Math.round(a.width),100,W-32,1,v=>a.width=v);
   const row=e("div","text-options");for(const align of ["left","center","right"]){const b=button("align-"+align,"",()=>{mutate(()=>a.align=align);setPanel(key);});b.append(symbol(align));b.setAttribute("aria-label",tr(align==="left"?"Ліворуч":align==="right"?"Праворуч":"По центру",align));b.setAttribute("aria-pressed",String(a.align===align));row.append(b);}
   const backing=button("backing",tr("Тло тексту","Text background"),()=>{mutate(()=>a.backing=!a.backing);setPanel(key);});backing.setAttribute("aria-pressed",String(a.backing));row.append(backing);panel.append(row);
   colors("text",a.color,color=>{mutate(()=>a.color=color);setPanel(key);});panel.append(button("delete-text",tr("Видалити текст","Delete text"),()=>{mutate(()=>state.texts=state.texts.filter(x=>x.id!==a.id));selected=null;setPanel(key);}));
  }else if(key==="background"){
   heading("Тло","Background");
   const grid=e("div","backgrounds");const pick=color=>{mutate(()=>{state.background=color;});setPanel(key);};
   for(const color of backgrounds){const b=button("gradient","",()=>pick(color));b.style.background="linear-gradient(145deg,"+color[0]+","+color[1]+")";b.setAttribute("aria-label",color.join(" "));b.setAttribute("aria-pressed",String(JSON.stringify(state.background)===JSON.stringify(color)));grid.append(b);}panel.append(grid);colors("background",state.background,pick);if(state.kind==="image"){panel.append(button("blur-background",tr("Розмиття","Blur"),()=>{mutate(()=>{state.background=null;state.photo.fit="contain";state.photo.x=state.photo.y=0;});setPanel(key);}));}
  }else if(key==="brush"){
   heading("Пензель","Brush");
   const sample=e("canvas","brush-preview");sample.width=240;sample.height=100;sample.setAttribute("aria-hidden","true");panel.append(sample);
   const paintBrush=()=>{const c=sample.getContext("2d");c.clearRect(0,0,240,100);c.save();c.globalAlpha=brush.opacity;c.strokeStyle=brush.color;c.lineWidth=brush.width*.55;c.lineCap="round";c.lineJoin="round";c.beginPath();c.moveTo(28,66);c.lineTo(74,30);c.lineTo(120,66);c.lineTo(166,30);c.lineTo(212,66);c.stroke();c.restore();};paintBrush();
   description("Малюйте мишею або пальцем на полотні.","Draw with your mouse or finger on the canvas.");
   field(tr("Товщина","Thickness"),"brush-width",brush.width,2,80,1,v=>{brush.width=v;paintBrush();});
   field(tr("Інтенсивність","Opacity"),"brush-opacity",Math.round(brush.opacity*100),5,100,1,v=>{brush.opacity=v/100;paintBrush();});
   colors("brush",brush.color,color=>{brush.color=color;setPanel(key);});
  }else if(key==="filters"){
   heading("Фільтри","Filters");field(tr("Інтенсивність","Intensity"),"filter-intensity",state.intensity,0,100,1,v=>state.intensity=v);
   const grid=e("div","filters");for(let i=0;i<filterNames.length;i++){const [uk,en]=filterNames[i],b=button("filter","",()=>{mutate(()=>{if(!hasArt())state.background=backgrounds[0];state.filter=i;});setPanel(key);});const thumb=e("canvas","filter-preview");thumb.width=96;thumb.height=72;thumb.setAttribute("aria-hidden","true");const ctx=thumb.getContext("2d"),f=filterValues[i],fill=state.background||backgrounds[0],art=state.kind==="image"?assets.get(state.media)?.img:null;ctx.filter="brightness("+f[0]+") contrast("+f[1]+") saturate("+f[2]+") sepia("+f[3]+")";if(Array.isArray(fill)){const g=ctx.createLinearGradient(0,0,96,72);g.addColorStop(0,fill[0]);g.addColorStop(1,fill[1]);ctx.fillStyle=g;}else ctx.fillStyle=fill;ctx.fillRect(0,0,96,72);if(art){const scale=Math.min(96/art.naturalWidth,72/art.naturalHeight);ctx.drawImage(art,(96-art.naturalWidth*scale)/2,(72-art.naturalHeight*scale)/2,art.naturalWidth*scale,art.naturalHeight*scale);}b.append(thumb,node("span","vatra-story-filter-label-001",tr(uk,en)));b.setAttribute("aria-pressed",String(state.filter===i));grid.append(b);}panel.append(grid);
  }else if(key==="adjust"){
   heading("Корекція кольору","Color correction");
   for(const [k,uk,en,min,max] of [["brightness","Яскравість","Brightness",-75,75],["contrast","Контраст","Contrast",-75,75],["warmth","Теплота","Warmth",-100,100],["saturation","Насиченість","Saturation",-100,100],["sharpness","Різкість","Sharpness",0,100],["noise","Шум","Noise",-100,100],["vignette","Віньєтка","Vignette",0,100]])field(tr(uk,en),k,state.adjust[k],min,max,1,v=>{state.adjust[k]=v;if(!hasArt())state.background=backgrounds[0];});
   panel.append(button("reset-adjust",tr("Скинути","Reset"),()=>{mutate(()=>state.adjust=fresh().adjust);setPanel(key);}));
  }
 }
 async function loadFile(picked){
  if(!picked||publishing||loading)return;const videoType=window.VATRA_POST_MEDIA.isVideoInput(picked),imageType=typeof picked.type==="string"&&picked.type.startsWith("image/")&&picked.type!=="image/svg+xml";
  if((!videoType&&!imageType)||!picked.size||picked.size>(videoType?52428800:6291456)){note(tr("Виберіть фото, яке підтримує браузер, до 6 МБ або відео до 50 МБ.","Choose a browser-supported photo up to 6 MB or video up to 50 MB."));file.value="";return;}
  const epoch=++request;loading=true;note("");render();let url=null,img=null;
  try{if(videoType){conversion=new AbortController();note(tr("Обробка відео…","Processing video…"));picked=await window.VATRA_POST_MEDIA.prepareVideo(picked,conversion.signal);if(epoch!==request||!dialog.open)return;note("");}url=URL.createObjectURL(picked);if(imageType){img=new Image();img.src=url;await img.decode();if(img.naturalWidth*img.naturalHeight>MAX_IMAGE_PIXELS)throw Error("Image too large");}if(epoch!==request||!dialog.open){URL.revokeObjectURL(url);return;}
   checkpoint();state.media=addAsset(picked,img,url);url=null;state.kind=videoType?"video":"image";state.photo={...freshPhoto(),fit:"contain"};state.caption="";state.texts=[];state.strokes=[];state.filter=0;state.adjust=fresh().adjust;selected=null;active="overview";
  }catch(_){if(url)URL.revokeObjectURL(url);if(epoch===request)note(videoType?tr("Не вдалося обробити відео. Спробуйте менший або інший файл.","Video processing failed. Try a smaller or different file."):tr("Не вдалося відкрити файл.","Could not open the file."));}finally{if(epoch===request){conversion=null;loading=false;file.value="";changed();setPanel(active);}}
 }
 async function loadFiles(files,replaceCurrent=false){
  if(publishing||loading||!files.length)return;
  const available=MAX_DRAFTS-drafts.length+((replaceCurrent||!hasArt())?1:0);
  for(let i=0;i<Math.min(files.length,available);i++){
   if(!dialog.open||publishing)break;
   if(i>0||(!replaceCurrent&&hasArt())){
    if(drafts.length>=MAX_DRAFTS)break;
    rememberDraft();drafts.push(blank());selectDraft(drafts.length-1);
   }
   const expected=request+1;await loadFile(files[i]);if(!dialog.open||request>expected)break;
   rememberDraft();pruneAssets();paintStrip();
  }
  if(files.length>available)note(tr("Максимум 6 історій за раз.","Up to 6 stories at once."));
 }
 file.addEventListener("cancel",()=>{replaceNext=false;file.multiple=true;});
 file.addEventListener("change",()=>{const files=Array.from(file.files||[]),replaceCurrent=replaceNext;replaceNext=false;file.multiple=true;void loadFiles(files,replaceCurrent);});
 for(const type of ["dragenter","dragover","dragleave","drop"])surface.addEventListener(type,event=>{event.preventDefault();if(type==="dragenter"||type==="dragover")surface.dataset.drag="true";else delete surface.dataset.drag;if(type==="drop")void loadFiles(Array.from(event.dataTransfer?.files||[]));});
 const point=event=>{const r=canvas.getBoundingClientRect();return{x:clamp((event.clientX-r.left)*W/r.width,0,W),y:clamp((event.clientY-r.top)*H/r.height,0,H)};};
 canvas.addEventListener("pointerdown",event=>{
  if(publishing||loading||!event.isPrimary||event.button!==0)return;event.preventDefault();const p=point(event);
  if(active==="media"){const art=assets.get(state.media)?.img;if(!art)return;const r=photoRect(art);checkpoint();pointer={id:event.pointerId,photo:true,start:p,x:state.photo.x,y:state.photo.y,dx:r.dx,dy:r.dy};}
  else if(active==="brush"){if(state.strokes.length>=80)return;checkpoint();const stroke={color:brush.color,width:brush.width,opacity:brush.opacity,points:[p]};state.strokes.push(stroke);pointer={id:event.pointerId,stroke};}
  else{const ctx=canvas.getContext("2d");let layer=null,type=null;for(const a of [...state.texts].reverse()){const m=textMetrics(ctx,a);if(Math.abs(p.x-a.x)<m.w/2+12&&Math.abs(p.y-a.y)<m.h/2+12){layer=a;type="text";break;}}if(!layer){selected=null;setPanel(active);return;}selected=layer.id;checkpoint();pointer={id:event.pointerId,layer,dx:layer.x-p.x,dy:layer.y-p.y};setPanel(type);}
  canvas.setPointerCapture(event.pointerId);render();
 });
 canvas.addEventListener("dblclick",()=>{if(active==="text"&&currentText())beginInline();});
 canvas.addEventListener("pointermove",event=>{if(!pointer||pointer.id!==event.pointerId)return;const p=point(event);if(pointer.photo){for(const axis of ["x","y"]){const limit=axis==="x"?pointer.dx:pointer.dy;state.photo[axis]=limit>0?Math.round(clamp(pointer[axis]+(p[axis]-pointer.start[axis])*100/limit,-100,100)):0;const input=panel.querySelector(".ui-vatra-story-photo-"+axis+"-range-001"),output=panel.querySelector(".vatra-story-photo-"+axis+"-value-001");if(input)input.value=String(state.photo[axis]);if(output)output.value=String(state.photo[axis]);}}else if(pointer.stroke){if(pointer.stroke.points.length<2000)pointer.stroke.points.push(p);}else{pointer.layer.x=clamp(p.x+pointer.dx,0,W);pointer.layer.y=clamp(p.y+pointer.dy,0,H);}render();});
 for(const type of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(type,()=>{pointer=null;});
 form.addEventListener("submit",async event=>{
  event.preventDefault();if(save.disabled||publishing)return;rememberDraft();drafts=drafts.filter(d=>hasDraftArt(d.state));if(!drafts.length)return;draftIndex=0;({state,back,forward,selected,active,brush}=drafts[0]);audience.value=drafts[0].visibility;publishing=true;stopRequested=false;stop.hidden=false;stop.disabled=false;progress.max=drafts.length;progress.value=0;progress.hidden=false;uploadStatus.hidden=false;note("");render();paintStrip();
  while(drafts.length&&!stopRequested){let uploaded=null,inserted=false;
  try{let fileToPublish,body="";
   if(state.kind==="video"){fileToPublish=assets.get(state.media)?.file;body=state.caption.trim();}
   else{await document.fonts?.ready;const out=document.createElement("canvas");out.width=1080;out.height=1920;draw(out);let blob=await new Promise(resolve=>out.toBlob(resolve,"image/webp",.91));if(!blob||!["image/webp","image/png","image/jpeg"].includes(blob.type)||blob.size>6291456)throw Error("Story encoding failed");const ext=blob.type==="image/webp"?"webp":blob.type==="image/jpeg"?"jpg":"png";fileToPublish=new File([blob],"vatra-story."+ext,{type:blob.type});}
   if(stopRequested)break;
    if(!fileToPublish)throw Error("Missing story media");
   uploaded=await window.VATRA_POST_MEDIA.uploadStory(client,id,fileToPublish);
   if(!uploaded||!["image","video"].includes(uploaded.media_kind)||typeof uploaded.media_path!=="string"||!uploaded.media_path.startsWith(String(id)+"/story-media/"))throw Error("Invalid uploaded story metadata");
   if(stopRequested){try{const cleanup=await window.VATRA_POST_MEDIA.remove(client,uploaded);if(cleanup?.error)throw cleanup.error;}catch(_){note(tr("Не вдалося опублікувати історію. Спробуйте ще раз.","Could not publish the story. Try again."));}break;}
   const visibility=drafts[0].visibility==="public"?"public":"friends";
   const {error:insertError}=await window.COLUMN_CONTRACT.run(client,"stories",fields=>client.from("stories").insert(fields.payload({author_vatra_id:String(id),body,theme:0,visibility,media_kind:uploaded.media_kind,media_path:uploaded.media_path})));
   if(insertError){const failure=Error("Story insert failed");failure.code=insertError.code;failure.constraint=insertError.message?.match(/vatra_stories_[a-z_]+_check/)?.[0];throw failure;}inserted=true;
  }catch(error){if(uploaded&&!inserted)try{await window.VATRA_POST_MEDIA.remove(client,uploaded);}catch(_){}if(error?.code)console.warn("VATRA story publication rejected",String(error.code),error.constraint||"");note(error?.code==="23514"?tr("Не вдалося зберегти медіафайл історії. Повторіть спробу з новим файлом.","The story media failed validation. Try again with a new file."):tr("Не вдалося опублікувати історію. Спробуйте ще раз.","Could not publish the story. Try again."));}
  if(!inserted)break;
   publishedAny=true;drafts.shift();progress.value++;if(!drafts.length)break;
   ({state,back,forward,selected,active,brush}=drafts[0]);audience.value=drafts[0].visibility;pruneAssets();render();paintStrip();
  }
  publishing=false;stop.hidden=true;stop.disabled=false;progress.hidden=true;uploadStatus.hidden=true;
  if(!drafts.length){dialog.close();return;}
  draftIndex=0;render();setPanel(active);paintStrip();
 });
 trigger.addEventListener("click",()=>{if(dialog.open)return;reset();dialog.showModal();});
 dialog.addEventListener("cancel",event=>{if(event.target!==dialog)return;event.preventDefault();requestClose();});
 dialog.addEventListener("close",()=>{if(!dialog.open&&!publishing){const published=publishedAny;reset();if(published)try{onPublished?.();}catch(_){}}});
 drafts=[snapshot()];render();setPanel("overview");paintStrip();
}
window.VATRA_STORY_EDITOR=Object.freeze({mount});
})();