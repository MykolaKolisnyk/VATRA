(()=>{
"use strict";
if(window.VATRA_HOST_ALLOWED===false)return;
const MIME={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"},MAX_PIXELS=16000000,MAX_BYTES=31457280;
const presets={original:[0,0,0,0],carpathians:[3,12,18,-8],amber:[5,9,8,25],dawn:[12,-12,-10,12],midnight:[-12,18,-18,-20],mono:[0,14,-100,0],polonyna:[8,5,25,5],mist:[12,-24,-35,-8],sunset:[-3,20,20,38],ocean:[0,14,12,-32],linen:[15,-16,-25,18],film:[-5,28,-20,10],sepia:[4,-8,-100,36],frost:[10,8,-30,-24],cherry:[-2,12,38,12],silver:[5,28,-100,-10],honey:[12,4,12,40],storm:[-16,35,-45,-18],spring:[8,0,40,-4],soft:[6,-14,-8,3]};
const initial=()=>({filter:"original",strength:50,exposure:0,contrast:0,saturation:0,temperature:0,vignette:0,sharpness:0,noise:0,blur:"radial",blurAmount:0,radius:35,blurX:50,blurY:50,blurAngle:0,cropRatio:"free",cropWidth:100,cropHeight:100,cropScale:100,cropX:50,cropY:50,rotation:0,flipX:false,flipY:false,layers:[]});
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const make=(tag,cls,label)=>{const e=document.createElement(tag);e.className=cls;if(label!==undefined)e.textContent=label;return e;};
const button=(cls,label)=>{const b=make("button",cls,label);b.type="button";return b;};
const surface=(w,h)=>{const c=document.createElement("canvas");c.width=w;c.height=h;return c;};
const cropRatios={"16:9":16/9,"4:3":4/3,"1:1":1,"3:4":3/4,"9:16":9/16,"4:5":4/5,"3:2":3/2};
function cropRect(state,w,h){
 let cw=w*state.cropWidth/100,ch=h*state.cropHeight/100;
 const ratio=state.cropRatio==="original"?w/h:cropRatios[state.cropRatio];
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
  const stage=make("div","ui-vatra-photo-editor-stage"),picture=make("div","ui-vatra-photo-editor-picture");
  const cropFrame=make("div","ui-vatra-photo-editor-crop-frame");cropFrame.hidden=true;cropFrame.setAttribute("aria-hidden","true");
  for(const corner of ["nw","ne","sw","se"]){const handle=make("span","vatra-photo-editor-crop-handle");handle.dataset.corner=corner;cropFrame.append(handle);}
  picture.append(canvas,cropFrame);stage.append(picture);work.append(stage);
  const sidebar=make("aside","ui-vatra-photo-editor-sidebar"),tabs=make("nav","ui-vatra-photo-editor-tools"),controls=make("div","ui-vatra-photo-editor-controls");
  sidebar.append(tabs,controls);main.append(work,sidebar);
  const footer=make("footer","ui-vatra-photo-editor-footer"),undo=button("vatra-photo-editor-undo","↶"),redo=button("vatra-photo-editor-redo","↷"),minus=button("vatra-photo-editor-zoom-out","−"),plus=button("vatra-photo-editor-zoom-in","+"),zoomText=make("output","vatra-photo-editor-zoom-value","100%");
  undo.setAttribute("aria-label",t("Скасувати дію","Undo"));redo.setAttribute("aria-label",t("Повторити дію","Redo"));minus.setAttribute("aria-label",t("Зменшити","Zoom out"));plus.setAttribute("aria-label",t("Збільшити","Zoom in"));
  const cancel=button("vatra-photo-editor-cancel",t("Скасувати","Cancel")),done=button("vatra-photo-editor-done",continueLabel||t("Готово","Done")),status=make("p","vatra-photo-editor-status");status.setAttribute("role","status");
  footer.append(undo,redo,minus,zoomText,plus,status,cancel,done);dialog.append(header,main,footer);document.body.append(dialog);
  let state=initial(),past=[],future=[],tool="home",toolSnapshot=null,zoom=1,frame=0,busy=false,settled=false,drag=null,cropDrag=null;
  let color="#ffffff",size=5,opacity=100,textValue="",font="classic",textSize=8;
  const tools=[["auto",t("Автопокращення","Auto enhance"),"auto"],["crop",t("Обрізка","Crop"),"crop"],["filters",t("Фільтри","Filters"),"filters"],["text",t("Текст","Text"),"text"],["brush",t("Пензель","Brush"),"brush"],["blur",t("Розмиття","Blur"),"blur"],["color",t("Корекція кольору","Color correction"),"color"]];
  const toolIcon=key=>{const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),p=document.createElementNS(ns,"path");svg.setAttribute("class","vatra-photo-editor-tool-icon");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.7");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");svg.setAttribute("aria-hidden","true");
   p.setAttribute("d",{auto:"m4 20 12-12 4 4L8 24M14 3v4m-2-2h4m5-3v4m-2-2h4M4 8v4m-2-2h4",crop:"M6 3v15h15M3 6h15v15",filters:"M10 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12m4 0a6 6 0 1 1 0 12",text:"M3 19 9 5l6 14M5 15h8m4-3c5-3 6 0 6 2v5m0-4c-6-2-7 5-1 4",brush:"m13 14 7-9c2-3-1-4-3-2l-9 9m5 2c1 4-2 7-8 7l1-4c-1-4 4-6 7-3Z",blur:"M12 3v3m0 12v3M3 12h3m12 0h3M7 7l1 1m8 8 1 1M7 17l1-1m8-8 1-1M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6",color:"M3 6h18M3 12h18M3 18h18M8 3v6m8 0v6m-7 0v6"}[key]);svg.append(p);return svg;};
  const scratch=surface(1,1);
  let autoTarget=null,autoAmount=0;
  function analyzePhoto(){
   if(autoTarget)return autoTarget;
   const k=Math.min(1,112/Math.max(w,h)),sample=surface(Math.max(1,Math.round(w*k)),Math.max(1,Math.round(h*k)));
   try{
    const ctx=sample.getContext("2d",{willReadFrequently:true});ctx.drawImage(image,0,0,sample.width,sample.height);
    const d=ctx.getImageData(0,0,sample.width,sample.height).data;
    let sum=0,sumSq=0,weight=0,saturation=0;
    for(let i=0;i<d.length;i+=4){const a=d[i+3]/255;if(!a)continue;const l=.2126*d[i]+.7152*d[i+1]+.0722*d[i+2];sum+=l*a;sumSq+=l*l*a;weight+=a;saturation+=(Math.max(d[i],d[i+1],d[i+2])-Math.min(d[i],d[i+1],d[i+2]))*a;}
    if(!weight)return autoTarget={exposure:0,contrast:0,saturation:0};
    const mean=sum/weight,spread=Math.sqrt(Math.max(0,sumSq/weight-mean*mean)),chroma=saturation/weight;
    autoTarget={exposure:Math.round(clamp(100*Math.log2(128/Math.max(12,mean)),-35,45)),contrast:Math.round(clamp((55-spread)*.65,-12,25)),saturation:chroma<6?0:Math.round(clamp((60-chroma)*.2,-8,12))};
    return autoTarget;
   }finally{sample.width=sample.height=1;}
  }
  function syncAutoAmount(){
   const target=analyzePhoto(),base=toolSnapshot.state,keys=["exposure","contrast","saturation"];
   const key=keys.sort((a,b)=>Math.abs(target[b]-base[b])-Math.abs(target[a]-base[a]))[0],delta=target[key]-base[key];
   autoAmount=delta?clamp(Math.round((state[key]-base[key])/delta*100),0,100):0;
  }
  function applyAuto(amount){
   autoAmount=amount;const target=analyzePhoto(),base=toolSnapshot.state,patch={};
   for(const key of ["exposure","contrast","saturation"])patch[key]=Math.round(base[key]+(target[key]-base[key])*amount/100);
   state={...state,...patch};schedule();
  }
  const uncropped=()=>({...state,cropRatio:"free",cropWidth:100,cropHeight:100});
  function displayState(){return tool==="crop"?uncropped():state;}
  function cropToDisplay(x,y){
   const angle=state.rotation*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
   const dx=(x-pw/2)*(state.flipX?-1:1),dy=(y-ph/2)*(state.flipY?-1:1);
   const g=geometry(uncropped(),pw,ph);
   return [(dx*c-dy*s+g.outWidth/2)/g.outWidth,(dx*s+dy*c+g.outHeight/2)/g.outHeight];
  }
  function paintCrop(){
   cropFrame.hidden=tool!=="crop";if(cropFrame.hidden)return;
   const r=cropRect(state,pw,ph),corners=[[r.x,r.y],[r.x+r.width,r.y],[r.x,r.y+r.height],[r.x+r.width,r.y+r.height]].map(p=>cropToDisplay(...p));
   const xs=corners.map(p=>p[0]),ys=corners.map(p=>p[1]),left=Math.min(...xs),top=Math.min(...ys);
   Object.assign(cropFrame.style,{left:left*100+"%",top:top*100+"%",width:(Math.max(...xs)-left)*100+"%",height:(Math.max(...ys)-top)*100+"%"});
  }
  function renderPreview(){
   const visible=displayState();
   if(transformed(visible,pw,ph)){render(scratch,image,visible,pw,ph);drawTransformed(canvas,scratch,visible,pw,ph);}
   else{render(canvas,image,visible,pw,ph);scratch.width=scratch.height=1;}
   paintCrop();fitZoom();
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
   const label=make("label","ui-vatra-photo-editor-color",t("Колір","Color")),input=make("input","vatra-photo-editor-color-input");input.type="color";input.value=color;input.addEventListener("input",()=>{color=input.value;syncSwatches();});label.append(input);controls.append(label);
   const grid=make("div","ui-vatra-photo-editor-palette");
   const colors=["#ffffff","#191919","#b9ada1","#418ce8","#1eba93","#ffc629","#ff5274","#ae92f2","#9256f5","#ef55a3","#ff8415","#a9dc20","#78d5ef","#59626c","#dcd2c7","#e8ecf1"];
   const syncSwatches=()=>{for(const swatch of grid.children)swatch.setAttribute("aria-pressed",String(swatch.dataset.color===color));};
   for(const value of colors){const swatch=button("vatra-photo-editor-swatch");swatch.dataset.color=value;swatch.style.setProperty("--swatch",value);swatch.setAttribute("aria-label",value);swatch.addEventListener("click",()=>{color=value;input.value=value;syncSwatches();});grid.append(swatch);}
   syncSwatches();controls.append(grid);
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
   controls.replaceChildren();tabs.hidden=tool!=="home";controls.hidden=tool==="home";canvas.dataset.tool=tool;dialog.dataset.tool=tool;
   done.textContent=tool==="home"?(continueLabel||t("Зберегти","Save")):t("Готово","Done");
   if(tool==="home"){paintCrop();return;}
   controls.append(make("h3","vatra-photo-editor-section-title",tools.find(item=>item[0]===tool)?.[1]||""));
   if(tool==="auto"){
    controls.append(make("p","vatra-photo-editor-auto-note",t("Автоматична корекція освітлення, контрасту та кольору.","Automatic adjustment of lighting, contrast and color.")));
    slider(t("Інтенсивність","Intensity"),autoAmount,0,100,applyAuto,true);
   }else if(tool==="filters"){
    const names=[t("Оригінал","Original"),t("Карпати","Carpathians"),t("Бурштин","Amber"),t("Світанок","Dawn"),t("Ніч","Midnight"),t("Чорно-білий","Monochrome"),t("Полонина","Meadow"),t("Туман","Mist"),t("Захід сонця","Sunset"),t("Океан","Ocean"),t("Льон","Linen"),t("Плівка","Film"),t("Сепія","Sepia"),t("Іній","Frost"),t("Вишня","Cherry"),t("Срібло","Silver"),t("Мед","Honey"),t("Гроза","Storm"),t("Весна","Spring"),t("М'який","Soft")];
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
    select(t("Пропорції","Aspect ratio"),[["free",t("Довільне","Free")],["original",t("Оригінал","Original")],...Object.keys(cropRatios).map(key=>[key,key])],state.cropRatio,cropRatio=>{if(cropRatio!==state.cropRatio){set({cropRatio});show();}});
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
  function enterTool(key){if(busy||tool!=="home")return;toolSnapshot={state,past:past.slice(),future:future.slice()};tool=key;if(key==="auto"){autoAmount=75;set({});applyAuto(autoAmount);}show();schedule();}
  function leaveTool(apply){if(tool==="home")return;if(!apply&&toolSnapshot){({state,past,future}=toolSnapshot);}toolSnapshot=null;tool="home";cropDrag=null;drag=null;show();schedule();sync();}
  for(const [key,label,icon] of tools){const b=button("vatra-photo-editor-tool");b.dataset.tool=key;b.append(toolIcon(icon),make("span","vatra-photo-editor-tool-label",label));b.addEventListener("click",()=>enterTool(key));tabs.append(b);}
  undo.addEventListener("click",()=>{if(!past.length||busy)return;future.push(state);state=past.pop();if(tool==="auto")syncAutoAmount();show();schedule();sync();});
  redo.addEventListener("click",()=>{if(!future.length||busy)return;past.push(state);state=future.pop();if(tool==="auto")syncAutoAmount();show();schedule();sync();});
  const fitZoom=()=>{const fit=Math.min(stage.clientWidth,stage.clientHeight*canvas.width/canvas.height,canvas.width/ratio);if(fit>0)canvas.style.width=Math.round(fit*zoom)+"px";zoomText.textContent=Math.round(zoom*100)+"%";};
  const changeZoom=delta=>{zoom=clamp(zoom+delta,.5,3);fitZoom();};
  minus.addEventListener("click",()=>changeZoom(-.25));plus.addEventListener("click",()=>changeZoom(.25));
  const point=e=>{
   const r=canvas.getBoundingClientRect(),g=geometry(displayState(),pw,ph);
   const dx=clamp((e.clientX-r.left)/r.width,0,1)*g.outWidth-g.outWidth/2,dy=clamp((e.clientY-r.top)/r.height,0,1)*g.outHeight-g.outHeight/2;
   const angle=state.rotation*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
   const x=(dx*c+dy*s)*(state.flipX?-1:1)+g.width/2+g.x,y=(-dx*s+dy*c)*(state.flipY?-1:1)+g.height/2+g.y;
   return [clamp(x/pw,0,1),clamp(y/ph,0,1)];
  };
  cropFrame.addEventListener("pointerdown",e=>{
   if(tool!=="crop"||busy||cropDrag||e.button!==0)return;
   const p=point(e),r=cropRect(state,pw,ph),corner=e.target.dataset.corner;
   remember();cropDrag={id:e.pointerId,p,r,corner,before:state};cropFrame.setPointerCapture(e.pointerId);e.preventDefault();
  });
  cropFrame.addEventListener("pointermove",e=>{
   if(!cropDrag||cropDrag.id!==e.pointerId)return;
   const {p,r,corner,before}=cropDrag,q=point(e);let x=r.x,y=r.y,cw=r.width,ch=r.height;
   if(corner){
    const fixed=cropRatios[before.cropRatio]||(before.cropRatio==="original"?pw/ph:0);
    const sx=p[0]*pw<r.x+r.width/2?-1:1,sy=p[1]*ph<r.y+r.height/2?-1:1;
    const ax=sx<0?r.x+r.width:r.x,ay=sy<0?r.y+r.height:r.y;
    const maxW=sx<0?ax:pw-ax,maxH=sy<0?ay:ph-ay;
    cw=clamp(sx*(q[0]*pw-ax),Math.min(10,maxW),maxW);ch=clamp(sy*(q[1]*ph-ay),Math.min(10,maxH),maxH);
    if(fixed){cw=Math.min(cw,ch*fixed,maxW,maxH*fixed);ch=cw/fixed;}
    x=sx<0?ax-cw:ax;y=sy<0?ay-ch:ay;
   }else{x=clamp(r.x+(q[0]-p[0])*pw,0,pw-cw);y=clamp(r.y+(q[1]-p[1])*ph,0,ph-ch);}
   const fixed=cropRatios[before.cropRatio]||(before.cropRatio==="original"?pw/ph:0);
   state={...state,cropWidth:cw/pw*100,cropHeight:ch/ph*100,cropScale:fixed?cw/Math.min(pw,ph*fixed)*100:state.cropScale,cropX:pw-cw>.001?x/(pw-cw)*100:50,cropY:ph-ch>.001?y/(ph-ch)*100:50};paintCrop();
  });
  for(const event of ["pointerup","pointercancel","lostpointercapture"])cropFrame.addEventListener(event,()=>{if(cropDrag){cropDrag=null;show();schedule();sync();}});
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
   close.addEventListener("click",()=>{if(!busy)finish(null);});cancel.addEventListener("click",()=>{if(!busy){if(tool!=="home")leaveTool(false);else finish(null);}});
   dialog.addEventListener("cancel",e=>{e.preventDefault();if(!busy){if(tool!=="home")leaveTool(false);else finish(null);}});dialog.addEventListener("close",()=>finish(null));
   done.addEventListener("click",async()=>{
    if(busy)return;if(tool!=="home"){leaveTool(true);return;}busy=true;dialog.querySelectorAll("button,input,select,textarea").forEach(el=>el.disabled=true);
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
