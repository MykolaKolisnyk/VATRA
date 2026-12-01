(()=>{
"use strict";
const active=new WeakMap(),duration=7000;
const labels={uk:["Перебіг історії","Призупинити історію","Продовжити історію"],en:["Story progress","Pause story","Resume story"],pl:["Postęp relacji","Wstrzymaj relację","Wznów relację"],de:["Story-Fortschritt","Story pausieren","Story fortsetzen"],fr:["Progression de la story","Mettre en pause","Reprendre la story"],it:["Avanzamento della storia","Metti in pausa","Riprendi la storia"],ka:["ისტორიის პროგრესი","ისტორიის შეჩერება","ისტორიის გაგრძელება"],bg:["Напредък на историята","Пауза на историята","Продължи историята"]};
function decorate(dialog,{name,story,date="",avatar}={}){
 const header=dialog.querySelector(".ui-vatra-story-view-header-001"),heading=header?.querySelector("h2");
 if(!heading)return;
 let identity=header.querySelector(".ui-vatra-story-view-identity-001");
 if(!identity){
  identity=document.createElement("div");identity.className="ui-vatra-story-view-identity-001";
  const picture=document.createElement("span");picture.className="vatra-story-view-avatar-001";picture.setAttribute("aria-hidden","true");
  const copy=document.createElement("div");copy.className="ui-vatra-story-view-identity-copy-001";
  const meta=document.createElement("span");meta.className="vatra-story-view-meta-001";
  header.prepend(identity);identity.append(picture,copy);copy.append(heading,meta);
 }
 const picture=identity.querySelector(".vatra-story-view-avatar-001"),meta=identity.querySelector(".vatra-story-view-meta-001");
 heading.textContent=String(name||"");picture.style.backgroundImage="";picture.textContent="";picture.hidden=!avatar;
 if(avatar)avatar(picture);
 const locale=window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk";
 const visibility=story?.visibility==="public"?["Публічно","Public"]:story?.visibility==="friends"?["Для друзів","Friends only"]:null;
 const label=visibility?(locale==="uk"?visibility[0]:locale==="en"?visibility[1]:window.VATRA_LANGUAGE?.translate?.(visibility[0])||visibility[0]):"";
 meta.textContent=[date,label].filter(Boolean).join(" · ");meta.hidden=!meta.textContent;
}
function stop(dialog){
 const state=active.get(dialog);if(!state)return;
 active.delete(dialog);cancelAnimationFrame(state.frame);
 state.button.removeEventListener("click",state.toggle);
 dialog.removeEventListener("close",state.close);
 document.removeEventListener("visibilitychange",state.visibility);
 state.row.hidden=true;state.bar.value=0;
 for(const track of state.segments)track.remove();
}
function start(dialog,slot,story,onComplete,blocked=()=>false,onViewed=()=>{},group={}){
 stop(dialog);
 const row=dialog.querySelector(".ui-vatra-story-progress-001");
 if(!row)return;
 const bar=row.querySelector("progress"),button=row.querySelector("button");
 if(!bar||!button)return;
 const words=labels[String(window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk").split("-")[0]]||labels.uk;
 const videoStory=story.media_kind==="video"&&!!story.media_path;
 const imageStory=story.media_kind==="image"&&!!story.media_path;
 let elapsed=0,last=performance.now(),paused=false,videoElapsed=0,reported=false,lastVideo=null,lastMediaTime=null,sampleElapsed=0,heldVideo=null;
 const report=()=>{if(!reported){reported=true;onViewed();}};
 row.hidden=false;bar.value=0;bar.setAttribute("aria-label",words[0]);button.hidden=false;
 const count=Math.max(1,Math.min(60,Number.isInteger(group.count)?group.count:1)),index=Math.max(0,Math.min(count-1,Number.isInteger(group.index)?group.index:0));
 const segments=[];
 for(let i=0;i<count;i++){
  if(i===index)continue;
  const segment=document.createElement("span");segment.className="vatra-story-progress-segment-001";segment.setAttribute("aria-hidden","true");segment.dataset.done=String(i<index);
  row.insertBefore(segment,i<index?bar:button);segments.push(segment);
 }
 const sync=()=>{button.setAttribute("aria-pressed",String(paused));button.setAttribute("aria-label",words[paused?2:1]);button.title=words[paused?2:1];};
 const toggle=()=>{paused=!paused;last=performance.now();sync();const video=videoStory?slot.querySelector("video"):null;if(video&&!paused&&!document.hidden&&!blocked()&&video.paused&&!video.ended){heldVideo=null;void Promise.resolve(video.play?.()).catch(()=>{});}};
 const close=()=>{if(!dialog.open)stop(dialog);};
 const visibility=()=>{last=performance.now();lastMediaTime=null;sampleElapsed=0;};
 const state={row,bar,button,toggle,close,visibility,segments,frame:0};
 const finish=()=>{if(active.get(dialog)!==state)return;stop(dialog);onComplete();};
 const tick=()=>{
  if(active.get(dialog)!==state)return;
  if(!dialog.open){stop(dialog);return;}
  state.frame=requestAnimationFrame(tick);
  const now=performance.now(),delta=Math.max(0,Math.min(250,now-last));last=now;
  const hold=paused||document.hidden||blocked();
  if(videoStory){
   const video=slot.querySelector("video");if(!video){lastVideo=null;lastMediaTime=null;sampleElapsed=0;return;}
   if(hold&&!video.paused&&!video.ended&&typeof video.pause==="function"){heldVideo=video;video.pause();}
   else if(!hold&&heldVideo===video){heldVideo=null;if(video.paused&&!video.ended)void Promise.resolve(video.play?.()).catch(()=>{});}
   const mediaTime=Number(video.currentTime),rate=Number(video.playbackRate)||1;
   if(lastVideo!==video){lastVideo=video;lastMediaTime=null;sampleElapsed=0;videoElapsed=0;}
   if(Number.isFinite(video.duration)&&video.duration>0)bar.value=Math.max(0,Math.min(1,mediaTime/video.duration));
   if(hold||video.seeking||video.readyState<2||(video.paused&&!video.ended)){
    lastMediaTime=mediaTime;sampleElapsed=0;
   }else if(lastMediaTime===null){lastMediaTime=mediaTime;sampleElapsed=0;}
   else{
    sampleElapsed+=delta;
    if(sampleElapsed>=100||video.ended){
     const moved=mediaTime-lastMediaTime;
     if(moved>0&&moved<=Math.max(.3,sampleElapsed*rate/1000+.15)){
      videoElapsed+=Math.min(sampleElapsed,moved*1000/Math.max(.25,rate));
      if(videoElapsed>=1000)report();
     }
     lastMediaTime=mediaTime;sampleElapsed=0;
    }
   }
   if(video.ended&&!hold){if(videoElapsed>0&&Number.isFinite(video.duration)&&video.duration<=1)report();finish();}
   return;
  }
  if(imageStory){const img=slot.querySelector("img");if(!img?.complete||!img.naturalWidth)return;}
  if(hold)return;
  elapsed+=delta;bar.value=Math.min(1,elapsed/duration);if(elapsed>=1000)report();
  if(elapsed>=duration)finish();
 };
 active.set(dialog,state);sync();button.addEventListener("click",toggle);
 dialog.addEventListener("close",close);document.addEventListener("visibilitychange",visibility);
 state.frame=requestAnimationFrame(tick);
}
window.VATRA_STORY_PROGRESS={start,stop,decorate};
})();
