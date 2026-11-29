(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
const MIME={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"},MAX_PIXELS=16000000,MAX_BYTES=31457280;
const presets={original:[0,0,0,0],carpathians:[3,12,18,-8],amber:[5,9,8,25],dawn:[12,-12,-10,12],midnight:[-12,18,-18,-20],mono:[0,14,-100,0]};
const initial=()=>({filter:"original",strength:50,exposure:0,contrast:0,saturation:0,temperature:0,vignette:0,sharpness:0,noise:0,blur:"radial",blurAmount:0,radius:35,blurX:50,blurY:50,blurAngle:0,cropRatio:"free",cropWidth:100,cropHeight:100,cropScale:100,cropX:50,cropY:50,rotation:0,flipX:false,flipY:false,layers:[]});
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const make=(tag,cls,label)=>{const e=document.createElement(tag);e.className=cls;if(label!==undefined)e.textContent=label;return e;};
const button=(cls,label)=>{const b=make("button",cls,label);b.type="button";return b;};
const surface=(w,h)=>{const c=document.createElement("canvas");c.width=w;c.height=h;return c;};
const cropRatios={"1:1":1,"4:5":4/5,"16:9":16/9,"9:16":9/16,"3:2":3/2};
function cropRect(state,w,h){
 let cw=w*state.cropWidth/100,ch=h*state.cropHeight/100;
 const ratio=cropRatios[state.cropRatio];
 if(ratio){cw=Math.min(w,h*ratio)*state.cropScale/100;ch=cw/ratio;}
 const width=clamp(Math.round(cw),1,w),height=clamp(Math.round(ch),1,h);
 return {x:Math.round((w-width)*state.cropX/100),y:Math.round((h-height)*state.cropY/100),width,height};
}
function geometry(state,w,h){
 const rect=cropRect(state,w,h),swap=state.rotation%180!==0;
 return {...rect,outWidth:swap?rect.height:rect.width,outHeight:swap?rect.width:rect.height};
}
function transformed(state,w,h){
 const g=geometry(state,w,h);
 return g.width!==w||g.height!==h||state.rotation!==0||state.flipX||state.flipY;
}
function drawTransformed(canvas,source,state,w,h){
 const g=geometry(state,w,h);
 canvas.width=g.outWidth;canvas.height=g.outHeight;
 const ctx=canvas.getContext("2d",{willReadFrequently:true});
 ctx.translate(g.outWidth/2,g.outHeight/2);ctx.rotate(state.rotation*Math.PI/180);ctx.scale(state.flipX?-1:1,state.flipY?-1:1);
 ctx.drawImage(source,g.x,g.y,g.width,g.height,-g.width/2,-g.height/2,g.width,g.height);
}
function render(canvas,image,state,w,h){
 canvas.width=w;canvas.height=h;const ctx=canvas.getContext("2d",{willReadFrequently:true});
 ctx.drawImage(image,0,0,w,h);
 const p=presets[state.filter]||presets.original,k=state.strength/100;
 const exposure=(state.exposure+p[0]*k)/100,contrast=1+(state.contrast+p[1]*k)/100,saturation=Math.max(0,1+(state.saturation+p[2]*k)/100),warm=(state.temperature+p[3]*k)*.55;
 if(exposure||contrast!==1||saturation!==1||warm||state.vignette){
  const pixels=ctx.getImageData(0,0,w,h),d=pixels.data;
  const factor=2**exposure;
  for(let i=0;i<d.length;i+=4){
   if(!d[i+3])continue;
   let red=(d[i]*factor-128)*contrast+128,green=(d[i+1]*factor-128)*contrast+128,blue=(d[i+2]*factor-128)*contrast+128;
   const l=.2126*red+.7152*green+.0722*blue;
   red=l+(red-l)*saturation+warm;green=l+(green-l)*saturation;blue=l+(blue-l)*saturation-warm;
   if(state.vignette){const n=i/4,x=(n%w+.5-w/2)/(w/2),y=(Math.floor(n/w)+.5-h/2)/(h/2),v=1-state.vignette/100*Math.min(1,(x*x+y*y)/2);red*=v;green*=v;blue*=v;}
   d[i]=red;d[i+1]=green;d[i+2]=blue;
  }
  ctx.putImageData(pixels,0,0);
 }
 if(state.sharpness||state.noise){
  const pixels=ctx.getImageData(0,0,w,h),d=pixels.data;
  const base=state.sharpness||state.noise<0?new Uint8ClampedArray(d):d;
  const strength=state.sharpness/100,denoise=Math.max(0,-state.noise/100),grain=Math.max(0,state.noise/100)*32;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=(y*w+x)*4;if(!base[i+3])continue;
   let g=0;
   if(grain){
    let hash=Math.imul(x+1,374761393)^Math.imul(y+1,668265263);
    hash=Math.imul(hash^(hash>>>13),1274126177);
    g=(((hash^(hash>>>16))>>>0)/4294967295*2-1)*grain;
   }
   if(!strength&&!denoise){d[i]+=g;d[i+1]+=g;d[i+2]+=g;continue;}
   const left=x?i-4:i,right=x+1<w?i+4:i,up=y?i-w*4:i,down=y+1<h?i+w*4:i;
   const a=base[left+3],b=base[right+3],c=base[up+3],e=base[down+3],weight=a+b+c+e;
   for(let ch=0;ch<3;ch++){
    const v=base[i+ch],mean=weight?(base[left+ch]*a+base[right+ch]*b+base[up+ch]*c+base[down+ch]*e)/weight:v;
    d[i+ch]=v+(mean-v)*denoise+(v-mean)*strength+g;
   }
  }
  ctx.putImageData(pixels,0,0);
 }
 if(state.blurAmount){
  const step=1+state.blurAmount/5,small=surface(Math.max(1,Math.round(w/step)),Math.max(1,Math.round(h/step)));
  small.getContext("2d").drawImage(canvas,0,0,small.width,small.height);
  const blurred=surface(w,h),bc=blurred.getContext("2d");bc.imageSmoothingQuality="high";bc.drawImage(small,0,0,w,h);
  bc.globalCompositeOperation="destination-in";
  const radius=state.radius/100,half=Math.min(w,h)/2;
  const cx=w*state.blurX/100,cy=h*state.blurY/100;
  let gradient;
  if(state.blur==="radial"){
   gradient=bc.createRadialGradient(cx,cy,half*radius*.7,cx,cy,half*Math.max(radius+.12,.8));
   gradient.addColorStop(0,"transparent");gradient.addColorStop(1,"#000");
  }else{
   const angle=state.blurAngle*Math.PI/180,dx=-Math.sin(angle)*half,dy=Math.cos(angle)*half;
   gradient=bc.createLinearGradient(cx-dx,cy-dy,cx+dx,cy+dy);
   gradient.addColorStop(0,"#000");gradient.addColorStop(.5-radius*.45,"transparent");gradient.addColorStop(.5+radius*.45,"transparent");gradient.addColorStop(1,"#000");
  }
  bc.fillStyle=gradient;bc.fillRect(0,0,w,h);
  ctx.save();ctx.globalCompositeOperation="source-atop";ctx.drawImage(blurred,0,0);ctx.restore();
  small.width=small.height=blurred.width=blurred.height=1;
 }
 const scale=Math.min(w,h);
 for(const layer of state.layers){
  ctx.save();ctx.globalAlpha=layer.opacity??1;ctx.fillStyle=ctx.strokeStyle=layer.color;
  if(layer.kind==="text"){
   const style=layer.font==="italic"?"italic 600":layer.font==="serif"?"600":"750";
   const family=layer.font==="serif"?"Georgia, serif":layer.font==="mono"?"monospace":"Onest, system-ui, sans-serif";
   ctx.font=style+" "+Math.max(1,layer.size*scale)+"px "+family;ctx.textAlign="center";ctx.textBaseline="middle";
   const lines=layer.text.split("\n"),lineHeight=layer.size*scale*1.2;
   lines.forEach((line,i)=>ctx.fillText(line,layer.x*w,layer.y*h+(i-(lines.length-1)/2)*lineHeight,w*.95));
  }else if(layer.points.length){
   ctx.lineWidth=Math.max(1,layer.size*scale);ctx.lineJoin=ctx.lineCap="round";ctx.beginPath();
   ctx.moveTo(layer.points[0][0]*w,layer.points[0][1]*h);
   if(layer.points.length===1){ctx.arc(layer.points[0][0]*w,layer.points[0][1]*h,ctx.lineWidth/2,0,Math.PI*2);ctx.fill();}
   else{for(const [x,y] of layer.points.slice(1))ctx.lineTo(x*w,y*h);ctx.stroke();}
  }
  ctx.restore();
 }
}
let active=false;
async function open(file,{t=(uk,en)=>{const locale=window.VATRA_LANGUAGE?.locale||document.documentElement.lang;return locale==="uk"?uk:locale==="en"?en:window.VATRA_LANGUAGE?.translate?.(uk)||uk;},continueLabel=null}={}){
 if(active)throw Error("Editor already open");
 if(!MIME[file?.type]||!file.size||file.size>MAX_BYTES)throw Error("Unsupported photo");
 active=true;let url=null,dialog=null,image=null,resize=null;
 try{
  url=URL.createObjectURL(file);image=new Image();image.src=url;await image.decode();
  const w=image.naturalWidth,h=image.naturalHeight;if(!w||!h||w*h>MAX_PIXELS||Math.max(w,h)>8192)throw Error("Photo dimensions exceed editor limit");
  const ratio=Math.min(1,960/Math.max(w,h)),pw=Math.max(1,Math.round(w*ratio)),ph=Math.max(1,Math.round(h*ratio));
  dialog=make("dialog","vatra-photo-editor");dialog.setAttribute("aria-label",t("Фоторедактор","Photo editor"));
  const header=make("header","ui-vatra-photo-editor-head"),close=button("vatra-photo-editor-close","×");
  close.setAttribute("aria-label",t("Закрити","Close"));header.append(make("h2","vatra-photo-editor-title",t("Фоторедактор","Photo editor")),close);
  const main=make("div","ui-vatra-photo-editor-main"),work=make("div","ui-vatra-photo-editor-work"),canvas=surface(pw,ph);canvas.className="vatra-photo-editor-canvas";
  const stage=make("div","ui-vatra-photo-editor-stage");stage.append(canvas);work.append(stage);
  const sidebar=make("aside","ui-vatra-photo-editor-sidebar"),tabs=make("nav","ui-vatra-photo-editor-tools"),controls=make("div","ui-vatra-photo-editor-controls");
  sidebar.append(tabs,controls);main.append(work,sidebar);
  const footer=make("footer","ui-vatra-photo-editor-footer"),undo=button("vatra-photo-editor-undo","↶"),redo=button("vatra-photo-editor-redo","↷"),minus=button("vatra-photo-editor-zoom-out","−"),plus=button("vatra-photo-editor-zoom-in","+"),zoomText=make("output","vatra-photo-editor-zoom-value","100%");
  undo.setAttribute("aria-label",t("Скасувати дію","Undo"));redo.setAttribute("aria-label",t("Повторити дію","Redo"));minus.setAttribute("aria-label",t("Зменшити","Zoom out"));plus.setAttribute("aria-label",t("Збільшити","Zoom in"));
  const cancel=button("vatra-photo-editor-cancel",t("Скасувати","Cancel")),done=button("vatra-photo-editor-done",continueLabel||t("Готово","Done")),status=make("p","vatra-photo-editor-status");status.setAttribute("role","status");
  footer.append(undo,redo,minus,zoomText,plus,status,cancel,done);dialog.append(header,main,footer);document.body.append(dialog);
  let state=initial(),past=[],future=[],tool="filters",zoom=1,frame=0,busy=false,settled=false,drag=null;
  let color="#ffffff",size=5,opacity=100,textValue="",font="classic",textSize=8;
  const tools=[["filters",t("Фільтри","Filters")],["text",t("Текст","Text")],["brush",t("Пензель","Brush")],["blur",t("Розмиття","Blur")],["color",t("Корекція кольору","Color correction")],["crop",t("Кадрування","Crop")]];
  const scratch=surface(1,1);
  function renderPreview(){
   if(transformed(state,pw,ph)){render(scratch,image,state,pw,ph);drawTransformed(canvas,scratch,state,pw,ph);}
   else{render(canvas,image,state,pw,ph);scratch.width=scratch.height=1;}
   fitZoom();
  }
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(!settled)renderPreview();});};
  const remember=()=>{past.push(state);if(past.length>24)past.shift();future=[];sync();};
  const sync=()=>{undo.disabled=!past.length||busy;redo.disabled=!future.length||busy;};
  const set=patch=>{remember();state={...state,...patch};schedule();sync();};
  function slider(label,value,min,max,apply,commit){
   const box=make("label","ui-vatra-photo-editor-slider"),row=make("span","ui-vatra-photo-editor-slider-label",label),out=make("output","vatra-photo-editor-slider-value",String(value)),input=make("input","vatra-photo-editor-range");
   row.append(out);input.type="range";input.min=min;input.max=max;input.value=value;input.setAttribute("aria-label",label);box.append(row,input);controls.append(box);
   let before=null;input.addEventListener("input",()=>{if(commit&&before===null)before=state;const n=Number(input.value);out.textContent=String(n);apply(n);});
   input.addEventListener("change",()=>{if(before){past.push(before);if(past.length>24)past.shift();future=[];before=null;sync();}});
  }
  const adjust=(label,key,min=-100,max=100)=>{slider(label,state[key],min,max,n=>{state={...state,[key]:n};schedule();},true);controls.lastElementChild.classList.add("ui-vatra-photo-editor-control-"+key.replace(/[A-Z]/g,c=>"-"+c.toLowerCase()));};
  function select(label,values,current,apply){
   const wrapper=make("label","ui-vatra-photo-editor-select",label),el=make("select","vatra-photo-editor-select");
   for(const [key,name] of values){const option=make("option","vatra-photo-editor-option",name);option.value=key;el.append(option);}
   el.value=current;el.addEventListener("change",()=>apply(el.value));wrapper.append(el);controls.append(wrapper);
  }
  function palette(){
   const label=make("label","ui-vatra-photo-editor-color",t("Колір","Color")),input=make("input","vatra-photo-editor-color-input");input.type="color";input.value=color;input.addEventListener("input",()=>{color=input.value;});label.append(input);controls.append(label);
  }
  const filterPreviews=new Map();
  function filterPreview(key){
   if(filterPreviews.has(key))return filterPreviews.get(key);
   const ratio=Math.min(1,112/Math.max(w,h)),tw=Math.max(1,Math.round(w*ratio)),th=Math.max(1,Math.round(h*ratio));
   const preview=surface(tw,th);preview.className="vatra-photo-editor-filter-preview";
   preview.setAttribute("aria-hidden","true");
   render(preview,image,{...initial(),filter:key,strength:100},tw,th);
   filterPreviews.set(key,preview);return preview;
  }
  function show(){
   controls.replaceChildren();for(const el of tabs.children)el.setAttribute("aria-pressed",String(el.dataset.tool===tool));
   canvas.dataset.tool=tool;
   if(tool==="filters"){
    const names=[t("Оригінал","Original"),t("Карпати","Carpathians"),t("Бурштин","Amber"),t("Світанок","Dawn"),t("Ніч","Midnight"),t("Чорно-білий","Monochrome")];
    const grid=make("div","ui-vatra-photo-editor-filter-grid");
    grid.setAttribute("role","group");grid.setAttribute("aria-label",t("Фільтри","Filters"));
    controls.append(make("p","vatra-photo-editor-filter-note",t("Попередній перегляд фільтрів зі 100% інтенсивністю","Filter previews at 100% intensity")),grid);
    Object.keys(presets).forEach((key,i)=>{
     const b=button("vatra-photo-editor-filter");b.dataset.filter=key;
     b.setAttribute("aria-pressed",String(state.filter===key));
     b.append(filterPreview(key),make("span","vatra-photo-editor-filter-name",names[i]));
     b.addEventListener("click",()=>{
      if(state.filter===key||busy)return;
      set({filter:key});
      for(const el of grid.children)el.setAttribute("aria-pressed",String(el.dataset.filter===key));
     });
     grid.append(b);
    });
    adjust(t("Інтенсивність","Intensity"),"strength",0,100);
   }else if(tool==="crop"){
    select(t("Пропорції","Aspect ratio"),[["free",t("Вільні","Free")],...Object.keys(cropRatios).map(key=>[key,key])],state.cropRatio,cropRatio=>{if(cropRatio!==state.cropRatio){set({cropRatio});show();}});
    controls.lastElementChild.classList.add("ui-vatra-photo-editor-crop-ratio");
    if(state.cropRatio==="free"){adjust(t("Ширина","Width"),"cropWidth",10,100);adjust(t("Висота","Height"),"cropHeight",10,100);}
    else adjust(t("Розмір області","Crop size"),"cropScale",10,100);
    adjust(t("Положення по горизонталі","Horizontal position"),"cropX",0,100);
    adjust(t("Положення по вертикалі","Vertical position"),"cropY",0,100);
    const actions=make("div","ui-vatra-photo-editor-transform-actions");
    const action=(key,label,patch,pressed)=>{const b=button("vatra-photo-editor-"+key,label);if(pressed!==undefined)b.setAttribute("aria-pressed",String(pressed));b.addEventListener("click",()=>{set(patch());show();});actions.append(b);};
    action("rotate-left",t("Повернути ліворуч","Rotate left"),()=>({rotation:(state.rotation+270)%360}));
    action("rotate-right",t("Повернути праворуч","Rotate right"),()=>({rotation:(state.rotation+90)%360}));
    action("flip-horizontal",t("Віддзеркалити горизонтально","Flip horizontally"),()=>({flipX:!state.flipX}),state.flipX);
    action("flip-vertical",t("Віддзеркалити вертикально","Flip vertically"),()=>({flipY:!state.flipY}),state.flipY);
    action("reset-crop",t("Скинути кадрування","Reset crop"),()=>({cropRatio:"free",cropWidth:100,cropHeight:100,cropScale:100,cropX:50,cropY:50,rotation:0,flipX:false,flipY:false}));
    controls.append(actions);
   }else if(tool==="color"){
    for(const [key,label] of [["exposure",t("Експозиція","Exposure")],["contrast",t("Контрастність","Contrast")],["saturation",t("Насиченість","Saturation")],["temperature",t("Температура","Temperature")],["vignette",t("Віньєтка","Vignette")],["sharpness",t("Різкість","Sharpness")],["noise",t("Шум","Noise")]])adjust(label,key,key==="vignette"||key==="sharpness"?0:-100,100);
    controls.append(make("p","vatra-photo-editor-status",t("Шум: мінус — згладжування, плюс — зернистість.","Noise: negative reduces noise, positive adds grain.")));
   }else if(tool==="blur"){
    select(t("Тип розмиття","Blur type"),[["radial",t("Радіальне","Radial")],["linear",t("Лінійне","Linear")]],state.blur,blur=>{set({blur});show();});adjust(t("Інтенсивність","Intensity"),"blurAmount",0,100);adjust(t("Радіус","Radius"),"radius",5,90);
    adjust(t("Центр по горизонталі","Horizontal center"),"blurX",0,100);
    adjust(t("Центр по вертикалі","Vertical center"),"blurY",0,100);
    if(state.blur==="linear")adjust(t("Кут","Angle"),"blurAngle",-180,180);
   }else if(tool==="brush"){
    palette();slider(t("Товщина лінії","Line width"),size,1,50,n=>size=n);slider(t("Непрозорість","Opacity"),opacity,1,100,n=>opacity=n);
   }else{
    const text=make("textarea","vatra-photo-editor-text-input");text.maxLength=500;text.value=textValue;text.placeholder=t("Введіть текст","Enter text");text.setAttribute("aria-label",t("Текст","Text"));text.addEventListener("input",()=>{textValue=text.value;});controls.append(text);
    select(t("Шрифт","Font"),[["classic",t("Класика","Classic")],["italic",t("Похилий","Italic")],["serif",t("Друкований","Serif")],["mono",t("Моноширинний","Monospace")]],font,v=>font=v);palette();slider(t("Розмір тексту","Text size"),textSize,2,30,n=>textSize=n);slider(t("Непрозорість","Opacity"),opacity,1,100,n=>opacity=n);
    const add=button("vatra-photo-editor-add-text",t("Додати текст","Add text"));add.addEventListener("click",()=>{if(!textValue.trim()||state.layers.length>=100)return;set({layers:[...state.layers,{kind:"text",text:textValue,font,color,size:textSize/100,opacity:opacity/100,x:.5,y:.5}]});textValue="";text.value="";});controls.append(add);
   }
  }
  for(const [key,label] of tools){const b=button("vatra-photo-editor-tool",label);b.dataset.tool=key;b.addEventListener("click",()=>{tool=key;show();});tabs.append(b);}
  undo.addEventListener("click",()=>{if(!past.length||busy)return;future.push(state);state=past.pop();show();schedule();sync();});
  redo.addEventListener("click",()=>{if(!future.length||busy)return;past.push(state);state=future.pop();show();schedule();sync();});
  const fitZoom=()=>{const fit=Math.min(stage.clientWidth,stage.clientHeight*canvas.width/canvas.height,canvas.width/ratio);if(fit>0)canvas.style.width=Math.round(fit*zoom)+"px";zoomText.textContent=Math.round(zoom*100)+"%";};
  const changeZoom=delta=>{zoom=clamp(zoom+delta,.5,3);fitZoom();};
  minus.addEventListener("click",()=>changeZoom(-.25));plus.addEventListener("click",()=>changeZoom(.25));
  const point=e=>{
   const r=canvas.getBoundingClientRect(),g=geometry(state,pw,ph);
   const dx=clamp((e.clientX-r.left)/r.width,0,1)*g.outWidth-g.outWidth/2,dy=clamp((e.clientY-r.top)/r.height,0,1)*g.outHeight-g.outHeight/2;
   const angle=state.rotation*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
   const x=(dx*c+dy*s)*(state.flipX?-1:1)+g.width/2+g.x,y=(-dx*s+dy*c)*(state.flipY?-1:1)+g.height/2+g.y;
   return [clamp(x/pw,0,1),clamp(y/ph,0,1)];
  };
  canvas.addEventListener("pointerdown",e=>{
   if(busy||drag||e.button!==0)return;const p=point(e);
   if(tool==="brush"&&state.layers.length<100){
    remember();const layer={kind:"brush",points:[p],color,size:size/500,opacity:opacity/100};state={...state,layers:[...state.layers,layer]};drag={id:e.pointerId,layer};schedule();
   }else if(tool==="text"){
    const layers=state.layers;let index=-1;for(let i=layers.length-1;i>=0;i--){const l=layers[i];if(l.kind==="text"&&Math.abs(l.x-p[0])<.25&&Math.abs(l.y-p[1])<.15){index=i;break;}}
    if(index<0)return;remember();const layer={...layers[index]};const next=layers.slice();next[index]=layer;state={...state,layers:next};drag={id:e.pointerId,layer};
   }else return;
   e.preventDefault();canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove",e=>{if(!drag||drag.id!==e.pointerId)return;const p=point(e);if(drag.layer.kind==="brush"){if(drag.layer.points.length<2048)drag.layer.points.push(p);}else{drag.layer.x=p[0];drag.layer.y=p[1];}schedule();});
  for(const event of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(event,()=>{drag=null;});
  show();sync();render(canvas,image,state,pw,ph);
  return await new Promise((resolve)=>{
   const finish=value=>{if(settled)return;settled=true;if(frame)cancelAnimationFrame(frame);if(dialog.open)dialog.close();canvas.width=canvas.height=scratch.width=scratch.height=1;for(const preview of filterPreviews.values())preview.width=preview.height=1;filterPreviews.clear();resolve(value);};
   close.addEventListener("click",()=>{if(!busy)finish(null);});cancel.addEventListener("click",()=>{if(!busy)finish(null);});
   dialog.addEventListener("cancel",e=>{e.preventDefault();if(!busy)finish(null);});dialog.addEventListener("close",()=>finish(null));
   done.addEventListener("click",async()=>{
    if(busy)return;busy=true;dialog.querySelectorAll("button,input,select,textarea").forEach(el=>el.disabled=true);
    status.textContent=t("Збереження…","Saving…");let out=null,full=null;
    try{
     if(JSON.stringify(state)===JSON.stringify(initial())){finish(file);return;}
     await new Promise(requestAnimationFrame);
     out=surface(1,1);
     if(transformed(state,w,h)){full=surface(w,h);render(full,image,state,w,h);drawTransformed(out,full,state,w,h);full.width=full.height=1;full=null;}
     else render(out,image,state,w,h);
     const blob=await new Promise(resolve=>out.toBlob(resolve,file.type,.96));
     if(!blob||blob.type!==file.type||blob.size>MAX_BYTES)throw Error("Encoding failed");
     finish(new File([blob],"vatra-edited."+MIME[blob.type],{type:blob.type}));
    }catch(_){status.textContent=t("Не вдалося зберегти фото. Спробуйте ще раз.","Could not save photo. Try again.");dialog.querySelectorAll("button,input,select,textarea").forEach(el=>el.disabled=false);busy=false;sync();}
    finally{if(out)out.width=out.height=1;if(full)full.width=full.height=1;}
   });
   dialog.showModal();fitZoom();if(typeof ResizeObserver!=="undefined"){resize=new ResizeObserver(fitZoom);resize.observe(stage);}
  });
 }finally{resize?.disconnect();dialog?.remove();if(url)URL.revokeObjectURL(url);if(image)image.src="";active=false;}
}
window.VATRA_PHOTO_EDITOR=Object.freeze({open});
})();
